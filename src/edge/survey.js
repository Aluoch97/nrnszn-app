// The Certified Lounge / service survey backend, moved from Apps Script (apps-script/survey/Code.gs) to the edge in STAGES.
// This file is stage 1: the parts that are pure logic and can be proven identical to the old code (tests/survey.unit.mjs runs
// the real Code.gs functions next to these and compares the results):
//   - the submission rules (honeypot, "too fast" trap, rating 1-5, e-mail check, the row for the show or service tab)
//   - the e-mails: the service thank-you with the one-time discount code, and your notification e-mail for each response
//   - the tamper-proof unsubscribe links
//   - sending: Cloudflare Email Sending first (one-to-one mail, Dec 19, 2026, Nick: "make all the emails that can be are on Cloudflare"),
//     Resend as the fallback. The recap newsletter (survey-recap.js) stays on Resend, because Cloudflare allows no newsletters.
//   - your own alerts (a new response, recap news) are no longer bare text: they go in the same dark, gold card (ownerAlertHtml)
// Not wired to any URL yet: the survey keeps running on Apps Script until the later stages (sheet writes, summary tab, endpoint,
// unsubscribe page, recap newsletter) are done. See docs/survey-migration-plan.md.

import { cloudflareMailReady, sendViaCloudflare } from './cf-mail.js';

// Same values as Code.gs (a test keeps them equal).
export const NOTIFY_EMAIL = 'support@nrnszn.com';
export const SHOP_URL = 'https://www.nrnszn.com/shop';
export const SHOP_BANNER_URL = 'https://static.wixstatic.com/media/355bb7_4dfc63c136b24d95ad49376494971eb3~mv2.jpg/v1/fill/w_2000,h_2000,al_c,q_90,enc_avif,quality_auto/355bb7_4dfc63c136b24d95ad49376494971eb3~mv2.jpg';
export const SERVICE_DISCOUNT_PERCENT = 10;
export const MIN_SUBMIT_MS = 1500;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAILING_ADDRESS = '14919 Lebanon Rd, Old Hickory, TN 37138';
export const SURVEY_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzEigyj8nDLW4XtUANXkX8dCsWNgt0kb8Uc6gWp2vhC12g3lTke2XeX_eot1RXLYeyB/exec'; // where unsubscribe links point until that page moves too
const MAIL_TIMEZONE = 'America/Chicago';

// ---------------------------------------------------------------- the submission rules (doPost, before any sheet is touched)
/** Honeypot and "too fast" trap: true means the submission is quietly dropped (answered as ok, nothing saved). */
export function shouldDrop(body, nowMs = Date.now()) {
  if (body.website) return true; // a hidden field real people never fill in
  const loadedAt = Number(body.loadedAt);
  return !loadedAt || nowMs - loadedAt < MIN_SUBMIT_MS; // a script posting with no (or a just-now) page-load time
}

const text = (v, n) => (v || '').toString().trim().slice(0, n);

/**
 * Cleans a submission and builds its row for the Sheet. `ts` goes in the Timestamp column.
 * Show row:    Timestamp, Show, Rating, Feedback, Note, Attendee_Type, Source, Favorite_Performer, Bring_Friend, Name, Email, Subscribed
 * Service row: Timestamp, Service, Rating, Feedback, Note, Hire_Again, Testimonial_OK, Source, Name, Email, Subscribed
 */
export function buildSubmission(body, ts) {
  let rating = parseInt(body.rating, 10);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) rating = ''; // never trust the client: this feeds the summary stats

  let email = (body.email || '').toString().trim();
  let subscribed = !!body.subscribed;
  if (email && !EMAIL_RE.test(email)) { email = ''; subscribed = false; } // never mark someone subscribed off a malformed address

  const kind = body._kind === 'service' ? 'service' : 'show';
  const row = kind === 'service'
    ? [ts, text(body.service, 200), rating, text(body.feedback, 2000), text(body.note, 2000), text(body.hireAgain, 100), body.testimonialOk ? 'Yes' : 'No', text(body.source, 100), text(body.name, 100), email, subscribed ? 'Yes' : 'No']
    : [ts, text(body.show, 200), rating, text(body.feedback, 2000), text(body.note, 2000), text(body.attendeeType, 100), text(body.source, 100), text(body.favoritePerformer, 200), text(body.bringFriend, 100), text(body.name, 100), email, subscribed ? 'Yes' : 'No'];
  return { kind, rating, email, subscribed, row, name: (body.name || '').toString().trim() };
}

// ---------------------------------------------------------------- small text helpers
export const stripForSubject = (str) => (str || '').toString().replace(/[\r\n\t]+/g, ' ').trim();
/** Escapes text from a survey response before it goes into an HTML e-mail. */
export const escapeHtml = (str) => (str || '').toString().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** "Mon D, YYYY"; never throws and never gives "Invalid Date" (a blank or unreadable date gives ''). */
export function formatShortDate(date) {
  if (!date) return '';
  try {
    const d = new Date(date);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: MAIL_TIMEZONE });
  } catch { return ''; }
}

/** A short, hard-to-guess one-time code, e.g. NR10-4F91A2C7. */
export function generateDiscountCode(uuid = crypto.randomUUID()) {
  return 'NR' + SERVICE_DISCOUNT_PERCENT + '-' + uuid.replace(/-/g, '').toUpperCase().slice(0, 8);
}

// ---------------------------------------------------------------- unsubscribe links
const enc = new TextEncoder();
/** Short HMAC token so an unsubscribe link cannot be forged for someone else's e-mail (hex, first 24 characters). */
export async function makeUnsubToken(email, secret) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode((email || '').toLowerCase().trim())));
  return Array.from(sig).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}
export async function verifyUnsubToken(email, token, secret) {
  return !!token && (await makeUnsubToken(email, secret)) === token;
}
/** `kind` is 'show' (recap newsletter list) or 'service' (service thank-you list): two separate lists by design. */
export async function buildUnsubscribeUrl(email, kind, secret, base = SURVEY_APPS_SCRIPT_URL) {
  return base + '?unsub=1&kind=' + (kind === 'service' ? 'service' : 'show') + '&email=' + encodeURIComponent(email) + '&t=' + (await makeUnsubToken(email, secret));
}

/** The little confirmation page shown after a click on an unsubscribe link (same look and words as unsubscribePageHtml in Code.gs). */
export function unsubscribePageHtml(message) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="robots" content="noindex"><title>Certified Lounge — Unsubscribed</title>' +
    '<link rel="icon" href="/icons/favicon-32.png" sizes="32x32" type="image/png"><link rel="icon" href="/icons/favicon-48.png" sizes="48x48" type="image/png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">' +
    '<style>' +
    'body{ margin:0; background:#14121B; color:#F5F1E8; font-family:Georgia,serif; ' +
    'display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; box-sizing:border-box; }' +
    '.card{ max-width:420px; text-align:center; }' +
    'h1{ font-size:20px; margin:0 0 14px; }' +
    'p{ font-size:16px; line-height:1.6; color:#A69FC0; }' +
    '</style></head><body><div class="card">' +
    '<h1>Certified Lounge</h1><p>' + escapeHtml(message) + '</p>' +
    '</div></body></html>';
}

/** What the page says for each outcome (the words of handleUnsubscribeRequest in Code.gs). */
export function unsubscribeMessage(kind, email, outcome) {
  if (outcome === 'bad-link') return "That unsubscribe link doesn't look right (or has already been used). Email " + NOTIFY_EMAIL + " and we'll take care of it by hand.";
  if (outcome === 'unsubscribed') return email + ' is unsubscribed — no more ' + (kind === 'service' ? 'NuRenaissance service' : 'Certified Lounge or NuRenaissance') + ' emails. Sorry to see you go, and thanks for coming out.';
  return "We couldn't find that email on the list — you may already be unsubscribed.";
}

// ---------------------------------------------------------------- the e-mails
export function shopBannerHtml() {
  return '<p style="margin:20px 0;"><a href="' + SHOP_URL + '"><img src="' + SHOP_BANNER_URL + '" ' +
    'alt="Shop NuRenaissance" width="440" style="width:100%;max-width:440px;height:auto;' +
    'border-radius:12px;display:block;margin:0 auto;border:0;" /></a></p>';
}

export function previewBannerHtml() {
  return '<div style="background-color:rgba(232,179,61,0.14);border:1px solid #E8B33D;border-radius:8px;' +
    'padding:10px 14px;margin:0 0 20px;font-family:Helvetica,Arial,sans-serif;font-size:12px;' +
    'line-height:1.5;color:#E8B33D;">PREVIEW — sample data below, this isn\'t a real send.</div>';
}

/** The dark, gold-accented card every e-mail sits in. opts: { eyebrow, bodyHtml, footerNote, unsubUrl, previewBanner } */
export function emailShell(opts) {
  const eyebrow = escapeHtml(opts.eyebrow || 'NuRenaissance');
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#14121B" ' +
    'style="background-color:#14121B;padding:36px 16px;"><tr><td align="center">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1E1B29" ' +
      'style="max-width:520px;background-color:#1E1B29;border:1px solid #2A2638;border-radius:16px;">' +
        '<tr><td bgcolor="#E8B33D" style="height:4px;line-height:4px;font-size:0;background-color:#E8B33D;' +
        'border-radius:16px 16px 0 0;">&nbsp;</td></tr>' +
        '<tr><td style="padding:30px 28px 6px;">' +
          (opts.previewBanner || '') +
          '<div style="font-family:\'Courier New\',Courier,monospace;font-size:11px;letter-spacing:3px;' +
          'color:#E8B33D;text-transform:uppercase;margin:0 0 18px;">' + eyebrow + '</div>' +
          '<div style="font-family:Helvetica,Arial,sans-serif;color:#F5F1E8;font-size:15px;line-height:1.6;">' +
            opts.bodyHtml +
          '</div>' +
        '</td></tr>' +
        '<tr><td style="padding:0 28px 30px;">' +
          '<div style="border-top:1px solid #2A2638;margin:8px 0 18px;line-height:1px;font-size:1px;">&nbsp;</div>' +
          '<p style="font-family:Helvetica,Arial,sans-serif;color:#A69FC0;font-size:12px;line-height:1.6;margin:0;">' +
            opts.footerNote +
            '<br>' + escapeHtml(MAILING_ADDRESS) +
            (opts.unsubUrl ? '<br><a href="' + opts.unsubUrl + '" style="color:#A69FC0;">Unsubscribe</a>' : '') +
          '</p>' +
        '</td></tr>' +
      '</table>' +
    '</td></tr></table>'
  );
}

/**
 * The service-survey thank-you with the one-time discount code, as { subject, html }.
 * opts: { alreadyRedeemed, redeemedDate, preview }. A repeat submitter who already used the code is told so, not shown the code again.
 */
export async function buildServiceThankYouEmail(email, name, code, opts, secret, unsubBase) {
  opts = opts || {};
  const alreadyRedeemed = !!opts.alreadyRedeemed;
  const safeName = escapeHtml(name);
  const greeting = safeName ? 'Hey ' + safeName + ',' : 'Hey,';
  const subject = (opts.preview ? '[PREVIEW] ' : '') +
    (alreadyRedeemed ? 'Thanks for the feedback!' : 'Thanks for the feedback — here\'s ' + SERVICE_DISCOUNT_PERCENT + '% off your next job');
  const unsubUrl = await buildUnsubscribeUrl(email, 'service', secret, unsubBase);

  const redeemedDateStr = opts.redeemedDate ? formatShortDate(opts.redeemedDate) : '';
  const offerHtml = alreadyRedeemed
    ? ('<p style="margin:0 0 22px; color:#A69FC0;">Looks like you\'ve already used your one-time ' + SERVICE_DISCOUNT_PERCENT + '% off' +
        (redeemedDateStr ? ' (redeemed ' + redeemedDateStr + ')' : '') +
        ' — since it\'s a one-time thing we\'re not able to issue another, but we genuinely appreciate you taking the time to share more feedback.</p>')
    : (
      '<p style="margin:0 0 10px;color:#A69FC0;">As a thank-you, here\'s ' + SERVICE_DISCOUNT_PERCENT + '% off your next job with us:</p>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">' +
        '<tr><td align="center" bgcolor="#14121B" style="background-color:#14121B; border:2px dashed #E8B33D; ' +
        'border-radius:12px; padding:16px 12px;">' +
          '<span style="font-family:\'Courier New\',Courier,monospace; font-size:20px; font-weight:bold; ' +
          'letter-spacing:1px; color:#E8B33D;">' + escapeHtml(code) + '</span>' +
        '</td></tr>' +
      '</table>' +
      '<p style="margin:0 0 22px; color:#A69FC0; font-size:13px;">One-time use, good toward your next NuRenaissance job — just mention it when you book. ' +
      'It\'s tied to you, so hang onto it (we won\'t send another).</p>'
    );

  const bodyHtml =
    '<div style="font-family:Arial Black,Arial,Helvetica,sans-serif;font-weight:900;font-size:23px;' +
    'letter-spacing:0.5px;text-transform:uppercase;color:#E8B33D;margin:0 0 18px;line-height:1.2;">' +
    'Thanks For The Feedback</div>' +
    '<p style="margin:0 0 16px;">' + greeting + '</p>' +
    '<p style="margin:0 0 18px;">Thanks for taking a minute to tell us how it went — feedback like yours is what keeps NuRenaissance\'s work sharp.</p>' +
    offerHtml +
    '<p style="margin:0 0 14px; color:#A69FC0;">And if you want to rep NuRenaissance in the meantime, the shop\'s open:</p>' +
    shopBannerHtml() +
    '<p style="margin:12px 0 0;"><a href="' + SHOP_URL + '" style="display:inline-block; border:1px solid #6C4FE0; ' +
    'color:#907BE7; padding:10px 20px; border-radius:999px; text-decoration:none; ' +
    'font-family:Helvetica,Arial,sans-serif; font-size:13px;">Shop NuRenaissance ↗</a></p>';

  const html = emailShell({
    eyebrow: 'NuRenaissance',
    bodyHtml,
    footerNote: 'You\'re getting this because you opted in after telling us about a NuRenaissance job. — NuRenaissance Media',
    unsubUrl,
    previewBanner: opts.preview ? previewBannerHtml() : '',
  });
  return { subject, html };
}

/** Your notification e-mail for a show response (`row` is the show row), as { subject, text }. */
export function buildNotifySubmission(row, subscribeResult) {
  const [, show, rating, feedback, note, attendeeType, source, favoritePerformer, bringFriend, name, email, subscribedFlag] = row;
  const subject = 'New Certified Lounge survey response' + (show ? ' — ' + stripForSubject(show) : '');
  return { subject, text: [
    'Show: ' + (show || '(not specified)'),
    'Rating: ' + (rating || '(none)') + ' / 5',
    'Feedback: ' + (feedback || '(none)'),
    'Anything else: ' + (note || '(none)'),
    'First-time or returning: ' + (attendeeType || '(not answered)'),
    'Heard about it via: ' + (source || '(not answered)'),
    'Stood out to them: ' + (favoritePerformer || '(not answered)'),
    'Would bring a friend: ' + (bringFriend || '(not answered)'),
    'Name: ' + (name || '(none)'),
    'Email: ' + (email || '(none)'),
    'Subscribed: ' + subscribedFlag + (subscribedFlag === 'Yes' ? ' (' + subscribeResult + ')' : ''),
  ].join('\n') };
}

/** Your notification e-mail for a service response (`row` is the service row), as { subject, text }. */
export function buildNotifyServiceSubmission(row, subscribeResult) {
  const [, service, rating, feedback, note, hireAgain, testimonialOk, source, name, email, subscribedFlag] = row;
  const subject = 'New NuRenaissance service survey response' + (service ? ' — ' + stripForSubject(service) : '');
  return { subject, text: [
    'Service: ' + (service || '(not specified)'),
    'Rating: ' + (rating || '(none)') + ' / 5',
    'Feedback: ' + (feedback || '(none)'),
    'Anything else: ' + (note || '(none)'),
    'Would hire again: ' + (hireAgain || '(not answered)'),
    'OK to use as testimonial: ' + testimonialOk,
    'Heard about NuRenaissance via: ' + (source || '(not answered)'),
    'Name: ' + (name || '(none)'),
    'Email: ' + (email || '(none)'),
    'Subscribed: ' + subscribedFlag + (subscribedFlag === 'Yes' ? ' (' + subscribeResult + ')' : ''),
  ].join('\n') };
}

// ---------------------------------------------------------------- your alerts in the survey's own look
/** A text-only alert to you (a new response, recap news) in the dark, gold survey card. Same words: "Label: value" lines become
 *  label/value rows, blank lines split paragraphs, https links become links. Everything is escaped. */
export function ownerAlertHtml(subject, text) {
  const link = (t) => t.replace(/https:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)\S)+?(?=[.,)]?(?:\s|$|&quot;|&#39;|&lt;|&gt;))/g, (u) => '<a href="' + u + '" style="color:#E8B33D;">' + u + '</a>');
  const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const body = blocks.map((b) => {
    const lines = b.split('\n');
    if (lines.every((l) => /^[^:\n]{1,40}: /.test(l))) {
      return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;border-collapse:collapse;">' +
        lines.map((l) => { const i = l.indexOf(': '); return '<tr><td valign="top" style="padding:7px 12px 7px 0;border-top:1px solid #2A2638;color:#A69FC0;font-size:13px;width:38%;">' +
          escapeHtml(l.slice(0, i)) + '</td><td valign="top" style="padding:7px 0;border-top:1px solid #2A2638;color:#F5F1E8;font-size:14px;">' + link(escapeHtml(l.slice(i + 2))) + '</td></tr>'; }).join('') +
        '</table>';
    }
    return '<p style="margin:0 0 14px;">' + link(escapeHtml(b)).replace(/\n/g, '<br>') + '</p>';
  }).join('');
  return emailShell({
    eyebrow: 'NuRenaissance · for you',
    bodyHtml: '<div style="font-family:Arial Black,Arial,Helvetica,sans-serif;font-weight:900;font-size:20px;letter-spacing:0.3px;color:#E8B33D;margin:0 0 18px;line-height:1.25;">' +
      escapeHtml(String(subject || '').replace(/[\r\n]+/g, ' ')) + '</div>' + body,
    footerNote: 'Sent to you by nrnszn.com.',
  });
}

// ---------------------------------------------------------------- sending (Cloudflare first, Resend as the fallback)
export const SURVEY_CF_FROM = 'NuRenaissance <survey@nrnszn.com>';
/** Sends one e-mail. Cloudflare Email Sending when CF_EMAIL_TOKEN + CF_ACCOUNT_ID are set (sender SURVEY_CF_FROM_EMAIL or survey@nrnszn.com),
 *  otherwise or if Cloudflare refuses it, Resend (secret RESEND_API_KEY; sender SURVEY_FROM_EMAIL). A text-only alert gets the branded card
 *  (ownerAlertHtml) with the same text beside it. Throws when nothing could send it. */
export async function sendEmail({ to, subject, html, text }, env) {
  subject = String(subject).replace(/[\r\n]+/g, ' ');
  if (!html && text) html = ownerAlertHtml(subject, text);
  const plain = text || 'Please view this email in an HTML-compatible client.';
  const key = String(env.RESEND_API_KEY || '').trim();
  if (cloudflareMailReady(env)) {
    try {
      const r = await sendViaCloudflare(env, { from: env.SURVEY_CF_FROM_EMAIL || SURVEY_CF_FROM, to: [to], subject, html, text: plain, reply_to: NOTIFY_EMAIL }, { signal: AbortSignal.timeout(15000) });
      if (r.ok) return true;
      if (!key) throw new Error(`Cloudflare answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
      console.error('survey mail: Cloudflare answered ' + r.status + ', using Resend');
    } catch (e) { if (!key) throw e; console.error('survey mail: Cloudflare failed, using Resend: ' + e); }
  }
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.SURVEY_FROM_EMAIL || 'NuRenaissance <survey@mail.nrnszn.com>',
      to: [to], subject, reply_to: NOTIFY_EMAIL, html, text: plain,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
}
