// One place that sends e-mail for the whole edge code: Amazon SES (v2 HTTPS API, signed with AWS Signature V4 through WebCrypto, so it
// runs in Cloudflare Pages Functions with no library) or Resend. Nothing changes until the Cloudflare Text variable MAIL_PROVIDER is
// set to `ses`: the default stays Resend. With `ses`, if SES refuses or cannot be reached (for example the AWS account is still in the
// sandbox and the address is not verified) the same message goes through Resend, when its key exists, unless MAIL_FALLBACK is `off`.
//
// Secrets: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY (a send-only IAM user). Text variables: AWS_REGION (default us-east-1),
// SES_CONFIG_SET (optional SES configuration set that reports bounces and complaints).
// Message shape: { from, to, subject, html?, text?, replyTo?, headers? }  (headers: { 'List-Unsubscribe': '...' })

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256Hex = async (s) => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s));
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', typeof key === 'string' ? enc.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}

/** AWS Signature Version 4 for a JSON POST. Returns the headers to send. `now` is a Date (a parameter so tests can pin it). */
export async function signAws({ method = 'POST', host, path, region, service = 'ses', body, accessKeyId, secretAccessKey, sessionToken, contentType = 'application/json', now = new Date() }) {
  const amz = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20150830T123600Z
  const day = amz.slice(0, 8);
  const payloadHash = await sha256Hex(body || '');
  const hdrs = { host, 'x-amz-date': amz };
  if (contentType) hdrs['content-type'] = contentType;
  if (sessionToken) hdrs['x-amz-security-token'] = sessionToken;
  const names = Object.keys(hdrs).sort();
  const canonicalHeaders = names.map((n) => `${n}:${String(hdrs[n]).trim()}\n`).join('');
  const signed = names.join(';');
  const canonical = [method, path, '', canonicalHeaders, signed, payloadHash].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, await sha256Hex(canonical)].join('\n');
  let k = await hmac('AWS4' + secretAccessKey, day);
  k = await hmac(k, region); k = await hmac(k, service); k = await hmac(k, 'aws4_request');
  const signature = hex(await hmac(k, toSign));
  const out = { 'x-amz-date': amz, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}` };
  if (contentType) out['content-type'] = contentType;
  if (sessionToken) out['x-amz-security-token'] = sessionToken;
  return out;
}

const clean = (v) => String(v == null ? '' : v).trim();
const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ');
export const sesKeysSet = (env) => !!(clean(env.AWS_ACCESS_KEY_ID) && clean(env.AWS_SECRET_ACCESS_KEY));
export const resendKeySet = (env) => !!clean(env.RESEND_API_KEY);
export const useSes = (env) => clean(env.MAIL_PROVIDER).toLowerCase() === 'ses' && sesKeysSet(env);
/** True when at least one way of sending is set up. */
export const mailReady = (env) => useSes(env) || resendKeySet(env);
/** Which provider a send tries first: 'ses' | 'resend' | 'none'. */
export const mailProvider = (env) => (useSes(env) ? 'ses' : resendKeySet(env) ? 'resend' : 'none');

function sesBody(m, env) {
  const body = {};
  if (m.html) body.Html = { Data: m.html, Charset: 'UTF-8' };
  body.Text = { Data: m.text || (m.html ? 'Please view this email in an HTML-compatible client.' : ''), Charset: 'UTF-8' };
  const simple = { Subject: { Data: oneLine(m.subject), Charset: 'UTF-8' }, Body: body };
  const headers = Object.entries(m.headers || {}).map(([Name, Value]) => ({ Name, Value: oneLine(Value) }));
  if (headers.length) simple.Headers = headers;
  const out = { FromEmailAddress: m.from, Destination: { ToAddresses: [m.to] }, Content: { Simple: simple } };
  if (m.replyTo) out.ReplyToAddresses = [m.replyTo];
  if (clean(env.SES_CONFIG_SET)) out.ConfigurationSetName = clean(env.SES_CONFIG_SET);
  return out;
}

async function viaSes(m, env, f, timeout) {
  const region = clean(env.AWS_REGION) || 'us-east-1';
  const host = `email.${region}.amazonaws.com`;
  const body = JSON.stringify(sesBody(m, env));
  const headers = await signAws({ host, path: '/v2/email/outbound-emails', region, body, accessKeyId: clean(env.AWS_ACCESS_KEY_ID), secretAccessKey: clean(env.AWS_SECRET_ACCESS_KEY) });
  const res = await f(`https://${host}/v2/email/outbound-emails`, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) { const t = await res.text().catch(() => ''); const e = new Error(`SES answered ${res.status}: ${t.slice(0, 200)}`); e.status = res.status; throw e; }
  return { provider: 'ses', status: res.status };
}

async function viaResend(m, env, f, timeout) {
  const res = await f('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${clean(env.RESEND_API_KEY)}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: m.from, to: [m.to], subject: oneLine(m.subject), ...(m.replyTo ? { reply_to: m.replyTo } : {}), ...(m.headers ? { headers: m.headers } : {}),
      ...(m.html ? { html: m.html, ...(m.text ? { text: m.text } : {}) } : { text: m.text || '' }),
    }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) { const t = await res.text().catch(() => ''); const e = new Error(`Resend answered ${res.status}: ${t.slice(0, 200)}`); e.status = res.status; throw e; }
  return { provider: 'resend', status: res.status };
}

/**
 * Sends one message. Throws when it could not be sent (the message says why). Returns { provider, status, fellBack? }.
 * `env.__fetch` is a test hook.
 */
export async function sendMessage(env, m, { timeout = 15000 } = {}) {
  env = env || {};
  const f = env.__fetch || fetch;
  if (useSes(env)) {
    try { return await viaSes(m, env, f, timeout); }
    catch (err) {
      if (clean(env.MAIL_FALLBACK).toLowerCase() === 'off' || !resendKeySet(env)) throw err;
      console.error('ses failed, using resend:', err && err.message);
      return { ...(await viaResend(m, env, f, timeout)), fellBack: true };
    }
  }
  if (!resendKeySet(env)) throw new Error('No e-mail sending is set up (RESEND_API_KEY, or MAIL_PROVIDER=ses with the AWS keys)');
  return viaResend(m, env, f, timeout);
}

/**
 * Sends several messages. Resend: one /emails/batch request (all or nothing, as before). SES: one request each, 5 at a time.
 * Returns an array of booleans, one per message (true = sent), so a caller can log only what really went out.
 */
export async function sendMessages(env, messages, { timeout = 25000 } = {}) {
  env = env || {};
  const f = env.__fetch || fetch;
  if (!useSes(env)) {
    if (!resendKeySet(env)) throw new Error('No e-mail sending is set up (RESEND_API_KEY, or MAIL_PROVIDER=ses with the AWS keys)');
    const res = await f('https://api.resend.com/emails/batch', {
      method: 'POST', headers: { authorization: `Bearer ${clean(env.RESEND_API_KEY)}`, 'content-type': 'application/json' },
      body: JSON.stringify(messages.map((m) => ({ from: m.from, to: [m.to], subject: oneLine(m.subject), ...(m.replyTo ? { reply_to: m.replyTo } : {}), ...(m.headers ? { headers: m.headers } : {}), html: m.html, text: m.text || 'Please view this email in an HTML-compatible client.' }))),
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    return messages.map(() => true);
  }
  const results = new Array(messages.length).fill(false);
  for (let i = 0; i < messages.length; i += 5) {
    await Promise.all(messages.slice(i, i + 5).map(async (m, j) => {
      try { await sendMessage(env, m, { timeout }); results[i + j] = true; } catch (e) { console.error('mail', e && e.message); }
    }));
  }
  return results;
}
