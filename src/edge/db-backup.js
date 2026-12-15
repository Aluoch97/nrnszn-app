// Weekly backup of the site's D1 database (accounts, client projects, events, push subscribers ...) into Google Drive.
// The Apps Script in apps-script/backups/ calls this once a week; setup and how to put a backup back: docs/weekly-backups.md.
//
//   GET /api/backup/export  (header x-backup-key: <BACKUP_KEY>)  every table, as one JSON file. Read only.
//
// Off until the secret BACKUP_KEY (16 characters or more) is set in Cloudflare Pages. Writes nothing. The file holds e-mail
// addresses and payment notes, so it only ever goes to the private Drive folder; never share it.
import { sameToken } from './survey-recap-api.js';

export const FORMAT = 'nu-sqlite-backup-1';
const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } });
const q = (name) => `"${String(name).replace(/"/g, '""')}"`;

function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
// D1 hands back a BLOB as an array of byte values (or an ArrayBuffer); SQLite has no other array type.
const enc = (v) => (v instanceof ArrayBuffer ? { $b64: b64(new Uint8Array(v)) }
  : ArrayBuffer.isView(v) ? { $b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) }
  : Array.isArray(v) ? { $b64: b64(Uint8Array.from(v)) } : v);

/** Every row of every table (not SQLite's or Cloudflare's own tables), in the same format as NuDirectory's and CERTIFIED's backups. */
export async function dumpD1(db, now = new Date()) {
  const out = { format: FORMAT, app: 'nrnszn', made_at: now.toISOString(), counts: {}, tables: {} };
  const { results: tables } = await db.prepare(
    "select name, sql from sqlite_master where type = 'table' and name not like 'sqlite\\_%' escape '\\' and name not like '\\_cf\\_%' escape '\\' order by name").all();
  for (const t of tables || []) {
    const { results: info } = await db.prepare(`pragma table_info(${q(t.name)})`).all();
    const columns = (info || []).map((c) => c.name);
    const { results } = await db.prepare(`select * from ${q(t.name)}`).all();
    const rows = (results || []).map((r) => columns.map((c) => enc(r[c] ?? null)));
    out.tables[t.name] = { schema: t.sql || '', columns, rows };
    out.counts[t.name] = rows.length;
  }
  return out;
}

export async function handleDbExport(context) {
  const env = (context && context.env) || {};
  const want = String(env.BACKUP_KEY || '');
  if (want.length < 16) return reply({ ok: false, message: 'Backups are not set up yet (BACKUP_KEY).' }, 503);
  const given = context.request.headers.get('x-backup-key') || '';
  if (!given || !sameToken(given, want)) return reply({ ok: false, message: 'Unauthorized' }, 401);
  if (!env.DB || typeof env.DB.prepare !== 'function') return reply({ ok: false, message: 'The database is not connected (DB).' }, 503);
  try { return reply(await dumpD1(env.DB)); }
  catch (e) { return reply({ ok: false, message: 'Could not read the database: ' + String((e && e.message) || e).slice(0, 200) }, 500); }
}
