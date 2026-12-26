// The NuRenaissance e-mail look (Dec 26, 2026, Nick: "I like the layout of the holiday emails. Can we add that to our general emails
// as well? Along with the support button?"). It copies the 2027 holiday e-mails: a dark plum page, a #742AAC purple header (the logo's
// purple) with flat confetti shapes (a picture, no AI art), the logo in a white circle, a small gold label, a condensed all-caps
// headline, a wavy edge into a white body, ring-bullet section titles, gold pill buttons, the sign-off "The NuRenaissance Team" and,
// on e-mails to clients and subscribers, "Want to back independent art?" with a gold Support us button to /support/.
// Every NuRenaissance Media e-mail the site sends is drawn here: client e-mails and the mailing-list confirmation (client-mail.js
// `branded`), the welcome and the newsletter (email-neon.js `neonEmail`), the sign-in link (accounts.js) and the booking, quote and
// recap e-mails (service-booking.js `textMail`). Certified Lounge survey e-mails (survey.js) keep their own look.
// E-mail safe: tables, inline styles, no scripts; Anton loads where the mail app allows web fonts (Apple Mail, iOS), elsewhere Impact.
// The pictures live on the site (public/email/). Every bit of text is escaped here; links must be https.
export const SITE = 'https://www.nrnszn.com';
export const SUPPORT_URL = `${SITE}/support/`;
export const MAILING_ADDRESS = '14919 Lebanon Rd, Old Hickory, TN 37138';   // same as survey.js and NuDirectory's footers (CAN-SPAM)
export const C = {
  page: '#24103a', purple: '#742aac', gold: '#e8b84a', goldText: '#f5cf75', ink: '#1d1915', body: '#4a4458', soft: '#efe3fb',
  ring: '#ff5fa2', foot: '#f4eef9', footText: '#635b78', line: '#ece4f5', tile: '#f7f2fc',
};
export const HEAD = "Anton,Impact,'Arial Narrow Bold','Arial Black',sans-serif";
export const SANS = 'Helvetica,Arial,sans-serif';
export const IMG = { header: `${SITE}/email/header.png`, wave: `${SITE}/email/wave.png`, logo: `${SITE}/email/mascot.png` };

export const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export const https = (u) => /^https:\/\/[^\s<>"]+$/.test(String(u || ''));
const T = (extra = '', w = '100%') => `<table role="presentation" width="${w}" cellpadding="0" cellspacing="0" border="0" style="${w === '100%' ? 'width:100%;' : ''}${extra}">`;

// https addresses typed in the text become links (after escaping, so nothing else can turn into HTML); a trailing . , ) stays outside.
export const linkify = (escaped, color = C.purple) => escaped.replace(/https:\/\/[^\s<>"']+/g, (u) => {
  const m = /^(.*?)([.,;:!?)]*)$/.exec(u);
  return `<a href="${m[1]}" style="color:${color};text-decoration:underline;word-break:break-all;">${m[1].replace(/^https:\/\/(www\.)?/, '')}</a>${m[2]}`;
});

/** One paragraph of plain text (escaped, line breaks kept, https links clickable). */
export const para = (t, { size = 15, center = true } = {}) => `<p style="margin:0 0 14px;font-family:${SANS};font-size:${size}px;line-height:1.65;font-weight:400;color:${C.body};text-align:${center ? 'center' : 'left'};">${linkify(esc(t)).replace(/\n/g, '<br>')}</p>`;
/** A section title with the pink ring bullet, like the holiday e-mails. */
export const title = (t) => `<h2 style="font-family:${HEAD};font-size:22px;line-height:1.15;font-weight:400;letter-spacing:.03em;text-transform:uppercase;color:${C.ink};margin:24px 0 10px;text-align:center;"><span aria-hidden="true" style="display:inline-block;width:10px;height:10px;border:3px solid ${C.ring};border-radius:50%;vertical-align:middle;margin:0 10px 4px 0;"></span>${esc(t)}</h2>`;
/** A gold pill button (https only, escaped; anything else draws nothing). */
export const pill = (label, url, { center = true, margin = '18px auto 8px' } = {}) => (/^https:\/\/\S+$/.test(String(url || '')) ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${center ? ' align="center"' : ''} style="margin:${center ? margin : '18px 0 8px'};"><tr><td align="center" bgcolor="${C.gold}" style="background:${C.gold};border-radius:999px;"><a href="${esc(url)}" style="display:inline-block;padding:14px 28px;font-family:${SANS};font-size:14px;line-height:1.25;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${C.ink};text-decoration:none;border-radius:999px;text-align:center;">${esc(label)}</a></td></tr></table>` : '');
/** Smaller outlined buttons in a row (links to more pages). */
export const outlineLinks = (links) => {
  const ok = (links || []).filter((l) => l && l.label && https(l.url));
  return ok.length ? `<p style="margin:10px 0 4px;text-align:center;">${ok.map((l) => `<a href="${esc(l.url)}" style="display:inline-block;margin:0 4px 8px;border:2px solid ${C.purple};border-radius:999px;padding:9px 16px;font-family:${SANS};font-size:13px;font-weight:700;letter-spacing:.04em;color:${C.purple};text-decoration:none;">${esc(l.label)}</a>`).join('')}</p>` : '';
};
/** [label, value] rows as a clean two-column list. */
export const rowsTable = (rows) => (rows && rows.length ? `${T('margin:10px 0 6px;border-collapse:collapse;')}${rows.map(([k, v], i) => `<tr><td valign="top" style="padding:11px 14px 11px 0;border-top:${i && !k ? '0' : `1px solid ${C.line}`};font-family:${SANS};font-size:12px;line-height:1.5;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:${C.footText};vertical-align:top;width:34%;text-align:left;">${esc(k)}</td><td valign="top" align="right" style="padding:11px 0;border-top:${i && !k ? '0' : `1px solid ${C.line}`};font-family:${SANS};font-size:15px;line-height:1.5;color:${C.ink};vertical-align:top;text-align:right;">${linkify(esc(v)).replace(/\n/g, '<br>')}</td></tr>`).join('')}<tr><td colspan="2" style="border-top:1px solid ${C.line};font-size:0;line-height:0;">&nbsp;</td></tr></table>` : '');
/** Small grey note (e.g. "didn't ask for this?"). */
export const note = (t) => `<p style="margin:14px 0 0;font-family:${SANS};font-size:13px;line-height:1.6;color:${C.footText};text-align:center;">${linkify(esc(t), C.footText)}</p>`;
/** A light tile with a bold line and a small line under it (services, tips). */
export const tile = (top, bottom, url = '') => {
  const inner = `<span style="font-family:${SANS};font-size:15px;line-height:1.45;font-weight:700;color:${C.ink};">${esc(top)}</span>${bottom ? `<br><span style="font-family:${SANS};font-size:13px;line-height:1.5;color:${C.purple};">${esc(bottom)}</span>` : ''}`;
  return `${T('margin:0 0 10px;')}<tr><td bgcolor="${C.tile}" style="background:${C.tile};border-radius:14px;padding:14px 16px;text-align:center;">${https(url) ? `<a href="${esc(url)}" style="text-decoration:none;">${inner}</a>` : inner}</td></tr></table>`;
};

// Headline size: by length, and never so big that its longest word could run past a 320px phone, even where the mail app drops the
// phone rule below (Gmail with other accounts) or Anton is missing and a wider sans-serif stands in.
const longest = (h) => Math.max(1, ...String(h || '').split(/\s+/).map((w) => w.length));
const headSize = (h) => { const n = String(h || '').length; return Math.min(n <= 16 ? 54 : n <= 26 ? 46 : n <= 40 ? 40 : 34, Math.floor(300 / (longest(h) * 0.62))); };
const phoneSize = (h) => Math.min(headSize(h), 40);
const spacer = '&#847;&zwnj;&nbsp;'.repeat(40);

/**
 * One e-mail in the NuRenaissance look. Returns { html, text }.
 *   subject, preheader, kicker (gold label), heading (headline), intro (line under it),
 *   headerButton {label, url} (gold pill in the purple header), body (HTML made with the helpers above), bodyText (plain-text version),
 *   signoff (true = "The NuRenaissance Team"), signoffLine (line above it), support (true = "Want to back independent art?" + Support us),
 *   why (why they got it), manage {url, label} (unsubscribe/manage link), address (true = the mailing address, for list e-mails),
 *   replyNote (true = "Reply to this e-mail to reach us"), year.
 */
export function nrnEmail({
  subject, preheader = '', kicker = '', heading, intro = '', headerButton = null, body = '', bodyText = '',
  signoff = true, signoffLine = '', support = false, why = '', manage = null, address = false, replyNote = true, year = new Date().getUTCFullYear(),
}) {
  const hs = headSize(heading);
  const manageOk = manage && https(manage.url);
  const sign = signoff ? `<tr><td align="center" style="padding:14px 40px 26px;text-align:center;">${signoffLine ? `<p style="margin:0 0 4px;font-family:${SANS};font-size:15px;line-height:1.6;color:${C.body};">${esc(signoffLine)}</p>` : ''}<p style="margin:0;font-family:${HEAD};font-size:18px;line-height:1.4;font-weight:400;letter-spacing:.04em;text-transform:uppercase;color:${C.purple};">The NuRenaissance Team</p></td></tr>` : '';
  const back = support ? `<tr><td align="center" style="padding:0 40px 32px;text-align:center;"><p style="margin:0 0 12px;font-family:${SANS};font-size:14px;line-height:1.6;color:${C.body};">Want to back independent art?</p>${pill('Support us', SUPPORT_URL, { margin: '0 auto' })}</td></tr>` : '';
  const footLinks = `<a href="${SITE}" style="color:${C.footText};text-decoration:none;">nrnszn.com</a> &nbsp;&middot;&nbsp; <a href="${SITE}/terms" style="color:${C.footText};">Terms</a> &nbsp;&middot;&nbsp; <a href="${SITE}/privacy-policy" style="color:${C.footText};">Privacy</a>`;
  const footLines = [replyNote ? 'Reply to this e-mail to reach us.' : '', why].filter(Boolean).map(esc).join(' ')
    + (manageOk ? ` <a href="${esc(manage.url)}" style="color:${C.footText};">${esc(manage.label || 'Unsubscribe')}</a>` : '');
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Anton&amp;display=swap" rel="stylesheet">
<style>@media (max-width:480px){.nrn-h1{font-size:${phoneSize(heading)}px !important;}.nrn-pad{padding-left:22px !important;padding-right:22px !important;}.nrn-outer{padding:0 !important;}}</style></head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(preheader)}${spacer}</div>
${T(`background:${C.page};`).replace('<table ', `<table bgcolor="${C.page}" `)}<tr><td class="nrn-outer" align="center" style="padding:24px 10px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;">
<tr><td class="nrn-pad" align="center" bgcolor="${C.purple}" background="${IMG.header}" style="background-color:${C.purple};background-image:url('${IMG.header}');background-position:center top;background-size:600px auto;background-repeat:no-repeat;padding:30px 36px 26px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:50%;padding:8px;"><img src="${IMG.logo}" width="52" height="52" alt="NuRenaissance logo" style="display:block;width:52px;height:52px;border:0;"></td></tr></table>
${kicker ? `<div style="font-family:${SANS};font-size:12px;line-height:1.5;font-weight:700;letter-spacing:.16em;color:${C.goldText};margin:18px 0 10px;"><span aria-hidden="true">&#9679;&nbsp;&nbsp;</span>${esc(String(kicker).toUpperCase())}<span aria-hidden="true">&nbsp;&nbsp;&#9679;</span></div>` : '<div style="height:16px;line-height:16px;font-size:0;">&nbsp;</div>'}
<h1 class="nrn-h1" style="margin:0 0 14px;font-family:${HEAD};font-size:${hs}px;line-height:1.08;font-weight:400;letter-spacing:.02em;text-transform:uppercase;color:#ffffff;">${esc(heading)}</h1>
${intro ? `<p style="margin:0 0 ${headerButton ? 22 : 6}px;font-family:${SANS};font-size:15px;line-height:1.6;color:${C.soft};">${esc(intro)}</p>` : ''}
${headerButton ? pill(headerButton.label, headerButton.url, { margin: '0 auto' }) : ''}
</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:0;line-height:0;font-size:0;"><img src="${IMG.wave}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>
<tr><td class="nrn-pad" align="center" style="padding:18px 40px 12px;text-align:center;">
${body}
</td></tr>
${sign}${back}<tr><td class="nrn-pad" align="center" bgcolor="${C.foot}" style="background:${C.foot};padding:22px 28px 24px;font-family:${SANS};font-size:12px;line-height:1.65;color:${C.footText};text-align:center;">
<p style="margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:1.6;color:${C.footText};">${footLinks}</p>
${footLines ? `<p style="margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:1.65;color:${C.footText};">${footLines}</p>` : ''}
<p style="margin:0;font-family:${SANS};font-size:12px;line-height:1.65;color:${C.footText};">&copy; ${esc(year)} NuRenaissance Media${address ? ` &middot; ${esc(MAILING_ADDRESS)}` : ''}</p>
</td></tr></table>
</td></tr></table></body></html>`;
  const text = [
    ...(kicker ? [String(kicker).toUpperCase(), ''] : []), String(heading || '').toUpperCase(), '', ...(intro ? [intro, ''] : []),
    ...(headerButton && https(headerButton.url) ? [`${headerButton.label}: ${headerButton.url}`, ''] : []),
    ...(bodyText ? [bodyText.trim(), ''] : []),
    ...(signoff ? [...(signoffLine ? [signoffLine] : []), 'The NuRenaissance Team', ''] : []),
    ...(support ? ['Want to back independent art?', `Support us: ${SUPPORT_URL}`, ''] : []),
    '---', ...(replyNote ? ['Reply to this e-mail to reach us.'] : []), ...(why ? [why] : []),
    ...(manageOk ? [`${manage.label || 'Unsubscribe'}: ${manage.url}`] : []),
    address ? `NuRenaissance Media · ${MAILING_ADDRESS}` : 'NuRenaissance Media', 'https://www.nrnszn.com',
  ].join('\n');
  return { html, text };
}
