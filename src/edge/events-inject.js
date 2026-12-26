// The next show in the Events page's own HTML (Dec 26, 2026, Nick: "The Events page shows 'Loading the next show…' to anything
// that doesn't run JavaScript, so link previews and search engines see no next show").
// The page is built once, so as it is served (functions/_middleware.js) Cloudflare reads the Certified Lounge show guide and the
// published events from /admin, writes the next show into #ev-show (and the upcoming /admin events into #ev-more), and puts the
// next show into the description and link-preview tags. The page script still redraws everything in the browser.
// If anything here fails, the page goes out as built (which already holds the show guide as it was at build time).
import { listPublic } from './events.js';
import { hasDb } from './db.js';
import { SHOW_GUIDE_URL } from '../data/events.js';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const https = (u) => /^https:\/\/[^\s<>"']+$/i.test(String(u || ''));
const pad = (n) => String(n).padStart(2, '0');

/** Today in Central time as YYYY-MM-DD (the shows are in Central time). */
export const centralToday = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(now));

/** "Sat, Oct 17, 2026 · 7–11 PM" -> "2026-10-17", or '' when the text has no clear date. Same reading as the page script's showDay. */
export function guideDay(text) {
  const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(String(text || ''));
  if (!m) return '';
  return `${m[3]}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad(m[2])}`;
}

/** "2027-01-24" + "7 PM" -> "Sun, Jan 24, 2027 · 7 PM" */
export function dayText(day, time) {
  const [y, mo, d] = String(day).split('-').map(Number);
  const s = new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return s + (time ? ` · ${time}` : '');
}

/** The show guide's show when it has not happened yet (Central time), else null. */
export function upcomingGuide(g, today) {
  if (!g || typeof g !== 'object') return null;
  const day = guideDay(g.date);
  return day && day >= today ? { ...g, day } : null;
}

/** The HTML that goes inside #ev-show: the next Certified Lounge card, or "Coming soon". Every value is escaped. */
export function guideCardHtml(g) {
  if (!g) {
    return '<section class="ev-card ev-feature ev-soon"><p class="ev-kicker">Next show</p><h3 class="ev-name">Coming soon</h3>'
      + '<p class="ev-where">The next Certified Lounge is being planned. Follow @nrnszn to hear first.</p>'
      + '<div class="ev-actions"><a class="ev-btn" href="https://www.instagram.com/nrnszn" target="_blank" rel="noopener">Follow @nrnszn ↗</a></div></section>';
  }
  let h = '<section class="ev-card ev-feature"><p class="ev-kicker">Next show</p><h3 class="ev-name">Certified Lounge</h3>';
  if (g.date) h += `<p class="ev-when">${esc(g.date)}</p>`;
  if (g.venue || g.address) {
    h += '<p class="ev-where">';
    if (g.venue) h += `<strong>${esc(g.venue)}</strong>`;
    if (g.address) {
      const map = https(g.maps_url) ? g.maps_url : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent((g.venue ? g.venue + ' ' : '') + g.address);
      h += `${g.venue ? ' · ' : ''}${esc(g.address)} <a href="${esc(map)}" target="_blank" rel="noopener">Directions ↗</a>`;
    }
    h += '</p>';
  }
  if (g.cover) h += `<p class="ev-cover">Tickets: ${esc(g.cover)}</p>`;
  const forText = 'Certified Lounge ticket' + (g.date ? ', ' + String(g.date).split('·')[0].trim() : '');
  h += `<div class="ev-actions"><a class="ev-btn" href="/support?for=${esc(encodeURIComponent(forText))}">Get tickets</a><a class="ev-btn ev-btn-alt" href="/play">Show guide &amp; play along</a></div>`;
  if (g.parking) h += `<div class="ev-know"><h3>Know before you go</h3><p>${esc(g.parking)}</p></div>`;
  h += '</section>';
  const people = (Array.isArray(g.people) ? g.people : []).filter((p) => p && p.name);
  const perf = people.filter((p) => p.role === 'Performer' || p.role === 'Magic');
  const crew = people.filter((p) => !(p.role === 'Performer' || p.role === 'Magic'));
  for (const [label, list] of [['Lineup', perf], ['Hosts & crew', crew]]) {
    if (!list.length) continue;
    h += `<section class="ev-card"><h3 class="ev-sub">${esc(label)}</h3><ul class="ev-people">`;
    for (const p of list) {
      const role = [p.headliner ? '⭐ Headliner' : p.role, p.time].filter(Boolean).join(' · ');
      h += `<li class="ev-person"><span class="ev-avatar">${esc((String(p.name).trim()[0] || '?').toUpperCase())}</span><span class="ev-pinfo"><span class="ev-pname">${esc(p.name)}</span><span class="ev-prole">${esc(role)}</span></span></li>`;
    }
    h += '</ul></section>';
  }
  return h;
}

/** One upcoming /admin event as a card for #ev-more (same classes the page script uses). */
export function eventCardHtml(e) {
  const page = '/events/' + encodeURIComponent(e.slug || '') + '/';
  let h = '<section class="ev-dyn-card">';
  if (/^[a-f0-9]{12}$/.test(String(e.flyer || ''))) h += `<img class="ev-dyn-flyer" src="/api/flyer?id=${e.flyer}&amp;size=900" alt="${esc(e.title)} flyer" width="900" loading="lazy">`;
  h += `<div class="ev-dyn-body"><p class="ev-dyn-kicker">Upcoming</p><h3 class="ev-dyn-name">${esc(e.title)}</h3><p class="ev-dyn-when">${esc(dayText(e.day, e.time))}</p>`;
  if (e.where) h += `<p class="ev-dyn-where">${esc(e.where)}</p>`;
  if (e.details) h += `<p class="ev-dyn-text">${esc(e.details)}</p>`;
  h += `<div class="ev-dyn-links"><a class="ev-btn ev-btn-alt" href="${esc(page)}">Details &amp; tickets →</a>`;
  if (https(e.tickets)) h += `<a class="ev-btn" href="${esc(e.tickets)}" target="_blank" rel="noopener">Get tickets</a>`;
  h += '</div></div></section>';
  return h;
}

/** The line for the description and link-preview tags: the soonest upcoming show, or null when nothing is coming up. */
export function nextLine(guide, events) {
  const all = [];
  if (guide) all.push({ day: guide.day, text: `Certified Lounge · ${guide.date}${guide.venue ? ` · ${guide.venue}` : ''}` });
  for (const e of events) all.push({ day: e.day, text: `${e.title} · ${dayText(e.day, e.time)}${e.where ? ` · ${e.where}` : ''}` });
  all.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return all.length ? `Next show: ${all[0].text}. Tickets, lineup and past Renaissance Certified showcases.` : null;
}

const between = (html, start, end, inner) => {
  const a = html.indexOf(start); if (a < 0) return null;
  const b = html.indexOf(end, a + start.length); if (b < 0) return null;
  return html.slice(0, a + start.length) + inner + html.slice(b);
};

/** The built Events page with the next show written in, or null when the page does not have the expected markers. */
export function injectEventsHtml(html, { guide, events = [] }) {
  if (typeof html !== 'string') return null;
  let out = between(html, '<!--ev-next-->', '<!--/ev-next-->', guideCardHtml(guide));
  if (!out) return null;
  out = out.replace('id="ev-show"', 'id="ev-show" data-served="1"');
  if (events.length) out = between(out, '<!--ev-more-->', '<!--/ev-more-->', events.map(eventCardHtml).join('')) || out;
  const line = nextLine(guide, events);
  if (line) {
    const v = esc(line);
    out = out.replace(/(<meta name="description" content=")[^"]*(")/, `$1${v}$2`)
      .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${v}$2`)
      .replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${v}$2`);
  }
  return out;
}

// One copy of the show guide per running server for a minute, so each visit does not wait on the Lounge app.
let guideCache = null, guideAt = 0;
const KEEP_MS = 60_000;
export function _resetEventsCache() { guideCache = null; guideAt = 0; }
async function readGuide(fetcher, now) {
  if (guideCache && now - guideAt < KEEP_MS) return guideCache.data;
  const res = await fetcher(SHOW_GUIDE_URL, { signal: AbortSignal.timeout(2500) });
  const r = await res.json();
  const data = r && r.ok ? r.data : null;
  guideCache = { data }; guideAt = now;
  return data;
}

/** Middleware step for /events: write the next show into the served page. Any trouble = the page as built. */
export async function eventsPage(context, res, { now = Date.now(), fetcher = fetch } = {}) {
  try {
    const { request, env } = context;
    if (request.method !== 'GET' || !res.ok) return res;
    const path = new URL(request.url).pathname.replace(/\/+$/, '').replace(/\/index\.html$/, '');
    if (path !== '/events' || !/text\/html/i.test(res.headers.get('content-type') || '')) return res;
    const today = centralToday(now);
    const [g, list] = await Promise.all([
      readGuide(fetcher, now).catch(() => undefined),
      hasDb(env) ? listPublic(env.DB).catch(() => []) : Promise.resolve([]),
    ]);
    if (g === undefined) return res;   // the show guide could not be read: keep the build-time copy rather than say "Coming soon"
    const events = list.filter((e) => e.day >= today).sort((a, b) => (a.day < b.day ? -1 : 1));
    const out = injectEventsHtml(await res.clone().text(), { guide: upcomingGuide(g, today), events });
    if (!out) return res;
    const headers = new Headers(res.headers);
    headers.delete('content-length'); headers.delete('etag'); headers.delete('content-encoding');
    return new Response(out, { status: res.status, statusText: res.statusText, headers });
  } catch {
    return res;
  }
}
