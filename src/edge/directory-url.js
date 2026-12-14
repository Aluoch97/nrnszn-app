// Where NuDirectory's server lives: its Cloudflare Worker (since Dec 14, 2026; it used to be a Supabase project).
// The Cloudflare Pages variable DIRECTORY_URL can name another address; only a plain https address is taken, and a
// supabase.co address is ignored, so nothing can send NuDirectory calls back to Supabase.
export const DIRECTORY_BACKEND = 'https://nudirectory-backend.nurrenaissance.workers.dev';
export function directoryBase(env) {
  const u = String((env && env.DIRECTORY_URL) || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u) && !/\.supabase\.co$/i.test(u) ? u : DIRECTORY_BACKEND;
}
export const directoryFn = (env, name) => directoryBase(env) + '/functions/v1/' + name;
