// POST /api/hit: counts one page view, without cookies (see src/edge/analytics.js). Always answers 204.
import { recordHit } from '../../src/edge/analytics.js';
import { maybeAuto } from '../../src/edge/autopush.js';
import { maybeMonthlyDraft } from '../../src/edge/mailing-draft.js';
import { maybeDailyCheck } from '../../src/edge/cinema-db.js';
import { maybeReadYoutube } from '../../src/edge/yt-stats.js';
import { maybeReadSocial } from '../../src/edge/social-stats.js';

export const onRequestPost = (context) => {
  // Every page view also runs the (throttled, never-throwing) check for new events, videos, services, photos and films: see src/edge/autopush.js.
  try { if (context.waitUntil) context.waitUntil(maybeAuto(context.env, { origin: new URL(context.request.url).origin })); } catch { /* the page view still counts */ }
  // ...and, from the 1st of each month, writes that month's newsletter DRAFT once (never sends it): see src/edge/mailing-draft.js.
  try { if (context.waitUntil) context.waitUntil(maybeMonthlyDraft(context.env, { origin: new URL(context.request.url).origin })); } catch { /* the page view still counts */ }
  // ...and once a day, from the first page view after 6 AM Central, checks YouTube for new uploads for the cinema catalog (src/edge/cinema-db.js).
  try { if (context.waitUntil) context.waitUntil(maybeDailyCheck(context.env)); } catch { /* the page view still counts */ }
  // ...and, with the Command Center on, saves a YouTube reading at most every 3 hours (src/edge/yt-stats.js).
  try { if (context.waitUntil) context.waitUntil(maybeReadYoutube(context.env || {})); } catch { /* the page view still counts */ }
  // ...and the Instagram, Facebook and Threads numbers the same way (src/edge/social-stats.js).
  try { if (context.waitUntil) context.waitUntil(maybeReadSocial(context.env || {})); } catch { /* the page view still counts */ }
  return recordHit(context);
};
