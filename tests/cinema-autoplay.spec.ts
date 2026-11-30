// NuCinema autoplay (Nov 30, 2026, Nick: "automatically go to the next video, like Netflix, with an 'are you still watching'").
// A stand-in YouTube player answers the page's "listening" message and can be told to finish its video, so the test can
// check the Up next countdown, Play now (same player, loadVideoById), the still-watching question, the switch and the end.
import { test, expect, type Page, type Frame } from '@playwright/test';

const only = (info: { project: { name: string } }) => test.skip(info.project.name !== 'phone-390' && info.project.name !== 'desktop-1280', 'one phone and one desktop size');

// Five episodes, stored last-to-first like the sheet; the list shows them first-to-last, so Episode 1 is on top.
const eps = [5, 4, 3, 2, 1].map((n) => ({ title: `Episode ${n}`, synopsis: '', image: '', youtube: `https://youtu.be/vid${n}xxxxxxx`, imdb: '' }));
const feed = {
  source: 'sheet',
  feature: { ...eps[4], episodes: eps },
  films: [{ row: 'Films', sub: 'Originals', items: [{ title: 'A film', synopsis: '', image: '', youtube: 'https://youtu.be/filmxxxxxxxx', imdb: '', badge: '' }] }],
  shows: [{ title: 'Test show', synopsis: '', image: '', imdb: '', sub: 'Originals', episodes: eps }],
};

const FAKE_PLAYER = `<!doctype html><title>player</title><script>
  window.cmds = [];
  addEventListener('message', (e) => {
    let d; try { d = JSON.parse(e.data); } catch (err) { return; }
    cmds.push(d);
    if (d.event === 'listening') parent.postMessage(JSON.stringify({ event: 'onReady', id: d.id }), '*');
  });
  window.finish = () => parent.postMessage(JSON.stringify({ event: 'onStateChange', info: 0 }), '*');
</script>`;

async function open(page: Page) {
  await page.clock.install();
  await page.route('**/api/feed/cinema**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(feed) }));
  await page.route('https://www.youtube.com/embed/**', (r) => r.fulfill({ contentType: 'text/html', body: FAKE_PLAYER }));
  await page.route('https://img.youtube.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('/widgets/cinema.html');
  await page.locator('#heroCta').click();
  await expect(page.locator('#lbTitle')).toHaveText('Episode 1');
  const player = await playerFrame(page);
  await expect.poll(() => player.evaluate(() => (window as any).cmds.some((c: any) => c.event === 'listening'))).toBe(true);
  await page.clock.runFor(1500);   // the page hears onReady
  return player;
}
async function playerFrame(page: Page): Promise<Frame> {
  await expect.poll(() => page.frames().some((f) => f.url().includes('youtube.com/embed/'))).toBe(true);
  const f = page.frames().find((f) => f.url().includes('youtube.com/embed/'))!;
  // the frame can exist a moment before the stand-in player's script has run in it
  await expect.poll(() => f.evaluate(() => typeof (window as any).finish).catch(() => 'not yet')).toBe('function');
  return f;
}
const finish = (f: Frame) => f.evaluate(() => (window as any).finish());

test('when an episode ends, Up next counts down and plays the next one in the same player', async ({ page }, info) => {
  only(info);
  const player = await open(page);
  expect(player.url()).toContain('enablejsapi=1');
  // the close button sits above the video, never on it (it used to cover YouTube's settings gear on phones)
  const close = (await page.locator('#lbClose').boundingBox())!, video = (await page.locator('.lightbox-player iframe').boundingBox())!;
  expect(close.y + close.height).toBeLessThanOrEqual(video.y + 0.5);
  await finish(player);
  const card = page.locator('#lbNext');
  await expect(card).toBeVisible();
  await expect(page.locator('#lbNextKicker')).toHaveText('Up next in 10');
  await expect(page.locator('#lbNextTitle')).toHaveText('Episode 2');
  await page.clock.runFor(10_500);
  await expect(card).toBeHidden();
  await expect(page.locator('#lbTitle')).toHaveText('Episode 2');
  await expect(page.locator('.episode-row.active .episode-title')).toHaveText('Episode 2');
  // the same player was asked to load the next video (no new player, so phones keep playing)
  expect(await player.evaluate(() => (window as any).cmds.filter((c: any) => c.func === 'loadVideoById').map((c: any) => c.args[0]))).toEqual(['vid2xxxxxxx']);

  // Play now skips the countdown; Cancel stops it
  await finish(player);
  await page.locator('#lbNextGo').click();
  await expect(page.locator('#lbTitle')).toHaveText('Episode 3');
  await finish(player);
  await page.locator('#lbNextStop').click();
  await expect(card).toBeHidden();
  await page.clock.runFor(15_000);
  await expect(page.locator('#lbTitle')).toHaveText('Episode 3');
});

test('after three episodes in a row on their own it asks "Are you still watching?"', async ({ page }, info) => {
  only(info);
  const player = await open(page);
  for (const n of [2, 3, 4]) {
    await finish(player);
    await page.clock.runFor(10_500);
    await expect(page.locator('#lbTitle')).toHaveText(`Episode ${n}`);
  }
  await finish(player);
  await expect(page.locator('#lbNextKicker')).toHaveText('Are you still watching?');
  await page.clock.runFor(60_000);   // it waits for an answer
  await expect(page.locator('#lbTitle')).toHaveText('Episode 4');
  await page.locator('#lbNextGo').click();   // Continue watching
  await expect(page.locator('#lbTitle')).toHaveText('Episode 5');
  // the last episode: nothing comes next
  await finish(player);
  await page.clock.runFor(1_000);
  await expect(page.locator('#lbNext')).toBeHidden();

  // "I'm done" closes the player
  await page.locator('#lbClose').click();
  await page.locator('#heroCta').click();
  const p2 = await playerFrame(page);
  await page.clock.runFor(1_500);
  for (let i = 0; i < 3; i++) { await finish(p2); await page.clock.runFor(10_500); }
  await finish(p2);
  await expect(page.locator('#lbNextKicker')).toHaveText('Are you still watching?');
  await page.locator('#lbNextStop').click();
  await expect(page.locator('#scrim')).not.toHaveClass(/open/);
});

test('the Autoplay next switch turns it off and is remembered', async ({ page }, info) => {
  only(info);
  const player = await open(page);
  await page.locator('#lbAutoplay').uncheck();
  await finish(player);
  await page.clock.runFor(12_000);
  await expect(page.locator('#lbNext')).toBeHidden();
  await expect(page.locator('#lbTitle')).toHaveText('Episode 1');
  expect(await page.evaluate(() => localStorage.getItem('nrn_cinema_autoplay'))).toBe('0');
});
