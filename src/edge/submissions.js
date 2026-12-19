// /admin > Submissions (Nov 28, 2026, Nick): ONE place to read what people have sent NuRenaissance, in two lists.
//   * Survey subscribers: the people who ticked "keep me posted" on the Certified Lounge show survey or the service survey (Google Sheet
//     "NuRenaissance Surveys", tabs Subscribers and Service_Subscribers), read with the survey service account, READ-ONLY.
//   * Certified submissions: artists who filled in "Perform at Certified" in the Certified app. They live in Certified's own backend
//     (Cloudflare), so this asks Certified's function for the list (action submissions_list) with the Certified host passcode kept here as the
//     Cloudflare secret CERTIFIED_HOST_KEY. Only that one read-only action is ever called.
//   * NuDirectory subscribers (Monday Roundup and "Notify me" alerts): they live in NuDirectory's backend (Cloudflare), so this asks NuDirectory's read-only
//     function nu-subscribers with the shared secret DIRECTORY_SUBSCRIBERS_KEY (a 32+ character key that opens only that one list; it opens nothing else). Setup: docs/admin-setup.md and NuDirectory's docs/ADMIN_SETUP.md.
// Soul Vault's fan list (Soul Tribe) is NOT here on purpose: it stays in Soul Vault (Settings > Soul Tribe fan list).
// Each list is independent: one that cannot be read says so and the other still shows. Nothing is written anywhere. The page draws all of it as text.
import { parseServiceAccount, getAccessToken, SHEETS_SCOPE } from './google.js';
import { SURVEYS_SHEET_ID, TABS } from './survey-sheets.js';
import { directoryFn } from './directory-url.js';
import { mailingList } from './mailing.js';

export const CERTIFIED_WIDGET = 'https://certified-backend.nurrenaissance.workers.dev/functions/v1/widget';
export const DIRECTORY_FN = directoryFn({}, 'nu-subscribers');   // NuDirectory's Cloudflare backend; DIRECTORY_URL can change it
export const SOUL_API = 'https://soulnicolas.com/api';   // Soul Vault's edge API; SOUL_VAULT_URL can change it
export const MAX_ROWS = 2000;
const LISTS = [
  { tab: TABS.subscribers, label: 'Certified Lounge survey' },
  { tab: TABS.serviceSubscribers, label: 'Service survey' },
];

export const surveyReady = (env) => { try { return !!(env && env.SURVEY_SERVICE_ACCOUNT_JSON && parseServiceAccount(env.SURVEY_SERVICE_ACCOUNT_JSON)); } catch { return false; } };
export const directoryReady = (env) => String((env && env.DIRECTORY_SUBSCRIBERS_KEY) || '').length >= 32;
export const soulReady = (env) => String((env && env.SOUL_FANS_KEY) || '').length >= 32;
export const certifiedReady = (env) => String((env && env.CERTIFIED_HOST_KEY) || '').length >= 8;

const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const mailOk = (e) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e);

/** Rows of one subscriber tab, read by heading name (Timestamp, Name, Email, Status, Unsubscribed Date). */
export function parseSubscribers(values, label) {
  const rows = Array.isArray(values) ? values : [];
  if (!rows.length) return [];
  const head = rows[0].map((h) => String(h || '').trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  const [cT, cN, cE, cS, cU] = [col('timestamp'), col('name'), col('email'), col('status'), col('unsubscribed date')];
  if (cE < 0) return [];
  const out = [];
  for (const r of rows.slice(1)) {
    const email = clip(r[cE], 200).toLowerCase();
    if (!mailOk(email)) continue;
    const status = clip(cS >= 0 ? r[cS] : '', 40);
    out.push({
      list: label, email, name: clip(cN >= 0 ? r[cN] : '', 120), since: clip(cT >= 0 ? r[cT] : '', 40),
      active: !/^unsub/i.test(status), status: status || 'Subscribed', left: clip(cU >= 0 ? r[cU] : '', 40),
    });
    if (out.length >= MAX_ROWS) break;
  }
  return out;
}

export async function surveySubscribers(env, now = Date.now(), fetchImpl = fetch) {
  if (!surveyReady(env)) return { ok: false, off: true, message: 'The survey connection is not set up yet (the Setup checklist shows what is missing).' };
  try {
    const token = await getAccessToken(parseServiceAccount(env.SURVEY_SERVICE_ACCOUNT_JSON), now, SHEETS_SCOPE);
    const sheetId = /^[A-Za-z0-9_-]{20,100}$/.test(String(env.SURVEYS_SHEET_ID || '')) ? env.SURVEYS_SHEET_ID : SURVEYS_SHEET_ID;
    const q = new URLSearchParams();
    LISTS.forEach((l) => q.append('ranges', `'${l.tab}'!A:E`));
    q.set('majorDimension', 'ROWS'); q.set('valueRenderOption', 'FORMATTED_VALUE');
    const res = await fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchGet?${q}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    if (res.status === 400) return { ok: true, rows: [], counts: { active: 0, left: 0 }, message: 'No subscribers yet (the tabs are made when the first person subscribes).' };
    if (!res.ok) return { ok: false, message: `Google did not answer (${res.status}). Try again in a minute.` };
    const data = await res.json();
    const rows = LISTS.flatMap((l, i) => parseSubscribers(data.valueRanges && data.valueRanges[i] && data.valueRanges[i].values, l.label));
    rows.sort((a, b) => String(b.since).localeCompare(String(a.since)));
    const active = rows.filter((r) => r.active).length;
    return { ok: true, rows, counts: { active, left: rows.length - active } };
  } catch (e) { console.error('submissions surveys', e); return { ok: false, message: 'Could not read the survey sheet. Try again in a minute.' }; }
}

/** What Certified sends for each artist, cut down to the fields we show (text only, clipped). */
export function cleanCertified(r) {
  return {
    id: Number(r.id) || 0, at: clip(r.created_at, 40), artist: clip(r.artist, 160), contact: clip(r.contact_name, 120), email: clip(r.email, 200),
    phone: clip(r.phone, 60), city: clip(r.city, 120), genre: clip(r.genre, 120), music: clip(r.music_link, 400), instagram: clip(r.instagram, 200),
    about: clip(r.about, 2000), status: ['new', 'starred', 'archived'].includes(r.status) ? r.status : 'new',
  };
}

export async function certifiedSubmissions(env, fetchImpl = fetch) {
  if (!certifiedReady(env)) return { ok: false, off: true, message: 'Not connected yet: add the Certified host passcode as the secret CERTIFIED_HOST_KEY (docs/admin-setup.md).' };
  try {
    const res = await fetchImpl(CERTIFIED_WIDGET, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ action: 'submissions_list', key: String(env.CERTIFIED_HOST_KEY) }), signal: AbortSignal.timeout(15000) });
    if (res.status === 402) return { ok: false, message: 'Certified’s server is paused.' };
    const j = await res.json().catch(() => null);
    if (!j) return { ok: false, message: `Certified did not answer properly (${res.status}).` };
    if (!j.ok) return { ok: false, message: /host|key|auth|forbidden|unauthor/i.test(String(j.error || '')) ? 'Certified refused the passcode. Check CERTIFIED_HOST_KEY.' : `Certified said: ${clip(j.error || 'an error', 120)}` };
    const rows = (Array.isArray(j.data) ? j.data : []).slice(0, MAX_ROWS).map(cleanCertified);
    const c = j.counts && typeof j.counts === 'object' ? j.counts : {};
    return { ok: true, rows, counts: { new: Number(c.new) || 0, starred: Number(c.starred) || 0, archived: Number(c.archived) || 0 } };
  } catch (e) { console.error('submissions certified', e); return { ok: false, message: 'Could not reach Certified. Try again in a minute.' }; }
}

/** NuDirectory's e-mail subscribers, cut down to text fields. */
export function cleanDirectory(r) {
  return { email: clip(r.email, 200).toLowerCase(), lists: (Array.isArray(r.lists) ? r.lists : []).slice(0, 20).map((l) => clip(l, 120)), active: !!r.active, since: clip(r.since, 40) };
}

export async function directorySubscribers(env, fetchImpl = fetch) {
  if (!directoryReady(env)) return { ok: false, off: true, message: 'Not connected yet: add the shared key as the secret DIRECTORY_SUBSCRIBERS_KEY and deploy NuDirectory\u2019s nu-subscribers function (docs/admin-setup.md).' };
  try {
    const res = await fetchImpl(directoryFn(env, 'nu-subscribers'), { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key: String(env.DIRECTORY_SUBSCRIBERS_KEY) }), signal: AbortSignal.timeout(15000) });
    if (res.status === 404) return { ok: false, message: 'NuDirectory\u2019s nu-subscribers function is not deployed yet.' };
    if (res.status === 401) return { ok: false, message: 'NuDirectory refused the key. Check that DIRECTORY_SUBSCRIBERS_KEY here matches the GitHub secret SUBSCRIBERS_READ_KEY in nudirectory (sent to its backend by "Deploy Cloudflare backend").' };
    if (res.status === 503) return { ok: false, message: 'NuDirectory says the key is not set up on its side (the GitHub secret SUBSCRIBERS_READ_KEY in nudirectory, then "Deploy Cloudflare backend").' };
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || !j.ok) return { ok: false, message: `NuDirectory did not answer properly (${res.status}).` };
    const rows = (Array.isArray(j.rows) ? j.rows : []).slice(0, MAX_ROWS).map(cleanDirectory).filter((r) => mailOk(r.email));
    const active = rows.filter((r) => r.active).length;
    return { ok: true, rows, counts: { active, left: rows.length - active } };
  } catch (e) { console.error('submissions directory', e); return { ok: false, message: 'Could not reach NuDirectory. Try again in a minute.' }; }
}

/** Soul Vault's Soul Tribe fan list (Nicólas Soul's newsletter), cut down to text fields. Read only. */
export function cleanSoul(r) {
  return { email: clip(r.email, 200).toLowerCase(), name: clip(r.name, 160), city: clip(r.city, 120), since: clip(r.since, 40), subscribed: !!(r.news && r.consent), source: clip(r.source, 120) };
}

export async function soulFans(env, fetchImpl = fetch) {
  if (!soulReady(env)) return { ok: false, off: true, message: 'Not connected yet: add the shared key as the secret SOUL_FANS_KEY here and as FANS_READ_KEY on the Soul Vault project (docs/admin-setup.md).' };
  try {
    const base = String(env.SOUL_VAULT_URL || '').trim() || SOUL_API;
    const res = await fetchImpl(base, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ fn: 'fansRead', args: [String(env.SOUL_FANS_KEY)] }), signal: AbortSignal.timeout(15000) });
    const j = await res.json().catch(() => null);
    if (res.status === 503 || (j && j.error === 'not-set-up')) return { ok: false, message: 'Soul Vault says the key is not set up on its side (add FANS_READ_KEY to the soul-vault Cloudflare project, then retry its deployment).' };
    if (res.status === 401) return { ok: false, message: 'Soul Vault refused the key. SOUL_FANS_KEY here must match FANS_READ_KEY on the Soul Vault project.' };
    if (res.status === 404 || (j && /unknown|not found/i.test(String(j.error || '')))) return { ok: false, message: 'Soul Vault does not have the fan-list call yet. Deploy the latest Soul Vault.' };
    if (!res.ok || !j || !j.ok) return { ok: false, message: `Soul Vault did not answer properly (${res.status}).` };
    const rows = (Array.isArray(j.rows) ? j.rows : []).slice(0, MAX_ROWS).map(cleanSoul).filter((r) => mailOk(r.email));
    const active = rows.filter((r) => r.subscribed).length;
    return { ok: true, rows, counts: { active, left: rows.length - active } };
  } catch (e) { console.error('submissions soul', e); return { ok: false, message: 'Could not reach Soul Vault. Try again in a minute.' }; }
}

export async function allSubmissions(env, now = Date.now(), fetchImpl = fetch) {
  const mail = mailingList(env).catch((e) => { console.error('mailing list', e); return { ok: false, message: 'The mailing list could not be read. Try again in a minute.' }; });
  const [surveys, certified, directory, soul, mailing] = await Promise.all([surveySubscribers(env, now, fetchImpl), certifiedSubmissions(env, fetchImpl), directorySubscribers(env, fetchImpl), soulFans(env, fetchImpl), mail]);
  return { ok: true, surveys, certified, directory, soul, mailing };
}
