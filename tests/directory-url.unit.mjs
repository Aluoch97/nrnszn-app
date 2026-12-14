import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directoryBase, directoryFn, DIRECTORY_BACKEND } from '../src/edge/directory-url.js';
import { directorySubscribers } from '../src/edge/submissions.js';

const CF = 'https://nudirectory-backend.nurrenaissance.workers.dev';
const OTHER = 'https://nudirectory-backend.example.workers.dev';

test('NuDirectory is its Cloudflare backend unless DIRECTORY_URL names another address', () => {
  assert.equal(DIRECTORY_BACKEND, CF);
  assert.equal(directoryBase({}), DIRECTORY_BACKEND);
  assert.equal(directoryBase(undefined), DIRECTORY_BACKEND);
  assert.equal(directoryFn({}, 'nu-account'), DIRECTORY_BACKEND + '/functions/v1/nu-account');
});

test('DIRECTORY_URL moves both calls, trailing slashes trimmed', () => {
  assert.equal(directoryBase({ DIRECTORY_URL: OTHER + '/' }), OTHER);
  assert.equal(directoryFn({ DIRECTORY_URL: ' ' + OTHER + ' ' }, 'nu-subscribers'), OTHER + '/functions/v1/nu-subscribers');
});

test('anything but a plain https address is ignored', () => {
  for (const bad of ['http://x.example', 'https://x.example/path', 'javascript:alert(1)', 'https://localhost', 'https://a.example?x=1', 'https://user@a.example', 'https://fmyvsejwtmrymyvpjhmc.supabase.co'])
    assert.equal(directoryBase({ DIRECTORY_URL: bad }), DIRECTORY_BACKEND, bad);
});

test('the subscriber list asks the address DIRECTORY_URL names', async () => {
  let asked = '';
  const fetchImpl = async (u) => { asked = String(u); return new Response(JSON.stringify({ ok: true, rows: [] }), { status: 200 }); };
  await directorySubscribers({ DIRECTORY_SUBSCRIBERS_KEY: 'd'.repeat(40), DIRECTORY_URL: OTHER }, fetchImpl);
  assert.equal(asked, OTHER + '/functions/v1/nu-subscribers');
});
