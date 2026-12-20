// /api/google/callback: where Google sends Nick back after "Connect Google Calendar" in /admin (src/edge/google-calendar.js).
// The one-time state from /admin must match, so nobody else can link a calendar. Shows a short page and a link back to /admin.
import { finishLink, siteOrigin } from '../../../src/edge/google-calendar.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const page = (ok, msg) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Google Calendar</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:48px auto;padding:0 20px;color:#1d1528;line-height:1.5;">
<h1 style="font-size:22px;">${ok ? 'Connected' : 'Not connected'}</h1><p>${esc(msg)}</p><p><a href="/admin#clients">Back to /admin</a></p></body></html>`,
{ status: ok ? 200 : 400, headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.get('error')) return page(false, 'Google sign-in was cancelled. Nothing changed.');
  try {
    const r = await finishLink(env || {}, siteOrigin(env || {}), url.searchParams.get('code') || '', url.searchParams.get('state') || '');
    return page(r.ok, r.message);
  } catch (e) { console.error('google callback', e); return page(false, 'Something went wrong. Nothing changed. Try again from /admin.'); }
}
