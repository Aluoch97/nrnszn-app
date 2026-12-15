// The weekly D1 backup (src/edge/db-backup.js) against Node's own SQLite, and putting it back with scripts/backup-tool.mjs. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fakeD1 } from './_d1.mjs';
import { dumpD1, handleDbExport, FORMAT } from '../src/edge/db-backup.js';

const KEY = 'test-backup-key-1234567890';
function seeded() {
  const db = fakeD1();
  db.raw.exec(`create table users (id integer primary key, email text not null unique, name text, created_at text);
    create table projects (id integer primary key, user_id integer references users(id), title text, budget real, avatar blob);
    insert into users (email, name, created_at) values ('a@example.com', 'Ann ''Q'' Lee', '2026-12-01'), ('b@example.com', null, '2026-12-02');
    insert into projects (user_id, title, budget, avatar) values (1, 'Video', 1500.5, x'89504e470d0a'), (2, 'Single', 0, null);`);
  return db;
}
const ctx = (env, headers = {}) => ({ env, request: new Request('https://www.nrnszn.com/api/backup/export', { headers }) });

test('the export is off until BACKUP_KEY is set, and needs the right key', async () => {
  const db = seeded();
  assert.equal((await handleDbExport(ctx({ DB: db }, { 'x-backup-key': KEY }))).status, 503);
  assert.equal((await handleDbExport(ctx({ DB: db, BACKUP_KEY: 'short' }, { 'x-backup-key': 'short' }))).status, 503);
  assert.equal((await handleDbExport(ctx({ DB: db, BACKUP_KEY: KEY }))).status, 401);
  assert.equal((await handleDbExport(ctx({ DB: db, BACKUP_KEY: KEY }, { 'x-backup-key': KEY + 'x' }))).status, 401);
  const r = await handleDbExport(ctx({ DB: db, BACKUP_KEY: KEY }, { 'x-backup-key': KEY }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const b = await r.json();
  assert.equal(b.format, FORMAT);
  assert.deepEqual(b.counts, { projects: 2, users: 2 });
});

test('every table and row is in the backup, and it goes back into an empty database exactly', async () => {
  const b = await dumpD1(seeded());
  assert.deepEqual(b.tables.users.columns, ['id', 'email', 'name', 'created_at']);
  assert.deepEqual(b.tables.projects.rows[0][4], { $b64: Buffer.from('89504e470d0a', 'hex').toString('base64') });
  const dir = mkdtempSync(join(tmpdir(), 'dbb-'));
  writeFileSync(join(dir, 'b.json'), JSON.stringify(b));
  execFileSync(process.execPath, ['scripts/backup-tool.mjs', 'sql', '--file', join(dir, 'b.json'), '--out', join(dir, 'r.sql')]);
  const fresh = new DatabaseSync(':memory:');
  fresh.exec(readFileSync(join(dir, 'r.sql'), 'utf8'));
  const back = await dumpD1({ prepare: (sql) => ({ all: async () => ({ results: fresh.prepare(sql).all().map((x) => ({ ...x })) }) }) });
  assert.deepEqual(back.tables, b.tables);
});

test('putting a backup back over a changed database undoes the changes', async () => {
  const db = seeded();
  const b = await dumpD1(db);
  db.raw.exec(`update users set name = 'changed'; delete from projects where id = 1; insert into users (email) values ('c@example.com');`);
  const dir = mkdtempSync(join(tmpdir(), 'dbb-'));
  writeFileSync(join(dir, 'b.json'), JSON.stringify(b));
  execFileSync(process.execPath, ['scripts/backup-tool.mjs', 'sql', '--file', join(dir, 'b.json'), '--out', join(dir, 'r.sql')]);
  db.raw.exec(readFileSync(join(dir, 'r.sql'), 'utf8'));
  assert.deepEqual((await dumpD1(db)).tables, b.tables);
});
