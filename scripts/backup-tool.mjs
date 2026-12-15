// Backups by hand (README "Backups"). The weekly copy in Google Drive doesn't need this; it's for putting a backup back,
// or checking one. Node 20 or newer, nothing to install.
//
//   Save a copy now (read only):
//     BACKUP_KEY=... node <this file> export --url <backend address> --out backup.json
//   Check a backup file (read only, prints each table's row count):
//     node <this file> check --file backup.json.gz
//   Put a backup back (REPLACES the data in each table the file has; asks you to type RESTORE first):
//     HOST_KEY=... node <this file> restore --url <backend address> --file backup.json.gz [--tables a,b] [--files <folder>]
//     --files puts back uploaded files from a folder laid out like the backup's "files" folder (only ones that are missing)
//   Compare two backups (read only):
//     node <this file> compare --file a.json.gz --file2 b.json.gz
//   Turn a backup into SQL (for a D1 database such as nrnszn.com's, put back with wrangler d1 execute --file):
//     node <this file> sql --file backup.json.gz --out restore.sql [--tables a,b]
//     Each table is created if it's missing, emptied, and refilled from the backup.
//
// Try a restore on a local copy first (wrangler dev, see .github/workflows) before the live backend. The same file is in
// NuDirectory, CERTIFIED and nrnszn-app; keep them the same.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative, sep } from "node:path";
import { createInterface } from "node:readline/promises";

const [cmd, ...rest] = process.argv.slice(2);
const opt = (n) => { const i = rest.indexOf("--" + n); return i >= 0 ? rest[i + 1] : undefined; };
const die = (m) => { console.error(m); process.exit(1); };
const read = (f) => { const b = readFileSync(f); return JSON.parse((f.endsWith(".gz") ? gunzipSync(b) : b).toString("utf8")); };
const base = () => (opt("url") ?? die("--url is needed")).replace(/\/+$/, "");
const local = (u) => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(u);

function summary(b) {
  if (b?.format !== "nu-sqlite-backup-1") die("This isn't a backup file from this tool (format " + b?.format + ").");
  console.log(`${b.app} backup made ${b.made_at}`);
  for (const [t, d] of Object.entries(b.tables)) console.log(`  ${t}: ${d.rows.length} rows`);
}

if (cmd === "export") {
  const key = process.env.BACKUP_KEY ?? die("Set BACKUP_KEY first.");
  const r = await fetch(base() + "/backup/export", { headers: { "x-backup-key": key } });
  if (!r.ok) die(`The backend said ${r.status}: ${await r.text()}`);
  const text = await r.text();
  const out = opt("out") ?? `backup-${new Date().toISOString().slice(0, 10)}.json`;
  writeFileSync(out, text);
  summary(JSON.parse(text));
  console.log("Saved " + out);
} else if (cmd === "check") {
  summary(read(opt("file") ?? die("--file is needed")));
} else if (cmd === "compare") {
  const a = read(opt("file") ?? die("--file is needed")), b = read(opt("file2") ?? die("--file2 is needed"));
  let same = true;
  for (const t of new Set([...Object.keys(a.tables), ...Object.keys(b.tables)])) {
    const x = JSON.stringify(a.tables[t]?.rows ?? null), y = JSON.stringify(b.tables[t]?.rows ?? null);
    if (x !== y) { same = false; console.log(`  ${t}: different (${a.tables[t]?.rows.length ?? "missing"} vs ${b.tables[t]?.rows.length ?? "missing"} rows)`); }
  }
  console.log(same ? "The two backups hold the same data." : "The backups differ in the tables above.");
  process.exit(same ? 0 : 2);
} else if (cmd === "sql") {
  const b = read(opt("file") ?? die("--file is needed"));
  summary(b);
  const only = opt("tables")?.split(",").map((s) => s.trim()).filter(Boolean);
  const qi = (n) => `"${String(n).replace(/"/g, '""')}"`;
  const lit = (v) => v === null || v === undefined ? "NULL"
    : typeof v === "number" ? (Number.isFinite(v) ? String(v) : "NULL")
    : typeof v === "boolean" ? (v ? "1" : "0")
    : typeof v === "object" && "$b64" in v ? `X'${Buffer.from(v.$b64, "base64").toString("hex")}'`
    : `'${String(v).replace(/'/g, "''")}'`;
  // Tables a table points at (REFERENCES) go first when filling and last when emptying, so links never break midway.
  const names = Object.keys(b.tables).filter((t) => !only || only.includes(t));
  const refs = Object.fromEntries(names.map((t) => [t, [...b.tables[t].schema.matchAll(/references\s+["`\[]?(\w+)/gi)].map((m) => m[1]).filter((r) => r !== t && names.includes(r))]));
  const order = [], seen = new Set();
  const visit = (t, path = new Set()) => { if (seen.has(t) || path.has(t)) return; path.add(t); refs[t].forEach((r) => visit(r, path)); seen.add(t); order.push(t); };
  names.forEach((t) => visit(t));
  const out = ["PRAGMA defer_foreign_keys = true;"];
  for (const t of order) {
    const d = b.tables[t];
    if (/^\s*create\s+table\s+/i.test(d.schema)) out.push(d.schema.replace(/^\s*create\s+table\s+(if\s+not\s+exists\s+)?/i, "CREATE TABLE IF NOT EXISTS ") + ";");
  }
  for (const t of [...order].reverse()) out.push(`DELETE FROM ${qi(t)};`);
  for (const t of order) {
    const d = b.tables[t];
    const cols = d.columns.map(qi).join(", ");
    for (const row of d.rows) out.push(`INSERT INTO ${qi(t)} (${cols}) VALUES (${row.map(lit).join(", ")});`);
  }
  const file = opt("out") ?? die("--out is needed");
  writeFileSync(file, out.join("\n") + "\n");
  console.log(`Wrote ${file}. Try it on a scratch database first; then, for nrnszn.com: npx wrangler d1 execute nrnszn-db --remote --file ${file}`);
} else if (cmd === "restore") {
  const url = base(), file = opt("file") ?? die("--file is needed");
  const key = process.env.HOST_KEY ?? die("Set HOST_KEY (the host passcode) first.");
  const backup = read(file);
  summary(backup);
  const tables = opt("tables")?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!local(url)) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question(`\nThis REPLACES ${tables ? tables.join(", ") : "every table above"} on ${url} with the backup. Type RESTORE to go on: `);
    rl.close();
    if (a.trim() !== "RESTORE") die("Stopped. Nothing changed.");
  }
  const r = await fetch(url + "/backup/restore", { method: "POST", headers: { "x-host-key": key, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "RESTORE", backup, tables }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) die(`The restore failed (${r.status}): ${JSON.stringify(j)}. Nothing changed.`);
  console.log("Put back:", JSON.stringify(j.restored), j.skipped?.length ? `(not in this backend: ${j.skipped.join(", ")})` : "");
  const dir = opt("files");
  if (dir) {
    if (!existsSync(dir)) die("No folder " + dir);
    const have = new Set();
    for (let cursor = null; ;) {
      const l = await (await fetch(url + "/backup/files" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), { headers: { "x-backup-key": process.env.BACKUP_KEY ?? "" } })).json().catch(() => ({}));
      for (const f of l.files ?? []) have.add(f.key);
      if (!l.cursor) break;
      cursor = l.cursor;
    }
    const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
    let put = 0;
    for (const p of walk(dir)) {
      const k = relative(dir, p).split(sep).join("/");
      if (have.has(k)) continue;
      const res = await fetch(url + "/backup/file?key=" + encodeURIComponent(k), { method: "PUT", headers: { "x-host-key": key }, body: readFileSync(p) });
      if (res.ok) put++; else console.log("  could not put back " + k + ": " + res.status);
    }
    console.log(`Files put back: ${put}` + (process.env.BACKUP_KEY ? "" : " (set BACKUP_KEY too, so files that are already there are skipped)"));
  }
} else {
  console.log(readFileSync(new URL(import.meta.url)).toString().split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
}
