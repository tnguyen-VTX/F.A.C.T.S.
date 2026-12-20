// A final payout from a job read from AptaFund's Employee Job With Allocation Details report: daily = Salary / Work Days,
// earned = daily x work days to the last day, FTE not applied again. Made-up people and amounts only.
import { describe, it, expect } from 'vitest';
import { calculate } from '../src/lib/proratedCalc.js';
import { countWorkDays } from '../src/lib/prorate.js';
import { newContract, setField } from '../src/lib/contractRecord.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { applyPaySchedule, markRange, newManualType, setContractType } from '../src/lib/payrollSetupBuild.js';
import { weekdaysOfYear } from '../src/lib/calendarTemplate.js';

function setup() {
  let s = newPayrollSetup('made-up', 'FY2027');
  s = newManualType(s, 'Teachers', weekdaysOfYear('FY2027')).setup;
  s = markRange(s, 'teachers', '2026-07-01', '2026-08-02', 'closed', 'Summer').setup;
  s = markRange(s, 'teachers', '2027-05-29', '2027-06-30', 'closed', 'Summer').setup;
  const total = s.calendars.teachers.days.filter((d) => d.kind !== 'closed').length;
  s = setContractType(s, 'teachers', { declaredDays: total, payCalendar: 'Teacher', hoursPerDay: 7 });
  const mk = (no, from, thru, pay) => ({ no, from, thru, payDate: pay, benefitMonth: '', calendars: ['Teacher'] });
  return applyPaySchedule(s, { balloonPayDate: '', holidays: [], periods: [mk(1, '2026-08-01', '2026-08-31', '2026-09-10'), mk(2, '2026-09-01', '2026-09-30', '2026-10-10'), mk(3, '2026-10-01', '2026-10-31', '2026-11-10'), mk(4, '2026-11-01', '2026-11-30', '2026-12-10')] });
}
const S = setup();
const cal = S.calendars.teachers;
const FULL = countWorkDays(cal, '2026-08-03', '2027-05-28');
// a contract as step 5 will fill it from a report job: the job's Salary and Work Days, fromJob
const job = (o = {}) => {
  const v = { name: 'Doe, Jane', position: 'Teachers', salary: 40000, fte: 1, contractTypeId: 'teachers', start: '2026-08-03', end: '2027-05-28', workDays: FULL, ...o };
  let c = { ...newContract(), fromJob: true };
  for (const [k, x] of Object.entries(v)) c = setField(c, k, x, 'job');
  return setField(c, 'lines', [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }], 'job');
};
const run = (c, o = {}) => calculate(S, { mode: 'finalPayout', contract: c, lastDay: '2026-10-30', paid: { dollars: 0, source: 'typed' }, ...o });
const worked = countWorkDays(cal, '2026-08-03', '2026-10-30');

describe('final payout from a report job', () => {
  it('earned = Salary / Work Days x work days to the last day, rounded once', () => {
    const r = run(job());
    expect(r.stops).toEqual([]);
    expect(r.workDays).toBe(worked);
    expect(r.proratedCents).toBe(Math.round((40000 / FULL) * worked * 100));
    expect(r.fromJob).toEqual({ workDays: FULL, calendarDays: FULL, fte: 1 });
    expect(r.checks.some((c) => c.id === 'days-differ' || c.id === 'job-days-differ')).toBe(false);
  });

  it('a 0.5 FTE job is paid half of the full-time job, not a quarter: FTE is already in AptaFund\'s Salary', () => {
    const half = run(job({ fte: 0.5, salary: 20000 }));
    expect(half.proratedCents).toBe(Math.round((20000 / FULL) * worked * 100));
    expect(half.segments[0].fte).toBe(0.5); // shown for information
    // the same numbers typed from a contract (full-year, full-time salary x FTE) agree
    const typed = run({ ...job({ fte: 0.5 }), fromJob: false, workDays: null });
    expect(Math.abs(typed.proratedCents - half.proratedCents)).toBeLessThanOrEqual(1);
  });

  it('a job split over codes at 99.99% (AptaFund rounds each percentage) runs; the cents still add up to the payout', () => {
    const c = setField(job(), 'lines', [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 33.33 }, { code: '24101-1000-51100-1010-000001-1411-00000', percent: 33.33 }, { code: '24106-1000-51100-1010-000001-1411-00000', percent: 33.33 }], 'job');
    const r = run(c);
    expect(r.stops).toEqual([]);
    expect(r.aptafund.newJob.accounts.reduce((a, x) => a + x.cents, 0)).toBe(r.totalPayoutCents);
    // a typed contract still needs exactly 100
    expect(run({ ...c, fromJob: false, workDays: null }).stops.map((x) => x.id)).toContain('percent');
  });

  it('Work Days changed by hand on the contract is the divisor used', () => {
    const r = run(setField(job(), 'workDays', FULL + 1, 'typed'));
    expect(r.proratedCents).toBe(Math.round((40000 / (FULL + 1)) * worked * 100));
    expect(r.checks.find((c) => c.id === 'job-days-differ').text).toMatch(/change Work Days on the contract/);
  });

  it('a job that started mid-year: its own Salary and Work Days, no special case', () => {
    const days = countWorkDays(cal, '2026-09-14', '2027-05-28');
    const r = run(job({ start: '2026-09-14', salary: Math.round((40000 * days) / FULL * 100) / 100, workDays: days }));
    expect(r.stops).toEqual([]);
    const w = countWorkDays(cal, '2026-09-14', '2026-10-30');
    expect(r.proratedCents).toBe(Math.round((r.contract.salary / days) * w * 100));
    expect(r.checks.some((c) => c.id === 'days-differ')).toBe(false); // the contract-type day count is not compared for a job
  });

  it('warns when the calendar counts other days than the report\'s Work Days, showing both', () => {
    const r = run(job({ workDays: FULL + 2 }));
    const w = r.checks.find((c) => c.id === 'job-days-differ');
    expect(w.level).toBe('warn');
    expect(w.text).toContain(`Work Days for this job are ${FULL + 2}`);
    expect(w.text).toContain(`counts ${FULL} work days`);
  });

  it('warns when the Payment Distribution Summary\'s plan is not the report\'s Salary', () => {
    expect(run(job(), { paid: { cents: 100000, planCents: 3990000, source: 'summary' } }).checks.find((c) => c.id === 'job-plan-differs').text).toMatch(/plan for this job is 39,900\.00, but the report's Salary is 40,000\.00/);
    expect(run(job(), { paid: { cents: 100000, planCents: 4000000, source: 'summary' } }).checks.some((c) => c.id === 'job-plan-differs')).toBe(false);
  });

  it('stops without the job\'s Work Days', () => {
    expect(run(job({ workDays: null })).stops.map((s) => s.id)).toContain('job-workdays');
  });

  it('a stipend job from the report: its Salary over its own Work Days, minus its Paid YTD', () => {
    const r = run(job(), { stipends: [{ description: 'Stipend - Club', kind: 'continuous', amount: 1000, start: '2026-08-03', end: '2027-05-28', code: '11000-1000-51300-1010-000001-1411-00000', jobWorkDays: FULL, paid: 100 }] });
    const s = r.stipends[0];
    expect(s.earnedCents).toBe(Math.round((1000 / FULL) * worked * 100));
    expect(s.payCents).toBe(s.earnedCents - 10000);
    expect(s.notes.join(' ')).toContain(`for its ${FULL} work days, ${worked} of them worked`);
    expect(s.checks).toEqual([]);
    expect(run(job(), { stipends: [{ description: 'Stipend - Club', kind: 'continuous', amount: 1000, start: '2026-08-03', end: '2027-05-28', jobWorkDays: FULL - 1 }] }).stipends[0].checks[0].id).toBe('stipend-job-days');
  });
});
