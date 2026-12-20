// /api/service-booking: the Services page's booking panel (Dec 20, 2026, step 7 of the Apps Script move). See src/edge/service-booking.js.
//   GET  ?date=YYYY-MM-DD   the free 30-minute slots that day  ({ date, slots:[{time,label}] } or { error })
//   POST {date,time,name,email,summary,total}   books it         ({ success, time, meetLink } or { success:false, error })
// Until Google Calendar is connected (or when Google does not answer before anything was booked) the request is handed to the old
// Apps Script unchanged and its answer is passed back, so the panel always works. A booking goes to ONE backend only.
import { availability, book } from '../../src/edge/service-booking.js';
import { SERVICES_API_URL } from '../../src/data/services.js';
import { CORS, MAX_BODY } from '../../src/edge/service-lead.js';
import { rateLimitOk } from '../../src/edge/payments.js';

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store', ...CORS } });
const script = (env) => env.SERVICES_APPS_SCRIPT_URL || SERVICES_API_URL;
async function passOn(env, init, query = '') {
  try {
    const r = await (env.__fetch || fetch)(script(env) + query, { redirect: 'follow', signal: AbortSignal.timeout(25000), ...init });
    const j = await r.json().catch(() => null);
    return reply(j && typeof j === 'object' ? j : { success: false, error: 'We could not reach the booking calendar.' });
  } catch { return reply({ success: false, error: 'We could not reach the booking calendar.' }); }
}

export async function handleAvailability({ request, env = {} }) {
  const date = new URL(request.url).searchParams.get('date') || '';
  const out = await availability(env, date).catch(() => null);
  if (out) return reply(out);
  return passOn(env, { method: 'GET' }, '?action=availability&date=' + encodeURIComponent(date));
}

export async function handleBook({ request, env = {} }, rate = rateLimitOk) {
  const text = await request.text().catch(() => '');
  if (text.length > MAX_BODY) return reply({ success: false, error: 'That request is too long.' }, 413);
  let p; try { p = JSON.parse(text); } catch { return reply({ success: false, error: 'Invalid request' }, 400); }
  if (!p || typeof p !== 'object') return reply({ success: false, error: 'Invalid request' }, 400);
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (!(await rate('book:' + ip, 10, 3600).catch(() => true))) return reply({ success: false, error: 'Too many bookings from here. Please try again in an hour.' }, 429);
  const r = await book(env, p).catch((e) => { console.error('booking', e); return { result: { success: false, error: 'We could not book that time.' } }; });
  if (!r.fallback) return reply(r.result);
  return passOn(env, { method: 'POST', body: JSON.stringify({ action: 'book', date: p.date, time: p.time, name: p.name, email: p.email, summary: p.summary, total: p.total }), headers: { 'content-type': 'text/plain;charset=utf-8' } });
}

export const onRequestGet = (context) => handleAvailability(context);
export const onRequestPost = (context) => handleBook(context);
export const onRequestOptions = () => new Response(null, { status: 204, headers: CORS });
