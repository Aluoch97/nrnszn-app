// /api/command-center: the owner-only API behind /admin/command-center (see scorecard.js).
//
//   Every call: the Command Center must be switched on (COMMAND_CENTER = "1"; otherwise 404 and no data) and carry the /admin session
//   token (Authorization: Bearer <token>; otherwise 401). A NuRenaissance account cookie alone never gets in: the token is only handed
//   out by /api/admin (password, or an account whose e-mail is in ADMIN_EMAILS).
//   GET  ?grain=week|month&start=YYYY-MM-DD        the scorecard for that period (today's week when no start).
//   POST {action:'entries-save', grain, start, values:{key: "12" | ""}}     typed numbers ("" = unknown, "0" = zero)
//   POST {action:'targets-save', grain, from, values:{key: "10" | ""}}     targets in force from that period on ("" = no target)
//   POST {action:'stream-save', stream:{id?, day, clips, title}} | {action:'stream-delete', id}
//   POST {action:'note-save', week, note:{happened, priorities:[3]}}
//   POST {action:'zone-save', zone}
import { adminReady, verifyToken } from './admin.js';
import { hasDb } from './db.js';
import { ccOn } from './cc-flag.js';
import { scorecard, saveEntries, saveTargets, saveStream, deleteStream, saveNote, saveZone } from './scorecard.js';

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

async function gate(request, env) {
  if (!ccOn(env)) return reply({ ok: false, off: true, message: 'The Command Center is switched off.' }, 404);
  if (!adminReady(env)) return reply({ ok: false, message: 'Admin sign-in is not set up.' }, 503);
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || !(await verifyToken(env, token))) return reply({ ok: false, message: 'Please sign in again.' }, 401);
  return null;
}

export async function commandCenterGet({ request, env }) {
  env = env || {};
  const stop = await gate(request, env); if (stop) return stop;
  const url = new URL(request.url);
  try { return reply(await scorecard(env, url.searchParams.get('grain'), url.searchParams.get('start') || '')); }
  catch (e) { console.error('command center', e); return reply({ ok: false, message: 'The numbers could not be worked out right now. Try again in a minute.' }, 502); }
}

export async function commandCenterPost({ request, env }) {
  env = env || {};
  const stop = await gate(request, env); if (stop) return stop;
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ ok: false, message: 'Not allowed from another site.' }, 403);
  let body; try { body = await request.json(); } catch { return reply({ ok: false, message: 'That request was not readable.' }, 400); }
  if (!hasDb(env)) return reply({ ok: false, message: 'The site database is not connected here, so nothing can be saved (see docs/command-center-setup.md).' }, 503);
  const db = env.DB, a = body && body.action;
  try {
    const out = a === 'entries-save' ? await saveEntries(db, body.grain, body.start, body.values)
      : a === 'targets-save' ? await saveTargets(db, body.grain, body.from, body.values)
      : a === 'stream-save' ? await saveStream(db, body.stream)
      : a === 'stream-delete' ? await deleteStream(db, body.id)
      : a === 'note-save' ? await saveNote(db, body.week, body.note)
      : a === 'zone-save' ? await saveZone(env, body.zone)
      : { ok: false, message: 'Unknown action.' };
    return reply(out, out.ok ? 200 : 400);
  } catch (e) { console.error('command center save', e); return reply({ ok: false, message: 'Nothing was saved: the database did not answer. Try again.' }, 502); }
}
