import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directoryBase, directoryFn, DIRECTORY_SUPABASE } from '../src/edge/directory-url.js';
import { directorySubscribers } from '../src/edge/submissions.js';

const CF = 'https://nudirectory-backend.nurrenaissance.workers.dev';

test('NuDirectory stays on Supabase until DIRECTORY_URL is set', () => {
  assert.equal(directoryBase({}), DIRECTORY_SUPABASE);
  assert.equal(directoryBase(undefined), DIRECTORY_SUPABASE);
  assert.equal(directoryFn({}, 'nu-account'), DIRECTORY_SUPABASE + '/functions/v1/nu-account');
});

test('DIRECTORY_URL moves both calls, trailing slashes trimmed', () => {
  assert.equal(directoryBase({ DIRECTORY_URL: CF + '/' }), CF);
  assert.equal(directoryFn({ DIRECTORY_URL: ' ' + CF + ' ' }, 'nu-subscribers'), CF + '/functions/v1/nu-subscribers');
});

test('anything but a plain https address is ignored', () => {
  for (const bad of ['http://x.example', 'https://x.example/path', 'javascript:alert(1)', 'https://localhost', 'https://a.example?x=1', 'https://user@a.example'])
    assert.equal(directoryBase({ DIRECTORY_URL: bad }), DIRECTORY_SUPABASE, bad);
});

test('the subscriber list asks the address DIRECTORY_URL names', async () => {
  let asked = '';
  const fetchImpl = async (u) => { asked = String(u); return new Response(JSON.stringify({ ok: true, rows: [] }), { status: 200 }); };
  await directorySubscribers({ DIRECTORY_SUBSCRIBERS_KEY: 'd'.repeat(40), DIRECTORY_URL: CF }, fetchImpl);
  assert.equal(asked, CF + '/functions/v1/nu-subscribers');
});
