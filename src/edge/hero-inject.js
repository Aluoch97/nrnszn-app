// Page videos without the wait (Dec 1, 2026, Nick: "every page video has like 1 sec before it actually plays where it shows the
// old video or photos"). The pages are built with their original pictures (Home: the archway video), and the browser used to ask
// /api/hero which video to show only after the page had loaded, so the old header showed first. Now Cloudflare puts the chosen
// video into the page itself on the way out (functions/_middleware.js), so the very first paint already has it, plus a preload
// hint for its still picture. If anything here fails, the page goes out exactly as built and src/lib/heroVideo.ts still adds the
// video the old way.
import { heroOn, readManifest, cleanFrame, DEFAULT_FRAME } from './hero.js';

// Address (without the trailing slash) -> the /admin > Page videos slot that page uses.
export const HERO_PATHS = { '': 'home', '/services': 'services', '/events': 'events', '/media': 'media', '/apps': 'apps', '/about': 'about', '/support': 'support' };
const V_RE = /^[a-z0-9]{6,24}$/;

export const heroFile = (page, v, part) => `/api/hero?file=${encodeURIComponent(`${page}/${v}/${part}`)}`;
const attrEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The page's HTML with the chosen video already in its header, or null when it cannot be placed (the page is then left as built). */
export function injectHeroHtml(html, page, entry) {
  if (typeof html !== 'string' || !entry || !V_RE.test(String(entry.v || ''))) return null;
  const v = String(entry.v), f = cleanFrame(entry.frame) || DEFAULT_FRAME;
  const poster = heroFile(page, v, 'poster.jpg');
  const style = `object-position:${f.x}% ${f.y}%;transform-origin:${f.x}% ${f.y}%${f.z > 1 ? `;transform:scale(${f.z})` : ''}`;
  const video = (cls, cid) => `<video class="${cls} hv" data-hv="${v}"${cid} autoplay muted loop playsinline webkit-playsinline disablepictureinpicture disableremoteplayback aria-hidden="true" preload="auto" poster="${attrEsc(poster)}" style="${style}">`
    + `<source src="${attrEsc(heroFile(page, v, 'small.mp4'))}" type="video/mp4" media="(max-width: 760px)">`
    + `<source src="${attrEsc(heroFile(page, v, 'large.mp4'))}" type="video/mp4"></video>`;
  // Astro's scoped styles only reach elements carrying the component's marker, so the new video copies it.
  const cidOf = (tag) => { const m = tag.match(/\sdata-astro-cid-[a-z0-9]+(="[^"]*")?/i); return m ? m[0] : ''; };
  let out;
  if (page === 'home') {
    const m = html.match(/<video class="hero-bg"[^>]*>[\s\S]*?<\/video>/);
    if (!m) return null;
    const open = m[0].match(/^<video[^>]*>/)[0];
    // the archway video stays as the fallback underneath, but no longer starts or downloads by itself
    const quiet = m[0].replace(open, open.replace(/\sautoplay(?=[\s>])/, '').replace(/\spreload="[^"]*"/, ' preload="none"'));
    out = html.replace(m[0], quiet + video('hero-bg', cidOf(open)));
  } else {
    const at = html.indexOf(`data-hero-page="${page}"`);
    if (at < 0) return null;
    const rest = html.slice(at), m = rest.match(/<div class="ph-bg"[^>]*>/);
    if (!m) return null;
    const pos = at + m.index + m[0].length;
    out = html.slice(0, pos) + video('ph-video', cidOf(m[0])) + html.slice(pos);
  }
  // fetch the still picture straight away, alongside the page
  return out.replace('</head>', `<link rel="preload" as="image" href="${attrEsc(poster)}" fetchpriority="high"></head>`);
}

// One copy of the list per running server, kept briefly so pages do not read storage on every visit.
let cached = null, cachedAt = 0;
const KEEP_MS = 30_000;
async function manifest(env, now) {
  if (cached && now - cachedAt < KEEP_MS) return cached;
  cached = await readManifest(env); cachedAt = now;
  return cached;
}
export function _resetHeroCache() { cached = null; cachedAt = 0; }

/** Middleware body: pass everything through, except the header pages, which get their chosen video put in. */
export async function heroPages(context, now = Date.now()) {
  const res = await context.next();
  try {
    const { request, env } = context;
    if (request.method !== 'GET' || !res.ok || !heroOn(env)) return res;
    const path = new URL(request.url).pathname.replace(/\/+$/, '').replace(/\/index\.html$/, '');
    const page = HERO_PATHS[path];
    if (!page || !/text\/html/i.test(res.headers.get('content-type') || '')) return res;
    const entry = (await manifest(env, now))[page];
    if (!entry) return res;
    const html = await res.clone().text();
    const out = injectHeroHtml(html, page, entry);
    if (!out) return res;
    const headers = new Headers(res.headers);
    headers.delete('content-length'); headers.delete('etag'); headers.delete('content-encoding');
    return new Response(out, { status: res.status, statusText: res.statusText, headers });
  } catch {
    return res;   // never break a page over a header video
  }
}
