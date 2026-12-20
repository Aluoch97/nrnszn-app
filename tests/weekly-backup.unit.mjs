// The weekly backup of NuDirectory, CERTIFIED and nrnszn.com into the private bucket (src/edge/weekly-backup.js), with a fake bucket
// and fake apps. Checks: the key and token, the databases first, files a few at a time, only new or changed files, 12 weeks kept,
// failures reported (and not hiding the rest), the site's own database read directly when its address fails. No network.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runWeeklyStep, handleWeekly, weeklyStatus, summarize, APPS, KEEP_WEEKS, centralDay } from '../src/edge/weekly-backup.js';
import { fakeD1 } from './_d1.mjs';

function fakeBucket() {
  const m = new Map();
  return {
    m,
    put: async (k, v, opts) => { const body = typeof v === 'string' ? v : Buffer.from(v instanceof ArrayBuffer ? new Uint8Array(v) : v).toString('latin1'); m.set(k, { body, opts }); },
    get: async (k) => (m.has(k) ? { text: async () => m.get(k).body } : null),
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), truncated: false }),
  };
}
const KEY = 'k'.repeat(32), TOKEN = 'cron-token-123456';
const dump = (app, counts) => JSON.stringify({ format: 'nu-sqlite-backup-1', app, made_at: '2026-12-20T09:00:00.000Z', counts, tables: Object.fromEntries(Object.keys(counts).map((t) => [t, { schema: '', columns: ['a'], rows: [] }])) });

let bucket, files, calls, broken, env;
beforeEach(() => {
  bucket = fakeBucket(); calls = []; broken = new Set();
  files = {
    nudirectory: [{ key: 'images/a.jpg', size: 3, etag: 'e1', type: 'image/jpeg' }, { key: 'images/b.jpg', size: 3, etag: 'e1', type: 'image/jpeg' }, { key: 'thumbs/x.jpg', size: 1, etag: 'z' }],
    certified: Array.from({ length: 25 }, (_, i) => ({ key: `media/v${i}.mp4`, size: 5, etag: 'v1', type: 'video/mp4' })),
  };
  env = { BACKUPS: bucket, BACKUP_CRON_TOKEN: TOKEN, BACKUP_KEY: KEY };
});
async function fakeFetch(url, init = {}) {
  const u = new URL(url); calls.push(u.href);
  assert.equal(init.headers['x-backup-key'], KEY, 'every call carries the read-only backup key');
  assert.equal(init.redirect, 'manual');
  if (broken.has(u.hostname) || broken.has(u.href)) return new Response('down', { status: 500 });
  const app = u.hostname.startsWith('nudirectory') ? 'nudirectory' : u.hostname.startsWith('certified') ? 'certified' : 'nrnszn';
  if (u.pathname.endsWith('/backup/export')) return new Response(dump(app, app === 'nrnszn' ? { events: 4, push_subs: 2 } : { listings: 10, shows: 3, subs: 7 }), { status: 200 });
  if (u.pathname === '/backup/files') {
    const list = files[app].filter((f) => !f.key.startsWith('thumbs/')), at = Number(u.searchParams.get('cursor') || 0), page = list.slice(at, at + 10);
    return Response.json({ files: page, cursor: at + 10 < list.length ? String(at + 10) : null });
  }
  if (u.pathname === '/backup/file') return new Response('bytes:' + u.searchParams.get('key'), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
  throw new Error('unexpected ' + url);
}
async function runAll(opts = {}) {
  const steps = [];
  let r = await runWeeklyStep(env, { start: true, fetchImpl: fakeFetch, filesPerCall: 10, ...opts });
  steps.push(r);
  for (let i = 0; r.more && i < 50; i++) { r = await runWeeklyStep(env, { fetchImpl: fakeFetch, filesPerCall: 10, ...opts }); steps.push(r); }
  return steps;
}

test('a backup file is recognised from its start and counted from its "counts" part without reading it all', () => {
  assert.deepEqual(summarize(dump('x', { a: 2, b: 3 })), { tables: 2, rows: 5 });
  for (const bad of ['<html>error</html>', '{"ok":false}', '{"format":"other","counts":{},"tables":{}}', '{"format":"nu-sqlite-backup-1","app":"x"}']) assert.throws(() => summarize(bad));
});

test('a run saves the three databases first, then copies the files a few at a time until everything is in', async () => {
  const now = Date.parse('2026-12-20T09:30:00Z'), day = centralDay(now);
  const steps = await runAll({ now });
  assert.equal(steps[0].step, 'databases'); assert.equal(steps[0].more, true);
  assert.deepEqual(steps[0].report, ['NuDirectory: 3 tables, 20 rows saved', 'CERTIFIED: 3 tables, 20 rows saved', 'nrnszn.com: 2 tables, 6 rows saved']);
  const last = steps.at(-1);
  assert.equal(last.ok, true); assert.equal(last.more, false); assert.equal(last.result, 'saved');
  assert.ok(steps.length >= 4, 'files went in several calls of at most 10');
  for (const a of APPS) assert.ok(bucket.m.has(`weekly/${a.id}/data/${a.id}-${day}.json`), a.id);
  assert.equal(bucket.m.get(`weekly/certified/files/media/v7.mp4`).body, 'bytes:media/v7.mp4');
  assert.ok(bucket.m.has('weekly/nudirectory/files/images/a.jpg') && !bucket.m.has('weekly/nudirectory/files/thumbs/x.jpg'));
  assert.deepEqual(last.report.slice(3), ['NuDirectory files: 2 new copied', 'CERTIFIED files: 25 new copied']);
  const log = JSON.parse(bucket.m.get('weekly/backup-log.json').body);
  assert.equal(log.ok, true); assert.equal(log.failed.length, 0);
  assert.ok(!bucket.m.get('weekly/backup-log.json').body.includes('bytes:'), 'the log holds counts, never data');
});

test('the next week copies only new or changed files, and keeps the newest 12 database copies', async () => {
  await runAll({ now: Date.parse('2026-12-20T09:30:00Z') });
  files.certified[3].etag = 'v2'; files.nudirectory.push({ key: 'images/c.jpg', size: 3, etag: 'e1' });
  calls = [];
  const last = (await runAll({ now: Date.parse('2026-12-27T09:30:00Z') })).at(-1);
  assert.deepEqual(last.report.slice(3), ['NuDirectory files: 1 new copied', 'CERTIFIED files: 1 new copied']);
  assert.equal(calls.filter((c) => c.includes('/backup/file?')).length, 2);
  for (let w = 0; w < 14; w++) await runAll({ now: Date.parse('2027-01-03T09:30:00Z') + w * 7 * 86400000 });
  const kept = [...bucket.m.keys()].filter((k) => k.startsWith('weekly/certified/data/'));
  assert.equal(kept.length, KEEP_WEEKS);
  assert.ok(!kept.some((k) => k.includes('2026-12-20')), 'the oldest weeks are deleted');
});

test('if one app is down, the others are still saved and the run says what failed; a failed file is tried again next week', async () => {
  broken.add('nudirectory-backend.nurrenaissance.workers.dev');
  broken.add('https://certified-backend.nurrenaissance.workers.dev/backup/file?key=media%2Fv2.mp4');
  const last = (await runAll()).at(-1);
  assert.equal(last.ok, false); assert.equal(last.result, 'problems');
  assert.ok(last.failed.some((f) => f.startsWith('NuDirectory (database): the app answered 500')));
  assert.ok(last.failed.some((f) => f.startsWith('NuDirectory (files): the file list answered 500')));
  assert.ok(last.failed.some((f) => f.includes('media/v2.mp4')));
  assert.ok(last.report.includes('CERTIFIED files: 24 new copied'));
  broken.clear();
  const next = (await runAll()).at(-1);
  assert.equal(next.ok, true); assert.ok(next.report.includes('CERTIFIED files: 1 new copied') && next.report.includes('NuDirectory files: 2 new copied'));
});

test('the site\'s own database is read directly when its address does not answer', async () => {
  const db = fakeD1(); await db.prepare('CREATE TABLE notes (id INTEGER, t TEXT)').run(); await db.prepare("INSERT INTO notes VALUES (1, 'a'), (2, 'b')").run();
  env.DB = db; broken.add('nrnszn-app.pages.dev');
  const first = await runWeeklyStep(env, { start: true, fetchImpl: fakeFetch });
  assert.ok(first.report.includes('nrnszn.com: 1 tables, 2 rows saved'), JSON.stringify(first.report));
});

test('the endpoint needs the bucket, both secrets and the cron token; GET says how the last run went, counts only', async () => {
  const req = (auth, q = '') => new Request('https://www.nrnszn.com/api/backup-weekly' + q, { method: 'POST', headers: auth ? { authorization: 'Bearer ' + auth } : {} });
  assert.equal((await handleWeekly({ request: req(TOKEN), env: { ...env, BACKUP_KEY: 'short' } })).status, 503);
  assert.equal((await handleWeekly({ request: req(TOKEN), env: { BACKUP_CRON_TOKEN: TOKEN, BACKUP_KEY: KEY } })).status, 503);
  assert.equal((await handleWeekly({ request: req('wrong'), env })).status, 401);
  assert.equal((await handleWeekly({ request: req(''), env })).status, 401);
  assert.deepEqual(await (await weeklyStatus({})).json(), { status: 'ok', message: 'NuRenaissance weekly app backups.', mode: 'not-set-up' });
  assert.equal((await (await weeklyStatus(env)).json()).last, null);
  await runAll();
  const st = await (await weeklyStatus(env)).json();
  assert.equal(st.mode, 'r2'); assert.equal(st.last.ok, true); assert.equal(st.last.problems, 0); assert.ok(st.last.report.length >= 5);
  const again = await runWeeklyStep(env, { fetchImpl: fakeFetch });
  assert.equal(again.result, 'nothing-to-do', 'a finished run is not repeated without ?start=1');
});
