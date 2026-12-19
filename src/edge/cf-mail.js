// One-to-one e-mails (sign-in links, client project e-mails) through Cloudflare Email Sending (Dec 11, 2026, Nick: move the site's
// e-mail off Amazon/Resend limits onto Cloudflare). Opt-in like every other move here: Cloudflare is used only when BOTH the secret
// CF_EMAIL_TOKEN (an API token with "Email Sending: Edit") and the variable CF_ACCOUNT_ID exist; otherwise the old Resend path runs.
// Cloudflare allows transactional mail only (no newsletters), so the recap newsletter and the NuRenaissance newsletter stay on Resend.
// The survey's one-to-one mail (thank-you with the discount code, your alerts) goes through here too since Dec 19, 2026 (survey.js).
// The sending domain must be onboarded in Cloudflare > Compute > Email Service > Email Sending first. The dashboard's list offers whole
// domains only, so Cloudflare sends from the apex nrnszn.com (Dec 14, 2026); Resend keeps mail.nrnszn.com for its own sends.
// REST API: POST https://api.cloudflare.com/client/v4/accounts/{account_id}/email/sending/send
//   body { from, to, subject, html, text, reply_to }; a named address is { address, name }.

/** Default senders on the Cloudflare path (env ACCOUNTS_FROM_EMAIL / PROJECTS_FROM_EMAIL still win on either path). */
export const CF_ACCOUNT_FROM = 'NuRenaissance <account@nrnszn.com>';
export const CF_PROJECTS_FROM = 'NuRenaissance Media <projects@nrnszn.com>';

export const cloudflareMailReady = (env) => !!(env && String(env.CF_EMAIL_TOKEN || '').trim() && String(env.CF_ACCOUNT_ID || '').trim());

/** "Name <a@b.c>" -> { address, name }; a bare address stays a string. */
export function cfAddress(s) {
  const str = String(s || '').trim();
  const m = /^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/.exec(str);
  if (!m) return str;
  const name = m[1].replace(/^"|"$/g, '').trim();
  return name ? { address: m[2], name } : m[2];
}

/** Sends one message through Cloudflare. Resolves to the fetch Response (callers already check r.ok). */
export function sendViaCloudflare(env, { from, to, subject, html, text, reply_to }, init = {}) {
  const account = encodeURIComponent(String(env.CF_ACCOUNT_ID).trim());
  const body = { from: cfAddress(from), to: Array.isArray(to) ? to : [to], subject, html, text };
  if (reply_to) body.reply_to = reply_to;
  return (env.__fetch || fetch)(`https://api.cloudflare.com/client/v4/accounts/${account}/email/sending/send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${String(env.CF_EMAIL_TOKEN).trim()}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...init,
  });
}
