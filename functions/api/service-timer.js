// /api/service-timer: the every-30-minutes job that replaces the Apps Script timer sendDueInvoices (Dec 20, 2026).
// POST with Authorization: Bearer <BACKUP_CRON_TOKEN> (the same token the backup jobs use); .github/workflows/service-quotes.yml calls it.
// Makes the quote drafts for calls that started an hour ago (src/edge/service-booking.js dueQuotes). Safe to call as often as you like.
import { dueQuotes } from '../../src/edge/service-booking.js';
import { sameToken } from '../../src/edge/survey-recap-api.js';

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } });
export async function onRequestPost({ request, env = {} }) {
  if (!String(env.BACKUP_CRON_TOKEN || '').trim()) return reply({ ok: false, message: 'BACKUP_CRON_TOKEN is not set.' }, 503);
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!sameToken(given, env.BACKUP_CRON_TOKEN)) return reply({ ok: false, message: 'Unauthorized' }, 401);
  try { return reply({ ok: true, ...(await dueQuotes(env)) }); } catch (e) { console.error('service timer', e); return reply({ ok: false, message: 'The job did not finish. It runs again in 30 minutes.' }, 502); }
}
