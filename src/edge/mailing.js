// Mailing list (Dec 19, 2026, Nick: "Make a mailing list for NRN Services, add a checkbox to receive ... NuDirectory updates, and Nicólas
// Soul updates"; then, the same day: "people who check NuDirectory get added to the NuDirectory subscribers list and get the Monday Roundup
// and people who check Nicolas Soul get added to the Soul Vault and get the Soul Tribe newsletter. remove the luoh check. People who check
// NuRenaissance get their own subscribers list and get a newsletter with updates on our services and apps.")
// Three ticks:
//   services  -> OUR list (table mailing_list); /admin > Submissions > Mailing list sends it the NuRenaissance newsletter (mailing-news.js).
//   directory -> handed to NuDirectory's own subscriber list once confirmed (its public `subscribe` call, the same one its Roundup form
//                uses, list `shows` = the Monday Roundup). NuDirectory sends the Roundup and its own unsubscribe links.
//   soul      -> handed to Soul Vault's Soul Tribe list once confirmed (soulnicolas.com /api `joinSubmit`, the same call as /join; it needs a
//                first name). Soul Vault sends the Soul Tribe newsletter and its own unsubscribe links.
// The old luoh tick was removed; its column stays in the table (ignored) so older rows keep working.
//
// How it works (double opt-in, so nobody can sign someone else up):
//   1. The card on Home posts { email, name, lists } to /api/mailing (action 'signup'). NOTHING about the person is saved yet: we
//      e-mail them a "Confirm your subscription" link that carries the address, the ticks and an expiry, signed with an HMAC.
//   2. The link opens /mailing-list (a static page); its script posts the signed values back (action 'confirm'). Only then is the row
//      written and the NuDirectory / Soul Vault hand-offs made (handOff). A mail scanner that "opens" the link fetches the static page only.
//   3. Every confirmation answer and every newsletter carries a manage link (prefsUrl, signed, no expiry).
// NuCommunity in Resend (Dec 26, 2026, Nick: "give NuCommunity its own sign-up ... send studio offers to people who chose NuRenaissance
// news, and keep the Roundup list for the Roundup"): once confirmed, the NuRenaissance Media tick also puts the address in the Resend
// "NuCommunity" segment (NUCOMMUNITY_SEGMENT; the Cloudflare Text variable RESEND_NUCOMMUNITY_SEGMENT overrides it, "off" turns it off),
// the segment the holiday and studio broadcasts go to; unticking it takes the address out of that segment again. Needs RESEND_API_KEY.
// A hand-off that fails (the other site did not answer) is kept as "waiting" and retried by /admin's "Send the waiting ones again".
// Switches on only with the site database (DB), a signing secret (MAILING_SECRET, else NRN_ACCOUNT_SECRET; 16+ characters; changing it
// breaks the links already sent) and an e-mail sender (Cloudflare Email Sending or Resend, the same as client e-mails).
import { branded, sendMail } from './client-mail.js';
import { hasDb } from './db.js';
import { cloudflareMailReady } from './cf-mail.js';
import { directoryBase } from './directory-url.js';
import { sendWelcome } from './mailing-welcome.js';

export const SITE = 'https://www.nrnszn.com';
export const LISTS = [
  { id: 'services', label: 'NuRenaissance Media', what: 'NuCommunity: new services, openings and app updates' },
  { id: 'directory', label: 'NuDirectory', what: 'The Monday Roundup: shows and events from NuDirectory' },
  { id: 'soul', label: 'Nicólas Soul', what: 'The Soul Tribe newsletter: new music and shows' },
];
export const IDS = LISTS.map((l) => l.id);
export const CONFIRM_DAYS = 7;
export const TRIES_PER_IP_HOUR = 5, TRIES_PER_EMAIL_DAY = 3, CONFIRMS_PER_DAY = 40;
export const SOUL_API = 'https://soulnicolas.com/api';
const HANDOFF = { directory: 'Monday Roundup (NuDirectory)', soul: 'Soul Tribe (Soul Vault)', services: 'NuCommunity list in Resend' };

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
// Added with the hand-offs: when the address was passed to NuDirectory / Soul Vault (NULL = not yet, or not ticked).
// welcome_sent (Dec 20, 2026): when the NuRenaissance Media welcome e-mail went out (mailing-welcome.js); NULL = never.
// resend_sent (Dec 26, 2026): when the NuRenaissance Media tick was added to the NuCommunity segment in Resend; NULL = not yet.
const ADD_COLUMNS = ['directory_sent INTEGER', 'soul_sent INTEGER', 'welcome_sent INTEGER', 'resend_sent INTEGER'];
const ready = new WeakSet();
export async function ensureMailing(db) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  const have = new Set(((await db.prepare('PRAGMA table_info(mailing_list)').all()).results || []).map((c) => c.name));
  for (const c of ADD_COLUMNS) {
    const col = c.split(' ')[0];
    if (have.has(col)) continue;
    await db.prepare(`ALTER TABLE mailing_list ADD COLUMN ${c}`).run();
    // People already on the NuRenaissance Media list when the welcome e-mail shipped count as welcomed (0): nobody gets a late welcome.
    if (col === 'welcome_sent') await db.prepare('UPDATE mailing_list SET welcome_sent = 0 WHERE services = 1').run();
  }
  ready.add(db);
}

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
  if (lists.split('.').includes('soul') && !clip(body.name, 80)) return fail('Add your first name: the Soul Tribe list needs it.');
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
    kicker: 'One more step',
    heading: 'Confirm your subscription',
    paragraphs: ['Tap the button to start getting these e-mails:'],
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
  if (!email || !l || !/^\d{9,11}$/.test(x) || !sameSig(q.t, await hmac(env, `confirm|${email}|${l}|${n}|${x}`))) return fail('This link is not valid. Please sign up again on our home page.');
  if (Number(x) * 1000 < now) return fail(`This link has expired (links work for ${CONFIRM_DAYS} days). Please sign up again on our home page.`, 410);
  await ensureMailing(db);
  const on = IDS.map((id) => (l.split('.').includes(id) ? 1 : 0));
  await db.prepare(`INSERT INTO mailing_list (email, name, services, directory, soul, active, joined_at, updated_at, left_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, NULL)
    ON CONFLICT (email) DO UPDATE SET
      name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE mailing_list.name END,
      services = CASE WHEN mailing_list.active = 1 THEN MAX(mailing_list.services, excluded.services) ELSE excluded.services END,
      directory = CASE WHEN mailing_list.active = 1 THEN MAX(mailing_list.directory, excluded.directory) ELSE excluded.directory END,
      soul = CASE WHEN mailing_list.active = 1 THEN MAX(mailing_list.soul, excluded.soul) ELSE excluded.soul END,
      joined_at = CASE WHEN mailing_list.active = 1 THEN mailing_list.joined_at ELSE excluded.joined_at END,
      active = 1, updated_at = excluded.updated_at, left_at = NULL`).bind(email, n, ...on, now, now).run();
  const handed = await handOff(db, env, email, now);
  const manage = await prefsUrl(env, email);
  const welcomed = await sendWelcome(db, env, email, manage, now);   // once per address, only with the NuRenaissance Media tick
  const row = await db.prepare('SELECT * FROM mailing_list WHERE email = ?').bind(email).first();
  return { ok: true, email, lists: rowLists(row), manage, handed, welcomed };
}

// ---- hand-offs to NuDirectory and Soul Vault ----------------------------------------------------------------------------------------
const fetchOf = (env) => (env && env.__fetch) || fetch;
/** Adds the address to NuDirectory's Monday Roundup (its public `subscribe` call; NuDirectory sends its own welcome e-mail). */
export async function toDirectory(env, email) {
  const r = await fetchOf(env)(directoryBase(env) + '/rest/v1/rpc/subscribe', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ p_email: email, p_lists: ['shows'] }), signal: AbortSignal.timeout(10000) });
  return r.ok;
}
/** Takes the address off NuDirectory's Monday Roundup (its public `unsubscribe_roundup` call). */
export async function offDirectory(env, email) {
  const r = await fetchOf(env)(directoryBase(env) + '/rest/v1/rpc/unsubscribe_roundup', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ p_email: email, p_lists: ['shows'] }), signal: AbortSignal.timeout(10000) });
  return r.ok;
}
/** Adds the address to Soul Vault's Soul Tribe (the same `joinSubmit` as soulnicolas.com/join; already there counts as done). */
export async function toSoul(env, email, name) {
  if (!name) return false;
  const r = await fetchOf(env)(String((env && env.SOUL_VAULT_API) || SOUL_API), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fn: 'joinSubmit', args: [{ firstName: name, email, emailConsent: true, source: 'NuCommunity sign-up on nrnszn.com' }] }), signal: AbortSignal.timeout(10000) });
  if (!r.ok) return false;
  const j = await r.json().catch(() => null);
  return !!(j && j.ok && j.result && (j.result.added || j.result.duplicate || j.result.ok));
}
/** The Resend segment named NuCommunity (it was the empty default "General" segment: the free plan allows three). */
export const NUCOMMUNITY_SEGMENT = '3e2d3867-f476-4468-a967-e7756b73af00';
/** The NuCommunity segment in Resend, or '' when it is switched off (then nothing is passed to Resend). */
export const nuSegment = (env) => {
  const id = String((env && env.RESEND_NUCOMMUNITY_SEGMENT) ?? NUCOMMUNITY_SEGMENT).trim();
  return /^[a-f0-9-]{36}$/i.test(id) && String((env && env.RESEND_API_KEY) || '').trim() ? id : '';
};
const resendCall = (env, path, method, body) => fetchOf(env)('https://api.resend.com' + path, {
  method, headers: { authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`, 'content-type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000) });
/** Puts the address in the NuCommunity segment: a new Resend contact in that segment, or (already a contact) adds it to the segment.
 *  It never changes an existing contact's unsubscribe choice. */
export async function toResend(env, email, name) {
  const seg = nuSegment(env); if (!seg) return false;
  const made = await resendCall(env, '/contacts', 'POST', { email, ...(name ? { first_name: name } : {}), segments: [{ id: seg }] });
  if (made.ok) return true;
  const added = await resendCall(env, `/contacts/${encodeURIComponent(email)}/segments/${seg}`, 'POST');
  return added.ok;
}
/** Takes the address out of the NuCommunity segment (the contact and its other segments, like the Roundup, stay). */
export async function offResend(env, email) {
  const seg = nuSegment(env); if (!seg) return false;
  const r = await resendCall(env, `/contacts/${encodeURIComponent(email)}/segments/${seg}`, 'DELETE');
  return r.ok || r.status === 404;
}
/** Passes this address on to every list it ticked that has not had it yet. Returns { directory: true|false, soul: ... } for the ones tried. */
export async function handOff(db, env, email, now = Date.now()) {
  await ensureMailing(db);
  const row = await db.prepare('SELECT * FROM mailing_list WHERE email = ? AND active = 1').bind(email).first();
  const out = {};
  if (!row) return out;
  if (Number(row.directory) === 1 && !row.directory_sent) {
    out.directory = await toDirectory(env, email).catch(() => false);
    if (out.directory) await db.prepare('UPDATE mailing_list SET directory_sent = ? WHERE email = ?').bind(now, email).run();
  }
  if (Number(row.soul) === 1 && !row.soul_sent) {
    out.soul = await toSoul(env, email, row.name).catch(() => false);
    if (out.soul) await db.prepare('UPDATE mailing_list SET soul_sent = ? WHERE email = ?').bind(now, email).run();
  }
  if (Number(row.services) === 1 && !row.resend_sent && nuSegment(env)) {
    out.services = await toResend(env, email, row.name).catch(() => false);
    if (out.services) await db.prepare('UPDATE mailing_list SET resend_sent = ? WHERE email = ?').bind(now, email).run();
  }
  return out;
}
/** /admin: retry the hand-offs that are still waiting (at most `max` people per tap, to stay inside Cloudflare's request limit).
 *  Once RESEND_NUCOMMUNITY_SEGMENT is set, this also copies the people already on NuCommunity into that segment. */
export async function retryHandOffs(env, now = Date.now(), max = 15) {
  if (!mailingOn(env)) return { ok: false, message: 'The mailing list is not switched on yet.' };
  await ensureMailing(env.DB);
  const waitSql = `active = 1 AND ((directory = 1 AND directory_sent IS NULL) OR (soul = 1 AND soul_sent IS NULL)${nuSegment(env) ? ' OR (services = 1 AND resend_sent IS NULL)' : ''})`;
  const rows = (await env.DB.prepare(`SELECT email FROM mailing_list WHERE ${waitSql} ORDER BY joined_at LIMIT ?`).bind(max).all()).results || [];
  let done = 0, failed = 0;
  for (const r of rows) { const h = await handOff(env.DB, env, r.email, now); if (Object.values(h).every(Boolean)) done++; else failed++; }
  const left = Number((await env.DB.prepare(`SELECT COUNT(*) AS n FROM mailing_list WHERE ${waitSql}`).first()).n) || 0;
  return { ok: true, tried: rows.length, done, failed, left };
}

/** The manage link: what this address gets now. */
export async function getPrefs(db, env, q) {
  q = q || {};
  const email = cleanEmail(q.e);
  if (!(await prefsOk(env, email, q.t))) return fail('This link is not valid.');
  await ensureMailing(db);
  const row = await db.prepare('SELECT * FROM mailing_list WHERE email = ?').bind(email).first();
  return { ok: true, email, lists: row && Number(row.active) === 1 ? rowLists(row) : [], soulLocked: !!(row && row.soul_sent) };
}

/** The manage link: set exactly these ticks; none = leave the list. */
export async function setPrefs(db, env, q, now = Date.now()) {
  q = q || {};
  const email = cleanEmail(q.e);
  if (!(await prefsOk(env, email, q.t))) return fail('This link is not valid.');
  await ensureMailing(db);
  const l = listCode(q.lists), on = IDS.map((id) => (l.split('.').includes(id) ? 1 : 0));
  const row = await db.prepare('SELECT * FROM mailing_list WHERE email = ?').bind(email).first();
  if (!row) return { ok: true, email, lists: [] };   // never confirmed (or already removed): nothing to change, and nothing is created
  const want = (id) => l.split('.').includes(id);
  if (want('soul') && !row.soul_sent && !row.name) return fail('To join the Soul Tribe we need your first name: sign up again on our home page with your name.');
  // Leaving the Roundup here takes the address off NuDirectory's list too. The Soul Tribe can only be left from a Soul Tribe e-mail
  // (Soul Vault has no public "leave by address" call), so that tick stays as it is once handed over.
  const offDir = Number(row.directory) === 1 && !want('directory') && row.directory_sent;
  const offNu = Number(row.services) === 1 && !want('services') && row.resend_sent;
  const soul = row.soul_sent ? 1 : on[IDS.indexOf('soul')];
  const services = on[IDS.indexOf('services')], directory = on[IDS.indexOf('directory')];
  if (services || directory || soul) await db.prepare(`UPDATE mailing_list SET services = ?, directory = ?, soul = ?, directory_sent = CASE WHEN ? = 1 THEN directory_sent ELSE NULL END,
      resend_sent = CASE WHEN ? = 1 THEN resend_sent ELSE NULL END, active = 1, left_at = NULL, updated_at = ? WHERE email = ?`).bind(services, directory, soul, directory, services, now, email).run();
  else await db.prepare("UPDATE mailing_list SET name = '', services = 0, luoh = 0, directory = 0, directory_sent = NULL, resend_sent = NULL, active = 0, left_at = ?, updated_at = ? WHERE email = ?").bind(now, now, email).run();
  if (offDir) await offDirectory(env, email).catch(() => false);
  if (offNu) await offResend(env, email).catch(() => false);
  const handed = services || directory || soul ? await handOff(db, env, email, now) : {};
  if (services) await sendWelcome(db, env, email, await prefsUrl(env, email), now);   // ticking NuRenaissance Media later also gets the (one) welcome
  const after = await db.prepare('SELECT * FROM mailing_list WHERE email = ?').bind(email).first();
  return { ok: true, email, lists: after && Number(after.active) === 1 ? rowLists(after) : [], soulLocked: !!(after && after.soul_sent), handed };
}

/** /admin > Submissions > Mailing list: everyone, newest first, and how many are on each list. */
export async function mailingList(env, max = 5000) {
  if (!hasDb(env)) return { ok: false, off: true, message: 'The site database is not connected yet (see docs/admin-setup.md).' };
  if (!mailingOn(env)) return { ok: false, off: true, message: 'The mailing list is not switched on yet: it needs MAILING_SECRET (or NRN_ACCOUNT_SECRET) and an e-mail sender (see docs/mailing-list-setup.md).' };
  await ensureMailing(env.DB);
  const rows = ((await env.DB.prepare('SELECT * FROM mailing_list ORDER BY joined_at DESC LIMIT ?').bind(max).all()).results || []).map((r) => ({
    email: r.email, name: r.name || '', lists: rowLists(r), active: Number(r.active) === 1,
    waiting: Number(r.active) === 1 ? ['directory', 'soul'].filter((id) => Number(r[id]) === 1 && !r[id + '_sent'])
      .concat(nuSegment(env) && Number(r.services) === 1 && !r.resend_sent ? ['services'] : []) : [],
    since: new Date(Number(r.joined_at)).toISOString(), left: r.left_at ? new Date(Number(r.left_at)).toISOString() : '',
  }));
  const counts = { active: rows.filter((r) => r.active).length, left: rows.filter((r) => !r.active).length };
  for (const id of IDS) counts[id] = rows.filter((r) => r.active && r.lists.includes(id)).length;
  counts.waiting = rows.filter((r) => r.waiting.length).length;
  return { ok: true, rows, counts, lists: LISTS, handoff: HANDOFF };
}
