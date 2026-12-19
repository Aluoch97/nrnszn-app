/**
 * Weekly backup of NuDirectory, CERTIFIED and nrnszn.com into your Google Drive.
 * Setup and how to put a backup back: docs/weekly-backups.md in the nrnszn-app repo.
 *
 * Every Sunday around 3 AM (your time zone) it saves, in the private Drive folder "NuRenaissance Backups":
 *   <app>/data/<app>-<date>.json.gz   every table of the app's database (the newest 12 weeks are kept)
 *   <app>/files/...                   a copy of every uploaded photo and video (new ones are added each week; files
 *                                     deleted from the app stay here)
 * It only reads from the apps: the backup key can't change anything there. If a backup fails, Google emails you
 * (only which app and why, never any data). The folder holds subscriber and fan e-mail addresses: never share it.
 *
 * Functions to run from the editor:
 *   setup()      once: makes the backup key, the folder and the weekly schedule, and shows the key to copy
 *   backupNow()  runs a backup right away (the first time, and whenever you want one)
 *   showKey()    shows the backup key again
 */

var APPS = [
  { name: 'NuDirectory', id: 'nudirectory', data: 'https://nudirectory-backend.nurrenaissance.workers.dev/backup/export',
    files: 'https://nudirectory-backend.nurrenaissance.workers.dev/backup' },
  { name: 'CERTIFIED', id: 'certified', data: 'https://certified-backend.nurrenaissance.workers.dev/backup/export',
    files: 'https://certified-backend.nurrenaissance.workers.dev/backup' },
  { name: 'nrnszn.com', id: 'nrnszn', data: 'https://www.nrnszn.com/api/backup/export' }
];
var FOLDER = 'NuRenaissance Backups';
var KEEP_WEEKS = 12;
var MAX_FILE_BYTES = 45 * 1024 * 1024;   // Apps Script can't fetch more than 50 MB at once; bigger videos are listed as skipped
var TIME_BUDGET_MS = 4.5 * 60 * 1000;    // Apps Script stops a run after 6 minutes; file copying picks up again 10 minutes later
var FORMAT = 'nu-sqlite-backup-1';

function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('BACKUP_KEY')) {
    props.setProperty('BACKUP_KEY', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  }
  rootFolder_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'weeklyBackup' || t.getHandlerFunction() === 'continueFiles') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
  showKey();
  Logger.log('Set up: weekly backup every Sunday around 3 AM into the Drive folder "' + FOLDER + '". Next: docs/weekly-backups.md, step 3.');
}

function showKey() {
  Logger.log('Your backup key (copy it into the three places in docs/weekly-backups.md, and nowhere else):\n' +
    PropertiesService.getScriptProperties().getProperty('BACKUP_KEY'));
}

function backupNow() { weeklyBackup(); }

function weeklyBackup() {
  var started = Date.now(), report = [], failed = [];
  APPS.forEach(function (app) {
    try { report.push(app.name + ': ' + backupData_(app)); }
    catch (e) { failed.push(app.name + ' (database): ' + e.message); }
  });
  var files = copyFiles_(started);
  report = report.concat(files.report);
  failed = failed.concat(files.failed);
  finish_(report, failed, files.more);
}

/** Carries on copying files where the last run stopped (set up by itself when a run runs out of time). */
function continueFiles() {
  var files = copyFiles_(Date.now());
  finish_(files.report, files.failed, files.more);
}

function finish_(report, failed, more) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'continueFiles') ScriptApp.deleteTrigger(t); });
  if (more) ScriptApp.newTrigger('continueFiles').timeBased().after(10 * 60 * 1000).create();
  var line = new Date().toISOString() + (failed.length ? '  PROBLEMS: ' + failed.join(' | ') : '  ok') + '\n  ' + report.join('\n  ') +
    (more ? '\n  more files to copy; carrying on in 10 minutes' : '') + '\n';
  var log = rootFolder_().getFilesByName('backup-log.txt');
  if (log.hasNext()) { var f = log.next(); f.setContent((line + f.getBlob().getDataAsString()).slice(0, 200000)); }
  else rootFolder_().createFile('backup-log.txt', line, MimeType.PLAIN_TEXT);
  Logger.log(line);
  if (failed.length) {
    var text = 'The weekly backup into your Drive folder "' + FOLDER + '" had a problem:\n\n- ' + failed.join('\n- ') +
      '\n\nEverything else was saved. What to do: docs/weekly-backups.md, "If a backup fails".';
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Weekly backup: something needs a look', text, { htmlBody: alertHtml_('Weekly backup: something needs a look', text) });
  }
}

function key_() {
  var k = PropertiesService.getScriptProperties().getProperty('BACKUP_KEY');
  if (!k) throw new Error('no backup key yet: run setup() first');
  return k;
}

function fetch_(url) {
  return UrlFetchApp.fetch(url, { headers: { 'x-backup-key': key_() }, muteHttpExceptions: true, followRedirects: false });
}

/** Saves one app's database as a .json.gz file and keeps the newest KEEP_WEEKS. Returns a one-line summary (counts only). */
function backupData_(app) {
  var res = fetch_(app.data);
  if (res.getResponseCode() !== 200) throw new Error('the app answered ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 150));
  var text = res.getContentText();
  var b = JSON.parse(text);
  if (b.format !== FORMAT || !b.tables) throw new Error('the answer is not a backup file');
  var rows = 0, tables = 0;
  for (var t in b.counts) { rows += b.counts[t]; tables++; }
  var name = app.id + '-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var folder = sub_(sub_(rootFolder_(), app.name), 'data');
  var old = folder.getFilesByName(name + '.json.gz');
  while (old.hasNext()) old.next().setTrashed(true);
  folder.createFile(Utilities.gzip(Utilities.newBlob(text, 'application/json', name + '.json'), name + '.json.gz'));
  var all = [], it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (/\.json\.gz$/.test(f.getName())) all.push(f); }
  all.sort(function (x, y) { return x.getName() < y.getName() ? 1 : -1; });
  all.slice(KEEP_WEEKS).forEach(function (f) { f.setTrashed(true); });
  return tables + ' tables, ' + rows + ' rows saved';
}

/** Copies uploaded files that are new or changed since the last copy. Stops before Apps Script's time limit. */
function copyFiles_(started) {
  var report = [], failed = [], more = false;
  APPS.forEach(function (app) {
    if (!app.files || more) return;
    var appFolder = sub_(rootFolder_(), app.name), index = appFolder.getFilesByName('files-index.json');
    var indexFile = index.hasNext() ? index.next() : null;
    var seen = indexFile ? JSON.parse(indexFile.getBlob().getDataAsString() || '{}') : {}, copied = 0, skipped = [], cursor = null;
    var top = sub_(appFolder, 'files'), folders = {};
    try {
      do {
        var res = fetch_(app.files + '/files' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
        if (res.getResponseCode() !== 200) throw new Error('the file list answered ' + res.getResponseCode());
        var page = JSON.parse(res.getContentText());
        for (var i = 0; i < page.files.length; i++) {
          var f = page.files[i];
          if (seen[f.key] === f.etag) continue;
          if (f.size > MAX_FILE_BYTES) { skipped.push(f.key); continue; }
          if (Date.now() - started > TIME_BUDGET_MS) { more = true; break; }
          var got = fetch_(app.files + '/file?key=' + encodeURIComponent(f.key));
          if (got.getResponseCode() !== 200) { failed.push(app.name + ' file ' + f.key + ': ' + got.getResponseCode()); continue; }
          var parts = f.key.split('/'), fname = parts.pop(), dir = parts.join('/');
          if (!folders[dir]) { var d = top; parts.forEach(function (p) { d = sub_(d, p); }); folders[dir] = d; }
          var same = folders[dir].getFilesByName(fname);
          while (same.hasNext()) same.next().setTrashed(true);
          folders[dir].createFile(got.getBlob().setName(fname));
          seen[f.key] = f.etag;
          copied++;
        }
        cursor = more ? null : page.cursor;
      } while (cursor);
    } catch (e) { failed.push(app.name + ' (files): ' + e.message); }
    // which files are already copied (name and version), so each week only new or changed ones are fetched
    if (indexFile) indexFile.setContent(JSON.stringify(seen)); else appFolder.createFile('files-index.json', JSON.stringify(seen), 'application/json');
    report.push(app.name + ' files: ' + copied + ' new copied' + (skipped.length ? ', ' + skipped.length + ' over 45 MB skipped (' + skipped.slice(0, 5).join(', ') + ')' : ''));
  });
  return { report: report, failed: failed, more: more };
}

function rootFolder_() {
  var it = DriveApp.getRootFolder().getFoldersByName(FOLDER);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(FOLDER);
}

function sub_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

// Dec 19, 2026 (Nick: every e-mail branded, not bare): the failure alert in the NuRenaissance card (dark header, gold name),
// the same words as the plain text beside it.
function alertHtml_(title, text) {
  var esc = function (t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var body = String(text).split(/\n{2,}/).map(function (p) {
    return '<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#3d3450;">' + esc(p).replace(/\n/g, '<br>') + '</p>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light only"></head>' +
    '<body style="margin:0;padding:0;background:#f3f0f8;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f0f8;"><tr><td align="center" style="padding:32px 16px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e4dcef;">' +
    '<tr><td align="center" style="background:#140f1f;padding:24px 24px 18px;"><img src="https://www.nrnszn.com/email/mascot.png" width="60" height="60" alt="" style="display:block;margin:0 auto;border:0;width:60px;height:60px;">' +
    '<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:24px;font-weight:bold;color:#f5c542;padding-top:6px;">NuRenaissance Media</div></td></tr>' +
    '<tr><td style="padding:30px 30px 18px;font-family:Arial,Helvetica,sans-serif;color:#1d1528;"><h1 style="margin:0 0 14px;font-size:23px;line-height:1.25;color:#1d1528;">' + esc(title) + '</h1>' + body + '</td></tr>' +
    '</table></td></tr></table></body></html>';
}
