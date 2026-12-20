// AptaFund's "Employee Job With Allocation Details" report as employee jobs, for a final payout
// (plan: plans/final-payout-from-allocation-report.md). One report row is one account code of one job; rows with the same
// employee, job name, designation, job type, start date, end date and salary are one job, and their percentages add up
// to 100. The report is run with the Primary column and the filter Job Status starts with Approved.
// The report's Allocated Amount is never read: Paid YTD always comes from the Payment Distribution Summary.
// Hourly jobs are left out. Rows that are not Approved are left out (keepAll keeps them; used only by tests).
// Pure apart from readJobAllocationFile. Nothing here is stored; the caller decides (page only unless saved).
import * as XLSX from 'xlsx';
import { findColumns, findHeaderRow, missingColumnsMessage } from './columns.js';
import { isAccountCode } from './profile.js';
import { serialToISO } from './format.js';
import { sameName } from './contractPdf.js';
import { fiscalYearOf, schoolMatches } from './reportCheck.js';
import { newContract, setField } from './contractRecord.js';

export const REPORT_NAME = 'Employee Job With Allocation Details report';

export const JOB_COLUMNS = {
  status: { names: ['Job Status'], required: true },
  name: { names: ['Display Name', 'Employee', 'Employee Name'], required: true },
  job: { names: ['Job Name'], required: true },
  designation: { names: ['Designation'] },
  fte: { names: ['FTE'], required: true },
  hours: { names: ['Hours Per Day'], required: true },
  percent: { names: ['Percentage (%)', 'Percentage', 'Percent'], required: true },
  code: { names: ['Account Code'], required: true },
  rate: { names: ['Rate'] },
  salary: { names: ['Salary'], required: true },
  start: { names: ['Start Date'], required: true },
  end: { names: ['End Date'], required: true },
  type: { names: ['Job Type'], required: true },
  workDays: { names: ['Work Days'], required: true },
  primary: { names: ['Primary'], required: true },
};

const chk = (level, id, text) => ({ level, id, text });
const text = (v) => (v == null ? '' : String(v).trim());
const num = (v) => (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v));
const toCents = (n) => Math.round(n * 100);
// A report date as YYYY-MM-DD: an Excel serial, a Date (read with cellDates) or M/D/YYYY text.
export function isoOf(v) {
  if (v instanceof Date) {
    if (isNaN(v)) return '';
    // SheetJS gives midnight UTC, or midnight local time on some readers: take the calendar day that was meant
    const utc = v.getUTCHours() === 0 && v.getUTCMinutes() === 0;
    const y = utc ? v.getUTCFullYear() : v.getFullYear(), m = (utc ? v.getUTCMonth() : v.getMonth()) + 1, d = utc ? v.getUTCDate() : v.getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return serialToISO(v);
}
const isStipendJob = (job) => /^stipend$/i.test(job);
// What the job is called on the screen and printout: a stipend by its designation.
export const jobTitle = (j) => (j.stipend ? (j.designation ? `Stipend - ${j.designation}` : 'Stipend') : j.jobName);
// Percentages that add up to 100 within the report's rounding (99.99 when a third is split three ways).
const PCT_SLACK = 0.02;

// rows: array of arrays (sheet_to_json header: 1). profile: the school's profile (account code layout), optional.
// Returns { ok, error, school, cycle, approvedFilter, jobs, left: { notApproved, hourly }, notes }.
export function readJobAllocationRows(rows, profile, { keepAll = false } = {}) {
  const at = findHeaderRow(rows || [], JOB_COLUMNS);
  if (at < 0) {
    // name the missing columns from the row that looks most like the header (the one with Account Code), if any
    const near = (rows || []).slice(0, 30).find((r) => (r || []).some((h) => /^account\s*code$/i.test(text(h))));
    const { missing, found } = findColumns(near || [], JOB_COLUMNS);
    return { ok: false, error: near ? missingColumnsMessage(`This ${REPORT_NAME}`, missing, found) : `No header row with Job Status, Display Name, Job Name, Account Code and Primary was found. This is not an ${REPORT_NAME}.`, jobs: [], notes: [] };
  }
  const { map: c } = findColumns(rows[at], JOB_COLUMNS);
  const top = rows.slice(0, at).map((r) => (r || []).map(text).filter(Boolean).join(' ')).filter(Boolean);
  const school = top[0] || '';
  const params = top.join(' ');
  const cycle = (params.match(/Cycle Name\]?:?\s*"?([^";,]+)/i) || [])[1]?.trim() || '';
  const approvedFilter = /\[?Job\s*Status\]?:?\s*(Starts With|Equals|Is)\s*"?Approved/i.test(params);
  const notes = [];
  const left = { notApproved: 0, hourly: 0 };
  const by = new Map();
  for (const r of rows.slice(at + 1)) {
    if (!r) continue;
    const name = text(r[c.name]), job = text(r[c.job]);
    if (!name || !job) continue; // blank lines and report totals
    const status = text(r[c.status]), type = text(r[c.type]);
    const row = {
      employee: name, jobName: job, designation: c.designation != null ? text(r[c.designation]) : '', status, type,
      fte: num(r[c.fte]), hoursPerDay: num(r[c.hours]), salary: num(r[c.salary]), rate: c.rate != null ? num(r[c.rate]) : null,
      workDays: num(r[c.workDays]), start: isoOf(r[c.start]), end: isoOf(r[c.end]), primary: /^(yes|y|true|1)$/i.test(text(r[c.primary])),
    };
    const key = [row.employee, row.jobName, row.designation, row.type, row.start, row.end, row.salary].join('|');
    let j = by.get(key);
    if (!j) {
      j = { ...row, stipend: isStipendJob(job), hourly: /^hourly$/i.test(type), lines: [] };
      by.set(key, j);
    }
    j.lines.push({ code: text(r[c.code]), percent: num(r[c.percent]) ?? 0 });
  }
  const jobs = [];
  for (const j of by.values()) {
    if (j.hourly) { left.hourly++; continue; }
    if (!/^approved$/i.test(j.status) && !keepAll) { left.notApproved++; continue; }
    j.title = jobTitle(j);
    j.percentTotal = Math.round(j.lines.reduce((t, l) => t + l.percent, 0) * 100) / 100;
    j.salaryCents = j.salary != null ? toCents(j.salary) : null;
    j.checks = jobChecks(j, profile);
    jobs.push(j);
  }
  if (left.notApproved) notes.push(`${left.notApproved} job(s) not Approved (Closed, New or another status) were left out. Run the report with the filter Job Status starts with Approved.`);
  else if (!approvedFilter) notes.push('This report was not run with the filter Job Status starts with Approved. Only Approved jobs are used; run it with that filter next time.');
  if (left.hourly) notes.push(`${left.hourly} hourly job(s) were left out: hourly pay is not part of a final payout.`);
  if (!jobs.length) return { ok: false, error: `No Approved salary jobs were found in this ${REPORT_NAME}.`, school, cycle, approvedFilter, jobs, left, notes };
  return { ok: true, school, cycle, approvedFilter, jobs, left, notes };
}

// The checks on one job, shown when its employee is picked.
function jobChecks(j, profile) {
  const out = [];
  const who = j.title;
  if (Math.abs(j.percentTotal - 100) > PCT_SLACK) out.push(chk('stop', 'job-percent', `${who}: its account code percentages add up to ${j.percentTotal}%, not 100%.`));
  for (const l of j.lines) {
    if (!l.code) out.push(chk('stop', 'job-code-blank', `${who}: an allocation line has no account code.`));
    else if (profile && !isAccountCode(profile, l.code)) out.push(chk('stop', 'job-code-layout', `${who}: ${l.code} does not fit this school's account code layout.`));
  }
  if (!(j.salary > 0)) out.push(chk('stop', 'job-salary', `${who}: no salary.`));
  // a stipend with no Work Days (RGS's short summer stipends) is a one-time payment; a salary job needs its days
  if (!j.stipend && !(j.workDays > 0)) out.push(chk('stop', 'job-days', `${who}: no work days.`));
  if (!j.start || !j.end) out.push(chk('stop', 'job-dates', `${who}: no start or end date.`));
  else if (j.end < j.start) out.push(chk('stop', 'job-dates', `${who}: the end date is before the start date.`));
  if (j.rate != null && j.salary > 0 && j.workDays > 0 && Math.abs(j.rate * j.workDays - j.salary) > Math.max(0.05, j.workDays * 0.005))
    out.push(chk('warn', 'job-rate', `${who}: Rate x Work Days (${(j.rate * j.workDays).toFixed(2)}) is not the Salary (${j.salary.toFixed(2)}). The daily amount used is Salary / Work Days.`));
  return out;
}

// The school and year checks for the card: null when they agree, or what to ask before loading.
// fiscalYear: the screen's key, e.g. 'FY2027'. A cycle of FY2027 or FY26-27 both mean 2027.
export function loadQuestion(report, profile, fiscalYear) {
  const asks = [];
  if (profile && schoolMatches(profile, report.school) === false) asks.push(`This report is for ${report.school}, not ${profile.name}.`);
  const want = Number(String(fiscalYear || '').match(/(\d{4})/)?.[1]);
  const got = fiscalYearOf(report.cycle);
  if (want && got && got !== want) asks.push(`This report is for ${report.cycle}, not ${fiscalYear}.`);
  return asks.length ? asks.join(' ') : null;
}

// The employees in the report, sorted, for the picker.
export const employeeNames = (report) => [...new Set((report?.jobs || []).map((j) => j.employee))].sort((a, b) => a.localeCompare(b));

// One employee's jobs: the salary job (their Primary job), the stipends, and what the user must choose.
// name: as picked (or typed: matched by first and last name). Returns { names, salaryJob, choices, stipends, checks }.
export function employeeJobs(report, name) {
  const all = report?.jobs || [];
  const exact = all.filter((j) => j.employee === name);
  const names = exact.length ? [name] : [...new Set(all.filter((j) => sameName(j.employee, name)).map((j) => j.employee))];
  const checks = [];
  if (names.length > 1) return { names, salaryJob: null, choices: [], stipends: [], checks: [chk('stop', 'job-two-names', `${names.length} employees in the report match ${name}: pick one.`)] };
  if (!names.length) return { names, salaryJob: null, choices: [], stipends: [], checks: [chk('stop', 'job-no-employee', `${name || 'This employee'} is not in the report's Approved jobs.`)] };
  const mine = all.filter((j) => j.employee === names[0]);
  const main = mine.filter((j) => !j.stipend);
  const primary = main.filter((j) => j.primary);
  let salaryJob = null, choices = [];
  if (primary.length === 1) salaryJob = primary[0];
  else {
    choices = primary.length ? primary : main;
    if (choices.length === 1) salaryJob = choices[0];
    else if (choices.length) checks.push(chk('stop', 'job-pick', primary.length ? `${names[0]} has ${primary.length} Primary jobs: pick the one for this final payout.` : `${names[0]} has no Primary job: pick the one for this final payout.`));
    else checks.push(chk('stop', 'job-none', `${names[0]} has no Approved salary job in the report (only stipends).`));
  }
  if (salaryJob) checks.push(...salaryJob.checks);
  const stipends = mine.filter((j) => j.stipend);
  for (const s of stipends) checks.push(...s.checks);
  return { names, salaryJob, choices, stipends, checks };
}

export async function readJobAllocationFile(file, profile, opts) {
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return readJobAllocationRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }), profile, opts);
}

// A report job as the calculator's contract (final payout only): every field marked "from the jobs report" ('job'), fromJob set
// so the calculation uses Salary / Work Days with no second FTE. The contract type is the confirmed or suggested Job Name + Work
// Days match (typeFor: typeForJob from jobTypes.js), or left to choose.
export function contractFromJob(job, typeFor) {
  let c = { ...newContract(), fromJob: true };
  const put = (k, v) => { if (v != null && v !== '') c = setField(c, k, v, 'job'); };
  put('name', job.employee); put('position', job.jobName); put('salary', job.salary); put('fte', job.fte); put('start', job.start); put('end', job.end);
  put('workDays', job.workDays); put('hoursPerDay', job.hoursPerDay);
  c = setField(c, 'lines', job.lines.map((l) => ({ code: l.code, percent: l.percent })), 'job');
  const t = typeFor ? typeFor(job) : null;
  if (t?.id) c = { ...setField(c, 'contractTypeId', t.id, 'job'), jobTypeHow: t.how };
  return c;
}

// A stipend job as a stipend card: continuous, the job's Salary over its own Work Days and dates, its account codes (a stipend
// split over codes keeps every line), its FTE and hours. Paid YTD stays blank: the Payment Distribution Summary fills it.
export function stipendFromJob(job) {
  // with Work Days it is paid over them, like a contract; with none (a short summer stipend) it is a one-time payment
  const oneTime = !(Number(job.workDays) > 0);
  return {
    description: job.title, kind: oneTime ? 'one-time' : 'continuous', amount: job.salary ?? '', rate: '', start: job.start || '', end: job.end || '', firstInstall: '',
    code: job.lines[0]?.code || '', lines: job.lines.length > 1 ? job.lines.map((l) => ({ code: l.code, percent: l.percent })) : null,
    jobWorkDays: oneTime ? '' : job.workDays ?? '', paid: '', fte: job.fte ?? '', jobHours: job.hoursPerDay ?? '', fromJob: true,
  };
}
