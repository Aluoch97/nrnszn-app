// Mailing list (Dec 19, 2026, Nick: "Make a mailing list for NRN Services, add a checkbox to receive luoh updates, NuDirectory updates,
// and Nicólas Soul updates"). One list of people, four ticks: NuRenaissance Media (services), luoh, NuDirectory, Nicólas Soul.
//
// How it works (double opt-in, so nobody can sign someone else up):
//   1. The form on Services posts { email, name, lists } to /api/mailing (action 'signup'). NOTHING about the person is saved yet: we
//      e-mail them a "Confirm your subscription" link that carries the address, the ticks and an expiry, signed with an HMAC.
//   2. The link opens /mailing-list (a static page); its script posts the signed values back (action 'confirm'). Only then is the row
//      written. A mail scanner that "opens" the link fetches the static page only and confirms nothing.
//   3. Every confirmation answer and future newsletter carries a manage link (prefsUrl, signed, no expiry): the same page shows the four
//      ticks so the person can change them or leave everything.
// Sending the newsletters themselves is NOT built: /admin > Submissions > Mailing list shows the people and downloads them per list.
// Switches on only with the site database (DB), a signing secret (MAILING_SECRET, else NRN_ACCOUNT_SECRET; 16+ characters; changing it
// breaks the links already sent) and an e-mail sender (Cloudflare Email Sending or Resend, the same as client e-mails).
// Ticking Nicólas Soul does NOT add anyone to Soul Vault's own Soul Tribe list (that one stays in Soul Vault); it is a tick here only.
import { branded, sendMail } from './client-mail.js';
import { hasDb } from './db.js';
import { cloudflareMailReady } from './cf-mail.js';

export const SITE = 'https://www.nrnszn.com';
export const LISTS = [
  { id: 'services', label: 'NuRenaissance Media', what: 'New services, openings and offers from the studio' },
  { id: 'luoh', label: 'luoh', what: 'New features in luoh, the video editor' },
  { id: 'directory', label: 'NuDirectory', what: 'News about NuDirectory, the scene board' },
  { id: 'soul', label: 'Nicólas Soul', what: 'New music and shows from Nicólas Soul' },
];
export const IDS = LISTS.map((l) => l.id);
export const CONFIRM_DAYS = 7;
export const TRIES_PER_IP_HOUR = 5, TRIES_PER_EMAIL_DAY = 3, CONFIRMS_PER_DAY = 40;

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const cleanEmail = (v) => { const e = String(v == null ? '' : v).trim().toLowerCase(); return e.length <= 200 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(e) ? e : ''; };
/** The ticks in a fixed order, unknown ones dropped: ['soul','services'] -> 'services.soul'. */
export const listCode = (lists) => { const want = new Set((Array.isArray(lists) ? lists : String(lists || '').split('.')).map(String)); return IDS.filter((id) => want.has(id)).join('.'); };

export const secretOf = (env) => { const s = String((env && (env.MAILING_SECRET || env.NRN_ACCOUNT_SECRET)) || ''); return s.length >= 16 ? s : ''; };
export const senderReady = (env) => cloudflareMailReady(env) || !!String((env && env.RESEND_API_KEY) || '').trim();
export const mailingOn = (env) => hasDb(env) && !!secretOf(env) && senderReady(env);

async function hmac(env, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode('mailing|' + secretOf(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
const sameSig = (a, b) => { a = String(a || ''); b = String(b || ''); if (a.length !== b.length || !a) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function sha(s) { return b64u(await crypto.subtle.digest('SHA-256', enc.encode(s))).slice(0, 24); }

/** The signed confirm link (expires after CONFIRM_DAYS). */
export async function confirmUrl(env, email, lists, name, now = Date.now()) {
  const l = listCode(lists), n = clip(name, 80), x = String(Math.floor(now / 1000) + CONFIRM_DAYS * 86400);
  const t = await hmac(env, `confirm|${email}|${l}|${n}|${x}`);
  const q = new URLSearchParams({ a: 'confirm', e: email, l, x, t }); if (n) q.set('n', n);
  return `${SITE}/mailing-list?${q}`;
}
/** The signed manage link (no expiry): change the ticks or leave. Put it in every newsletter. */
export async function prefsUrl(env, email) {
  const t = await hmac(env, `prefs|${email}`);
  return `${SITE}/mailing-list?${new URLSearchParams({ a: 'prefs', e: email, t })}`;
}
const prefsOk = async (env, email, t) => !!email && sameSig(t, await hmac(env, `prefs|${email}`));

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mailing_list (
    email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '',
    services INTEGER NOT NULL DEFAULT 0, luoh INTEGER NOT NULL DEFAULT 0, directory INTEGER NOT NULL DEFAULT 0, soul INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1, joined_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, left_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS mailing_tries (k TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mailing_tries_k ON mailing_tries (k, at)`,
];
const ready = new WeakSet();
export async function ensureMailing(db) { if (ready.has(db)) return; await db.batch(SCHEMA.map((s) => db.prepare(s))); ready.add(db); }

const rowLists = (r) => IDS.filter((id) => Number(r && r[id]) === 1);
const fail = (message, status = 400) => ({ ok: false, status, message });

async function tooMany(db, key, since, max) {
  return Number((await db.prepare('SELECT COUNT(*) AS n FROM mailing_tries WHERE k = ? AND at > ?').bind(key, since).first()).n) >= max;
}

/** Step 1: the form. Saves nothing about the person; sends the confirm e-mail. */
export async function signup(db, env, body, ip, now = Date.now()) {
  body = body || {};
  if (String(body.website || '').trim()) return { ok: true, sent: true };   // the hidden field only robots fill in: pretend it worked
  const email = cleanEmail(body.email);
  if (!email) return fail('Please check your e-mail address.');
  const lists = listCode(body.lists);
  if (!lists) return fail('Tick at least one list.');
  await ensureMailing(db);
  const ipKey = 'ip|' + await sha('ip|' + (ip || 'unknown')), mailKey = 'em|' + await sha('em|' + email);
  if (await tooMany(db, ipKey, now - 3600e3, TRIES_PER_IP_HOUR)) return fail('Too many sign-ups from here. Try again in an hour.', 429);
  if (await tooMany(db, mailKey, now - 86400e3, TRIES_PER_EMAIL_DAY)) return fail('We already sent a confirmation to that address today. Check your inbox (and spam).', 429);
  const day = new Date(now).toISOString().slice(0, 10);
  if (await tooMany(db, 'day|' + day, now - 86400e3, CONFIRMS_PER_DAY)) return fail('Sign-ups are paused for today. Please try again tomorrow.', 429);
  await db.batch([
    db.prepare('INSERT INTO mailing_tries (k, at) VALUES (?, ?)').bind(ipKey, now),
    db.prepare('INSERT INTO mailing_tries (k, at) VALUES (?, ?)').bind(mailKey, now),
    db.prepare('INSERT INTO mailing_tries (k, at) VALUES (?, ?)').bind('day|' + day, now),
    db.prepare('DELETE FROM mailing_tries WHERE at < ?').bind(now - 2 * 86400e3),
  ]);
  const url = await confirmUrl(env, email, lists, body.name, now);
  const picked = LISTS.filter((l) => lists.split('.').includes(l.id));
  const msg = branded({
    subject: 'Confirm your NuRenaissance e-mails',
    preheader: 'One tap and you are on the list.',
    heading: 'Confirm your subscription',
    paragraphs: ['Tap the button to start getting e-mails from NuRenaissance Media about:'],
    rows: picked.map((l) => [l.label, l.what]),
    button: { label: 'Yes, sign me up', url },
    footnote: `If you did not ask for this, ignore this e-mail and nothing happens: nothing is saved until you tap the button. The link works for ${CONFIRM_DAYS} days.`,
  });
  const r = await sendMail(env, email, msg, now, { log: 'mailing_mail_log', cap: CONFIRMS_PER_DAY });
  if (!r.sent) return fail('We could not send the confirmation e-mail right now. Please try again later.', 502);
  return { ok: true, sent: true };
}

/** Step 2: the confirm link. Writes the row (ticks are added to any already there). */
export async function confirm(db, env, q, now = Date.now()) {
  q = q || {};
  const email = cleanEmail(q.e), l = listCode(q.l), n = clip(q.n, 80), x = String(q.x || '');
  if (!email || !l || !/^\d{9,11}$/.test(x) || !sameSig(q.t, await hmac(env, `confirm|${email}|${l}|${n}|${x}`))) return fail('This link is not valid. Please sign up again on the Services page.');
  if (Number(x) * 1000 < now) return fail(`This link has expired (links work for ${CONFIRM_DAYS} days). Please sign up again on the Services page.`, 410);
  await ensureMailing(db);
  const on = IDS.map((id) => (l.split('.').includes(id) ? 1 : 0));
  await db.prepare(`INSERT INTO mailing_list (email, name, services, luoh, directory, soul, active, joined_at, updated_at, left_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, NULL)
    ON CONFLICT (email) DO UPDATE SET
      name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE mailing_list.name END,
      services = CASE WHEN mailing_list.active = 1 THEN MAX(mailing_list.services, excluded.services) ELSE excluded.services END,
      luoh = CASE WHEN mailing_list.active = 1 THEN MAX(mailing_list.luoh, excluded.luoh) ELSE excluded.luoh END,
      directory = CASE WHEN mailing_list.active = 1 THEN MAX(mailing_list.directory, excluded.directory) ELSE excluded.directory END,
      soul = CASE WHEN mailing_list.active = 1 THEN MAX(mailing_list.soul, excluded.soul) ELSE excluded.soul END,
      joined_at = CASE WHEN mailing_list.active = 1 THEN mailing_list.joined_at ELSE excluded.joined_at END,
      active = 1, updated_at = excluded.updated_at, left_at = NULL`).bind(email, n, ...on, now, now).run();
  const row = await db.prepare('SELECT * FROM mailing_list WHERE email = ?').bind(email).first();
  return { ok: true, email, lists: rowLists(row), manage: await prefsUrl(env, email) };
}

/** The manage link: what this address gets now. */
export async function getPrefs(db, env, q) {
  q = q || {};
  const email = cleanEmail(q.e);
  if (!(await prefsOk(env, email, q.t))) return fail('This link is not valid.');
  await ensureMailing(db);
  const row = await db.prepare('SELECT * FROM mailing_list WHERE email = ?').bind(email).first();
  return { ok: true, email, lists: row && Number(row.active) === 1 ? rowLists(row) : [] };
}

/** The manage link: set exactly these ticks; none = leave the list. */
export async function setPrefs(db, env, q, now = Date.now()) {
  q = q || {};
  const email = cleanEmail(q.e);
  if (!(await prefsOk(env, email, q.t))) return fail('This link is not valid.');
  await ensureMailing(db);
  const l = listCode(q.lists), on = IDS.map((id) => (l.split('.').includes(id) ? 1 : 0));
  const row = await db.prepare('SELECT email FROM mailing_list WHERE email = ?').bind(email).first();
  if (!row) return { ok: true, email, lists: [] };   // never confirmed (or already removed): nothing to change, and nothing is created
  if (l) await db.prepare('UPDATE mailing_list SET services = ?, luoh = ?, directory = ?, soul = ?, active = 1, left_at = NULL, updated_at = ? WHERE email = ?').bind(...on, now, email).run();
  else await db.prepare("UPDATE mailing_list SET name = '', services = 0, luoh = 0, directory = 0, soul = 0, active = 0, left_at = ?, updated_at = ? WHERE email = ?").bind(now, now, email).run();
  return { ok: true, email, lists: l ? l.split('.') : [] };
}

/** /admin > Submissions > Mailing list: everyone, newest first, and how many are on each list. */
export async function mailingList(env, max = 5000) {
  if (!hasDb(env)) return { ok: false, off: true, message: 'The site database is not connected yet (see docs/admin-setup.md).' };
  if (!mailingOn(env)) return { ok: false, off: true, message: 'The mailing list is not switched on yet: it needs MAILING_SECRET (or NRN_ACCOUNT_SECRET) and an e-mail sender (see docs/mailing-list-setup.md).' };
  await ensureMailing(env.DB);
  const rows = ((await env.DB.prepare('SELECT * FROM mailing_list ORDER BY joined_at DESC LIMIT ?').bind(max).all()).results || []).map((r) => ({
    email: r.email, name: r.name || '', lists: rowLists(r), active: Number(r.active) === 1,
    since: new Date(Number(r.joined_at)).toISOString(), left: r.left_at ? new Date(Number(r.left_at)).toISOString() : '',
  }));
  const counts = { active: rows.filter((r) => r.active).length, left: rows.filter((r) => !r.active).length };
  for (const id of IDS) counts[id] = rows.filter((r) => r.active && r.lists.includes(id)).length;
  return { ok: true, rows, counts, lists: LISTS };
}
