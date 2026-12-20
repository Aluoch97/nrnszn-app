// /api/service-estimate: the Services page's "Email me the estimate" (Dec 20, 2026, step 7 of the Apps Script move).
// Replaces emailEstimate() in apps-script/services/Code.gs: the estimate goes from projects@nrnszn.com (Cloudflare Email Sending,
// Resend if that is not set up) through sendMail in src/edge/client-mail.js, with the same daily cap as the other client e-mails.
// If the site cannot send it (no mail key, the daily cap, a refusal), the request is handed to the old Apps Script unchanged, so the
// visitor still gets their estimate. An estimate goes to ONE backend only: a timeout after Cloudflare took it is not passed on.
// At most ESTIMATES_PER_HOUR are accepted per visitor address (a bot guard, since anyone can type any e-mail).
import { estimateEmail, sendMail } from '../../src/edge/client-mail.js';
import { rateLimitOk } from '../../src/edge/payments.js';
import { SERVICES_API_URL } from '../../src/data/services.js';
import { CORS, EMAIL_RE, MAX_BODY } from '../../src/edge/service-lead.js';

export const ESTIMATES_PER_HOUR = 5;
const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store', ...CORS } });

async function viaAppsScript(env, payload) {
  try {
    const res = await (env.__fetch || fetch)(env.SERVICES_APPS_SCRIPT_URL || SERVICES_API_URL, {
      method: 'POST', body: JSON.stringify(payload), headers: { 'content-type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: AbortSignal.timeout(20000),
    });
    const j = await res.json().catch(() => null);
    return reply(j && typeof j === 'object' ? j : { success: false, error: 'We could not send the estimate.' }, 200);
  } catch {
    return reply({ success: false, error: 'We could not send the estimate.' }, 200);
  }
}

export async function handleEstimate({ request, env = {} }, rate = rateLimitOk) {
  const text = await request.text().catch(() => '');
  if (text.length > MAX_BODY) return reply({ success: false, error: 'That request is too long.' }, 413);
  let p; try { p = JSON.parse(text); } catch { return reply({ success: false, error: 'Invalid request' }, 400); }
  if (!p || typeof p !== 'object') return reply({ success: false, error: 'Invalid request' }, 400);
  const email = String(p.email || '').trim();
  if (!EMAIL_RE.test(email)) return reply({ success: false, error: 'Invalid email' });
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (!(await rate('estimate:' + ip, ESTIMATES_PER_HOUR, 3600).catch(() => true))) return reply({ success: false, error: 'Too many estimates from here. Please try again in an hour.' }, 429);
  const r = await sendMail(env, email, estimateEmail({ summary: p.summary, total: p.total }));
  if (r.sent) return reply({ success: true });
  if (r.reason === 'error') return reply({ success: false, error: 'We could not send the estimate.' }); // may have gone out: never send twice
  return viaAppsScript(env, { action: 'estimate', email, summary: String(p.summary || ''), total: p.total });
}

export const onRequestPost = (context) => handleEstimate(context);
export const onRequestOptions = () => new Response(null, { status: 204, headers: CORS });
