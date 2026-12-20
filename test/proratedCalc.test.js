import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { calculate, allocate, planName, stipendResult } from '../src/lib/proratedCalc.js';
import { newContract, setField } from '../src/lib/contractRecord.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { readCalendarWorkbook, READ_OPTS } from '../src/lib/calendarFile.js';
import { readPayScheduleWorkbook, READ_OPTS as PO } from '../src/lib/paySchedule.js';
import { colorMapFor, applyCalendarTab, applyPaySchedule, setContractType } from '../src/lib/payrollSetupBuild.js';
import { readJobAllocationRows, employeeJobs, contractFromJob, stipendFromJob } from '../src/lib/jobAllocationReport.js';
import { readPaymentSummaryWorkbook, matchStipendJobs } from '../src/lib/paymentSummary.js';

const contract = (o = {}) => {
  let c = newContract();
  for (const [k, v] of Object.entries({ name: 'Made, Up', salary: 26100, fte: 1, contractTypeId: 'nine', start: '2026-11-16', end: '2027-05-28', ...o })) c = setField(c, k, v);
  return setField(c, 'lines', o.lines || [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
};
const ids = (r, level) => r.checks.filter((x) => x.level === level).map((x) => x.id);

describe('allocation over account lines', () => {
  it('adds up exactly, the leftover cent on the largest line', () => {
    const a = allocate(10001, [{ code: 'A', percent: 33.33 }, { code: 'B', percent: 66.67 }]);
    expect(a.reduce((s, l) => s + l.cents, 0)).toBe(10001);
    expect(a[1].cents).toBe(6668);
  });
});

// Real RGS files turned into a setup, as the Payroll setup screen does (skipped when the files are absent)
const CAL = 'fixtures/rgs-work-calendars-fy2027.xlsx', PAY = 'fixtures/rgs-pay-schedule.xlsx';
gate(!existsSync(CAL) || !existsSync(PAY))('with the real RGS setup', () => {
  const reads = readCalendarWorkbook(XLSX.read(readFileSync(CAL), READ_OPTS));
  const cm = colorMapFor(reads);
  for (const k of Object.keys(cm)) cm[k] = { ...cm[k], kind: k === 'FFC000' ? 'non-instructional' : cm[k].kind, confirmed: true };
  let setup = newPayrollSetup('rgs', 'FY2027');
  for (const r of reads) setup = applyCalendarTab(setup, r, cm).setup;
  setup = applyPaySchedule(setup, readPayScheduleWorkbook(XLSX.read(readFileSync(PAY), PO)).find((x) => x.fiscalYear === 'FY2027').schedule);
  const pays = { '240-day-12-month': 'Director', '225-day-12-month': '225-Day_12-Month', '205-day-11-month': '11 month', '190-day-9-month': '9 month' };
  for (const ct of setup.contractTypes) setup = setContractType(setup, ct.id, { payCalendar: pays[ct.id], hoursPerDay: 6.75 });
  const nine = (o) => contract({ contractTypeId: '190-day-9-month', ...o });

  it('new hire (the corrected newest tab): 26,100 over 190 days, 119 days -> 16,346.84, 17 periods of 961.58, balloon (5) 4,807.88', () => {
    const r = calculate(setup, { mode: 'newHire', contract: nine({}) });
    expect(r.stops).toEqual([]);
    expect([r.workDays, r.proratedCents, r.balanceCents]).toEqual([119, 1634684, 1634684]);
    expect(r.daily).toBeCloseTo(26100 / 190, 10);
    expect([r.plan.periods, r.plan.balloonPeriods, r.plan.totalChecks]).toEqual([17, 5, 13]);
    expect([r.installments.each, r.installments.balloonCents, r.installments.totalCents]).toEqual([96158, 480788, 1634684]);
    expect(r.distribution.reduce((s, d) => s + d.cents, 0)).toBe(1634684);
    expect(r.distribution.at(-1)).toMatchObject({ kind: 'balloon', periods: 5, payDate: '2027-06-10' });
    expect(r.distribution).toHaveLength(13);
    expect(r.aptafund.paymentPlan).toMatchObject({ name: 'Evenly Over N Periods - Balloon', numberOfPeriods: 17, lumpSumDate: '2027-05-31', multiplier: 5 });
    expect(r.aptafund.addJob).toMatchObject({ startDate: '2026-11-16', endDate: '2027-05-28', workDays: 119, salary: 16346.84 });
    expect(r.aptafund.addJob.accounts[0].cents).toBe(1634684);
    expect(r.months.reduce((s, m) => s + m.days, 0)).toBe(119);
  });
  it('final payout (trusted tab B): 15,660, 63 days to 10/30, 3,262.50 paid -> balance 1,930.03, one lump sum for the period holding the last day', () => {
    const r = calculate(setup, { mode: 'finalPayout', contract: nine({ salary: 15660, start: '2026-08-03', end: '2027-05-28' }), lastDay: '2026-10-30', paid: { dollars: 3262.5 } });
    expect(r.stops).toEqual([]);
    expect([r.workDays, r.proratedCents, r.balanceCents]).toEqual([63, 519253, 193003]);
    expect(r.aptafund.newJob).toMatchObject({ plan: 'Lump Sum', comment: 'Final Payout.', salary: 1930.03, endDate: '2026-10-30', lumpSumDate: '2026-10-31' });
    expect(r.aptafund.closeOriginal.status).toBe('Closed');
    expect(r.aptafund.terminationDate).toBe('2026-10-30');
  });
  it('stops: Paid YTD over the pro-rated salary; dates outside the contract type; a missing last day', () => {
    const over = calculate(setup, { mode: 'finalPayout', contract: nine({ salary: 15660, start: '2026-08-03' }), lastDay: '2026-10-30', paid: { dollars: 6000 } });
    expect(ids(over, 'stop')).toContain('paid-over');
    expect(over.aptafund).toBeUndefined(); // no values are given for a stopped result
    expect(ids(calculate(setup, { mode: 'newHire', contract: nine({ end: '2027-06-30' }) }), 'stop')).toContain('end-late');
    expect(ids(calculate(setup, { mode: 'finalPayout', contract: nine({}) }), 'stop')).toContain('last-day');
  });
  it('dock pay comes off at the hourly rate (daily / hours per day)', () => {
    const r = calculate(setup, { mode: 'newHire', contract: nine({}), dockHours: 4 });
    expect(r.dockCents).toBe(Math.round(((26100 / 190) / 6.75) * 4 * 100));
    expect(r.balanceCents).toBe(1634684 - r.dockCents);
  });
  it('a typed day count is allowed only as a marked exception', () => {
    const r = calculate(setup, { mode: 'newHire', contract: nine({}), daysOverride: 120 });
    expect(ids(r, 'warn')).toContain('days-override');
    expect(r.workDays).toBe(120);
  });
  it('a start on a non-work day is counted from the next work day and says so', () => {
    const r = calculate(setup, { mode: 'newHire', contract: nine({ start: '2026-11-14' }) });
    expect(ids(r, 'warn')).toContain('start-not-work-day');
    expect(r.workDays).toBe(119);
  });
  it('two segments (an FTE change) are summed unrounded and rounded once', () => {
    const r = calculate(setup, { mode: 'newHire', contract: nine({ start: '2026-11-16', end: '2027-01-29' }), extraSegments: [{ salary: 26100, fte: 0.8, start: '2027-02-01', end: '2027-05-28' }] });
    const days1 = r.segments[0].workDays, days2 = r.segments[1].workDays;
    expect(days1 + days2).toBe(119);
    expect(r.proratedCents).toBe(Math.round((((26100 / 190) * days1 + (26100 / 190) * days2 * 0.8)) * 100));
  });
  it('stipends: one-time paid in full; prorated when the last day comes before its pay period; hourly is information only', () => {
    const one = { kind: 'one-time', description: 'Training', amount: 500, start: '2026-12-01', end: '2026-12-02', firstInstall: '2026-12-18', code: 'X' };
    const full = calculate(setup, { mode: 'newHire', contract: nine({ start: '2026-08-03' }), stipends: [one, { kind: 'hourly', description: 'Tutor', rate: 20 }] });
    expect(full.stipends[0]).toMatchObject({ payCents: 50000, prorated: false, payDate: '2026-12-18' });
    expect(full.stipends[1].informationOnly).toBe(true);
    const early = calculate(setup, { mode: 'finalPayout', contract: nine({ salary: 15660, start: '2026-08-03' }), lastDay: '2026-10-30', paid: { dollars: 100 }, stipends: [one] });
    expect(early.stipends[0].prorated).toBe(true);
    expect(early.stipends[0].payDate).toBe('2026-11-10');
    const cont = calculate(setup, { mode: 'newHire', contract: nine({ start: '2026-08-03' }), stipends: [{ kind: 'continuous', description: 'Club', amount: 1200, start: '2026-08-03', end: '2027-05-28', code: 'X' }] });
    expect(cont.stipends[0].installments.totalCents).toBe(120000);
  });
  it('a real new hire (newest tab): continuous stipends are annual amounts prorated over the 240 contract days; hourly is an estimate', () => {
    const d = (o) => contract({ contractTypeId: '240-day-12-month', salary: 80000, start: '2026-12-06', end: '2027-06-30', ...o });
    const st = [
      { kind: 'continuous', description: 'a', amount: 1500, start: '2026-12-06', end: '2027-05-28', code: 'X' },
      { kind: 'continuous', description: 'b', amount: 2000, start: '2026-12-06', end: '2027-05-28', code: 'X' },
      { kind: 'hourly', description: 'tutor', rate: 20, start: '2026-12-07', end: '2026-12-11' },
    ];
    const r = calculate(setup, { mode: 'newHire', contract: d(), hoursPerDay: 7.5, stipends: st });
    expect(r.stops).toEqual([]);
    expect([r.workDays, r.proratedCents, r.installments.each, r.plan.totalChecks]).toEqual([137, 4566667, 351282, 13]);
    expect(r.plan.balloonPeriods).toBe(0);
    expect(r.distribution.every((x) => x.kind === 'regular')).toBe(true);
    expect(r.aptafund.paymentPlan).toMatchObject({ name: 'Evenly Over N Periods', numberOfPeriods: 13, multiplier: null });
    expect(r.stipends.map((s) => s.payCents)).toEqual([73125, 97500, undefined]);
    expect(r.stipends[0].installments.totalCents).toBe(73125);
    expect(r.stipends.map((x) => [x.fte, x.hoursPerDay])).toEqual([[0, 0.1], [0, 0.1], [0, 0.1]]);
    const own = calculate(setup, { mode: 'newHire', contract: d(), hoursPerDay: 7.5, stipends: [{ ...st[0], fte: 0.05, jobHours: 0.5 }, { ...st[1], fte: '', jobHours: null }] });
    expect(own.stipends.map((x) => [x.fte, x.hoursPerDay])).toEqual([[0.05, 0.5], [0, 0.1]]);
    expect(r.stipends[2]).toMatchObject({ informationOnly: true, estimateCents: 20 * 7.5 * 5 * 100 });
  });
  // AptaFund holds this job's contract salary as the total for its own 132 work days from 10/26 (confirmed 12/20/2026: the
  // workbook's tab took it as a full-year 190-day salary from 10/28, which underpaid); earned = salary / 132 x days worked
  it('a real final payout (newest): the job salary over its 132 days, from 10/26; one lump sum; a continuous stipend is prorated to the last day', () => {
    const SAL = 52174.74, PAID = 549208;
    const k = contract({ contractTypeId: '190-day-9-month', salary: SAL, salaryProrated: true, start: '2026-10-26', end: '2027-05-28' });
    const r = calculate(setup, { mode: 'finalPayout', contract: k, hoursPerDay: 7.5, lastDay: '2026-12-18', paid: { dollars: PAID / 100 }, stipends: [{ kind: 'continuous', description: 'Club', amount: 1900, code: 'X' }] });
    expect(r.stops).toEqual([]);
    expect(r.workDays).toBe(35);
    expect(r.proratedCents).toBe(Math.round((SAL / 132) * 35 * 100));
    expect(r.balanceCents).toBe(r.proratedCents - PAID);
    expect(r.stipends[0].payCents).toBe(35 * 1000); // 1,900 a year / 190 days x 35
    expect(r.aptafund.newJob).toMatchObject({ plan: 'Lump Sum', salaryBalance: r.balanceCents / 100, stipendBalance: 350, lumpSumDate: '2026-12-31' }); // one job: salary balance + stipend balance
    expect(r.aptafund.newJob.accounts.find((x) => x.code === 'X').cents).toBe(35000);
    expect(r.aptafund.newJob.accounts.reduce((t, x) => t + x.cents, 0)).toBe(r.balanceCents + 35000);
    expect(r.finalPlan.amountCents).toBe(r.balanceCents + 35000);
    expect(r.stipends[0].lumpSumDate).toBe('2026-12-31');
  });
  // The same final payout read straight from AptaFund (git-ignored files; no names or amounts here): the jobs report's job and
  // the Payment Distribution Summary's Paid YTD, as the Prorated salary screen does. AptaFund has not keyed the final payout
  // yet (12/20/2026), so this checks the method, not an AptaFund amount.
  const JOBS = 'fixtures/rgs-employee-job-allocation-fy27.xlsx', PDS = 'fixtures/rgs-payment-distribution-summary-final.xlsx';
  it.skipIf(!existsSync(JOBS) || !existsSync(PDS))('a real final payout from the jobs report: Salary / Work Days x days worked, less Paid YTD; a paid summer stipend adds nothing', () => {
    const wb = XLSX.read(readFileSync(JOBS));
    const rep = readJobAllocationRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }), null);
    expect(rep.jobs.flatMap((j) => j.checks.filter((c) => c.level === 'stop'))).toEqual([]); // RGS's 0-day summer stipends are one-time, not a stop
    const pds = readPaymentSummaryWorkbook(readFileSync(PDS));
    const sal = pds.jobs.find((j) => !/stipend/i.test(j.job));
    const e = employeeJobs(rep, sal.employee);
    const c = contractFromJob(e.salaryJob, () => ({ id: '190-day-9-month', how: 'confirmed' }));
    expect(e.salaryJob.salaryCents).toBe(sal.salaryCents); // AptaFund's plan is the report's Salary
    const stips = e.stipends.map(stipendFromJob);
    const m = matchStipendJobs(stips, pds.jobs.filter((j) => /stipend/i.test(j.job)));
    expect(stips.map((x) => x.kind)).toEqual(['one-time']);
    const r = calculate(setup, { mode: 'finalPayout', contract: c, lastDay: sal.paidThrough, stipends: stips.map((x, i) => ({ ...x, paid: m[i].paidYtdCents / 100 })), paid: { cents: sal.paidYtdCents, paidThrough: sal.paidThrough, periods: sal.periods, planCents: sal.salaryCents, source: 'report' } });
    expect(r.stops).toEqual([]);
    expect(r.checks.some((x) => x.id === 'job-days-differ' || x.id === 'job-plan-differs')).toBe(false); // the calendar counts the job's Work Days on its dates
    expect(r.workDays).toBe(35); // 10/26 to 12/18
    expect(r.proratedCents).toBe(Math.round((e.salaryJob.salary / e.salaryJob.workDays) * 35 * 100));
    expect(r.balanceCents).toBe(r.proratedCents - sal.paidYtdCents);
    expect(r.stipends[0].payCents).toBe(0); // already paid in full in the summer
    expect(r.totalPayoutCents).toBe(r.balanceCents);
    expect(r.aptafund.newJob).toMatchObject({ plan: 'Lump Sum', lumpSumDate: '2026-12-31' });
  });

  it('the three AptaFund schedules: balloon where the calendar has one, even for the Director calendar, lump sum for a single period', () => {
    const nineR = calculate(setup, { mode: 'newHire', contract: nine({}) });
    expect(nineR.aptafund.paymentPlan.name).toBe('Evenly Over N Periods - Balloon');
    const aug = calculate(setup, { mode: 'newHire', contract: nine({ start: '2026-08-03', end: '2026-08-14' }) });
    expect([aug.plan.balloonPeriods, aug.aptafund.paymentPlan.lumpSumDate]).toEqual([0, null]); // ends before the summer: no summer pay
    expect(aug.plan.periods).toBeLessThan(5);
    expect(calculate(setup, { mode: 'newHire', contract: nine({}) }).plan.balloonPeriods).toBe(5); // runs to May: summer paid on the balloon date
    expect([planName({ periods: 1, balloonPeriods: 0 }), planName({ periods: 13, balloonPeriods: 0 }), planName({ periods: 17, balloonPeriods: 5 })]).toEqual(['Lump Sum', 'Evenly Over N Periods', 'Evenly Over N Periods - Balloon']);
    expect(calculate(setup, { mode: 'finalPayout', contract: nine({ salary: 15660, start: '2026-08-03' }), lastDay: '2026-10-30', paid: { dollars: 3262.5 } }).aptafund.newJob.plan).toBe('Lump Sum');
  });
  it('summer rows: left out of a new hire that ends early; kept in the original plan of a final payout', () => {
    const early = calculate(setup, { mode: 'newHire', contract: nine({ start: '2026-08-03', end: '2026-08-14' }) });
    expect(early.stops).toEqual([]);
    expect(early.plan.balloonPeriods).toBe(0);
    expect(early.plan.periods).toBeLessThan(5);
    expect(early.aptafund.paymentPlan.name).not.toMatch(/Balloon/);
    expect(early.distribution.every((d) => d.kind === 'regular')).toBe(true);
    const full = calculate(setup, { mode: 'newHire', contract: nine({}) });
    expect([full.plan.periods, full.plan.balloonPeriods]).toEqual([17, 5]);
    const fin = calculate(setup, { mode: 'finalPayout', contract: nine({ salary: 15660, start: '2026-08-03', end: '2027-05-28' }), lastDay: '2026-10-30', paid: { dollars: 3262.5 } });
    expect(fin.balanceCents).toBe(193003);
    expect(fin.originalPlan.balloonPeriods).toBe(5);
  });
  it('a school that rounds the daily rate to cents (as the CCCS workbook does): 36,000 / 190 = 189.47 x 75 days = 14,210.25, not 14,210.53', () => {
    const rounded = { ...setup, rules: { roundDailyRate: true } };
    const c = nine({ salary: 36000, start: '2026-08-03', end: '2026-12-04' });
    const on = calculate(rounded, { mode: 'newHire', contract: { ...c, contractTypeId: '190-day-9-month' }, daysOverride: 75 });
    expect(on.stops).toEqual([]);
    expect(on.daily).toBe(189.47);
    expect(on.proratedCents).toBe(75 * 18947);
    const off = calculate(setup, { mode: 'newHire', contract: c, daysOverride: 75 });
    expect(off.proratedCents).toBe(1421053);
  });
  it('nothing is kept: no employee value reaches any storage', () => {
    const before = JSON.stringify(globalThis.localStorage?.getItem?.('x') ?? null);
    calculate(setup, { mode: 'newHire', contract: nine({}) });
    expect(JSON.stringify(globalThis.localStorage?.getItem?.('x') ?? null)).toBe(before);
  });
});

describe('without a usable setup or contract', () => {
  it('stops and gives no values', () => {
    const r = calculate(newPayrollSetup('x', 'FY2027'), { mode: 'newHire', contract: contract({ contractTypeId: 'nope' }) });
    expect(r.ok).toBe(false);
    expect(ids(r, 'stop')).toEqual(expect.arrayContaining(['type-unknown', 'setup-no-contract-types']));
    expect(r.aptafund).toBeUndefined();
  });
});

gate(!existsSync('fixtures/rgs-work-calendars-fy2027.xlsx') || !existsSync('fixtures/rgs-pay-schedule.xlsx'))('balloon date rule on the real RGS setup', () => {
  it('shows 5/31 by default and the balloon pay date when the school says so', () => {
    const reads = readCalendarWorkbook(XLSX.read(readFileSync('fixtures/rgs-work-calendars-fy2027.xlsx'), READ_OPTS));
    const cm = colorMapFor(reads);
    for (const k of Object.keys(cm)) cm[k] = { ...cm[k], kind: k === 'FFC000' ? 'non-instructional' : cm[k].kind, confirmed: true };
    let s = newPayrollSetup('rgs', 'FY2027');
    for (const r of reads) s = applyCalendarTab(s, r, cm).setup;
    s = applyPaySchedule(s, readPayScheduleWorkbook(XLSX.read(readFileSync('fixtures/rgs-pay-schedule.xlsx'), PO)).find((x) => x.fiscalYear === 'FY2027').schedule);
    s = setContractType(s, '190-day-9-month', { payCalendar: '9 month', hoursPerDay: 6.75 });
    const run = (st) => calculate(st, { mode: 'newHire', contract: contract({ contractTypeId: '190-day-9-month', salary: 52000, start: '2027-01-04', end: '2027-05-28' }) }).aptafund.paymentPlan.lumpSumDate;
    expect(run(s)).toBe('2027-05-31');
    expect(run({ ...s, rules: { balloonDate: 'balloonPayDate' } })).toBe('2027-06-10');
  });
});

describe('a contract signed mid-year states a prorated total (made-up numbers on a made-up calendar)', () => {
  it('the daily rate is the total over the contract\'s own work days; the new hire reproduces the total', () => {
    const days = [];
    for (let d = Date.UTC(2026, 6, 1); d <= Date.UTC(2027, 5, 30); d += 86400000) { const x = new Date(d); if (x.getUTCDay() % 6) days.push({ date: x.toISOString().slice(0, 10), kind: 'instructional' }); }
    let s = newPayrollSetup('x', 'FY2027');
    s = { ...s, contractTypes: [{ id: 'nine', name: 'Nine', declaredDays: days.length, firstDay: days[0].date, lastDay: days.at(-1).date, payCalendar: 'T', hoursPerDay: 7 }], calendars: { nine: { days } } };
    s = applyPaySchedule(s, { balloonPayDate: '', holidays: [], periods: [{ no: 1, from: '2026-07-01', thru: '2027-06-30', payDate: '2027-06-30', benefitMonth: '', calendars: ['T'] }] });
    const c = (o) => contract({ contractTypeId: 'nine', salary: 30000, start: '2026-11-02', end: '2027-03-31', salaryProrated: true, ...o });
    const win = days.filter((d) => d.date >= '2026-11-02' && d.date <= '2027-03-31').length;
    const nh = calculate(s, { mode: 'newHire', contract: c() });
    expect(nh.proratedContract.windowDays).toBe(win);
    expect(nh.proratedCents).toBe(3000000);
    const fin = calculate(s, { mode: 'finalPayout', contract: c(), lastDay: '2026-12-18', paid: { dollars: 1000 } });
    const worked = days.filter((d) => d.date >= '2026-11-02' && d.date <= '2026-12-18').length;
    expect(fin.workDays).toBe(worked);
    expect(fin.proratedCents).toBe(Math.round((30000 / win) * worked * 100));
    expect(fin.checks.some((x) => x.id === 'rate-formula')).toBe(false);
    expect(calculate(s, { mode: 'newHire', contract: c({ salaryProrated: false }) }).proratedCents).not.toBe(3000000);
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
