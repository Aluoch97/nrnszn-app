// /team (Dec 6, 2026, Nick): the team's SOPs, behind a per-person sign-in. A team member signs in with their own NuRenaissance
// account (Google or e-mail link, /account); if that e-mail is in the Cloudflare variable TEAM_EMAILS (or ADMIN_EMAILS, the
// owner), /api/team hands over the list of SOPs and each SOP's text. Removing an e-mail from TEAM_EMAILS takes the access away;
// nobody shares a password, and the /admin password is never involved. The SOP text lives in sops/*.md, bundled into the server
// code by scripts/gen-sops.mjs (src/edge/sops-data.js), so it is never a public file that could be opened by its address.
import { accountsOn, currentAccount } from './accounts.js';
import { adminEmails } from './admin.js';
import { SOPS } from './sops-data.js';

const list = (v) => String(v || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
export const teamEmails = (env) => [...new Set([...list(env && env.TEAM_EMAILS), ...adminEmails(env)])];
export const teamOn = (env) => accountsOn(env) && teamEmails(env).length > 0;

const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: {
  'content-type': 'application/json;charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', vary: 'Cookie',
} });

/** GET /api/team            -> { ok, mode: 'not-set-up' | 'signed-out' | 'not-on-team' | 'ok', name?, email?, sops? }
 *  GET /api/team?sop=<slug> -> { ok, sop: { slug, title, summary, updated, body } } for a team member. */
export async function handleTeam(request, env, sops = SOPS) {
  env = env || {};
  if (request.method !== 'GET') return reply({ ok: false, message: 'Not allowed.' }, 405);
  if (!teamOn(env)) return reply({ ok: false, mode: 'not-set-up', message: 'The team page is not switched on yet.' });
  let user = null;
  try { user = await currentAccount(request, env); } catch (e) { console.error('team account', e); return reply({ ok: false, mode: 'error', message: 'Could not check your sign-in right now. Try again in a minute.' }, 503); }
  if (!user) return reply({ ok: false, mode: 'signed-out' });
  const email = String(user.email || '').toLowerCase();
  if (!teamEmails(env).includes(email)) return reply({ ok: false, mode: 'not-on-team', email });
  const slug = new URL(request.url).searchParams.get('sop');
  if (slug !== null) {
    const sop = sops.find((s) => s.slug === slug);
    return sop ? reply({ ok: true, mode: 'ok', sop: { slug: sop.slug, title: sop.title, summary: sop.summary, updated: sop.updated, body: sop.body } })
      : reply({ ok: false, mode: 'ok', message: 'That SOP does not exist (any more).' }, 404);
  }
  return reply({ ok: true, mode: 'ok', name: user.name || '', email, sops: sops.map(({ slug: s, title, summary, updated }) => ({ slug: s, title, summary, updated })) });
}
