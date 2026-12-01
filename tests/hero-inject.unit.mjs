// Page videos placed in the page as it is served (src/edge/hero-inject.js), so the chosen video shows from the first moment
// instead of after the page's own pictures. Runs against the real built pages in dist/ (npm run check builds first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injectHeroHtml, heroPages, HERO_PATHS, _resetHeroCache } from '../src/edge/hero-inject.js';

const built = (p) => readFileSync(new URL(`../dist${p}index.html`, import.meta.url), 'utf8');
const entry = { v: 'abc123xyz', at: 1, frame: { x: 30, y: 20, z: 1.5 } };

test('every header page gets the chosen video inside its header, with its still preloaded', () => {
  for (const [path, page] of Object.entries(HERO_PATHS)) {
    const html = built(path + '/');
    const out = injectHeroHtml(html, page, entry);
    assert.ok(out, `${page}: placed`);
    const file = encodeURIComponent(`${page}/abc123xyz/`);
    assert.ok(out.includes(`<link rel="preload" as="image" href="/api/hero?file=${file}poster.jpg" fetchpriority="high"></head>`), `${page}: preload`);
    const vid = out.match(/<video class="(?:ph-video|hero-bg) hv" data-hv="abc123xyz"[^>]*>/);
    assert.ok(vid, `${page}: video`);
    for (const a of [' autoplay', ' muted', ' loop', ' playsinline', 'object-position:30% 20%', 'transform:scale(1.5)', 'data-astro-cid-']) assert.ok(vid[0].includes(a), `${page}: ${a}`);
    assert.ok(out.includes(`/api/hero?file=${file}small.mp4" type="video/mp4" media="(max-width: 760px)"`), `${page}: phone size`);
    // it sits INSIDE that page's header background
    const bgAt = page === 'home' ? out.indexOf('<section class="hero"') : out.indexOf('<div class="ph-bg"', out.indexOf(`data-hero-page="${page}"`));
    assert.ok(bgAt >= 0 && out.indexOf(vid[0]) > bgAt, `${page}: inside the header`);
    assert.equal(out.length > html.length, true);
  }
});

test('Home: the old archway video stays underneath but no longer starts or downloads by itself', () => {
  const out = injectHeroHtml(built('/'), 'home', entry);
  const old = out.match(/<video class="hero-bg"[^>]*>/)[0];
  assert.ok(!/\sautoplay[\s>]/.test(old) && old.includes('preload="none"'), old);
  assert.ok(out.indexOf(old) < out.indexOf('data-hv="abc123xyz"'), 'the new one comes after, so it is on top');
});

test('nothing is changed for a bad upload name or a page without that header', () => {
  const html = built('/services/');
  assert.equal(injectHeroHtml(html, 'services', { v: '../../x' }), null);
  assert.equal(injectHeroHtml(html, 'services', { v: 'abc"onerror' }), null);
  assert.equal(injectHeroHtml(html, 'apps', entry), null, 'the Services page has no Apps header');
  assert.equal(injectHeroHtml('<html></html>', 'home', entry), null);
  // an odd frame falls back to the middle
  assert.ok(injectHeroHtml(html, 'services', { v: 'abc123xyz', frame: { x: 'x' } }).includes('object-position:50% 50%'));
});

function ctx(url, { html = built('/services/'), type = 'text/html; charset=utf-8', manifest = { services: entry }, method = 'GET', media = true } = {}) {
  const env = media ? { MEDIA: { put() {}, async get(k) { assert.equal(k, 'hero/manifest.json'); return { text: async () => JSON.stringify(manifest) }; } } } : {};
  return { request: new Request(url, { method }), env, next: async () => new Response(html, { headers: { 'content-type': type, etag: '"abc"', 'content-length': String(html.length) } }) };
}

test('the middleware puts the video in on header pages and passes everything else through untouched', async () => {
  _resetHeroCache();
  for (const u of ['https://www.nrnszn.com/services/', 'https://www.nrnszn.com/services']) {
    const r = await heroPages(ctx(u), 1000);
    const t = await r.text();
    assert.ok(t.includes('data-hv="abc123xyz"'), u);
    assert.equal(r.headers.get('etag'), null); assert.equal(r.headers.get('content-length'), null);
    assert.match(r.headers.get('content-type'), /text\/html/);
  }
  _resetHeroCache();
  const same = async (c) => { const r = await heroPages(c, 1000); return (await r.text()).includes('data-hv='); };
  assert.equal(await same(ctx('https://www.nrnszn.com/services/', { manifest: {} })), false, 'no video chosen');
  _resetHeroCache();
  assert.equal(await same(ctx('https://www.nrnszn.com/api/feed/cinema', { type: 'application/json' })), false, 'API');
  assert.equal(await same(ctx('https://www.nrnszn.com/gallery/')), false, 'not a header page');
  assert.equal(await same(ctx('https://www.nrnszn.com/services/', { media: false })), false, 'no bucket');
  assert.equal(await same(ctx('https://www.nrnszn.com/services/', { method: 'HEAD' })), false, 'HEAD');
});

test('a storage failure never breaks the page', async () => {
  _resetHeroCache();
  const c = ctx('https://www.nrnszn.com/services/');
  c.env.MEDIA.get = async () => { throw new Error('R2 down'); };
  const r = await heroPages(c, 5000);
  const t = await r.text();
  assert.ok(t.includes('data-hero-page="services"') && !t.includes('data-hv='));
});

test('the list of videos is read at most every 30 seconds per server', async () => {
  _resetHeroCache();
  let reads = 0;
  const mk = () => { const c = ctx('https://www.nrnszn.com/services/'); const g = c.env.MEDIA.get; c.env.MEDIA.get = async (k) => { reads++; return g(k); }; return c; };
  await heroPages(mk(), 10_000); await heroPages(mk(), 20_000); await heroPages(mk(), 39_999);
  assert.equal(reads, 1);
  await heroPages(mk(), 40_001);
  assert.equal(reads, 2);
});

test('_routes.json sends only the API, event pages and the header pages through the middleware', () => {
  const r = JSON.parse(readFileSync(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert.equal(r.version, 1);
  for (const p of ['/api/*', '/events/*']) assert.ok(r.include.includes(p), p);
  for (const path of Object.keys(HERO_PATHS)) assert.ok(r.include.includes(path || '/'), path || '/');
  assert.ok(r.include.length <= 100);
});
