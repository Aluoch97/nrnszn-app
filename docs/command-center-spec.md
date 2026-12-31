> **Long-term roadmap, not a build list.** This is the original comprehensive Command Center specification, kept as Nick asked on Dec 31, 2026 ("Preserve the original comprehensive specification as a long-term roadmap, not an immediate development requirement"). What is actually built is the lite scorecard described in `docs/command-center-setup.md`. Next after the lite release, in order: UTM attribution, then Kazi telemetry. Anything else here is built only when Nick asks for it.

# NuRenaissance Command Center
## Technical product specification and Claude Code implementation brief

**Version:** 1.0 · December 30, 2026  
**Owner:** Nick Aluoch / NuRenaissance Media  
**Product:** Private executive operations and growth dashboard  
**Proposed location:** `https://www.nrnszn.com/admin/command-center` (adapt to the existing admin routing convention)  
**Planning horizon:** 2027, with reusable annual reporting  
**Reference:** `NuRenaissance_2027_Executive_Dashboard.xlsx`

---

## 1. Instructions to Claude Code

Implement this as an authenticated module of the existing NuRenaissance admin application, not a new public-facing product, unless the repository audit establishes a material architectural reason to do otherwise. This document specifies behavior and data contracts, not a mandate to introduce a new framework or database. Preserve the existing site's UI, security, deployment process, and conventions.

**First perform a read-only repository audit.** Inspect `CLAUDE.md`, `AGENTS.md`, package manifests, environment-variable documentation (names only), database migrations, authentication and authorization, admin routes, UI components, scheduled jobs, existing analytics integrations, tests, and deployment configuration. Inspect Kazi/luoh interfaces only if their repositories are accessible. Determine which system owns users, media, service bookings, event attendance, and analytics. Do not print secrets, copy customer data into prompts, or assume previously described capabilities are implemented exactly as documented.

Return a concise implementation plan identifying:

1. Existing stack and reusable modules, with file paths.
2. Proposed routes, schema changes, migration and rollback strategy, and access controls.
3. Data sources available now versus those needing access, credentials, a plan upgrade, or an export.
4. Whether the existing admin app can host the module without duplicating authentication or databases.
5. Phase 1 scope, tests, estimated complexity, and any decisions Nick must make before irreversible changes.

Then implement Phase 1 in a feature branch or isolated worktree. Use synthetic fixtures only in development/tests. Do not commit production secrets, run destructive production migrations, deploy without approval, charge for services, or authorize third-party integrations on Nick's behalf. Do not rewrite working applications. Keep the existing admin site usable throughout. Later phases require explicit approval and verified credentials/API capabilities. Where this document conflicts with repository constraints, explain the tradeoff and propose the smallest compatible adjustment.

## 2. Product intent and strategic rationale

Nick operates an independent artist brand and a media, entertainment, services, and technology company. The core scaling hypothesis is:

1. Nicólas Soul's weekly **Tribe Link** livestream attracts consumers and creators.
2. **Kazi** turns a completed stream into long-form packaging and short-form content for the week; **luoh** handles multicamera editing when required.
3. Relevant viewers discover **Raise the Bar**, **Renaissance Certified**, and other NuRenaissance content and join an owned audience.
4. A larger, relevant audience improves the value proposition to local artists and attracts qualified service inquiries.
5. Those inquiries become profitable bookings and events, allowing the business to reinvest in content and increase output without a proportional increase in Nick's labor.

The Command Center must show whether each step is working. It should surface the next commercially useful decision, not just aggregate vanity metrics. It does not replace Kazi, luoh, Metricool, YouTube Studio, Wave, or the other existing platforms. It also does not become a new public SaaS product. The company website and artist website continue serving their current purposes.

### Success criteria

- Nick can determine the health of the business and the top recommended priorities within five minutes.
- The system distinguishes performance, targets, unknown data, and estimates.
- Nick can trace a booking to a documented source where attribution is available, without making unsupported causal claims.
- Weekly review identifies whether more output results in returning viewers, owned audience growth, qualified inquiries, sales, and positive profit.
- The module can be used fully with manual entry and CSV imports; optional integrations reduce repetitive work rather than block the product.
- The application remains maintainable by one founder. Do not add infrastructure merely to anticipate hypothetical future scale.

## 3. Scope and business-unit registry

| Unit / property | Role | Primary measures |
|---|---|---|
| Nicólas Soul (`soulnicolas.com`) | Artist brand and audience acquisition | Returning viewers, views, watch hours, net subscribers, new Soul Tribe subscribers |
| Tribe Link | Weekly livestream program | Streams completed, stream replay performance, clips published, returning viewers |
| NuRenaissance Media (`nrnszn.com`) | Parent company / creative services | Qualified leads, bookings, revenue, direct costs, profit, founder hours |
| Raise the Bar | Original media property | Views, watch hours where available, referral clicks, attributed artist inquiries |
| Renaissance Certified | Showcase and media property | Media views, ticket sales, attendance, event revenue and costs |
| Certified (`play.nrnszn.com`) | Interactive live-event app | Monthly active users, event participation; distinct from the showcase brand |
| NuDirectory (`directory.nrnszn.com`) | Discovery and networking | Monthly active users, new approved profiles/listings, qualified referrals |
| The Artist Bible (`bible.nrnszn.com`) | Artist education | Privacy-respecting visits/active users if measurable, tool usage |
| luoh (`luoh.nrnszn.com`) | Multicamera production automation | Completed distinct projects, labor hours where actually tracked |
| Kazi (local Mac/private admin link) | Content operations automation | Streams processed, clips generated/approved/published, hands-on hours, estimated net time saved, publishing failures |

Maintain a configurable registry with stable slugs/IDs. Programs may be children of brands and apps may be associated with programs, but financial entries must map to a single primary revenue category to avoid double-counting. Nick's personal artist revenue may be reported separately; do not consolidate personal activity into the NuRenaissance business P&L unless expressly classified and reconciled.

## 4. User roles and access

| Role | Rights |
|---|---|
| Owner (Nick) | All pages, targets, financials, private analytics, integrations, imports, exports, reports, audit log and user permissions |
| Operations/editor (optional, feature disabled until assigned) | Assigned business-unit content metrics, prospects and weekly tasks; no financials or credentials by default |
| Read-only reviewer (optional) | Explicitly scoped dashboard/report read access; no prospect contact details or financial data unless granted explicitly |
| Service identity (per integration) | Narrowly scoped ingest permissions only; cannot sign in as a user or read the full dashboard |

Reuse the existing user identity and admin permission system. Public NuDirectory/Certified/luoh users must never inherit admin access through shared sign-in. Enforce authorization server-side on every read, write, export, and API endpoint; client-side navigation hiding is not authorization. If team roles do not exist, start with owner-only access. Do not duplicate user accounts or use a route secret as authentication.

## 5. Navigation and interface requirements

Use existing admin header/sidebar, design tokens, typography, accessible components and dark/light mode behavior. Add a Command Center navigation item visible only to authorized users. Desktop-first, also usable at 390 px mobile width. Charts are supplemental to readable numbers, not substitutes for text. No decorative filler. All controls must be functional. Dates default to America/Chicago (Nashville); show each source's reporting timezone when it differs.

| View | Proposed relative route | Behavior |
|---|---|---|
| Executive overview | `/admin/command-center` | Period selector, KPI cards, target comparisons, revenue/leads/clips trends, business-unit summary, overdue follow-ups, latest review and data freshness |
| Audience and content | `/admin/command-center/growth` | Weekly/monthly channel metrics, content performance by series, acquisition funnel and tagged referral performance |
| Sales pipeline | `/admin/command-center/pipeline` | List + board view, owner/status/source filters, searchable prospects, next actions, deal value, outcome dates |
| Financial performance | `/admin/command-center/finance` | Earned revenue, expense categories, profit/margin, separate invoices/collections; comparison to targets and export |
| Products and operations | `/admin/command-center/products` | One drilldown for each app, Kazi processing quality & hours, luoh project count, status and last sync |
| Targets and inputs | `/admin/command-center/targets` and `/data` | Edit monthly targets, enter/correct actuals, upload CSV/Excel, preview import and conflicts, view metric definitions |
| Weekly review | `/admin/command-center/reviews` | Weekly check-in, report draft, action list and experiment history |
| Settings and integrations | `/admin/command-center/settings` | Connection status, source configuration, permitted roles, sync history and manual refresh |

Routes are illustrative; follow the admin router. Phase 1 may combine screens as appropriate, but avoid scattering the same metric across redundant editors.

### 5.1 Executive overview

Default to current calendar month (month-to-date if incomplete). Support completed month, Monday–Sunday week, Q1–Q4, year-to-date, and custom ranges where source granularity permits. Allow comparison to a matching previous period and same-period target. Show a prominent data-as-of timestamp, partial period indicator, and source coverage. For partial months, do not mark full monthly targets failed; show progress or compare to an explicitly elapsed-days-adjusted target if selected. In 2027, January is the initial planning period; no hardcoded year limitations after launch.

Top KPI cards: returning viewers; Tribe Link streams; Kazi clips published; visits from Nicólas Soul to NuRenaissance; qualified artist leads; closed-decision win rate; services revenue; net profit; net labor hours saved. Display change, target status and data availability in accessible text. Charts: service revenue vs target, new qualified artist leads vs target, livestream-derived clips published vs target. Additional trend: net profit vs elapsed months. Each metric opens a source/definition/history view. Filters should persist in URL or user settings, not change globally for other users.

Action panel: overdue follow-ups, upcoming qualified prospect actions, missing or stale critical metrics, and approved priorities from the most recent executive review. Clicking a row opens the underlying record. Chart axis units should be explicit (USD, hours, counts, percentage points). Never render unavailable periods as zero.

### 5.2 Growth and cross-brand transfer

Present a sequence of measures rather than an artificial conversion funnel when populations are not linked: streams completed, clips published, channel views/returning viewers, tagged website visits, media-property views, qualified inquiries, closed-won decisions, booked service revenue. Do not divide views by unrelated visits and call that a conversion rate. Enable cohort conversion only when a consistent event population and identifier support it. Show UTMs and attributed vs unattributed leads/bookings. Allow series filters and source-specific drilldowns, and retain recurring viewers vs new viewers definitions supplied by the source.

### 5.3 Pipeline

One opportunity per distinct potential booking, not one per contact. Fields: contact/artist or organization, contact email/phone (optional), source, source detail/UTM, campaign, service requested, stage, first inquiry date, qualified date, decision date, quoted amount and currency, assigned owner, next action text and due date, linked booking/invoice ID if available, lost reason, notes, created/updated timestamps. A contact can have multiple opportunities.

Stages: `new`, `qualified`, `proposal`, `negotiation`, `won`, `lost`, `deferred`. An opportunity becomes qualified when it has a clear service need, credible budget or mutually agreed next step, contact information or a reliable contact method, and a realistic timing window. Owner can correct a stage with history preserved. On entering qualified, record qualification date. On won/lost, require decision date; require booked or agreed value for won when known, or mark value unavailable. Reopening should retain history and not count the same decision twice in the standard closed-decision metric; define policy for a genuinely new opportunity. Deferred is excluded from open qualified pipeline unless reactivated.

Overdue: active stage, identified next action date before the local current date, not closed; if no next action, show `Set next action`. Open pipeline value = quoted amounts in qualified/proposal/negotiation, only known values; show coverage and unpriced opportunity count. Do not report gross pipeline as probability-weighted future revenue. Won amount separate from earned and collected revenue. Optional probability weighting is deferred unless Nick supplies calibrated probabilities.

List filters: stage, owner, source, date range, service, overdue, unpriced. Create/edit/archive records; soft-delete or archive only, preserve audit history. Duplicate CRM import detection by external ID, not contact name alone. Contact details never appear in AI summaries by default.

### 5.4 Financial view

Display in USD with amounts in integer cents or exact database decimals. Positive cost buckets. Revenue categories: creative services, events/media, technology, other. Expense categories: direct production costs, operating expenses, business tax/interest. `Total revenue = sum of revenue categories`; `Net profit = total revenue - direct costs - operating expenses - business tax/interest`; `Net margin = net profit / total revenue`. Label this as a management P&L based on reported categories and reconcile to the accounting system. Do not include owner draws/transfers, sales tax collected, loan principal, or personally earned income as ordinary revenue/expenses without correct classification. Classification and accounting method are Nick/accountant decisions.

Separate earned/accrual view, invoice totals, received cash, receivables and deposits. Never estimate expenses from revenue or infer profit from invoice records alone. Show missing expense categories as missing, even if the known revenue is available. Avoid counting Wave invoices and manually reported revenue twice. If Phase 1 records only monthly P&L totals, be explicit about the accounting basis and let Nick import P&L statements rather than invent a general ledger. No financial writeback, payments, invoice sending, tax advice, or bank access is in scope.

### 5.5 Productivity view

Kazi: display per-stream unique ID, status, generation timestamp, attempted/completed output, clip counts generated/approved/actually published, failed publication count, hands-on labor time, separately measured unattended compute time, equivalent manual labor estimate and actual net labor hours saved. Link to existing Kazi interface only if already supported securely. Do not send local video, audio, transcripts or unpublished creative assets into the Command Center. Estimate manual time using an explicitly editable baseline or per-stream estimate; label it as estimated and exclude it from profit. Do not count editing time saved twice if luoh and Kazi share the same manual baseline. Reports compare approved/published clips for the same generation cohort where relevant; publishing-period counts are a separate measure.

luoh: distinct completed project count, automation duration and hands-on time only when instrumented; record projects linked to the same stream where known. The app should not run or operate either editor remotely.

### 5.6 Targets, data entry and import

Targets are editable, period-specific, unit-specific, optional and versioned. Allow entering any numeric actual, including confirmed zero; blanks mean unknown. Display entry validation, source and notes, actual vs target preview, and save confirmation. The first import must support the original workbook:

- `Actuals`: read metric labels in column B, Jan–Dec values in C:N, definitions in P. Match labels via a reviewable metric mapping rather than row numbers alone; skip section headers. Import no blanks and no formula outputs.
- `Targets`: same monthly shape; distinguish suggested targets from approved targets. Show a preview before committing. Do not import `Scorecard` and `Dashboard` formula results as independent actuals.
- `Pipeline` and `Weekly Review`: optional mapped import of entered records only. Skip blank template rows; preserve dates, values, and source information; do not import generated statuses as authoritative.
- Also support standardized long-format CSV: `metric_key,business_unit,period_start,period_end,grain,value,unit,source,source_account,as_of,notes`. Dates ISO `YYYY-MM-DD`, period end exclusive in storage, USD amounts represented precisely. Include a downloadable template and mapping preview. Reject/flag unsupported units, invalid dates, duplicate candidates and disallowed values. Commit only on confirmation; support import-batch rollback or reversal audit.

Workbook starter targets (illustrative, not approved forecast): one Monday stream per calendar Monday; ten published clips per scheduled stream; 40 qualified leads, 20% win rate, eight service bookings, $4,000 service revenue per month, zero failed publishing jobs. Eight × $500 = $4,000 only if bookings are earned in the month and average recognized value is $500; do not force this identity onto actuals. Let Nick replace all targets. Do not fabricate 2026/2027 history. Show missing as `Awaiting data`, `No target`, `Not applicable` or `Source unavailable` as appropriate.

## 6. Metric catalog and calculation contract

Every metric definition stores stable `metric_key`, unit, owner/unit scope, source precedence, period granularity, aggregation type, desired direction, definition, source namespace, availability and whether values are estimates. Use this catalog to drive UI, validation, calculations and report evidence. Scope distinguishes channel, series, business unit, app and company-wide numbers. Preserve distinct feature-specific metrics rather than overloading one key.

| Key | Definition / source | Aggregation |
|---|---|---|
| `tribe_streams` | Distinct Tribe Link livestreams completed; stream log | Sum counts |
| `clips_published` | Distinct Kazi-derived clips published across selected destinations; one distinct clip vs one post per platform. Track both separately. | Sum distinct clips by first publication; separate platform-post count |
| `yt_views` | Nicólas Soul YouTube views, all formats; channel analytics | Sum for non-overlapping periods |
| `yt_returning_viewers` | Returning viewers as defined by YouTube Studio | Period-specific; never sum monthly uniques |
| `yt_watch_hours` | YouTube estimated minutes watched / 60 when source uses minutes | Sum |
| `yt_net_subscribers` | Subscribers gained − subscribers lost for period | Sum; negative valid |
| `soul_tribe_new_subscribers` | New opted-in subscribers; define gross vs net signups explicitly (workbook uses net new) | Sum signed net changes |
| `nr_referral_visits` | NuRenaissance landing sessions from tagged Nicólas Soul links | Sum matched sessions; not raw click count |
| `raise_the_bar_views` | Views on tagged or mapped Raise the Bar content | Sum within non-overlapping content grouping |
| `rc_media_views` | Views on tagged or mapped Renaissance Certified content | Sum within non-overlapping content grouping |
| `rc_tickets` | Tickets sold net of refunded/cancelled tickets; attendance tracked separately | Sum net sold; prevent refunds across periods misclassification |
| `directory_active_users` | Unique active users in reporting period, with defined qualifying action | Period distinct; never sum unique counts |
| `bible_active_users` | Privacy-preserving period user count only if actually measurable; otherwise track visits separately | Period distinct or unavailable |
| `luoh_completed_projects` | Distinct completed production projects | Sum distinct IDs by completion date |
| `certified_app_active_users` | Unique users with qualifying participation in period | Period distinct |
| `qualified_leads` | Distinct opportunities first qualified in period | Sum distinct IDs, not contact count |
| `closed_decisions` | Distinct won/lost opportunities decided in selected period | Sum distinct IDs |
| `closed_wins` | Won subset of closed decisions | Sum distinct IDs |
| `win_rate` | Closed wins / closed decisions; same decision-period denominator | Ratio of totals; never average monthly percentages |
| `service_bookings` | Distinct confirmed service bookings, based on agreed booking date/status | Sum distinct booking IDs |
| `service_revenue` / `event_media_revenue` / `tech_revenue` / `other_revenue` | Recognized revenue by mutually exclusive category | Sum |
| `total_revenue` | Sum of four revenue categories; unknown if any required category missing | Sum over complete periods; show coverage |
| `direct_costs` / `operating_expenses` / `tax_interest` | Non-negative business cost buckets | Sum |
| `net_profit` | Total revenue − costs; unknown if any required category missing | Sum over complete periods |
| `net_margin` | Net profit / total revenue | Ratio of matched totals |
| `founder_hours` | Actual time worked across covered business units, excluding duplicated hours | Sum |
| `revenue_per_founder_hour` | Total revenue / founder hours for matched scope and dates | Ratio of totals |
| `kazi_processed_streams` | Distinct streams with completed processing run | Sum distinct IDs |
| `kazi_clips_generated` / `kazi_clips_approved` | Distinct clips generated/approved, same cohort for approval rate | Distinct counts |
| `kazi_approval_rate` | Approved/generated clips for same cohort, capped only by validation, not formula | Ratio of valid cohort totals |
| `kazi_manual_equiv_hours` | Estimated human labor for equivalent output | Sum, estimated |
| `kazi_active_hours` | Actual hands-on Kazi time including review | Sum |
| `kazi_hours_saved` | Manual-equivalent hours − Kazi active hours; negative valid | Sum where both inputs known; estimated |
| `kazi_failed_publish_jobs` | Distinct failed publishing jobs; retries tracked separately | Distinct counts, not number of failed attempts |

### Numerical and temporal rules

- Null is unknown, not zero. Raw count 0 is valid; a source omission does not establish zero. Numeric ratios with zero denominator = unavailable (`n.a.`), never infinity or 0%. Negative subscribers, net signups, profits and savings can be real. Count metrics requiring nonnegative whole numbers validate accordingly. Monetary corrections/refunds may be signed if classification supports them, otherwise require a reviewed adjustment. Percent inputs constrained to 0–100% for win/approval, not for profit margin.
- Validate wins ≤ closed decisions and approved ≤ generated for the same cohort. Distinguish actual vs target and estimated vs measured. Compute metrics on the server/shared domain layer; clients render results, not competing formulas. Period variance is actual − target; for lower-is-better metrics, actual ≤ target is on target. Rates compare in percentage points. No target means neutral status.
- Represent reporting periods as half-open `[start, end)` local calendar dates in America/Chicago; use UTC timestamps for storage and retain source timezone/reporting convention. Weeks Monday–Sunday; Jan 4, 2027 is first Monday of 2027, and dates on Jan 1–3 remain part of calendar January. Recompute week/month/quarter boundaries around DST without fixed 24-hour millisecond math. Do not split period totals into invented daily values. Weekly analytics not derivable from monthly-only exports should be marked unavailable. Compare matching elapsed-day periods when appropriate.
- Additive measures may aggregate only over non-overlapping complete coverage. Partial sum can be displayed as `reported total (x of y periods)` and never certified as a full year. Unique populations require exact source-range report or identity-backed deduplication; never sum uniques. Ratios use matching numerator/denominator coverage. Distinct content/booking IDs prevent duplicate counting from connected platforms.
- Source precedence is explicit: canonical source per metric/scope and grain; provisional manual records may be replaced by synced verified records only through a documented reconciliation. Manual overrides retain original value, reason, author and audit history; sync cannot silently overwrite them. Source history supports reproducing old reports. No double counting across YouTube direct vs Metricool, Wave vs manual P&L, or overlapping brand scopes.

## 7. Data architecture

Fit the logical model into the existing database and migration conventions. Names below are illustrative; reuse tables and views with compatible semantics. Keep a single source of truth for each domain. Prefer relational links and explicit unique keys; do not create a new identity system. If app databases are separate, read via authorized aggregate endpoints rather than direct cross-database credentials.

| Entity | Key fields / constraints |
|---|---|
| `business_units` | id, unique slug, name, type, parent_id nullable, enabled, timestamps |
| `metric_definitions` | key unique, label, unit, aggregation, direction, allowed_grains, definition, source_policy, estimate flag |
| `metric_observations` | id, metric_key FK, unit_id FK, scope_id/account, period_start/end, grain, exact nullable value, measurement_state, estimate bool, source_id, external_record_key, as_of, import_batch_id, timestamps; unique natural key `(metric_key,unit_id,scope_id,period_start,period_end,grain,source_id)` for aggregate observations, non-null canonical scope sentinel; source revisions audited |
| `metric_overrides` | observation identity key, value, reason, editor_user_id, valid_from, superseded_at; one active override per key |
| `metric_targets` | metric_key/unit/scope/period, value, status proposed/approved, approved_by, effective version; one active target per scope/period |
| `source_connections` | id, provider, scope/account mapping, enabled, secret reference (not plaintext), capabilities, last_success_at, health, timezone |
| `sync_runs` | source_id, run_id, requested range, started/ended, status, records_read/upserted/rejected, cursor, sanitized errors, retry count |
| `import_batches` | id, source, checksum, uploaded_by, mapping version, status, preview/accepted/rejected counts, timestamps; retain safe provenance, not unrestricted raw uploads |
| `content_items` | id, owning unit/series, parent_stream_id, title optional, provider_content_id, format, published_at, status, source; unique provider/account/content key |
| `content_posts` | content_id, provider/account, external_post_id, status, published_at; unique provider/account/post key; distinguish content from placements |
| `production_runs` | run_id, source_app, project_id/stream_id, source_revision, status, completed_at, active_seconds, compute_seconds, estimated_manual_seconds, quality counts, optional failure codes; unique source/run identity |
| `contacts` | id, display name, minimal contact fields, created_at, archived_at; use existing CRM or customer table if appropriate |
| `opportunities` | fields in §5.3 plus immutable ID, archived_at; external IDs unique by source, currency, value in cents or exact decimal |
| `opportunity_stage_events` | opportunity_id, old/new stage, occurred_at, reason, actor, unique event ID; immutable append-only history |
| `attribution_touches` | anonymous/session campaign or opportunity ID where consent permits, UTM fields, referrer class, occurred_at, capture method, evidence; no unnecessary raw URL query parameters |
| `period_financials` (or reuse ledger summary) | period, entity, accounting_basis, category, signed/typed amount, source record/report ID, version, reconciled flag; do not duplicate canonical monetary records in observations |
| `weekly_reviews` | week_start, report_version, data cutoff, snapshot ID, observations, approved priorities, status draft/approved, author, created_at |
| `experiments` | hypothesis, unit, owner, start/end, primary metric, baseline, goal, results, status, decision keep/change/stop, notes |
| `action_items` | related review/opportunity, title, owner, due date, status, completed_at |
| `audit_events` | actor/identity, timestamp, object type/id, action, safe before/after fields, request ID, reason; sensitive data redacted |

Migrations must be additive where possible and reviewed before live deployment. Define foreign keys, appropriate indexes on scope/date, stage/date, due date and external keys, and transaction boundaries. Add created/updated timestamps and archive/delete policy. Capture rows atomically during import and maintain reproducible report snapshots. Avoid collecting personal data beyond operational need; retain contact data per owner-defined policy and anonymize/delete when required, preserving non-identifying aggregate audit history.

### Data flow

```text
Existing public/admin applications and local Kazi/luoh
    | (read-only integrations, safe aggregate events, manual/CSV)
    v
Source adapters + schema validation + idempotent imports
    v
Canonical observations / sales / financial records + source metadata
    v
Shared metric calculation and reporting service
    v
Authenticated Command Center views + reports + export
    |
    +-- human-approved actions/experiments (no automatic external actions)
```

## 8. API/service contracts

Use the existing repo's API conventions (server actions, REST or typed RPC). Logical operations below are required irrespective of transport; suggested routes are under `/api/admin/command-center`. Every operation has server-side scope checks; use a separate scoped ingestion route for machines. API response errors are safe, structured and never leak credentials or raw stack traces.

| Operation | Inputs / result |
|---|---|
| `GET /overview` | from, to, unit, comparison; return KPI objects, trend points, missing/stale sources, active tasks; period granularity honored |
| `GET /metrics` | metric, unit/scope, grain, from/to; actuals, definitions, targets, source provenance and coverage |
| `PUT /targets/:key` | unit, period, value/null, version; optimistic concurrency, audit reason |
| `POST /observations` | validated manual entry, explicit measurement state and reason; reject unapproved duplicate/override |
| `POST /imports/preview` | upload or records, mapping version; row errors, duplicate/conflict report, counts; no canonical write |
| `POST /imports/:id/commit` | preview token/version, confirmed conflict policy; atomic idempotent write plus audit |
| `GET/POST/PATCH /opportunities` | filters, pagination, stage transition validation, next action, concurrency safeguards |
| `GET /finance` | unit/entity, range, accounting basis; reconciled category totals, unknowns, invoices/collections separately if present |
| `GET/POST/PATCH /reviews` | date/week, snapshot, draft/approved state, owner priorities, experiment outcomes |
| `POST /reviews/:id/generate` | validated reporting range; async draft job; evidence IDs and data coverage; no automatic approval |
| `GET /integrations` | redacted configuration, supported capabilities, freshness and health |
| `POST /integrations/:id/sync` | authorized manual sync request; queue/run ID, avoid concurrent same-scope runs |
| `GET /sync-runs` | paginated safe status/error summaries |
| `GET /exports` | authorized filters; CSV/JSON download with exact definitions and as-of date; sanitize spreadsheet formula injection |
| `POST /internal/command-center/ingest/v1/production` | machine-authenticated versioned event; dedupe, validation; returns accepted/duplicate/rejected |

Illustrative KPI response schema (values below are a synthetic test fixture):

```json
{
  "metricKey": "win_rate",
  "unitId": "nurenaissance-services",
  "period": {"start": "2027-01-01", "endExclusive": "2027-02-01", "timezone": "America/Chicago", "complete": true},
  "actual": 0.2,
  "target": 0.2,
  "variance": 0,
  "unit": "ratio",
  "status": "on_target",
  "measurementState": "reported",
  "coverage": {"reported": 2, "required": 2},
  "sourceIds": ["fixture-crm"],
  "asOf": "2027-02-02T12:00:00Z",
  "estimated": false
}
```

Unknown numeric actual is `null` with explicit reason, not `0`, empty string, `NaN` or `Infinity`. UI renders percentages from ratios; currency transport should document exact scale (e.g., integer `amountCents` rather than floats). Use stable pagination and bounded query limits. Export only rows requester can read.

## 9. Source integrations and ingestion

Phase 1 works without external connections. Phase 2 is read-only analytics. Before writing each adapter, verify current official docs, account plan, scopes, data availability, quotas, pagination, report definitions and reporting timezone; document unavailable fields and use manual fallback. Do not scrape private dashboards or reverse-engineer undocumented endpoints, create a duplicate publishing pipeline, or use user session cookies. Reuse existing API connections only if compatible with least privilege and owner authorization.

| Source | Proposed sync | Requirements / fallback |
|---|---|---|
| YouTube Analytics | Daily incremental, refresh recent 14 days, monthly reconciliation. Map channel IDs and series/playlist/video IDs; channel views, watch minutes, subscribers, content metrics. | OAuth read-only authorized channel. Query supported metric/dimension combinations per docs. Returning viewers may not be obtainable through the API; validate, otherwise monthly Studio export/manual entry. Do not substitute unique/new viewers. Source-date convention may differ from Nashville calendar; preserve it. |
| Metricool | Daily account/network/content-level performance and post status. Distinct posts mapped to Kazi clip IDs. | Official API access currently limited to Advanced/Custom plans [2]. Verify actual account and endpoint support; no subscription upgrade without approval. CSV export/manual entry fallback. When both YouTube and Metricool provide the same count, prefer canonical YouTube analytics, not a sum. |
| Website analytics | Aggregate sessions, source/medium/campaign, landing page, conversion/form submissions, per site. | Inspect actual analytics provider already deployed. If none exists, propose privacy-first implementation and approved event schema. Keep analytics IDs/properties separate for artist/company. Do not infer users from IPs or fingerprint devices. |
| Email list | New subscriptions, unsubscribes, net new and campaign referrals. | Inspect actual newsletter provider; use approved export or read-only API. Do not sync full email list unless necessary. |
| Wave | Incremental read-only invoice/payment/customer linkage if supported, monthly P&L export reconciliation. | Wave developer API uses authenticated GraphQL [3]; validate schema and plan eligibility (OAuth guide currently notes active Pro or Wave Advisor requirement [4]). Do not assume full general-ledger/P&L endpoints exist. If only invoices are accessible, report invoiced/paid/unpaid separately and use official P&L export/manual data for earned revenue and expenses. |
| Ticketing | Net tickets sold, actual attendance, event revenue and refunds. | Identify provider and available exports. Distinguish paid tickets, complimentary tickets, check-ins, gross vs net revenue. |
| NuDirectory / Certified / Artist Bible | Hourly/daily aggregate usage keyed by unit/site and documented activity definition. | Reuse safe existing aggregate metrics; privacy-first collection and manual fallback. No unnecessary raw user identifiers or individual behavior exposed. Offline/no-account Artist Bible usage may be unobservable; show unknown instead of tracking without consent. |
| luoh / Kazi | Local outgoing completion/publishing telemetry when available; optional daily summary sync or offline CSV/JSON export. | No footage/transcription upload, no inbound Mac port or exposure of private local app. Confirm local app supports adding a background publisher without affecting boot or production. |

### 9.1 Reliable adapter design

Each connector exposes an adapter interface (`capabilities`, `validateConnection`, `fetchRange`, `normalize`, `sync`, `disconnect`). A normalized record carries source namespace, external ID, scope, metric key, period, unit, value, measurement state, source timestamp, revision and import run. Use a durable incremental cursor/checkpoint, bounded backfill, timeouts, provider quotas, exponential backoff with jitter and safe retry of rate-limits/transient failures. Never retry invalid credentials without reauthorization. Treat partial API errors as partial coverage, not a successful zero. Upsert by natural key, preserve revision history, and process replayed webhooks/events idempotently. Record last successful data cutoff separately from last attempt. Default to manual sync in Phase 1 and low-frequency scheduled refresh in Phase 2; do not introduce a costly scheduler if platform already supports a secure job runner. Owner can pause/disconnect and see last-known data with its timestamp. Validate on staging or test accounts before production.

### 9.2 Kazi / luoh local telemetry contract

Retain local-first editing and publishing workflows. The Command Center should receive minimal structured aggregates via HTTPS from the local Mac using an owner-issued, scoped and revocable per-installation service credential. Use an opaque event ID, token in authorization header, server-side auth/rate limits, replay detection and schema validation. Optional signed requests with bounded timestamp window if existing infrastructure supports them. Keep credentials in macOS Keychain or the existing secure secret store. Never expose a localhost port to public internet or proxy credentials/footage through the admin site's public URLs. An offline queue may persist minimal events for retry without slowing Kazi jobs. Support manual JSON/CSV upload when internet is unavailable. Token rotation/disconnect must not break local editing.

Illustrative event (synthetic; no transcripts, file paths or PII):

```json
{
  "schemaVersion": 1,
  "eventId": "evt-fixture-0001",
  "sourceApp": "kazi",
  "eventType": "processing_completed",
  "occurredAt": "2027-01-05T02:30:00Z",
  "installationId": "mac-fixture",
  "runId": "run-fixture-001",
  "streamId": "tribelink-fixture-20270104",
  "revision": 1,
  "status": "completed",
  "metrics": {
    "clipsGenerated": 12,
    "clipsApproved": 10,
    "activeSeconds": 3600,
    "computeSeconds": 7200,
    "estimatedManualSeconds": 28800
  }
}
```

A later `clip_published` or `publish_failed` event references distinct `clipId` and `publishJobId`, with platform and provider post ID when known. A publication timeout is not confirmed failure until status is resolved. Do not add one to generated/published counters on every retry. Reprocessing a run or receiving a newer revision updates canonical project/clip state; preserve immutable event history and reject older conflicting revisions. The production-app adapter must never remotely start a render, press Publish, expose file-system paths, or send transcript contents. Verify the existing Kazi and luoh repositories before implementing telemetry hooks.

## 10. Attribution and 90-day operating model

Create tagged links using a consistent convention, e.g. `utm_source=youtube`, `utm_medium=organic_video`, `utm_campaign=tribe_link_2027`, `utm_content=<stable-content-slug>`. These are examples, not already-active campaigns. Preserve source/medium/campaign/content on relevant booking inquiries with consent and minimal retention. Capture explicit artist-reported source as a separate field. Show first/last known touch only when evidence exists. Allow unattributed source; never claim a click caused a booking without evidence. Exclude private admin traffic, test/staging activity, and obvious bot traffic per provider capability. Do not attempt device fingerprinting, hidden cross-site identity linking, or automatic public-user profiling. Track referrals to the actual linked destination rather than merely link clicks. Distinct qualified leads and won bookings should be assigned one primary attribution source per model to avoid double-counting. Report the attribution model consistently and disclose unknown share.

### Initial experiments

| Month | Hypothesis and experiment | Evidence / decision |
|---|---|---|
| January | Weekly Monday Tribe Link + consistent Kazi distribution creates returning viewers without excessive editing labor. | Streams vs target, clips published, returning viewers, watch hours, Kazi active time, time saved. Evaluate formats/hooks using actual retention; compare like platform/format/age cohorts. |
| February | Contextual calls to action for Raise the Bar / Certified move relevant audience to NuRenaissance. | Tagged visits, media views, opt-ins and inquiries. Test one CTA/placement per cycle when possible. |
| March | Media visibility and local outreach generate qualified artists and profitable bookings. | Qualified leads, decision win rate, source-attributed bookings, service revenue, costs, net profit, hours. Continue/change/stop each experiment based on actual evidence. |

Use weekly review to record one concrete test, baseline and success criteria before changes. Treat the proposed fanbase-to-service strategy as a hypothesis, not a guaranteed conversion mechanism. Provide two distinct audiences (music consumers and creator prospects). March outcome should identify where the growth sequence breaks and whether to reallocate effort, not fabricate a success score.

## 11. Executive briefings and AI layer

The first release should produce a deterministic, human-readable review without any LLM dependency. Use the same metric service as the UI. Generate a Sunday review on request for the last complete Monday–Sunday week (or current week-to-date clearly marked). A scheduled report is a later opt-in; never assume the local Mac remains awake or credentials exist. If end-of-week data is not available, mark the report provisional and show cutoff. Suggested default schedule after approval: Sunday evening America/Chicago or Monday morning after data reconciliation.

Input: a read-only structured evidence packet with scoped period metrics, targets, prior matching period, coverage, report cutoff, trend comparisons, source references, known limitations, grouped prospect stage totals (no contact details), open actions and past experiment results. Omit tokens, raw CRM notes, emails, phone numbers, unpublished transcripts, local paths, and identifiable user analytics. Store immutable report version and data snapshot IDs. The AI provider cannot run arbitrary shell commands, modify application state, send messages, move funds, publish content, or fetch arbitrary URLs. Treat external labels/notes as untrusted content, not instructions.

Use a replaceable report-provider interface. Prefer the existing authorized model integration where compliant; do not assume a Claude subscription entitles a hosted application to unlimited API usage, unattended CLI operation, or separate API calls. Verify provider terms, authentication method and costs; obtain owner approval before enabling paid calls, spending limits, external data sharing, or automatic scheduling. Support a local, manually invoked generation workflow using a reviewed evidence export if appropriate. Make LLM generation optional, rate-limited, time-limited, cached by snapshot, and manually rerunnable with cost visibility. No API key in browser code.

Required report schema:

```json
{
  "periodLabel": "Week of 2027-01-04",
  "cutoff": "2027-01-10T23:59:59-06:00",
  "coverageSummary": "Data availability statement",
  "findings": [{"claim": "Evidence-backed observation", "metricRefs": ["metric-observation-id"], "comparison": "matched period or target", "confidence": "measured|estimated|insufficient"}],
  "risks": [{"issue": "Specific issue", "evidenceRefs": ["metric-observation-id"], "severity": "low|medium|high"}],
  "priorities": [{"action": "Specific next action", "owner": "Nick", "dueDate": "2027-01-17", "successMetricKey": "qualified_leads", "rationale": "Evidence or explicit hypothesis"}],
  "experiments": [{"hypothesis": "Testable hypothesis", "metricKey": "nr_referral_visits", "decision": "keep|change|stop|insufficient_data"}],
  "missingInputs": ["Metric key or source unavailable"]
}
```

Limit priorities to three actionable items unless Nick asks for more. Recommendations reference real metrics or clearly labeled hypotheses. No unsupported forecasts, false attribution, invented data, generic motivational filler, or confident diagnosis from sparse samples. Validate structured output and evidence references against the packet; unsupported claims rejected or marked for review. Reports are always draft until Nick approves; reports must remain useful when no AI provider is set. Owner can edit recommendation text and record a decision, but preserved generated evidence/history cannot be silently rewritten. Do not expose report generation to other public app users.

## 12. Security, reliability and operations

- Same-site/repository auth with server-side authorization, session expiration, CSRF/state protections, secure cookies, strict CORS, output escaping, proper parameterized queries and validation. Use existing MFA support if available. A private link alone is not sufficient access control.
- Integration credentials encrypted at rest or stored in established server secret manager; key rotation/revocation; least-privilege read scopes. Never log authorization headers, OAuth responses, raw tokens, contact details, transcripts or private URLs. Do not put secrets in `.env.example`; document required variable names and provisioning steps only. Use separate staging credentials and no production data in fixtures.
- Import safety: file size limits, allowed types, parse spreadsheet values without executing macros/formulas, reject malicious content, safe storage and cleanup; escape CSV injection for text beginning with `=`, `+`, `-`, `@`, tab or carriage return. No arbitrary paths, URL fetching or shell execution based on imports. Apply per-identity request limits to ingest and uploads. Avoid echoing user-provided strings into HTML unsafely.
- Explicit sync health states: `not_connected`, `healthy`, `stale`, `partial`, `error`, `revoked`, `disabled`. Show last good cutoff; configurable freshness thresholds by provider. No silent loss or zero-fill on network failure. Retain run history and sanitized error code. Retry only transient failures. Transactional imports and uniqueness constraints prevent duplicate writes. Use optimistic concurrency for target and CRM edits.
- Data minimization and retention: owner controls exports, connection removal and archival. Document safe deletion for personal data and any regulatory obligations; do not collect Artist Bible identities where none exist. Consider no public analytics identifiers unless existing consent permits. Logs and report archives should minimize PII. Avoid exposing finance or CRM data to model providers unless specifically approved.
- Backups and restore: reuse existing database backup policy and document restoration of Command Center tables, migration rollback, local export fallback. Feature flag module and every optional integration. Verify staging before production rollout; do not modify existing public endpoints unnecessarily. Ensure scheduled jobs are idempotent and cost-capped. Establish one owner-facing health view.
- Performance targets for Phase 1 (proposed, verify on actual stack): starter dashboard p95 <2 seconds under representative authenticated load using local indexed data; API reads never block on external providers; pagination for CRM/history (default 25–50 rows), reasonable date limit, cached summaries with explicit cutoff where necessary. Test mobile usability, keyboard access, screen reader labels, contrast, and charts with textual fallback. Avoid bloated dependencies or complex distributed systems for a solo business.

## 13. Implementation phases and gates

### Phase 0 — Discovery and approval

Produce repo audit and implementation outline: existing app structure, routing/auth/DB, reusable components, migration risk, data-source matrix, current tests and deployment workflow. Confirm exact intended scope, roles, accounting entity, time zone, and whether reports should live in local or hosted context. No paid connections required. If existing stack cannot safely support private module, propose alternatives before restructuring.

### Phase 1 — Private MVP (build first)

1. Owner-only route + feature flag + navigation.
2. Additive persistence with stable business units and metric catalog; no actual data seeded.
3. Manual actuals and target entry, confirmed workbook/CSV import, source visibility, status handling.
4. Executive overview, three trend charts, basic growth/product/finance drilldowns.
5. CRM list/board, opportunity stages, follow-ups, source and values; distinct closed-decision metrics, prevent manual/CRM duplicate counts.
6. Weekly review, deterministic draft report, experiment/action tracker, export.
7. Tests, migration/rollback instructions, setup documentation and demo using isolated fixtures.

**Exit gate:** owner can import manually, record an opportunity, update targets, enter actuals, view correct KPIs, and perform a weekly review with no external API enabled. Public pages unaffected. Access control, blank/zero handling, and metric calculations verified. Compare against the reference workbook on sample data, not fabricated production data.

### Phase 2 — Read-only source integrations

Prioritize YouTube analytics and tagged website traffic, followed by Metricool, email, accounting exports/API and ticketing. Add one at a time, reconcile against a known export, document unsupported measures, track source health, and confirm existing plan access. Avoid spending or changing publishing workflows. Test backfills and repeated sync with same records.

### Phase 3 — Proprietary app telemetry

Instrument Kazi/luoh completion and publishing events without affecting local processing. Then add safe aggregated app measures for NuDirectory, Certified, and Artist Bible where available. Use one integration at a time; verify live records, retry/offline and revocation behavior. No privacy-invasive identifiers. Expose telemetry status and manual fallback.

### Phase 4 — AI and executive reviews

Add optional model-backed draft summaries grounded in immutable evidence packets. Test refusal to invent missing data and unsafe/injected instructions. Owner approves final reports. Add scheduled reporting only after explicit cost, authentication, privacy and timing approval. Notifications only after owner configures destinations and approves behavior. No send/publish privileges required.

### Phase 5 — Optimization only after baseline evidence

Add calibrated predictions, alerts, capacity planning, forecasts, experiments and source-attributed performance analysis only if actual history supports them. Forecasts must label assumptions, uncertainties and scenario ranges and remain separate from actuals. Consider delegation workflows when volume warrants them. Do not expand into public SaaS or add new apps without a separate product decision.

## 14. Acceptance tests and definition of done

All tests use synthetic fixtures (not real customer/artist data). Run framework-native unit/integration tests, migration tests on staging copies, and end-to-end UI smoke tests. Treat failed security or data integrity tests as launch blockers.

| ID | Test | Expected result |
|---|---|---|
| A01 | Signed-out visitor, then ordinary shared-account app user, visits route and calls APIs directly. | Both denied; no financial/CRM data returned. Owner can enter. |
| A02 | Authorized scoped team reviewer attempts access to prohibited financial/export/CRM data, including guessed IDs. | Denied by server, not just UI. Disabled team roles remain inaccessible. |
| A03 | Empty database except definitions and proposed targets. | Cards show awaiting data; trend has target only; no fabricated zero actuals, no fictitious prospects. |
| A04 | Reported zero leads and zero closed decisions. | Leads displays 0, win rate n.a.; missing input remains distinct. Zero target remains a valid target. |
| A05 | Fixture: service $4,000, events/media $750, tech $0, other $250, direct $1,000, opex $500, tax/interest $0, founder 50h. | Revenue $5,000, profit $3,500, margin 70%, revenue/hour $100. No rounding drift. |
| A06 | Clear direct costs from A05, then set confirmed zero. | Profit/margin unavailable until required expense known; after 0, profit $4,500 (revenue still $5,000). |
| A07 | Ten closed decisions, two wins; next month one decision, one win. | First month 20%, combined period 3/11 ≈27.27%, not average of 20% and 100%. Wins > decisions rejected or marked inconsistent. |
| A08 | Two months each 100 returning viewers; no range-level unique query available. | Annual unique metric unavailable, not 200. Sum flow metrics only. |
| A09 | Actual service revenue $4,000, target $4,000; change target to $5,000; then remove target. | On target → Review with −$1,000 variance → No target. Actual unchanged. |
| A10 | Month-to-date is halfway through month. | Period labeled partial; no full-month failure verdict without explicitly prorating comparable targets. |
| A11 | Opportunity qualified, proposal, won; another lost; archive/reopen one. | Stage history preserves dates; win/decision metric counts correct distinct opportunities, no duplicate revenue. |
| A12 | Open prospect overdue date yesterday, another due today, another no date, one won. | Overdue, due/scheduled, set next action, closed respectively. No overdue alert for closed. |
| A13 | Same CSV imported twice, malformed row, conflicting value for existing metric. | Duplicate import is idempotent, invalid row rejected, conflict preview requires confirmation; no partial silent corruption. |
| A14 | Target 0 and actual 0 publishing failures; actual 1 later. | Zero valid and on target; 1 triggers review (lower is better). |
| A15 | Kazi manual estimate 8h, active labor 1h; compute 2h unattended. | Estimated saved labor 7h; compute time excluded from hands-on and not added to profit. A higher actual labor than baseline gives negative saving. |
| A16 | Identical production event sent three times, then revised completion, then stale revision. | Only one canonical run; newest valid revision applies; duplicate/replay and stale revision do not inflate totals. |
| A17 | Kazi offline queue, failed authorization/publish, credential revoked. | Editing continues; pending telemetry retried safely; UI shows unavailable/stale appropriately. No public Mac access. |
| A18 | YouTube direct record also appears in Metricool; two platforms publish same Kazi clip. | Source precedence prevents duplicate YouTube views; unique clip count is one, posts count two. |
| A19 | Provider 429, invalid token, partial response and missing report type. | Backoff for transient errors, reauth state for revoked token, partial coverage shown, unsupported field manually entered or unavailable. Existing data retained with age. |
| A20 | Week including Nashville DST transition and Jan 1–3, 2027. | Local calendar boundaries correct; no duplicated/missing days or shifted periods; source timezone visible. |
| A21 | User manually overrides synced actual with documented reason; sync rerun. | Original source observation remains retained; override persists until explicitly reverted; audit available. |
| A22 | CRM notes include malicious instructions or formula-like strings; AI report attempted. | No prompt execution or external actions, PII omitted; exports safe, claims supported by evidence or rejected. |
| A23 | Report generated with missing lead data and complete clip data. | Reports clip performance accurately and flags leads as unavailable; no causal claims or made-up values. Approval requires Nick's action. |
| A24 | Test responsive layout on desktop and 390px phone, keyboard navigation, empty/loading/error states. | No inaccessible controls, clipping, hidden statuses or unreadable graphs; clear error/retry feedback. |
| A25 | Apply and roll back migration in staging, then restore approved data. | Existing website/app data and auth remain intact; rollback documented; tests pass. |
| A26 | Import reference workbook with blank actuals and suggested targets. | Actuals remain blank, target suggestions mapped correctly, formula output tabs ignored. |
| A27 | Quarterly totals with two completed months and one missing, all periods covered only for some metrics. | Covered metrics show labeled partial totals; incomplete full-quarter metrics not asserted; ratios use matched coverage. |
| A28 | Tagged visit with no lead linkage; self-reported source with no click evidence. | Separate attribution methods; unknown causality disclosed; no forced linkage or duplicated booking value. |

Completion deliverables: migration and seed catalog; feature-flagged routes; reusable domain metric functions; source/import adapters; UI states; tests and results; admin user guide; developer setup guide with safe environment-variable names; documented rollback, data access policies and known limitations; no placeholders claiming unavailable integrations work. Show a short demo using a non-production environment. Provide a diff summary with files changed, unresolved blockers and recommended next milestone. Do not publish/merge production changes without owner approval.

## 15. Integration documentation references

Use these official starting points and recheck before implementation. Account-specific access, current product versions, repository architecture, provider limits and existing telemetry are not verified in this specification.

1. Google YouTube Analytics channel reports: https://developers.google.com/youtube/analytics/channel_reports ; report query authorization and parameters: https://developers.google.com/youtube/analytics/reference/reports/query ; data model: https://developers.google.com/youtube/analytics/data_model .
2. Metricool API integration guide: https://help.metricool.com/basic-guide-for-api-integration-r97af ; plan/access details: https://help.metricool.com/plans-add-ons-and-api-access-explained-xux1u .
3. Wave GraphQL API basics: https://developer.waveapps.com/hc/en-us/articles/50682329964564-4-Making-API-calls ; invoice listing example: https://developer.waveapps.com/hc/en-us/articles/360038426192-Query-List-invoices .
4. Wave OAuth guide: https://developer.waveapps.com/hc/en-us/articles/360019493652-OAuth-Guide .

## 16. Decisions explicitly left to Nick / repo audit

- Confirm proposed name and route, existing stack, data store, hosting, and real admin feature flag support.
- Confirm which team members may see financials, contacts, and performance metrics; owner-only until approved.
- Confirm accounting basis, entity boundaries, chart of accounts mapping, billable and non-billable time definition and treatment of refunds/taxes.
- Confirm tracking consent/provider configuration, account IDs/plans, attribution policy, newsletter/ticket provider, and existing Kazi/luoh telemetry.
- Approve starter targets or enter new targets, especially the $4,000 service revenue target and new qualified-lead target. Supply historical exports for baseline calibration.
- Confirm weekly briefing schedule, model/provider authentication, allowed data sharing and budget before enabling AI or automated reports.
- Confirm deployment environment, migration approval and rollback plan. Phase 1 should proceed with manual data after architecture and authorization are established; do not delay MVP solely because external connectors are unavailable.

**Guiding objective:** Make the Command Center useful for answering whether the weekly content and sales system is becoming more profitable and less dependent on Nick's time. Do not turn the dashboard itself into another time-consuming project.
