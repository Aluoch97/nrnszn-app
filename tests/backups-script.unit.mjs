// The weekly backup Apps Script (apps-script/backups/Code.gs) run in Node against a pretend Google Drive and pretend apps.
// No network. Checks that it saves each app's database and new files, keeps 12 weeks, sends only the key it was given,
// and emails (without any data) when an app fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';

const SRC = readFileSync('apps-script/backups/Code.gs', 'utf8');

/** Runs Code.gs with pretend Google services. `answer(url, headers)` plays the apps: returns { code, body (string|Buffer) }. */
export function loadScript(answer, { now = new Date('2026-12-20T09:00:00Z') } = {}) {
  let nextId = 1;
  const props = new Map(), triggers = [], mails = [], fetched = [];
  const folder = (name, parent) => {
    const f = { id: nextId++, name, parent, folders: [], files: [], trashed: false };
    const live = (list) => list.filter((x) => !x.trashed);
    const iter = (list) => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
    Object.assign(f, {
      getName: () => f.name,
      getFoldersByName: (n) => iter(live(f.folders).filter((x) => x.name === n)),
      getFilesByName: (n) => iter(live(f.files).filter((x) => x.name === n)),
      getFiles: () => iter(live(f.files)),
      createFolder: (n) => { const c = folder(n, f); f.folders.push(c); return c; },
      createFile: (a, b) => {
        const blob = typeof a === 'string' ? { name: a, bytes: Buffer.from(b) } : a;
        const file = { name: blob.name, bytes: blob.bytes, trashed: false };
        Object.assign(file, {
          getName: () => file.name, setTrashed: (v) => { file.trashed = v; },
          getBlob: () => ({ getDataAsString: () => file.bytes.toString('utf8') }),
          setContent: (s) => { file.bytes = Buffer.from(s); },
        });
        f.files.push(file); return file;
      },
    });
    return f;
  };
  const root = folder('My Drive', null);
  const blob = (bytes, type, name) => {
    const b = { bytes: Buffer.from(bytes), type, name };
    b.setName = (n) => { b.name = n; return b; };
    return b;
  };
  const g = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)) }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d) => d.toISOString().slice(0, 10),
      newBlob: (text, type, name) => blob(text, type, name),
      gzip: (b, name) => blob(zlib.gzipSync(b.bytes), 'application/x-gzip', name),
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        fetched.push({ url, headers: opts.headers });
        const r = answer(url, opts.headers);
        const body = Buffer.isBuffer(r.body) ? r.body : Buffer.from(r.body ?? '');
        return { getResponseCode: () => r.code, getContentText: () => body.toString('utf8'), getBlob: () => blob(body, 'application/octet-stream', 'x') };
      },
    },
    DriveApp: { getRootFolder: () => root },
    ScriptApp: {
      WeekDay: { SUNDAY: 'SUNDAY' },
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => { const t = { fn, getHandlerFunction: () => fn }; const b = { timeBased: () => b, onWeekDay: () => b, atHour: () => b, after: () => b, create: () => { triggers.push(t); return t; } }; return b; },
    },
    MailApp: { sendEmail: (to, subject, body) => mails.push({ to, subject, body }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }), getScriptTimeZone: () => 'America/Chicago' },
    MimeType: { PLAIN_TEXT: 'text/plain' },
    Logger: { log: () => {} },
  };
  const RealDate = Date;
  const FakeDate = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now.getTime()])); } static now() { return now.getTime(); } };
  const run = new Function(...Object.keys(g), 'Date', SRC + '\nreturn { setup, backupNow, weeklyBackup, continueFiles, showKey };');
  const api = run(...Object.values(g), FakeDate);
  const find = (path) => path.split('/').reduce((f, n) => f && f.folders.find((x) => x.name === n && !x.trashed), root);
  return { api, props, triggers, mails, fetched, root, find, setNow: (d) => { now = d; } };
}

const dump = (app, n) => JSON.stringify({ format: 'nu-sqlite-backup-1', app, made_at: 'x', counts: { things: n }, tables: { things: { schema: 'create table things (id integer)', columns: ['id'], rows: Array.from({ length: n }, (_, i) => [i]) } } });
function apps({ failNrn = false } = {}) {
  return (url, headers) => {
    if (!headers || !headers['x-backup-key'] || headers['x-backup-key'].length < 32) return { code: 401, body: '{}' };
    if (url.includes('nrnszn.com')) return failNrn ? { code: 503, body: '{"ok":false,"message":"Backups are not set up yet"}' } : { code: 200, body: dump('nrnszn', 3) };
    const app = url.includes('nudirectory') ? 'nudirectory' : 'certified';
    if (url.endsWith('/backup/export')) return { code: 200, body: dump(app, 5) };
    if (url.endsWith('/backup/files')) return { code: 200, body: JSON.stringify({ files: [
      { key: app === 'nudirectory' ? 'listing-images/a.png' : 'photos/a.jpg', size: 4, etag: 'e1' },
      { key: app === 'nudirectory' ? 'listing-images/b.png' : 'videos/huge.mp4', size: app === 'nudirectory' ? 4 : 60 * 1024 * 1024, etag: 'e2' },
    ], cursor: null }) };
    if (url.includes('/backup/file?key=')) return { code: 200, body: Buffer.from('img!') };
    return { code: 404, body: '' };
  };
}

test('setup makes a long backup key, the folder and one weekly schedule, and running it twice changes nothing', () => {
  const s = loadScript(apps());
  s.api.setup(); s.api.setup();
  assert.ok(s.props.get('BACKUP_KEY').length >= 64);
  assert.deepEqual(s.triggers.map((t) => t.fn), ['weeklyBackup']);
  assert.ok(s.find('NuRenaissance Backups'));
});

test('a backup saves every app database (gzipped) and every new uploaded file, and sends only the backup key', () => {
  const s = loadScript(apps());
  s.api.setup(); s.api.backupNow();
  for (const [app, id, n] of [['NuDirectory', 'nudirectory', 5], ['CERTIFIED', 'certified', 5], ['nrnszn.com', 'nrnszn', 3]]) {
    const files = s.find(`NuRenaissance Backups/${app}/data`).files.filter((f) => !f.trashed);
    assert.deepEqual(files.map((f) => f.name), [`${id}-2026-12-20.json.gz`]);
    assert.equal(JSON.parse(zlib.gunzipSync(files[0].bytes)).tables.things.rows.length, n);
  }
  assert.deepEqual(s.find('NuRenaissance Backups/NuDirectory/files/listing-images').files.map((f) => f.name), ['a.png', 'b.png']);
  assert.deepEqual(s.find('NuRenaissance Backups/CERTIFIED/files/photos').files.map((f) => [f.name, f.bytes.toString()]), [['a.jpg', 'img!']]);
  assert.equal(s.find('NuRenaissance Backups/CERTIFIED/files/videos'), undefined, 'a file over 45 MB is skipped, not fetched');
  assert.ok(s.fetched.every((f) => Object.keys(f.headers).join() === 'x-backup-key' && f.headers['x-backup-key'] === s.props.get('BACKUP_KEY')));
  assert.equal(s.mails.length, 0);
  assert.match(s.find('NuRenaissance Backups').files.find((f) => f.name === 'backup-log.txt').bytes.toString(), /ok/);
});

test('the next week only fetches files that are new or changed, and only 12 weeks of databases are kept', () => {
  const s = loadScript(apps());
  s.api.setup(); s.api.backupNow();
  const before = s.fetched.filter((f) => f.url.includes('/backup/file?')).length;
  for (let w = 1; w <= 14; w++) { s.setNow(new Date(Date.UTC(2026, 11, 20 + 7 * w, 9))); s.api.weeklyBackup(); }
  assert.equal(s.fetched.filter((f) => f.url.includes('/backup/file?')).length, before, 'no file fetched twice');
  const kept = s.find('NuRenaissance Backups/NuDirectory/data').files.filter((f) => !f.trashed).map((f) => f.name).sort();
  assert.equal(kept.length, 12);
  assert.equal(kept[kept.length - 1], 'nudirectory-2027-03-28.json.gz');
});

test('when an app fails, the others are still saved and you get an email that holds no data', () => {
  const s = loadScript(apps({ failNrn: true }));
  s.api.setup(); s.api.backupNow();
  assert.equal(s.find('NuRenaissance Backups/NuDirectory/data').files.length, 1);
  assert.equal(s.find('NuRenaissance Backups/nrnszn.com/data')?.files.length ?? 0, 0);
  assert.equal(s.mails.length, 1);
  assert.equal(s.mails[0].to, 'owner@example.com');
  assert.match(s.mails[0].body, /nrnszn\.com \(database\): the app answered 503/);
  assert.ok(!s.mails[0].body.includes(s.props.get('BACKUP_KEY')), 'the key is never emailed');
});

test('without setup it saves nothing and says to run setup', () => {
  const s = loadScript(apps());
  s.api.backupNow();
  assert.equal(s.mails.length, 1);
  assert.match(s.mails[0].body, /run setup\(\) first/);
});
