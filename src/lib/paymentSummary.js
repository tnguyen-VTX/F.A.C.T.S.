// Reads AptaFund's Payment Distribution Summary Report (.xlsx): one block per employee job, a row per pay period.
// Paid YTD for a job = the sum of its Actuals. Checks each block against its Sub Total and Remaining column.
// Money is whole cents; dates are ISO strings. Pure: no DOM, no storage.
import * as XLSX from 'xlsx';
import { toIso } from './paySchedule.js';
import { toCents } from './prorate.js';

export const READ_OPTS = { cellDates: true };

const text = (v) => (v == null ? '' : String(v).trim());
const num = (v) => (typeof v === 'number' ? v : v == null || v === '' ? null : Number(String(v).replace(/[$,]/g, '')));
const cents = (v) => { const n = num(v); return n == null || isNaN(n) ? null : toCents(n); };
const money = (c) => (c / 100).toFixed(2);

// "Accounting Cycle: FY26-27; ...; Employee: Last, First; Job/Addenda: [All]; ..." to { key: value }
function parseParams(line) {
  const out = {};
  // "Employee: Last, First" holds a comma, so split on semicolons only
  for (const part of line.split(';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export function readPaymentSummary(ws) {
  if (!ws || !ws['!ref']) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const warnings = [];
  const head = rows.slice(0, 4).map((r) => text(r[0]));
  const isJobHead = (r) => text(r[0]) === 'Employee' && /^job/i.test(text(r[1]));
  if (!rows.some(isJobHead) || !head.some((h) => /payment distribution summary/i.test(h))) return null;
  const params = parseParams(head.find((h) => /accounting cycle/i.test(h)) || '');
  const result = { school: head[0], cycle: params['Accounting Cycle'] || '', payrollCycle: params['Payroll Cycle'] || '', params, createdOn: params['Created On'] || '', jobs: [], warnings };

  let job = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (isJobHead(r)) {
      const d = rows[i + 1] || [];
      job = {
        employee: text(d[0]), job: text(d[1]), ordinal: num(d[2]), plan: text(d[3]), department: text(d[4]), site: text(d[5]), type: text(d[6]), category: text(d[7]),
        periods: [], subtotal: null,
      };
      result.jobs.push(job);
      i += 1;
      continue;
    }
    if (!job) continue;
    const label = text(r[0]);
    if (/^sub\s*total$/i.test(label)) { job.subtotal = { expenditure: cents(r[5]), actuals: cents(r[6]) }; continue; }
    if (/^grand\s*total$/i.test(label)) { result.grand = { expenditure: cents(r[5]), actuals: cents(r[6]) }; continue; }
    const payDate = toIso(r[1]);
    if (payDate && label && label !== 'Payroll Period') {
      job.periods.push({ period: label, payDate, payableDays: num(r[2]), contractDays: num(r[3]), expenditure: cents(r[5]), actuals: cents(r[6]), remaining: cents(r[7]) });
    }
  }

  for (const j of result.jobs) {
    const where = `${j.employee} / ${j.job} (job ${j.ordinal})`;
    j.salaryCents = j.periods.reduce((s, p) => s + (p.expenditure || 0), 0); // what the plan pays over the year
    j.paidYtdCents = j.periods.reduce((s, p) => s + (p.actuals || 0), 0);
    const paid = j.periods.filter((p) => p.actuals > 0);
    j.paidThrough = paid.length ? paid[paid.length - 1].payDate : null;
    j.lastPeriodPaid = paid.length ? paid[paid.length - 1].period : null;
    j.remainingCents = j.salaryCents - j.paidYtdCents;
    if (!j.periods.length) { warnings.push(`${where}: no pay periods found.`); continue; }
    if (j.subtotal) {
      if (j.subtotal.actuals !== j.paidYtdCents) warnings.push(`${where}: the periods add up to ${money(j.paidYtdCents)} paid but the report's Sub Total says ${money(j.subtotal.actuals)}.`);
      if (j.subtotal.expenditure !== j.salaryCents) warnings.push(`${where}: the periods add up to ${money(j.salaryCents)} planned but the report's Sub Total says ${money(j.subtotal.expenditure)}.`);
    } else warnings.push(`${where}: no Sub Total row, so the block could not be checked.`);
    // Remaining should be the plan total less everything paid up to that row
    let cum = 0, bad = null;
    for (const p of j.periods) {
      cum += p.actuals || 0;
      if (p.remaining != null && p.remaining !== j.salaryCents - cum) { bad = p; break; }
    }
    if (bad) warnings.push(`${where}: Remaining on ${bad.period} (${money(bad.remaining)}) does not equal the plan total less paid to that point.`);
    if (j.periods.some((p) => /^peroid/i.test(p.period))) j.periods.forEach((p) => { p.period = p.period.replace(/^peroid/i, 'Period'); }); // the report's own typo
  }
  if (result.grand) {
    const a = result.jobs.reduce((s, j) => s + j.paidYtdCents, 0);
    if (result.grand.actuals != null && result.grand.actuals !== a) warnings.push(`The Grand Total paid (${money(result.grand.actuals)}) does not equal the jobs added up (${money(a)}).`);
  }
  if (!result.jobs.length) warnings.push('No employee jobs found.');
  return result;
}

export function readPaymentSummaryWorkbook(buf) {
  const wb = XLSX.read(buf, READ_OPTS);
  for (const n of wb.SheetNames) { const r = readPaymentSummary(wb.Sheets[n]); if (r) return r; }
  return null;
}

// Which job's Paid YTD to use. Exact match on employee name and job title (names are "Last, First"); never a guess.
// Returns { job } for one match, or { choices } when several jobs fit, or { none: true }.
export function findJob(summary, { employee, job, ordinal } = {}) {
  const norm = (s) => text(s).toLowerCase().replace(/\s+/g, ' ');
  let list = summary.jobs.filter((j) => !employee || norm(j.employee) === norm(employee));
  if (ordinal != null) list = list.filter((j) => j.ordinal === ordinal);
  if (job) list = list.filter((j) => norm(j.job) === norm(job));
  if (list.length === 1) return { job: list[0] };
  return list.length ? { choices: list } : { none: true };
}

// A final payout's stipends against the employee's stipend jobs in the report: a continuous stipend takes the job whose plan total is its
// amount (each job once, in report order). Returns one job or null per stipend, in the stipends' order.
export function matchStipendJobs(stipends, jobs) {
  const used = new Set();
  return (stipends || []).map((s) => {
    const cents = Math.round(Number(s.amount) * 100);
    if ((s.kind !== 'continuous' && s.kind !== 'one-time') || !(cents > 0)) return null; // hourly is paid as hours come in
    const j = (jobs || []).find((x) => !used.has(x) && x.salaryCents === cents);
    if (j) used.add(j);
    return j || null;
  });
}

// Paid YTD may never be more than the pro-rated salary; if it is, research it. Cents in, a message or null out.
export function paidYtdCheck(paidYtdCents, proratedCents) {
  return paidYtdCents > proratedCents
    ? `Paid YTD (${money(paidYtdCents)}) is more than the pro-rated salary (${money(proratedCents)}). Research before using this.`
    : null;
}

// The Payment Distribution Summary counts "Contract Days" in each pay period. Compare them with the days this calculation counts
// from the work calendar between the contract's first and last day. periods: the pay schedule's rows for the job's pay calendar
// [{ no, from, thru, payDate }]; countDays(from, to) counts calendar work days. Returns the periods that differ.
export function compareReportDays(reportPeriods, periods, countDays, { start, end }) {
  const out = [];
  for (const rp of reportPeriods || []) {
    const sp = (periods || []).find((q) => q.payDate === rp.payDate);
    if (!sp || !sp.from || sp.from > end) continue; // a period after the last day holds only the days the contract planned
    const from = sp.from < start ? start : sp.from, to = sp.thru > end ? end : sp.thru;
    const mine = from > to ? 0 : countDays(from, to);
    if (Number(rp.contractDays || 0) !== mine) out.push({ period: rp.period, payDate: rp.payDate, report: Number(rp.contractDays || 0), mine });
  }
  return out;
}
