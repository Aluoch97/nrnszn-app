// /api/mailing: the NuRenaissance mailing list (src/edge/mailing.js).
//   GET  /api/mailing                                            -> { on, lists }  (is it switched on, and the four ticks)
//   POST /api/mailing { action:'signup', email, name, lists, website }   the Services form: sends the confirm e-mail, saves nothing yet
//   POST /api/mailing { action:'confirm', e, l, n, x, t }               the confirm link (from /mailing-list): saves the person
//   POST /api/mailing { action:'prefs', e, t }                           the manage link: what this address gets
//   POST /api/mailing { action:'set', e, t, lists }                      the manage link: change the ticks (none = leave)
// Another site's page is refused (Origin must be this site), so nobody can embed the form elsewhere.
import { mailingOn, LISTS, signup, confirm, getPrefs, setPrefs } from '../../src/edge/mailing.js';

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } });
const sameSite = (request) => {
  const o = request.headers.get('origin');
  if (!o) return true;
  try { return new URL(o).host === new URL(request.url).host; } catch { return false; }
};

export const onRequestGet = ({ env }) => reply({ ok: true, on: mailingOn(env || {}), lists: LISTS });

export async function onRequestPost({ request, env }) {
  env = env || {};
  if (!sameSite(request)) return reply({ ok: false, message: 'Please use the form on nrnszn.com.' }, 403);
  let body; try { body = await request.json(); } catch { return reply({ ok: false, message: 'Bad request.' }, 400); }
  if (!mailingOn(env)) return reply({ ok: false, message: 'The mailing list is not open yet. Please try again soon.' }, 503);
  try {
    let r;
    const a = body && body.action;
    if (a === 'signup') r = await signup(env.DB, env, body, request.headers.get('cf-connecting-ip'));
    else if (a === 'confirm') r = await confirm(env.DB, env, body);
    else if (a === 'prefs') r = await getPrefs(env.DB, env, body);
    else if (a === 'set') r = await setPrefs(env.DB, env, body);
    else return reply({ ok: false, message: 'Unknown request.' }, 400);
    const { status, ...rest } = r;
    return reply(rest, r.ok ? 200 : status || 400);
  } catch (e) { console.error('mailing', e); return reply({ ok: false, message: 'Something went wrong on our side. Please try again in a minute.' }, 500); }
}
