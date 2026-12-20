import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { readCalendarWorkbook, READ_OPTS } from '../src/lib/calendarFile.js';
import { readPayScheduleWorkbook, READ_OPTS as PO } from '../src/lib/paySchedule.js';
import { colorMapFor, applyCalendarTab, applyPaySchedule, autoPayCalendars, setContractType } from '../src/lib/payrollSetupBuild.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { calculate } from '../src/lib/proratedCalc.js';
import { readPaymentSummaryWorkbook } from '../src/lib/paymentSummary.js';
import { readJobAllocationRows, employeeNames, employeeJobs, contractFromJob, stipendFromJob } from '../src/lib/jobAllocationReport.js';
import { typeForJob } from '../src/lib/jobTypes.js';
import { gilbertPreset } from '../src/lib/profile.js';

// Real Gilbert files (git-ignored): a fixed-term teacher whose contract salary is the term total. The calculator's new-hire plan must
// equal the plan AptaFund first held for the job (the report's first period's remaining amount is that original plan total).
const CAL = 'fixtures/gsc-work-calendars-fy2027.xlsx', PAY = 'fixtures/gsc-prorated-salary-closures.xlsm', REP = 'fixtures/gsc-payment-distribution-summary.xlsx';
gate(![CAL, PAY, REP].every((f) => fs.existsSync(f)))('Gilbert new hire against the AptaFund plan', () => {
  const reads = readCalendarWorkbook(XLSX.read(fs.readFileSync(CAL), READ_OPTS));
  const cm = colorMapFor(reads);
  for (const k of Object.keys(cm)) cm[k] = { ...cm[k], confirmed: true };
  let s = newPayrollSetup('gsc', 'FY2027');
  for (const r of reads) s = applyCalendarTab(s, r, cm).setup;
  s = applyPaySchedule(s, readPayScheduleWorkbook(XLSX.read(fs.readFileSync(PAY), PO)).find((x) => x.fiscalYear === 'FY2027').schedule);
  s = autoPayCalendars(s);
  for (const c of s.contractTypes) s = setContractType(s, c.id, { hoursPerDay: 7.5 });
  const job = readPaymentSummaryWorkbook(fs.readFileSync(REP)).jobs[0];
  const planned = job.periods.filter((p) => p.expenditure > 0);
  const original = job.periods.find((p) => p.remaining != null)?.remaining;

  it('same periods, installment, last installment, and contract days per period as AptaFund', () => {
    const r = calculate(s, { mode: 'newHire', contract: { name: 'Made Up', contractTypeId: 'teacher', salary: original / 100, salaryProrated: true, fte: 1, start: '2026-07-24', end: '2026-12-18', lines: [{ code: '11000-1000-51100-2000-001707-1412-00000', percent: 100 }] } });
    expect(r.stops).toEqual([]);
    expect(r.plan.counted.map((p) => p.payDate)).toEqual(planned.map((p) => p.payDate));
    expect(r.installments.each).toBe(planned[0].expenditure);
    expect(r.installments.checks.at(-1).cents).toBe(planned.at(-1).expenditure);
    expect(r.workDays).toBe(job.periods.reduce((a, p) => a + (p.contractDays || 0), 0));
  });

  const REP2 = 'fixtures/gsc-payment-distribution-summary-2.xlsx';
  it.skipIf(!fs.existsSync(REP2))('a full-year teacher with stipends: the school rule pays through the schedule; plan, stipend totals and contract days match', () => {
    const jobs = readPaymentSummaryWorkbook(fs.readFileSync(REP2)).jobs;
    const sal = jobs.find((j) => /teachers/i.test(j.job));
    const st = { ...s, rules: { ...(s.rules || {}), payThroughSchedule: true } };
    const stips = jobs.filter((j) => j !== sal).map((j) => ({ description: j.job, kind: 'continuous', amount: j.salaryCents / 100, isTotal: true, start: '2026-07-24', end: '2027-06-11', code: 'x' }));
    const r = calculate(st, { mode: 'newHire', contract: { name: 'Made Up', contractTypeId: 'teacher', salary: sal.salaryCents / 100, salaryProrated: true, fte: 1, start: '2026-07-24', end: '2027-06-11', lines: [{ code: '11000-1000-51100-2000-001707-1412-00000', percent: 100 }] }, stipends: stips });
    const planned = sal.periods.filter((p) => p.expenditure > 0);
    expect(r.stops).toEqual([]);
    expect(r.plan.counted.map((p) => p.payDate)).toEqual(planned.map((p) => p.payDate));
    expect(r.installments.each).toBe(planned[0].expenditure);
    expect(r.installments.checks.at(-1).cents).toBe(planned.at(-1).expenditure);
    expect(r.workDays).toBe(sal.periods.reduce((a, p) => a + (p.contractDays || 0), 0));
    jobs.filter((j) => j !== sal).forEach((j, i) => {
      const pl = j.periods.filter((p) => p.expenditure > 0);
      expect([r.stipends[i].payCents, r.stipends[i].plan.periods, r.stipends[i].installments.each]).toEqual([j.salaryCents, pl.length, pl[0].expenditure]);
    });
    // the same contract ending before the year's end is paid only through its own pay period (as the other Gilbert job was)
    const short = calculate(st, { mode: 'newHire', contract: { name: 'Made Up', contractTypeId: 'teacher', salary: 36793, salaryProrated: true, fte: 1, start: '2026-07-24', end: '2026-12-18', lines: [{ code: '11000-1000-51100-2000-001707-1412-00000', percent: 100 }] } });
    expect(short.plan.periods).toBe(11);
  });

  const REP3 = 'fixtures/gsc-payment-distribution-summary-3.xlsx';
  it.skipIf(!fs.existsSync(REP3))('a full-year Director with stipends: plan, installments, stipend totals and contract days match', () => {
    const jobs = readPaymentSummaryWorkbook(fs.readFileSync(REP3)).jobs;
    const sal = jobs.find((j) => /director/i.test(j.job));
    const st = { ...s, rules: { ...(s.rules || {}), payThroughSchedule: true } };
    const stipJobs = jobs.filter((j) => j !== sal && /stipend/i.test(j.job));
    const stips = stipJobs.map((j) => ({ description: j.job, kind: 'continuous', amount: j.salaryCents / 100, isTotal: true, start: '2026-07-01', end: '2027-06-30', code: 'x' }));
    const r = calculate(st, { mode: 'newHire', contract: { name: 'Made Up', contractTypeId: 'director', salary: sal.salaryCents / 100, fte: 1, start: '2026-07-01', end: '2027-06-30', lines: [{ code: '11000-1000-51100-2000-001707-1111-00000', percent: 100 }] }, stipends: stips });
    const planned = sal.periods.filter((p) => p.expenditure > 0);
    expect(r.stops).toEqual([]);
    expect(r.plan.counted.map((p) => p.payDate)).toEqual(planned.map((p) => p.payDate));
    expect(r.installments.each).toBe(planned[0].expenditure);
    expect(r.installments.checks.at(-1).cents).toBe(planned.at(-1).expenditure);
    expect(r.workDays).toBe(sal.periods.reduce((a, p) => a + (p.contractDays || 0), 0));
    stipJobs.forEach((j, i) => {
      const pl = j.periods.filter((p) => p.expenditure > 0);
      expect([r.stipends[i].payCents, r.stipends[i].plan.periods, r.stipends[i].installments.each]).toEqual([j.salaryCents, pl.length, pl[0].expenditure]);
    });
  });

  const REP4 = 'fixtures/gsc-payment-distribution-summary-4.xlsx';
  it.skipIf(!fs.existsSync(REP4))('a full-year Admin with four stipends: plan, installments, stipend totals and contract days match; a final payout pays earned minus paid for each', () => {
    const jobs = readPaymentSummaryWorkbook(fs.readFileSync(REP4)).jobs;
    const sal = jobs.find((j) => j.ordinal === 1);
    const st = { ...s, rules: { ...(s.rules || {}), payThroughSchedule: true } };
    const stipJobs = jobs.filter((j) => j !== sal);
    const stips = stipJobs.map((j) => ({ description: `${j.job} ${j.ordinal}`, kind: 'continuous', amount: j.salaryCents / 100, isTotal: true, start: '2026-07-20', end: '2027-06-11', code: 'x' }));
    const contract = { name: 'Made Up', contractTypeId: 'admin', salary: sal.salaryCents / 100, fte: 1, start: '2026-07-20', end: '2027-06-11', lines: [{ code: '11000-2400-51100-0000-001707-1217-00000', percent: 100 }] };
    const r = calculate(st, { mode: 'newHire', contract, stipends: stips });
    const planned = sal.periods.filter((p) => p.expenditure > 0);
    expect(r.stops).toEqual([]);
    expect(r.plan.counted.map((p) => p.payDate)).toEqual(planned.map((p) => p.payDate));
    expect([r.installments.each, r.installments.checks.at(-1).cents]).toEqual([planned[0].expenditure, planned.at(-1).expenditure]);
    expect(r.workDays).toBe(sal.periods.reduce((a, p) => a + (p.contractDays || 0), 0));
    stipJobs.forEach((j, i) => {
      const pl = j.periods.filter((p) => p.expenditure > 0);
      expect([r.stipends[i].payCents, r.stipends[i].plan.periods, r.stipends[i].installments.each]).toEqual([j.salaryCents, pl.length, pl[0].expenditure]);
    });
    const f = calculate(st, { mode: 'finalPayout', contract, lastDay: '2027-02-26', stipends: stips.map((x, i) => ({ ...x, paid: stipJobs[i].paidYtdCents / 100 })), paid: { cents: sal.paidYtdCents, paidThrough: sal.paidThrough, periods: sal.periods, source: 'report' } });
    expect(f.stops).toEqual([]);
    expect(f.balanceCents).toBe(f.proratedCents - sal.paidYtdCents);
    f.stipends.forEach((x, i) => expect(x.payCents).toBe(x.earnedCents - stipJobs[i].paidYtdCents));
  });

  const JOBS = 'fixtures/gsc-employee-job-allocation-fy27.xlsx';
  it.skipIf(!fs.existsSync(JOBS))('every job in the Employee Job With Allocation Details report with a contract type runs as a final payout: no stops, codes add up to the total', () => {
    const st = { ...s, rules: { ...(s.rules || {}), payThroughSchedule: true } };
    const wb = XLSX.read(fs.readFileSync(JOBS));
    const rep = readJobAllocationRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }), gilbertPreset());
    let ran = 0, split = 0;
    for (const name of employeeNames(rep)) {
      const e = employeeJobs(rep, name);
      const c = contractFromJob(e.salaryJob, (j) => typeForJob(st, j));
      if (!c.contractTypeId) continue; // a pair the school has not matched yet (confirmed on the screen)
      if (e.salaryJob.lines.length > 1) split++;
      const last = c.end < '2027-02-26' ? c.end : '2027-02-26';
      const r = calculate(st, { mode: 'finalPayout', contract: c, lastDay: last, stipends: e.stipends.map(stipendFromJob), paid: { dollars: 0, source: 'typed' } });
      expect(r.stops).toEqual([]);
      expect(r.aptafund.newJob.accounts.reduce((a, x) => a + x.cents, 0)).toBe(r.totalPayoutCents);
      ran++;
    }
    expect(ran).toBeGreaterThan(5);
    expect(split).toBeGreaterThan(0); // jobs split over codes at 99.99% run too
  });

  it.skipIf(![2, 3, 4].every((n) => fs.existsSync(`fixtures/gsc-payment-distribution-summary${n === 2 ? '-2' : n === 3 ? '-3' : '-4'}.xlsx`)))('sample final payouts (several term dates, three employees): balance = earned - paid, lump sum on a period end, pay date the next pay date', () => {
    const st = { ...s, rules: { ...(s.rules || {}), payThroughSchedule: true } };
    const cases = [['-2', (j) => /teachers/i.test(j.job), 'teacher', '2026-07-24', '2027-06-11', true], ['-3', (j) => /director/i.test(j.job), 'director', '2026-07-01', '2027-06-30', false], ['-4', (j) => j.ordinal === 1, 'admin', '2026-07-20', '2027-06-11', false]];
    const periods = st.paySchedule.periods;
    for (const [n, pick, type, start, end, prorated] of cases) {
      const jobs = readPaymentSummaryWorkbook(fs.readFileSync(`fixtures/gsc-payment-distribution-summary${n}.xlsx`)).jobs;
      const sal = jobs.find(pick);
      const stipJobs = jobs.filter((j) => j !== sal && /stipend/i.test(j.job));
      for (const last of ['2027-01-15', '2027-02-26', '2027-05-14']) {
        const stips = stipJobs.map((j) => ({ description: `${j.job} ${j.ordinal}`, kind: 'continuous', amount: j.salaryCents / 100, isTotal: true, start, end, code: 'x', paid: j.paidYtdCents / 100 }));
        const r = calculate(st, { mode: 'finalPayout', contract: { name: 'Made Up', contractTypeId: type, salary: sal.salaryCents / 100, salaryProrated: prorated, fte: 1, start, end, lines: [{ code: '11000-1000-51100-2000-001707-1111-00000', percent: 100 }] }, lastDay: last, stipends: stips, paid: { cents: sal.paidYtdCents, paidThrough: sal.paidThrough, periods: sal.periods, source: 'report' } });
        expect(r.stops).toEqual([]);
        expect(r.balanceCents).toBe(r.proratedCents - sal.paidYtdCents);
        const per = periods.find((p) => p.calendars.includes(st.contractTypes.find((c) => c.id === type).payCalendar) && p.from <= last && p.thru >= last);
        expect(r.aptafund.newJob.lumpSumDate).toBe(per.thru);
        expect(r.aptafund.payDate).toBe(per.payDate);
        expect(r.checks.filter((c) => c.id === 'report-days')).toEqual([]);
      }
    }
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
describe.skip('needs the real AptaFund files in fixtures/ (git-ignored)', () => { it('skipped', () => {}); });
