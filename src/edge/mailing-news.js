// The NuRenaissance newsletter (Dec 19, 2026, Nick: "People who check NuRenaissance get their own subscribers list and get a newsletter
// with updates on our services and apps"). Written and sent by hand from /admin > Submissions > Mailing list > Send a newsletter; nothing
// goes out by itself. It goes to everyone on the mailing list with the NuRenaissance Media tick (services = 1, active = 1).
//
// Sent through Resend ONLY (Cloudflare Email Sending does not allow newsletters). Resend's free plan allows 100 e-mails a day for the whole
// account (shared with NuDirectory, the survey and Soul Vault), so at most NEWS_PER_DAY go out in a day: a bigger list is sent in daily
// portions ("Send the rest" the next day picks up where it stopped; nobody gets the same issue twice, table mailing_news_sends).
// Every e-mail carries the person's own manage link (prefsUrl) as a visible link and as List-Unsubscribe.
import { neonEmail, blocksFrom } from './email-neon.js';
import { pickTips, TIPS_PER_EMAIL } from '../data/bible-tips.js';
import { NOTIFY_EMAIL } from './survey.js';
import { ensureMailing, prefsUrl, mailingOn } from './mailing.js';

export const NEWS_PER_DAY = 80;
export const NEWS_FROM = 'NuRenaissance Media <news@mail.nrnszn.com>';
const DAY = 86400e3;
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mailing_news (id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT NOT NULL, heading TEXT NOT NULL, body TEXT NOT NULL,
    link TEXT NOT NULL DEFAULT '', link_label TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mailing_news_sends (news_id INTEGER NOT NULL, email TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (news_id, email))`,
  `CREATE INDEX IF NOT EXISTS mailing_news_sends_at ON mailing_news_sends (at)`,
];
const ready = new WeakSet();
async function ensureNews(db) { if (ready.has(db)) return; await ensureMailing(db); await db.batch(SCHEMA.map((s) => db.prepare(s))); ready.add(db); }
const line = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const block = (v, n) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** Checks what Nick typed. Throws a plain-language message. */
export function cleanIssue(o) {
  o = o || {};
  const subject = line(o.subject, 120), body = block(o.body, 6000), heading = line(o.heading, 120) || subject;
  const link = line(o.link, 500), linkLabel = line(o.linkLabel, 40);
  if (!subject) throw new Error('Write a subject line.');
  if (!body) throw new Error('Write the message.');
  if (link && !/^https:\/\/[^\s<>"]+$/.test(link)) throw new Error('The button link must start with https://');
  return { subject, heading, body, link, linkLabel: link ? linkLabel || 'Take a look' : '' };
}

// The same issue always shows the same 2 Artist Bible tips (picked from its subject and text), so Nick's test copy matches what the
// list gets, and the next issue gets others.
function seeded(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const issueTips = (issue) => pickTips(TIPS_PER_EMAIL, seeded(`${issue.subject}\n${issue.body}`));

/** The e-mail for one person (their own manage link), in the NuRenaissance look (email-neon.js). */
export async function newsEmail(env, issue, to) {
  const manage = to ? await prefsUrl(env, to) : 'https://www.nrnszn.com/mailing-list';
  const msg = neonEmail({
    subject: issue.subject, preheader: issue.body.split('\n')[0].slice(0, 120), kicker: 'NuRenaissance newsletter', heading: issue.heading,
    blocks: blocksFrom(issue.body),
    button: issue.link ? { label: issue.linkLabel, url: issue.link } : null,
    tips: issueTips(issue),
    foot: 'You get this because you joined the NuCommunity at nrnszn.com and ticked NuRenaissance Media.',
    manage,
  });
  return { ...msg, manage };
}

const sentToday = async (db, now) => Number((await db.prepare('SELECT COUNT(*) AS n FROM mailing_news_sends WHERE at > ?').bind(now - DAY).first()).n) || 0;
const sendReady = (env) => mailingOn(env) && !!String(env.RESEND_API_KEY || '').trim();

/** Resend's batch call: one request for up to 100 e-mails. Returns true when Resend took them. */
async function resendBatch(env, mails) {
  if (!mails.length) return true;
  const r = await ((env && env.__fetch) || fetch)('https://api.resend.com/emails/batch', {
    method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(mails), signal: AbortSignal.timeout(20000) });
  return r.ok;
}
const mailFor = (env, m, to) => ({ from: env.NEWS_FROM_EMAIL || NEWS_FROM, to: [to], reply_to: env.NOTIFY_EMAIL || NOTIFY_EMAIL, subject: m.subject, html: m.html, text: m.text,
  headers: { 'List-Unsubscribe': `<${m.manage}>` } });

/** What the composer shows: who would get it, how many more can go out today, earlier issues. */
export async function newsStatus(env, now = Date.now()) {
  if (!mailingOn(env)) return { ok: false, message: 'The mailing list is not switched on yet (see docs/mailing-list-setup.md).' };
  await ensureNews(env.DB);
  const db = env.DB;
  const people = Number((await db.prepare('SELECT COUNT(*) AS n FROM mailing_list WHERE active = 1 AND services = 1').first()).n) || 0;
  const issues = ((await db.prepare(`SELECT n.id, n.subject, n.created_at, (SELECT COUNT(*) FROM mailing_news_sends s WHERE s.news_id = n.id) AS sent
    FROM mailing_news n ORDER BY n.id DESC LIMIT 20`).all()).results || []).map((r) => ({ id: r.id, subject: r.subject, at: new Date(Number(r.created_at)).toISOString(), sent: Number(r.sent) || 0 }));
  for (const i of issues) i.left = Number((await db.prepare(`SELECT COUNT(*) AS n FROM mailing_list m WHERE m.active = 1 AND m.services = 1
    AND NOT EXISTS (SELECT 1 FROM mailing_news_sends s WHERE s.news_id = ? AND s.email = m.email)`).bind(i.id).first()).n) || 0;
  return { ok: true, people, today: Math.max(0, NEWS_PER_DAY - await sentToday(db, now)), perDay: NEWS_PER_DAY, resend: !!String(env.RESEND_API_KEY || '').trim(), issues };
}

/** A test copy to Nick's own inbox (not counted, nobody else gets it). */
export async function newsTest(env, input) {
  if (!sendReady(env)) throw new Error('Sending needs the mailing list switched on and the Resend key (RESEND_API_KEY).');
  const issue = cleanIssue(input), to = env.NOTIFY_EMAIL || NOTIFY_EMAIL;
  const m = await newsEmail(env, issue, '');
  if (!(await resendBatch(env, [mailFor(env, { ...m, subject: '[Test] ' + m.subject }, to)]))) throw new Error('Resend did not take the test e-mail. Try again in a minute.');
  return { sentTo: to };
}

/** Sends an issue: a new one (input) or the rest of an earlier one (id). Up to today's allowance; the rest waits for "Send the rest". */
export async function newsSend(env, { input = null, id = null } = {}, now = Date.now()) {
  if (!sendReady(env)) throw new Error('Sending needs the mailing list switched on and the Resend key (RESEND_API_KEY).');
  const db = env.DB;
  await ensureNews(db);
  let issue;
  if (id != null) {
    const r = await db.prepare('SELECT * FROM mailing_news WHERE id = ?').bind(Number(id)).first();
    if (!r) throw new Error('That newsletter was not found.');
    issue = { id: r.id, subject: r.subject, heading: r.heading, body: r.body, link: r.link, linkLabel: r.link_label };
  } else {
    issue = cleanIssue(input);
    const people = Number((await db.prepare('SELECT COUNT(*) AS n FROM mailing_list WHERE active = 1 AND services = 1').first()).n) || 0;
    if (!people) throw new Error('Nobody is on the NuRenaissance Media list yet.');
    const r = await db.prepare('INSERT INTO mailing_news (subject, heading, body, link, link_label, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(issue.subject, issue.heading, issue.body, issue.link, issue.linkLabel, now).first();
    issue.id = r.id;
  }
  const room = Math.max(0, NEWS_PER_DAY - await sentToday(db, now));
  const todo = room ? ((await db.prepare(`SELECT email FROM mailing_list m WHERE m.active = 1 AND m.services = 1
    AND NOT EXISTS (SELECT 1 FROM mailing_news_sends s WHERE s.news_id = ? AND s.email = m.email) ORDER BY joined_at LIMIT ?`).bind(issue.id, room).all()).results || []) : [];
  let sent = 0;
  for (let i = 0; i < todo.length; i += 50) {
    const part = todo.slice(i, i + 50);
    const mails = [];
    for (const p of part) mails.push(mailFor(env, await newsEmail(env, issue, p.email), p.email));
    // claim first, so a retry never sends the same issue to someone twice; a refused batch is released again
    await db.batch(part.map((p) => db.prepare('INSERT OR IGNORE INTO mailing_news_sends (news_id, email, at) VALUES (?, ?, ?)').bind(issue.id, p.email, now)));
    if (!(await resendBatch(env, mails).catch(() => false))) {
      await db.batch(part.map((p) => db.prepare('DELETE FROM mailing_news_sends WHERE news_id = ? AND email = ? AND at = ?').bind(issue.id, p.email, now)));
      if (!sent) throw new Error('Resend did not take the e-mails. Nothing was sent; try again in a minute.');
      break;
    }
    sent += part.length;
  }
  const left = Number((await db.prepare(`SELECT COUNT(*) AS n FROM mailing_list m WHERE m.active = 1 AND m.services = 1
    AND NOT EXISTS (SELECT 1 FROM mailing_news_sends s WHERE s.news_id = ? AND s.email = m.email)`).bind(issue.id).first()).n) || 0;
  return { id: issue.id, sent, left, limitReached: left > 0 && sent >= room };
}
