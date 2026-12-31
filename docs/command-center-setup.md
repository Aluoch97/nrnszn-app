# Command Center (lite scorecard): setup, testing and rollback

What it is: a private page at **/admin/command-center** for Nick only. One question: is Tribe Link and the content around it turning into
audience growth, NuRenaissance engagement, qualified artist inquiries and profitable bookings? It shows about 15 numbers for a week
(Monday to Sunday) or a month, a follow-up list, a stream log, a weekly note and targets. The full original specification is kept as the
long-term roadmap in `docs/command-center-spec.md`; it is not a build list.

It is **switched off** until the Cloudflare variable `COMMAND_CENTER` is `1`. With it off, the live site is exactly as before: the page
says "switched off", the API answers 404, the accounts database is not changed, and Services requests are handled as before.

## What fills itself, and what you type

| Number | Where it comes from |
|---|---|
| Tribe Link streams, clips | The stream log on the page (one line per stream; clips can be filled in later) |
| YouTube views, returning viewers, net subscribers | You type them from YouTube Studio, for the same week or month (a month is its own number, never weeks added up) |
| New Soul Tribe sign-ups | You type it (Soul Vault > Settings > Soul Tribe fan list) |
| nrnszn.com visits, visits from soulnicolas.com | Automatic (the site's own cookieless counter) |
| New NuCommunity sign-ups | Automatic (the NuRenaissance mailing list) |
| New inquiries, qualified leads, bookings won, win rate, value won | Automatic, from the pipeline on each project in Admin > Clients & projects |
| Payments received | Automatic: payments recorded on client projects (cash in, deposits included) |
| Earned revenue, business expenses | You type them once a month, from your books, NuRenaissance Media only |
| Profit | Worked out: earned revenue minus expenses, shown only when both are typed |

Rules the numbers follow: an empty box is "Awaiting data", never zero (type 0 for a real zero). Win rate is wins divided by won + lost
qualified projects of the same period, and "n.a." when there were none. A week or month still in progress is never marked "Below target".
Nicólas Soul's artist income is not counted anywhere here.

**The pipeline** (Admin > Clients & projects > Edit, the "Sales pipeline" box, only when switched on): Stage (Lead, Qualified, Proposal sent,
Won, Lost), where they found us, next step and its date. Only you see it; changing a stage never e-mails the client (the client e-mail still
follows the separate Status field). With the switch on, every saved Services request becomes a Lead by itself, with the answer to "How did
you hear about us?" as its source, signed in or not. A project counts as qualified once, in the week it first reached Qualified (or further);
a Won or Lost counts once, in the week it was last decided.

**Time zone:** Central now. At the Atlanta move, open the Command Center > Reporting time zone > Eastern (Atlanta) > Save. The website visit
counter keeps its own Central day, so a visit right around midnight can land one day apart.

## Try it on a preview with its own test database (nothing touches the live data)

Cloudflare Pages keeps separate settings for **Production** (www.nrnszn.com) and **Preview** (branch addresses such as
`claude-blissful-dijkstra-258y22.nrnszn-app.pages.dev`). These steps change Preview only.

1. **Make the test database.** Cloudflare dashboard > Storage & databases > D1 SQL database > **Create**. Name: `nrnszn-preview`. Create.
   (Free plan; nothing to pay.)
2. **Point the preview at it.** Workers & Pages > **nrnszn-app** > Settings > **Bindings**. At the top, switch the environment to
   **Preview** (not Production). Add (or edit) two D1 bindings, both to `nrnszn-preview`:
   - Variable name `DB` > database `nrnszn-preview`
   - Variable name `ACCOUNTS_DB` > database `nrnszn-preview` (so luoh's real accounts are never touched)
3. **Preview-only variables.** Same page, Settings > **Variables and Secrets**, environment **Preview**:
   - `COMMAND_CENTER` (Text) = `1`
   - `ADMIN_PASSWORD` (Secret) = a NEW password of 10+ characters, used only for the preview
   - `NRN_ACCOUNT_SECRET` (Secret) = any 16+ random characters, preview only
   Do NOT add e-mail keys (`RESEND_API_KEY`, `CF_EMAIL_TOKEN`) to Preview: then nothing can e-mail a client from the preview.
4. **Redeploy the preview.** Workers & Pages > nrnszn-app > **Deployments** > the newest deployment of branch
   `claude/blissful-dijkstra-258y22` > **...** > **Retry deployment**.
5. **Open it.** `https://claude-blissful-dijkstra-258y22.nrnszn-app.pages.dev/admin/` > sign in with the preview password >
   **Open the Command Center**. You should see the week with "Awaiting data" on the YouTube numbers and zeros on the automatic ones.
6. **Try it with made-up data.** Admin > Clients & projects > Add a project with a test address like `test1@example.com`, untick "Email the
   client", set Stage, Source and a Next step. Add a payment. In the Command Center add a stream, type a few YouTube numbers, press
   "Fill in the suggested starting targets" and Save. Do not send the Services request form from the preview: it would write to the real
   NuServices sheet.

Nothing goes to production until you approve. To approve: say so, the pull request is merged, and then on **Production** add
`COMMAND_CENTER` = `1` (Text) and Retry deployment. The production pages then use the real databases, which start with no streams,
targets or pipeline stages (existing projects show as "Not in the pipeline" until you set a stage).

## Rollback

- **Switch it off:** delete the `COMMAND_CENTER` variable (or set it to `0`) and Retry deployment. The page and API close at once;
  Services requests stop becoming leads; the pipeline box disappears from Clients & projects. Nothing is deleted.
- **Remove its data too (optional):** Admin > Backups > Back up now first. Then, in D1 > the database bound as `DB` > Console:
  `DROP TABLE cc_settings; DROP TABLE cc_entries; DROP TABLE cc_targets; DROP TABLE cc_streams; DROP TABLE cc_notes;`
  and in the database bound as `ACCOUNTS_DB`: `DROP TABLE client_stage_events;`. The six pipeline columns on `client_projects`
  (`stage, source, next_step, next_due, qualified_on, decided_on`) are harmless to leave; nothing else reads them.

## Not built yet (in order, after the lite release)

1. **UTM attribution:** links with `utm_source` / `utm_campaign` (Tribe Link, YouTube descriptions, Soul Vault) counted by the visit counter,
   with a line in the privacy policy.
2. **Kazi telemetry:** Kazi (on your Mac) reporting uploads and clips so the clip count fills itself.

Not tried yet: against the real Cloudflare preview database (the session cannot reach your Cloudflare account). Tested with a real SQLite
database and synthetic data (`tests/scorecard.unit.mjs`) and in a real browser with a stand-in API (`tests/command-center.spec.ts`).
