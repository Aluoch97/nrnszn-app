// The sales pipeline lives ON client projects (Dec 31, 2026, Nick: "Integrate the sales pipeline into Clients & Projects rather than
// creating a separate CRM"). A project gets a stage (lead -> qualified -> proposal -> won / lost), where the person found us, and a next
// step with a date. These fields are for Nick only: clients never see them, and changing a stage never e-mails anyone (the client e-mails
// follow the separate status field). The columns are added to client_projects (ACCOUNTS_DB) only when the Command Center is switched on.
//
// Counting rules (the honest-number rules of the Command Center spec):
//   - qualified_on is set the first time a project reaches qualified, proposal or won, and is kept (history), so a lead is counted as
//     qualified once, in the period it qualified.
//   - decided_on is set when a project becomes won or lost, and cleared if it is reopened. A decision is therefore counted once, in the
//     period it was last decided. Only qualified projects count as decisions, so a lead that was never a fit does not lower the win rate.
//   - Every stage change is written to client_stage_events (append-only).

export const STAGES = ['lead', 'qualified', 'proposal', 'won', 'lost'];
export const STAGE_LABEL = { '': 'Not in the pipeline', lead: 'Lead', qualified: 'Qualified', proposal: 'Proposal sent', won: 'Won', lost: 'Lost' };
export const OPEN_STAGES = ['lead', 'qualified', 'proposal'];
/** Where a person found us. The same list as "How did you hear about us?" on the Services request form (a test keeps the two equal). */
export const SOURCES = ['Tribe Link livestream', 'YouTube', 'Instagram', 'TikTok', 'Nicólas Soul', 'Raise the Bar', 'Renaissance Certified', 'NuDirectory', 'Google search', 'Referral from someone', 'Saw us at an event or show', 'Other'];

const COLUMNS = ["stage TEXT NOT NULL DEFAULT ''", "source TEXT NOT NULL DEFAULT ''", "next_step TEXT NOT NULL DEFAULT ''", "next_due TEXT NOT NULL DEFAULT ''",
  "qualified_on TEXT NOT NULL DEFAULT ''", "decided_on TEXT NOT NULL DEFAULT ''"];
const done = new WeakSet();
/** Adds the pipeline columns and the stage history table (additive only; safe to run again). */
export async function ensurePipeline(db) {
  if (!db || done.has(db)) return;
  for (const c of COLUMNS) {
    try { await db.prepare(`ALTER TABLE client_projects ADD COLUMN ${c}`).run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  await db.prepare(`CREATE TABLE IF NOT EXISTS client_stage_events (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, from_stage TEXT NOT NULL, to_stage TEXT NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL)`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS client_stage_events_project ON client_stage_events (project_id, at)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS client_projects_qualified ON client_projects (qualified_on)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS client_projects_decided ON client_projects (decided_on)').run();
  done.add(db);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (s) => DAY.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const rid = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Saves the pipeline fields of one project. `today` is the date in the reporting time zone. Returns {ok} or {ok:false, message}. */
export async function setPipeline(db, id, x, today, now = Date.now()) {
  x = x || {};
  await ensurePipeline(db);
  const cur = await db.prepare('SELECT stage, qualified_on, decided_on FROM client_projects WHERE id = ?').bind(String(id || '')).first();
  if (!cur) return { ok: false, message: 'That project is not there any more. Reload the page.' };
  const stage = STAGES.includes(x.stage) ? x.stage : '';
  const nextDue = clean(x.nextDue, 10);
  if (nextDue && !realDay(nextDue)) return { ok: false, message: 'The next-step date is not a real date.' };
  let q = cur.qualified_on || '', d = cur.decided_on || '';
  const changes = [];
  if (stage !== (cur.stage || '')) {
    if (['qualified', 'proposal', 'won'].includes(stage) && !q) q = today;
    d = stage === 'won' || stage === 'lost' ? today : '';
    changes.push(db.prepare('INSERT INTO client_stage_events (id, project_id, from_stage, to_stage, day, at) VALUES (?,?,?,?,?,?)').bind(rid(), String(id), cur.stage || '', stage, today, now));
  }
  changes.push(db.prepare('UPDATE client_projects SET stage=?, source=?, next_step=?, next_due=?, qualified_on=?, decided_on=?, updated_at=? WHERE id=?')
    .bind(stage, clean(x.source, 60), clean(x.nextStep, 200), nextDue, q, d, now, String(id)));
  await db.batch(changes);
  return { ok: true, stage, qualifiedOn: q, decidedOn: d };
}

/** The stage history of one project, oldest first (only Nick sees it). */
export async function stageHistory(db, id) {
  await ensurePipeline(db);
  return ((await db.prepare('SELECT from_stage AS fromStage, to_stage AS toStage, day FROM client_stage_events WHERE project_id = ? ORDER BY at').bind(String(id || '')).all()).results || []);
}

/** Follow-ups for open pipeline projects: overdue, due today, no next step yet, and the next 7 days. Titles and names only. */
export async function followUps(db, today) {
  await ensurePipeline(db);
  const rows = (await db.prepare(`SELECT id, title, client_name, stage, next_step, next_due FROM client_projects WHERE stage IN ('lead','qualified','proposal') ORDER BY next_due, updated_at DESC LIMIT 200`).all()).results || [];
  const week = new Date(Date.parse(today + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10);
  const out = [];
  for (const r of rows) {
    const when = !r.next_due ? 'none' : r.next_due < today ? 'overdue' : r.next_due === today ? 'today' : r.next_due <= week ? 'soon' : null;
    if (!when) continue;
    out.push({ id: r.id, title: r.title, clientName: r.client_name || '', stage: r.stage, stageLabel: STAGE_LABEL[r.stage], nextStep: r.next_step, due: r.next_due, when });
  }
  const order = { overdue: 0, today: 1, none: 2, soon: 3 };
  return out.sort((a, b) => order[a.when] - order[b.when] || String(a.due).localeCompare(String(b.due))).slice(0, 50);
}

/** Pipeline numbers for one period [start, end) (local dates) with created_at measured in UTC ms [a, b). */
export async function pipelineNumbers(db, { start, end, a, b }) {
  await ensurePipeline(db);
  const one = async (sql, ...args) => (await db.prepare(sql).bind(...args).first()) || {};
  const inq = await one("SELECT COUNT(*) AS n FROM client_projects WHERE stage != '' AND created_at >= ? AND created_at < ?", a, b);
  const qual = await one("SELECT COUNT(*) AS n FROM client_projects WHERE qualified_on >= ? AND qualified_on < ?", start, end);
  const dec = await one(`SELECT COUNT(*) AS n, SUM(CASE WHEN stage = 'won' THEN 1 ELSE 0 END) AS won,
      SUM(CASE WHEN stage = 'won' AND total_cents > 0 THEN total_cents ELSE 0 END) AS value, SUM(CASE WHEN stage = 'won' AND total_cents <= 0 THEN 1 ELSE 0 END) AS unpriced
    FROM client_projects WHERE stage IN ('won','lost') AND qualified_on != '' AND decided_on >= ? AND decided_on < ?`, start, end);
  const bySource = ((await db.prepare("SELECT source, COUNT(*) AS n FROM client_projects WHERE qualified_on >= ? AND qualified_on < ? GROUP BY source ORDER BY n DESC, source").bind(start, end).all()).results || [])
    .map((r) => ({ source: r.source || 'Not recorded', n: Number(r.n) }));
  return { inquiries: Number(inq.n || 0), qualified: Number(qual.n || 0), decisions: Number(dec.n || 0), wins: Number(dec.won || 0), wonValue: Number(dec.value || 0), unpriced: Number(dec.unpriced || 0), bySource };
}
