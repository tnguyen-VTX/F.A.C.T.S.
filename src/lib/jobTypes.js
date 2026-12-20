// Which contract type a job in the Employee Job With Allocation Details report is on (plan:
// plans/final-payout-from-allocation-report.md, step 2). One Job Name can be on more than one contract type (an Educational
// Assistant on a 198-day or a 203-day calendar), so a Job Name AND its Work Days together point to one contract type. The user
// confirms each pair once; the match is saved in the school's Payroll setup as `rules.jobTypes` (key "job name|work days").
// Only the job name and its day count are kept: never an employee name or pay. Stipends follow the employee's main job. Pure.
import { normTitle } from './positionReport.js';

export const jobKey = (jobName, workDays) => `${String(jobName ?? '').trim()}|${workDays ?? ''}`;
// "Teachers" in a report and "Teacher" in the positions are the same title
const same = (x) => normTitle(x).replace(/s$/, '');
const aliasDays = (days, aliases) => (days == null ? null : Number((aliases || {})[String(days)] ?? days));

// The main jobs' Job Name and Work Days pairs in a report: [{ key, jobName, workDays, jobs }], in report order (stipends
// left out: they follow the employee's main job). jobs counts the jobs, for the screen; no names are given.
export function jobPairs(report) {
  const by = new Map();
  for (const j of report?.jobs || []) {
    if (j.stipend) continue;
    const key = jobKey(j.jobName, j.workDays);
    if (!by.has(key)) by.set(key, { key, jobName: j.jobName, workDays: j.workDays, jobs: 0 });
    by.get(key).jobs += 1;
  }
  return [...by.values()];
}

// A suggestion for one pair, or null; nothing else is guessed:
// 1. a position of the school with that title (Payroll setup, Positions) that has a contract type;
// 2. a contract type with that name;
// 3. the one contract type whose declared days are the job's Work Days (after aliases such as 191=190).
// A job that started or ends mid-year has fewer days than its calendar, so only 1 and 2 can suggest its type.
export function suggestJobType(setup, jobName, workDays) {
  const types = setup?.contractTypes || [];
  const has = (id) => types.some((t) => t.id === id);
  const n = same(jobName);
  if (n) {
    const pos = [...new Set((setup?.positions || []).filter((p) => same(p.title) === n && has(p.contractTypeId)).map((p) => p.contractTypeId))];
    if (pos.length === 1) return { id: pos[0], how: 'position' };
    const byName = types.filter((t) => same(t.name) === n || same(t.id) === n);
    if (byName.length === 1) return { id: byName[0].id, how: 'name' };
  }
  const d = aliasDays(workDays, setup?.rules?.dayAliases);
  const byDays = d == null ? [] : types.filter((t) => Number(t.declaredDays) === d);
  if (byDays.length === 1) return { id: byDays[0].id, how: 'days' };
  return null;
}

// The contract type for one job: the pair the user confirmed (how: 'confirmed'), else the suggestion, else null.
export function typeForJob(setup, job) {
  const set = (setup?.rules?.jobTypes || {})[jobKey(job?.jobName, job?.workDays)];
  if (set && (setup?.contractTypes || []).some((t) => t.id === set)) return { id: set, how: 'confirmed' };
  return job ? suggestJobType(setup, job.jobName, job.workDays) : null;
}

// The setup with one pair confirmed (id) or forgotten (id empty). Returns a new setup; the old one is not changed.
export function setJobType(setup, key, id) {
  const rules = { ...(setup?.rules || {}) };
  const map = { ...(rules.jobTypes || {}) };
  if (id) map[key] = id; else delete map[key];
  return { ...setup, rules: { ...rules, jobTypes: map } };
}

// The confirmed pairs, for the Payroll setup list: [{ key, jobName, workDays, typeId, ok }]; ok is false when the contract type
// it points to is no longer in the setup (it must be chosen again).
export function savedJobTypes(setup) {
  const types = setup?.contractTypes || [];
  return Object.entries(setup?.rules?.jobTypes || {}).map(([key, typeId]) => {
    const i = key.lastIndexOf('|');
    const days = key.slice(i + 1);
    return { key, jobName: key.slice(0, i), workDays: days === '' ? null : Number(days), typeId, ok: types.some((t) => t.id === typeId) };
  }).sort((a, b) => a.jobName.localeCompare(b.jobName) || (a.workDays ?? 0) - (b.workDays ?? 0));
}
