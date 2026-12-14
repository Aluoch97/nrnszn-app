// Where NuDirectory's server lives. Today that is its Supabase project. When NuDirectory moves to Cloudflare, Nick sets the
// Cloudflare Pages variable DIRECTORY_URL (for example https://nudirectory-backend.nurrenaissance.workers.dev) and retries
// the deployment; no code change. Only a plain https address is taken; anything else falls back to Supabase.
export const DIRECTORY_SUPABASE = 'https://fmyvsejwtmrymyvpjhmc.supabase.co';
export function directoryBase(env) {
  const u = String((env && env.DIRECTORY_URL) || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u) ? u : DIRECTORY_SUPABASE;
}
export const directoryFn = (env, name) => directoryBase(env) + '/functions/v1/' + name;
