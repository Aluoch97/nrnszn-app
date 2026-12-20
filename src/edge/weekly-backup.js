// Weekly backup of NuDirectory, CERTIFIED and nrnszn.com into the site's PRIVATE Cloudflare bucket (binding BACKUPS), replacing
// the "NuRenaissance Backups" Apps Script (apps-script/backups/Code.gs) that saves the same things into Google Drive.
// Step 5 of moving off Apps Script (Dec 20, 2026, Nick: "Cloudflare storage"). Setup and restore: docs/weekly-backups.md.
//
//   POST /api/backup-weekly[?start=1]  (Authorization: Bearer <BACKUP_CRON_TOKEN>)  does the next piece of the week's backup and
//                                      answers { ok, more, ... }. The GitHub job (.github/workflows/weekly-backup.yml) calls it
//                                      again while "more" is true: the databases first, then the uploaded files a few at a time,
//                                      so each call stays inside Cloudflare's per-request limits.
//   GET  /api/backup-weekly            whether it is set up and how the last weekly backup went (counts only, never data).
//
// What is saved, in the bucket under weekly/:
//   weekly/<app>/data/<app>-<date>.json   every table of the app's database (format nu-sqlite-backup-1; newest KEEP_WEEKS kept)
//   weekly/<app>/files/<key>              every uploaded photo and video (only new or changed ones are copied each week;
//                                         a file deleted from an app stays here), with weekly/<app>/files-index.json
//   weekly/backup-log.json                how the last run went
// It only READS from the apps, with the same read-only BACKUP_KEY the Apps Script uses. The bucket holds e-mail addresses and
// payment notes: it must never be made public. The nightly sheet copies (src/edge/backup.js) live beside it under sheets/.
import { sameToken } from './survey-recap-api.js';
import { dumpD1, FORMAT } from './db-backup.js';

export const APPS = [
  { name: 'NuDirectory', id: 'nudirectory', data: 'https://nudirectory-backend.nurrenaissance.workers.dev/backup/export', files: 'https://nudirectory-backend.nurrenaissance.workers.dev/backup' },
  { name: 'CERTIFIED', id: 'certified', data: 'https://certified-backend.nurrenaissance.workers.dev/backup/export', files: 'https://certified-backend.nurrenaissance.workers.dev/backup' },
  // The site's own database is read through its pages.dev address (a fresh request, with its own limits); if that fails it is read here directly.
  { name: 'nrnszn.com', id: 'nrnszn', data: 'https://nrnszn-app.pages.dev/api/backup/export', self: true },
];
export const ROOT = 'weekly/';
export const KEEP_WEEKS = 12;
export const FILES_PER_CALL = 15; // each file is one download and one save; keeps a call well inside 50 subrequests
const STATE = ROOT + 'state.json', LOG = ROOT + 'backup-log.json';
const TZ = 'America/Chicago';

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } });
export const weeklyReady = (env) => !!(env && env.BACKUPS && typeof env.BACKUPS.put === 'function' && String(env.BACKUP_CRON_TOKEN || '').trim() && String(env.BACKUP_KEY || '').length >= 16);
export const centralDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

async function getJson(bucket, key, fallback) {
  try { const o = await bucket.get(key); return o ? JSON.parse(await o.text()) : fallback; } catch { return fallback; }
}
const putJson = (bucket, key, v) => bucket.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } });

/**
 * Checks a backup file cheaply (Cloudflare's free plan allows very little work per request, so a large file is not fully parsed):
 * it must start like a nu-sqlite-backup-1 file, and its "counts" part is read for the summary.
 */
export function summarize(text) {
  const head = text.slice(0, 200);
  if (!/^\{\s*"format"\s*:\s*"nu-sqlite-backup-1"/.test(head)) throw new Error('the answer is not a backup file');
  const at = text.indexOf('"counts":');
  const end = at < 0 ? -1 : text.indexOf('}', at);
  if (at < 0 || end < 0 || !text.includes('"tables":')) throw new Error('the backup file has no tables');
  const counts = JSON.parse(text.slice(at + 9, end + 1));
  const tables = Object.keys(counts).length, rows = Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0);
  return { tables, rows };
}

async function readData(app, env, fetchImpl) {
  try {
    const res = await fetchImpl(app.data, { headers: { 'x-backup-key': env.BACKUP_KEY }, redirect: 'manual', signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    if (res.status !== 200) throw new Error(`the app answered ${res.status} ${text.slice(0, 120)}`);
    return { text, ...summarize(text) };
  } catch (e) {
    if (!app.self || !env.DB || typeof env.DB.prepare !== 'function') throw e;
    const text = JSON.stringify(await dumpD1(env.DB)); // same file, read here directly
    return { text, ...summarize(text) };
  }
}

async function listKeys(bucket, prefix) {
  const out = []; let cursor;
  for (let i = 0; i < 20; i++) {
    const page = await bucket.list({ prefix, cursor });
    out.push(...(page.objects || []).map((o) => o.key));
    if (!page.truncated) break;
    cursor = page.cursor;
  }
  return out;
}

/** Saves every app's database for today and keeps the newest KEEP_WEEKS of each. */
async function saveDatabases(env, state, now, fetchImpl) {
  const day = centralDay(now);
  for (const app of APPS) {
    try {
      const d = await readData(app, env, fetchImpl);
      const key = `${ROOT}${app.id}/data/${app.id}-${day}.json`;
      await env.BACKUPS.put(key, d.text, { httpMetadata: { contentType: 'application/json' }, customMetadata: { tables: String(d.tables), rows: String(d.rows) } });
      state.report.push(`${app.name}: ${d.tables} tables, ${d.rows} rows saved`);
      try {
        const old = (await listKeys(env.BACKUPS, `${ROOT}${app.id}/data/`)).filter((k) => /\.json$/.test(k)).sort().reverse().slice(KEEP_WEEKS);
        for (const k of old) await env.BACKUPS.delete(k);
      } catch { /* cleanup is best effort; this week's copy is saved */ }
    } catch (e) { state.failed.push(`${app.name} (database): ${String((e && e.message) || e).slice(0, 200)}`); }
  }
  state.dataDone = true;
}

// A file of known size is streamed straight into the bucket (no copy in memory), so videos of any size are saved.
async function storeFile(bucket, key, res, size, type) {
  const meta = { httpMetadata: { contentType: type || res.headers.get('content-type') || 'application/octet-stream' } };
  if (res.body && size > 0 && typeof FixedLengthStream === 'function') {
    const { readable, writable } = new FixedLengthStream(size); // eslint-disable-line no-undef
    const piping = res.body.pipeTo(writable);
    await Promise.all([bucket.put(key, readable, meta), piping]);
  } else await bucket.put(key, await res.arrayBuffer(), meta);
}

/** Copies up to `limit` uploaded files that are new or changed since the last copy. */
async function copySomeFiles(env, state, fetchImpl, limit) {
  let left = limit, more = false;
  for (const app of APPS.filter((a) => a.files)) {
    if (left <= 0) { more = true; break; }
    const indexKey = `${ROOT}${app.id}/files-index.json`;
    const seen = await getJson(env.BACKUPS, indexKey, {});
    const tally = state.files[app.id] || (state.files[app.id] = { copied: 0, failed: 0 });
    const skip = new Set(state.skip[app.id] || []);
    let cursor = null, changed = false;
    try {
      do {
        const res = await fetchImpl(`${app.files}/files${cursor ? '?cursor=' + encodeURIComponent(cursor) : ''}`, { headers: { 'x-backup-key': env.BACKUP_KEY }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
        if (res.status !== 200) throw new Error(`the file list answered ${res.status}`);
        const page = await res.json();
        for (const f of page.files || []) {
          if (!f || typeof f.key !== 'string' || !f.key || seen[f.key] === f.etag || skip.has(f.key)) continue;
          if (left <= 0) { more = true; break; }
          left--;
          try {
            const got = await fetchImpl(`${app.files}/file?key=${encodeURIComponent(f.key)}`, { headers: { 'x-backup-key': env.BACKUP_KEY }, redirect: 'manual', signal: AbortSignal.timeout(120000) });
            if (got.status !== 200) throw new Error(String(got.status));
            await storeFile(env.BACKUPS, `${ROOT}${app.id}/files/${f.key}`, got, Number(f.size) || 0, f.type);
            seen[f.key] = f.etag; changed = true; tally.copied++;
          } catch (e) {
            tally.failed++; skip.add(f.key); // not tried again in this run
            if (state.failed.length < 40) state.failed.push(`${app.name} file ${f.key.slice(0, 80)}: ${String((e && e.message) || e).slice(0, 80)}`);
          }
        }
        cursor = more ? null : page.cursor || null;
      } while (cursor);
    } catch (e) { state.failed.push(`${app.name} (files): ${String((e && e.message) || e).slice(0, 160)}`); state.filesBroken = [...(state.filesBroken || []), app.id]; }
    state.skip[app.id] = [...skip].slice(0, 500);
    if (changed) await putJson(env.BACKUPS, indexKey, seen);
    if (more) break;
  }
  return more;
}

/** One piece of the week's backup. `start` begins a new run; otherwise it carries on where the last call stopped. */
export async function runWeeklyStep(env, { start = false, now = Date.now(), fetchImpl = fetch, filesPerCall = FILES_PER_CALL } = {}) {
  let state = start ? null : await getJson(env.BACKUPS, STATE, null);
  if (!state || state.finished) {
    if (!start && state && state.finished) return { ok: true, more: false, result: 'nothing-to-do', note: 'The last run is finished. Start a new one with ?start=1.' };
    state = { started: now, day: centralDay(now), dataDone: false, report: [], failed: [], files: {}, skip: {}, finished: false };
  }
  if (!state.dataDone) {
    await saveDatabases(env, state, now, fetchImpl);
    await putJson(env.BACKUPS, STATE, state);
    return { ok: true, more: true, step: 'databases', report: state.report, failed: state.failed };
  }
  state.filesBroken = [];
  const more = await copySomeFiles(env, state, fetchImpl, filesPerCall);
  if (more) {
    await putJson(env.BACKUPS, STATE, state);
    return { ok: true, more: true, step: 'files', copied: Object.fromEntries(Object.entries(state.files).map(([k, v]) => [k, v.copied])) };
  }
  state.finished = true;
  const report = [...state.report, ...APPS.filter((a) => a.files).map((a) => `${a.name} files: ${(state.files[a.id] || { copied: 0 }).copied} new copied`)];
  const log = { at: new Date(now).toISOString(), started: new Date(state.started).toISOString(), ok: state.failed.length === 0, report, failed: state.failed };
  await putJson(env.BACKUPS, STATE, state);
  await putJson(env.BACKUPS, LOG, log);
  return { ok: log.ok, more: false, result: log.ok ? 'saved' : 'problems', report, failed: state.failed };
}

export async function weeklyStatus(env) {
  env = env || {};
  if (!weeklyReady(env)) return reply({ status: 'ok', message: 'NuRenaissance weekly app backups.', mode: 'not-set-up' });
  const last = await getJson(env.BACKUPS, LOG, null);
  return reply({ status: 'ok', message: 'NuRenaissance weekly app backups.', mode: 'r2', last: last ? { at: last.at, ok: last.ok, report: last.report, problems: (last.failed || []).length } : null });
}

export async function handleWeekly({ request, env }) {
  env = env || {};
  if (!weeklyReady(env)) return reply({ ok: false, mode: 'not-set-up', message: 'Weekly backups need the BACKUPS bucket, BACKUP_CRON_TOKEN and BACKUP_KEY (see docs/weekly-backups.md).' }, 503);
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!sameToken(given, env.BACKUP_CRON_TOKEN)) return reply({ ok: false, message: 'Unauthorized' }, 401);
  try {
    const out = await runWeeklyStep(env, { start: new URL(request.url).searchParams.get('start') === '1' });
    return reply(out, 200);
  } catch (e) { return reply({ ok: false, more: false, result: 'failed', error: String((e && e.message) || e).slice(0, 200) }, 502); }
}

export { FORMAT };
