// /api/fathom: Fathom's "new meeting content ready" webhook (Dec 20, 2026; replaces handleFathomRecap in the NuServices Apps Script).
// Makes a recap DRAFT for the client in /admin > Clients & projects; nothing is sent until Nick presses Send there.
// When the Cloudflare secret FATHOM_WEBHOOK_SECRET is set (the "whsec_..." secret Fathom shows for the webhook), every call must carry
// Fathom's signature (webhook-id, webhook-timestamp, webhook-signature; HMAC-SHA256, within 5 minutes) or it is refused. Without the
// secret, calls are accepted like the old script did, at most 30 an hour per address. Without the site database, the call is handed to the
// old Apps Script unchanged (it makes a Gmail draft).
import { fathomRecap } from '../../src/edge/service-booking.js';
import { SERVICES_API_URL } from '../../src/data/services.js';
import { rateLimitOk } from '../../src/edge/payments.js';

const MAX_BODY = 200000;
const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } });
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Standard Webhooks check: signature = base64(HMAC-SHA256(secret, `${id}.${timestamp}.${body}`)), any of the "v1,<sig>" entries. */
export async function signatureOk(secret, headers, body, now = Date.now()) {
  const id = headers.get('webhook-id'), ts = headers.get('webhook-timestamp'), sig = headers.get('webhook-signature');
  if (!id || !ts || !sig) return false;
  if (!/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  let keyBytes; try { keyBytes = unb64(String(secret).replace(/^whsec_/, '')); } catch { return false; }
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  return sig.split(' ').some((part) => { const v = part.split(',')[1] || ''; return v.length === want.length && [...v].reduce((d, c, i) => d | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) === 0; });
}

export async function handleFathom({ request, env = {} }, rate = rateLimitOk, now = Date.now()) {
  const body = await request.text().catch(() => '');
  if (body.length > MAX_BODY) return reply({ success: false, error: 'Too large' }, 413);
  if (String(env.FATHOM_WEBHOOK_SECRET || '').trim()) {
    if (!(await signatureOk(env.FATHOM_WEBHOOK_SECRET, request.headers, body, now))) return reply({ success: false, error: 'Bad signature' }, 401);
  } else {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    if (!(await rate('fathom:' + ip, 30, 3600).catch(() => true))) return reply({ success: false, error: 'Too many' }, 429);
  }
  let payload; try { payload = JSON.parse(body); } catch { return reply({ success: false, error: 'Invalid JSON' }, 400); }
  if (!env.DB) {
    try {
      const r = await (env.__fetch || fetch)(env.SERVICES_APPS_SCRIPT_URL || SERVICES_API_URL, { method: 'POST', body, headers: { 'content-type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });
      return new Response(await r.text(), { status: 200, headers: { 'content-type': 'application/json;charset=utf-8' } });
    } catch { return reply({ success: false, error: 'Could not reach the old script.' }, 502); }
  }
  try { return reply(await fathomRecap(env, payload, now)); } catch (e) { console.error('fathom', e); return reply({ success: false, error: 'Something went wrong processing this webhook.' }, 500); }
}
export const onRequestPost = (context) => handleFathom(context);
