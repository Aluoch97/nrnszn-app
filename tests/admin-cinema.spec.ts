// /admin > Cinema (src/edge/cinema-db.js): copy the catalog from the sheet once, then add, edit, reorder and check YouTube. The API is faked here.
import { test, expect, type Page } from '@playwright/test';

const TOKEN = 'fake-session-token';
type Row = { id: string; pos: number; videoId: string; title: string; type: string; url: string; row: string; sub: string; synopsis: string; imdb: string; thumbnail: string; feature: boolean; status: string; badge: string; show: string };
const mk = (o: Partial<Row>): Row => ({ id: 'a1a1a1a1a1a1', pos: 1, videoId: '', title: '', type: 'video', url: '', row: 'Films', sub: '', synopsis: '', imdb: '', thumbnail: '', feature: false, status: 'Approved', badge: '', show: '', ...o });

async function fakeApi(page: Page) {
  const state = { on: false, rows: [] as Row[], posts: [] as any[] };
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/**', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname !== '/api/admin') return route.fulfill(json({}));
    if (req.method() === 'POST') {
      const b = JSON.parse(req.postData() || '{}'); state.posts.push(b);
      if (b.action === 'cinema-import') {
        state.on = true;
        state.rows = [mk({ id: 'a1a1a1a1a1a1', pos: 1, title: 'Carnelian Aura', sub: 'Documentaries' }), mk({ id: 'b2b2b2b2b2b2', pos: 2, title: 'Certified Tour', type: 'playlist', row: 'Shows', sub: 'Vlogumentaries' }),
          mk({ id: 'c3c3c3c3c3c3', pos: 3, title: 'Kansas City Blues', type: 'episode', row: 'Shows', show: 'Certified Tour', feature: true }), mk({ id: 'd4d4d4d4d4d4', pos: 4, title: 'Fresh upload', status: 'New', row: '' })];
        return route.fulfill(json({ ok: true, copied: 4 }));
      }
      if (b.action === 'cinema-save') {
        if (!b.row.title) return route.fulfill(json({ ok: false, error: 'Give it a title.' }, 400));
        const at = state.rows.findIndex((r) => r.id === b.row.id);
        const r = mk({ ...b.row, id: b.row.id || 'e5e5e5e5e5e5', pos: at >= 0 ? state.rows[at].pos : 99 });
        if (at >= 0) state.rows[at] = r; else state.rows.push(r);
        return route.fulfill(json({ ok: true, id: r.id }));
      }
      if (b.action === 'cinema-check') return route.fulfill(json({ ok: true, added: 0 }));
      if (b.action === 'cinema-move') return route.fulfill(json({ ok: true }));
      return route.fulfill(json({ ok: false, message: 'Unknown request.' }, 400));
    }
    if (!req.headers()['authorization']) return route.fulfill(json({ status: 'ok', mode: 'ready' }));
    if (url.searchParams.get('section') === 'cinema') return route.fulfill(json({ ok: true, on: state.on, rows: state.rows, count: state.rows.length, youtube: true, sheetKey: true, lastCheck: state.on ? { at: Date.now(), added: 1, error: '' } : null }));
    if (url.searchParams.get('section')) return route.fulfill(json({ ok: true, events: [] }));
    return route.fulfill(json({ status: 'ok', mode: 'ready', signedIn: true, setup: [] }));
  });
  return state;
}
const only = (info: { project: { name: string } }) => test.skip(info.project.name !== 'phone-390' && info.project.name !== 'desktop-1280', 'one phone and one desktop size');

test('Cinema: copy from the sheet, see what needs sorting, edit an entry, and check YouTube', async ({ page }, info) => {
  only(info);
  const state = await fakeApi(page);
  await page.addInitScript((t) => { localStorage.setItem('nrn_admin', t); sessionStorage.setItem('nrn_admin_open', JSON.stringify(['cinema'])); }, TOKEN);
  await page.goto('/admin/#cinema');
  await expect(page.locator('#ci-off')).toBeVisible(); await expect(page.locator('#b-cinema')).toHaveText('Off');
  await page.click('#ci-import');
  await expect(page.locator('#ci-msg')).toContainText('Copied 4 entries');
  await expect(page.locator('#ci-on')).toBeVisible(); await expect(page.locator('#ci-off')).toBeHidden();
  await expect(page.locator('#ci-list > li')).toHaveCount(4);
  await expect(page.locator('#b-cinema')).toHaveText('1');                                     // one upload needs sorting
  await expect(page.locator('#ci-list')).toContainText('★ Kansas City Blues');
  await expect(page.locator('#ci-check-line')).toContainText('1 new upload added');
  // filter: only what needs sorting
  await page.selectOption('#ci-filter', 'new');
  await expect(page.locator('#ci-list > li')).toHaveCount(1); await expect(page.locator('#ci-list')).toContainText('Fresh upload');
  await expect(page.locator('#ci-list button[aria-label^="Move"]')).toHaveCount(0);              // moving only when everything is listed
  // sort it: give it a row and show it
  await page.click('#ci-list button[aria-label="Edit Fresh upload"]');
  await expect(page.locator('#ci-form')).toBeVisible(); await expect(page.locator('#ci-show')).toBeHidden();
  await page.fill('#ci-sub', 'Music Videos'); await page.selectOption('#ci-status', 'Approved');
  await page.click('#ci-save');
  await expect(page.locator('#ci-msg')).toContainText('Saved'); await expect(page.locator('#ci-form')).toBeHidden();
  const saved = state.posts.find((p) => p.action === 'cinema-save').row;
  expect([saved.id, saved.sub, saved.status, saved.row, saved.type]).toEqual(['d4d4d4d4d4d4', 'Music Videos', 'Approved', 'Films', 'video']);
  await expect(page.locator('#b-cinema')).toHaveText('✓');
  // an episode picks its show from the list
  await page.selectOption('#ci-filter', 'all');
  await page.click('#ci-add'); await page.selectOption('#ci-type', 'episode');
  await expect(page.locator('#ci-show')).toBeVisible(); await expect(page.locator('#ci-sub')).toBeHidden();
  await page.fill('#ci-title', 'SXSW'); await page.fill('#ci-url', 'https://youtu.be/k2k2k2k2k2k'); await page.click('#ci-save');
  await expect(page.locator('#ci-msg')).toContainText('Saved');
  const ep = state.posts.filter((p) => p.action === 'cinema-save').at(-1).row;
  expect([ep.type, ep.show, ep.videoId, ep.row]).toEqual(['episode', 'Certified Tour', 'k2k2k2k2k2k', 'Shows']);
  // YouTube check
  await page.click('#ci-check'); await expect(page.locator('#ci-msg')).toContainText('No new uploads');
});
