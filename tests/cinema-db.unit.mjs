// The NuCinema catalog kept in the site's own database and edited in /admin (src/edge/cinema-db.js), against a real SQLite database.
// The main proof: after copying a sheet in, the database gives EXACTLY what the old Apps Script doGet gave for that sheet (the real
// apps-script/cinema/Code.gs runs in a sandbox as the oracle). Then: editing, order, the YouTube upload check, show imports, the
// once-a-day check, and the feed preferring the database. No network.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fakeD1 } from './_d1.mjs';
import { HEADERS } from '../src/edge/cinema.js';
import { dbCatalog, replaceWithSheetRows, importFromSheet, saveRow, deleteRow, moveRow, cleanRow, cinemaStatus, checkNewUploads, importShowEpisodes, maybeDailyCheck, rowCount, UPLOADS_PLAYLIST, MAX_ROWS } from '../src/edge/cinema-db.js';
import { serveFeed } from '../src/edge/feeds.js';

const GS = readFileSync(new URL('../apps-script/cinema/Code.gs', import.meta.url), 'utf8');
function oldAnswer(dataRows) {
  const values = [HEADERS.slice(0, 12), ...dataRows.map((r) => Array.from({ length: HEADERS.length }, (_, i) => (r[i] === undefined || r[i] === null ? '' : r[i])))];
  const ctx = vm.createContext({
    CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
    ContentService: { MimeType: { JSON: 'JSON' }, createTextOutput: (text) => ({ setMimeType: () => ({ text }) }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({ getDataRange: () => ({ getValues: () => values }) }) }) },
  });
  vm.runInContext(GS, ctx);
  return vm.runInContext('doGet({})', ctx).text;
}
const row = (o) => HEADERS.map((h) => (o[h] === undefined ? '' : o[h]));
const SHEET = [
  row({ Title: 'Certified Tour', Type: 'playlist', SourceURL: 'https://www.youtube.com/playlist?list=PLx', Row: 'Shows', SubCategory: 'Vlogumentaries', Synopsis: 'On the road', Thumbnail: 'https://img/tour.png', IsFeature: 'FALSE', Status: 'Approved' }),
  row({ VideoID: 'aaaaaaaaaaa', Title: 'Carnelian Aura', Type: 'video', SourceURL: 'https://youtu.be/aaaaaaaaaaa', Row: 'Films', SubCategory: 'Documentaries', Synopsis: 'A live show', IMDb: 'https://imdb/tt1', Thumbnail: 'https://img/a.png', IsFeature: false, Status: 'Approved' }),
  row({ VideoID: 'bbbbbbbbbbb', Title: 'BLUU', Type: 'video', SourceURL: 'https://youtu.be/bbbbbbbbbbb', Row: 'Films', SubCategory: 'Originals', Status: 'Approved', Badge: 'NEW' }),
  row({ VideoID: 'ccccccccccc', Title: 'No Group', Type: 'video', SourceURL: 'https://youtu.be/ccccccccccc', Status: 'Approved' }),
  row({ Title: 'Da Healerz Circle', Type: 'playlist', SourceURL: 'https://www.youtube.com/playlist?list=PLh', Row: 'Shows', SubCategory: 'Podcasts', Status: 'Approved' }),
  row({ Title: 'Lonely Show', Type: 'playlist', SourceURL: 'https://www.youtube.com/playlist?list=PLl', Row: 'Shows', Synopsis: 'No episodes yet', Status: 'Approved' }),
  row({ VideoID: 'e1e1e1e1e1e', Title: 'Episode 1', Type: 'episode', SourceURL: 'https://youtu.be/e1e1e1e1e1e', Row: 'Shows', Status: 'Approved', ShowTitle: 'Da Healerz Circle' }),
  row({ VideoID: 'e2e2e2e2e2e', Title: 'Episode 2', Type: 'episode', SourceURL: 'https://youtu.be/e2e2e2e2e2e', Row: 'Shows', Status: 'Approved', ShowTitle: 'Da Healerz Circle' }),
  row({ VideoID: 'k1k1k1k1k1k', Title: 'Kansas City Blues', Type: 'episode', SourceURL: 'https://youtu.be/k1k1k1k1k1k', Row: 'Shows', IsFeature: true, Status: 'Approved', ShowTitle: 'Certified Tour' }),
  row({ VideoID: 'k2k2k2k2k2k', Title: 'SXSW', Type: 'episode', SourceURL: 'https://youtu.be/k2k2k2k2k2k', Row: 'Shows', Status: 'Approved', ShowTitle: 'Certified Tour' }),
  row({ VideoID: 'n1n1n1n1n1n', Title: 'Not yet', Type: 'video', SourceURL: 'https://youtu.be/n1n1n1n1n1n', Status: 'New' }),
  [],
];
const trim = (r) => { const o = [...r]; while (o.length && (o[o.length - 1] === '' || o[o.length - 1] === undefined)) o.pop(); return o; };

let db;
beforeEach(() => { db = fakeD1(); });
const env = (o = {}) => ({ DB: db, YOUTUBE_API_KEY: 'yt-key', ...o });

test('after copying a sheet in, the database answers exactly what the old Apps Script answered for that sheet', async () => {
  assert.equal(await dbCatalog(db), null, 'nothing copied yet: the feed keeps reading the sheet');
  assert.equal(await replaceWithSheetRows(db, SHEET.map(trim)), 11, 'the empty row is left out');
  assert.equal(JSON.stringify(await dbCatalog(db)), oldAnswer(SHEET));
});

test('200 random text sheets: copy in, read back, same answer as the old code (more than one 200-row batch too)', async () => {
  let seed = 20261220;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  // Sheet cells as text and true/false. (A number typed as a title would come back as text from the database: not used on the live sheet.)
  const pools = {
    VideoID: ['', 'v1v1v1v1v1v', 'v2v2v2v2v2v'], Title: ['Alpha', 'Beta', 'Show A', 'Show B', '', 'Same'], Type: ['video', 'VIDEO', 'Episode', 'episode', 'playlist', '', 'other'],
    SourceURL: ['', 'https://youtu.be/x'], Row: ['Films', 'Shows', '', 'films', 'Extras'], SubCategory: ['', 'Docs', 'Originals', 'Podcasts'],
    Synopsis: ['', 'text'], IMDb: ['', 'https://imdb/tt1'], Thumbnail: ['', 'https://img/1.png'], IsFeature: ['', 'TRUE', 'true', 'FALSE', true, false, 'yes'],
    Status: ['Approved', 'Approved', 'approved', 'New', ' Approved', '', 'Rejected'], Badge: ['', 'NEW'], ShowTitle: ['', 'Show A', 'Show B', 'Nope'],
  };
  for (let n = 0; n < 200; n++) {
    const rows = Array.from({ length: n === 7 ? 450 : Math.floor(rnd() * 25) }, () => HEADERS.map((h) => pick(pools[h])));
    await replaceWithSheetRows(db, rows.map(trim));
    const got = await dbCatalog(db);
    const kept = rows.filter((r) => r.some((v) => String(v).trim() !== ''));
    if (!kept.length) { assert.equal(got, null); continue; }
    assert.equal(JSON.stringify(got), oldAnswer(rows), 'sheet #' + n);
  }
});

test('the one-time copy is refused when the catalog already has entries, unless "replace" is asked for; an empty sheet copies nothing', async () => {
  const rows = SHEET.map(trim);
  assert.equal((await importFromSheet(db, {}, {})).result, 'no-key', 'no Google read key: nothing to copy from');
  assert.equal((await importFromSheet(db, {}, { fetchRows: async () => [] })).result, 'empty');
  assert.equal(await rowCount(db), 0);
  assert.deepEqual(await importFromSheet(db, {}, { fetchRows: async () => rows }), { ok: true, copied: 11 });
  await saveRow(db, { title: 'Made in admin', type: 'video', status: 'Approved', row: 'Films', sub: 'Docs' });
  const again = await importFromSheet(db, {}, { fetchRows: async () => rows });
  assert.equal(again.ok, false); assert.equal(again.result, 'has-rows'); assert.equal(await rowCount(db), 12, 'a second tap does not wipe the edit');
  assert.deepEqual(await importFromSheet(db, {}, { replace: true, fetchRows: async () => rows }), { ok: true, copied: 11 });
  assert.equal(await rowCount(db), 11);
  const st = await cinemaStatus(db, { YOUTUBE_API_KEY: 'k' });
  assert.equal(st.on, true); assert.equal(st.youtube, true); assert.equal(st.sheetKey, false); assert.ok(st.importedAt > 0);
});

test('what /admin sends is checked: title, kind, status, https links, an episode needs its show', () => {
  const ok = { title: 'BLUU', type: 'video', status: 'Approved', url: 'https://youtu.be/bbbbbbbbbbb', row: 'Films', sub: 'Originals' };
  assert.equal(cleanRow(ok).ok, true);
  for (const bad of [{ title: '' }, { title: '   ' }, { type: 'movie' }, { status: 'Maybe' }, { url: 'http://youtu.be/x' }, { url: 'javascript:alert(1)' }, { imdb: 'ftp://x' }, { thumbnail: 'https://u:p@x.com/a.png' },
    { videoId: "x'; DROP TABLE cinema_rows;--" }, { type: 'episode', show: '' }, { type: 'video', row: 'Shows' }]) assert.equal(cleanRow({ ...ok, ...bad }).ok, false, JSON.stringify(bad));
  assert.equal(cleanRow(null).ok, false);
  const ep = cleanRow({ ...ok, type: 'episode', show: 'Certified Tour', row: '' }); assert.equal(ep.row.row_name, 'Shows'); assert.equal(ep.row.show_title, 'Certified Tour');
  assert.equal(cleanRow({ ...ok, type: 'playlist', row: 'Films' }).row.row_name, 'Shows', 'a show always goes in Shows');
  assert.equal(cleanRow({ ...ok, show: 'leftover' }).row.show_title, '', 'only episodes keep a show name');
  assert.equal(cleanRow({ ...ok, status: 'approved' }).row.status, 'Approved');
  assert.equal(cleanRow({ ...ok, title: 'x'.repeat(500) }).row.title.length, 200);
  assert.equal(cleanRow({ ...ok, feature: 'true' }).row.is_feature, 0, 'only a real true makes a feature');
});

test('add, edit, hide and delete in /admin change what the Cinema page shows', async () => {
  await replaceWithSheetRows(db, SHEET.map(trim));
  const add = await saveRow(db, { title: 'New Doc', type: 'video', status: 'Approved', row: 'Films', sub: 'Documentaries', url: 'https://youtu.be/ddddddddddd', videoId: 'ddddddddddd' });
  assert.ok(add.ok && /^[a-f0-9]{12}$/.test(add.id));
  let c = await dbCatalog(db);
  assert.deepEqual(c.films[0].items.map((i) => i.title), ['Carnelian Aura', 'New Doc'], 'a new entry goes to the end of its row');
  const edit = await saveRow(db, { id: add.id, title: 'New Doc (cut)', type: 'video', status: 'Hidden', row: 'Films', sub: 'Documentaries' });
  assert.deepEqual(edit, { ok: true, id: add.id });
  c = await dbCatalog(db); assert.deepEqual(c.films[0].items.map((i) => i.title), ['Carnelian Aura'], 'hidden entries are not shown');
  assert.equal((await saveRow(db, { id: 'deadbeefdead', title: 'x', type: 'video', status: 'Approved' })).ok, false);
  assert.equal((await saveRow(db, { id: '../etc', title: 'x', type: 'video', status: 'Approved' })).ok, false);
  assert.deepEqual(await deleteRow(db, add.id), { ok: true });
  assert.equal((await deleteRow(db, add.id)).ok, false); assert.equal((await deleteRow(db, "1 OR 1=1")).ok, false);
  assert.equal(await rowCount(db), 11);
});

test('moving an entry up or down changes the order on the page (episodes too); the ends do nothing', async () => {
  await replaceWithSheetRows(db, SHEET.map(trim));
  const rows = (await cinemaStatus(db)).rows, ep2 = rows.find((r) => r.title === 'Episode 2');
  assert.deepEqual(await moveRow(db, ep2.id, -1), { ok: true });
  const c = await dbCatalog(db);
  assert.deepEqual(c.shows.find((s) => s.title === 'Da Healerz Circle').episodes.map((e) => e.title), ['Episode 2', 'Episode 1']);
  assert.deepEqual(await moveRow(db, rows[0].id, -1), { ok: true }); assert.deepEqual(await moveRow(db, rows.at(-1).id, 1), { ok: true });
  assert.equal((await moveRow(db, rows[0].id, 5)).ok, false); assert.equal((await moveRow(db, 'nope', 1)).ok, false);
  assert.equal(new Set((await cinemaStatus(db)).rows.map((r) => r.pos)).size, 11, 'no two entries share a place');
});

// ---------------------------------------------------------------- YouTube
const item = (id, title, privacy = 'public') => ({ snippet: { title, resourceId: { videoId: id } }, status: { privacyStatus: privacy } });
function youtube(pages) {
  const asked = [];
  const f = async (url) => {
    const u = new URL(url); asked.push(Object.fromEntries(u.searchParams));
    assert.equal(u.origin + u.pathname, 'https://www.googleapis.com/youtube/v3/playlistItems');
    const list = pages[u.searchParams.get('playlistId')];
    if (!list) return new Response(JSON.stringify({ error: { message: 'playlistNotFound' } }), { status: 404 });
    const at = Number(u.searchParams.get('pageToken') || 0);
    return new Response(JSON.stringify({ items: list[at], ...(at + 1 < list.length ? { nextPageToken: String(at + 1) } : {}) }), { status: 200 });
  };
  f.asked = asked; return f;
}

test('the upload check adds the newest channel uploads that are not in the catalog yet, as "New" (hidden until sorted), once', async () => {
  await replaceWithSheetRows(db, SHEET.map(trim));
  const yt = youtube({ [UPLOADS_PLAYLIST]: [[item('fffffffffff', 'Fresh one'), item('aaaaaaaaaaa', 'Carnelian Aura'), item('ppppppppppp', 'Private video', 'private'), item('ggggggggggg', 'Deleted video')], [item('zzzzzzzzzzz', 'Older page')]] });
  const r = await checkNewUploads(db, env(), 1000, yt);
  assert.deepEqual(r, { ok: true, added: 1 });
  assert.equal(yt.asked.length, 1, 'one page (newest 50), like the old check'); assert.equal(yt.asked[0].key, 'yt-key'); assert.equal(yt.asked[0].playlistId, 'UUy-wvitXVh2is_RHwQBBRjQ');
  const fresh = (await cinemaStatus(db)).rows.at(-1);
  assert.deepEqual([fresh.title, fresh.type, fresh.status, fresh.url, fresh.thumbnail, fresh.videoId], ['Fresh one', 'video', 'New', 'https://youtu.be/fffffffffff', 'https://img.youtube.com/vi/fffffffffff/hqdefault.jpg', 'fffffffffff']);
  assert.ok(!JSON.stringify(await dbCatalog(db)).includes('Fresh one'), 'not on the page until it is sorted');
  assert.deepEqual(await checkNewUploads(db, env(), 2000, yt), { ok: true, added: 0 });
  assert.deepEqual((await cinemaStatus(db)).lastCheck, { at: 2000, added: 0, error: '' });
});

test('the upload check needs the YouTube key and a copied catalog, and a YouTube error is reported and remembered', async () => {
  assert.equal((await checkNewUploads(db, env({ YOUTUBE_API_KEY: '' }))).result, 'no-key');
  assert.equal((await checkNewUploads(db, env(), 1, youtube({}))).result, 'not-on');
  await replaceWithSheetRows(db, SHEET.map(trim));
  const r = await checkNewUploads(db, env(), 5, youtube({}));
  assert.equal(r.ok, false); assert.match(r.error, /YouTube answered 404: playlistNotFound/);
  assert.match((await cinemaStatus(db)).lastCheck.error, /404/);
});

test('importing a show\'s episodes reads the whole playlist, skips what is already there, and files them under that show', async () => {
  await replaceWithSheetRows(db, SHEET.map(trim));
  const yt = youtube({ PLhealerz12345: [[item('e1e1e1e1e1e', 'Episode 1'), item('e3e3e3e3e3e', 'Episode 3')], [item('e4e4e4e4e4e', 'Episode 4')]] });
  assert.equal((await importShowEpisodes(db, env(), 'Nope', 'PLhealerz12345', 1, yt)).ok, false, 'the show has to exist first');
  const r = await importShowEpisodes(db, env(), 'Da Healerz Circle', 'https://www.youtube.com/playlist?list=PLhealerz12345', 1, yt);
  assert.deepEqual(r, { ok: true, added: 2, found: 3 });
  const show = (await dbCatalog(db)).shows.find((s) => s.title === 'Da Healerz Circle');
  assert.deepEqual(show.episodes.map((e) => e.title), ['Episode 1', 'Episode 2', 'Episode 3', 'Episode 4']);
  assert.equal((await importShowEpisodes(db, env(), 'Da Healerz Circle', 'bad id!', 1, yt)).ok, false);
});

test('the daily check runs once per Central day, from the first page view after 6 AM, and never throws', async () => {
  const yt = youtube({ [UPLOADS_PLAYLIST]: [[item('fffffffffff', 'Fresh one')]] });
  const at = (iso) => Date.parse(iso);
  assert.deepEqual(await maybeDailyCheck(env(), at('2026-12-20T13:00:00Z'), yt), { ran: false }, 'nothing copied yet');
  await replaceWithSheetRows(db, SHEET.map(trim));
  assert.deepEqual(await maybeDailyCheck(env(), at('2026-12-20T11:30:00Z'), yt), { ran: false }, '5:30 AM Central: too early');
  assert.deepEqual(await maybeDailyCheck(env(), at('2026-12-20T12:05:00Z'), yt), { ran: true, ok: true, added: 1 }, '6:05 AM Central');
  assert.deepEqual(await maybeDailyCheck(env(), at('2026-12-20T20:00:00Z'), yt), { ran: false }, 'already ran today');
  assert.deepEqual(await maybeDailyCheck(env(), at('2026-12-21T05:00:00Z'), yt), { ran: false }, '11 PM Central is still the same day');
  assert.equal((await maybeDailyCheck(env(), at('2026-12-21T12:30:00Z'), yt)).ran, true, 'next morning');
  assert.deepEqual(await maybeDailyCheck(env({ YOUTUBE_API_KEY: '' }), at('2026-12-22T13:00:00Z'), yt), { ran: false });
  assert.deepEqual(await maybeDailyCheck({}, Date.now(), yt), { ran: false });
  assert.deepEqual(await maybeDailyCheck({ DB: { prepare() { throw new Error('down'); } }, YOUTUBE_API_KEY: 'k' }, at('2026-12-22T13:00:00Z'), yt), { ran: false });
});

test('feed: once the catalog is copied, the Cinema page reads the database (source "database") and Google is not asked', async () => {
  const store = new Map(); const calls = [];
  globalThis.caches = { default: { match: async (r) => { const x = store.get(r.url); return x ? x.clone() : undefined; }, put: async (r, res) => { store.set(r.url, res.clone()); }, delete: async (r) => store.delete(r.url) } };
  globalThis.fetch = async (url) => { calls.push(String(url)); return new Response(JSON.stringify({ feature: null, films: [{ row: 'Films', sub: 'Old', items: [{ title: 'From Apps Script' }] }], shows: [] }), { status: 200 }); };
  const ctx = () => ({ request: new Request('https://www.nrnszn.com/api/feed/cinema'), env: { DB: db }, waitUntil: () => {} });
  let d = await (await serveFeed('cinema', ctx())).json();
  assert.equal(d.films[0].sub, 'Old', 'nothing copied yet: the old path still answers'); assert.equal(calls.length, 1);
  store.clear(); calls.length = 0;
  await replaceWithSheetRows(db, SHEET.map(trim));
  d = await (await serveFeed('cinema', ctx())).json();
  assert.equal(d.source, 'database'); assert.equal(calls.length, 0);
  const { source, ...rest } = d; assert.equal(JSON.stringify(rest), oldAnswer(SHEET));
  store.clear();
  await saveRow(db, { id: (await cinemaStatus(db)).rows[1].id, title: 'Carnelian Aura', type: 'video', status: 'Hidden', row: 'Films', sub: 'Documentaries' });
  for (const r of (await cinemaStatus(db)).rows.filter((x) => x.type === 'video')) await saveRow(db, { ...r, row: r.row || 'Films', status: 'Hidden' });
  d = await (await serveFeed('cinema', ctx())).json();
  assert.equal(d.films[0].sub, 'Old', 'a database with no films to show falls back instead of emptying the page');
});

test('the catalog has a size limit', async () => {
  assert.ok(MAX_ROWS >= 1000);
});
