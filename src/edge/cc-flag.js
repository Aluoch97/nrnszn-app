// Command Center switch and reporting time zone (Dec 31, 2026, Nick: "a private, owner-only module at /admin/command-center").
// The whole module, including the pipeline fields on client projects, is OFF unless the Cloudflare variable COMMAND_CENTER is "1".
// With it off, nothing about the live site changes. Kept in its own small file so accounts.js, admin.js and scorecard.js can all use it
// without importing each other.

export const ccOn = (env) => String((env && env.COMMAND_CENTER) || '').trim() === '1';

/** Time zones the reports can be read in. Chicago now; New York (Eastern) after the move to Atlanta in April 2027. */
export const ZONES = { 'America/Chicago': 'Central (Nashville)', 'America/New_York': 'Eastern (Atlanta)' };
export const DEFAULT_ZONE = 'America/Chicago';

const zoneCache = new WeakMap();
/** The reporting time zone saved in /admin/command-center (D1 table cc_settings), or Central when none is saved or there is no database. */
export async function reportZone(env) {
  const db = env && env.DB;
  if (!db || typeof db.prepare !== 'function') return DEFAULT_ZONE;
  const hit = zoneCache.get(db);
  if (hit && hit.at > Date.now() - 60_000) return hit.zone;
  let zone = DEFAULT_ZONE;
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS cc_settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)').run();
    const r = await db.prepare("SELECT v FROM cc_settings WHERE k = 'zone'").first();
    if (r && ZONES[r.v]) zone = r.v;
  } catch { /* fall back to Central */ }
  zoneCache.set(db, { zone, at: Date.now() });
  return zone;
}
export const forgetZone = (env) => { if (env && env.DB) zoneCache.delete(env.DB); };

/** Today's calendar date (YYYY-MM-DD) in a time zone. */
export const localDay = (zone, now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
