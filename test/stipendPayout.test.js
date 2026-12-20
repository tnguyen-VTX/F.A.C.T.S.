// Stipends at a final payout: Paid YTD from the Payment Distribution Summary's stipend job whose plan is the stipend's amount,
// one printout line per stipend (earned - paid YTD = final payout), and a warning for a stipend listed twice. Made-up data only.
import { describe, it, expect } from 'vitest';
import { matchStipendJobs } from '../src/lib/paymentSummary.js';
import { calculate } from '../src/lib/proratedCalc.js';
import { printHTML, printModel, usDates } from '../src/lib/proratedPrint.js';
import { newContract, setField } from '../src/lib/contractRecord.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { applyPaySchedule, markRange, newManualType, setContractType } from '../src/lib/payrollSetupBuild.js';
import { weekdaysOfYear } from '../src/lib/calendarTemplate.js';

describe('matchStipendJobs', () => {
  it('a continuous stipend takes the job whose plan is its amount, each job once', () => {
    const jobs = [{ ordinal: 1, salaryCents: 200000 }, { ordinal: 6, salaryCents: 98500 }, { ordinal: 9, salaryCents: 98500 }];
    const got = matchStipendJobs([
      { kind: 'continuous', amount: 985 },
      { kind: 'continuous', amount: 985 },
      { kind: 'continuous', amount: 2000 },
      { kind: 'one-time', amount: 2000 },
      { kind: 'continuous', amount: 390 },
    ], jobs);
    expect(got.map((j) => j?.ordinal ?? null)).toEqual([6, 9, 1, null, null]);
  });
  it('a one-time stipend takes its job too (its Paid YTD at a final payout); an hourly one never does', () => {
    const jobs = [{ ordinal: 2, salaryCents: 50000 }, { ordinal: 3, salaryCents: 20000 }];
    expect(matchStipendJobs([{ kind: 'one-time', amount: 500 }, { kind: 'hourly', amount: 200 }], jobs).map((j) => j?.ordinal ?? null)).toEqual([2, null]);
  });
});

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
const contract = () => {
  let c = newContract();
  for (const [k, v] of Object.entries({ name: 'Doe, Jane', position: 'Teacher', salary: 40000, fte: 1, contractTypeId: 'teachers', start: '2026-08-03', end: '2027-05-28' })) c = setField(c, k, v);
  return setField(c, 'lines', [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
};
const stip = (o) => ({ description: 'Coach', kind: 'continuous', amount: 1000, rate: null, start: '2026-08-03', end: '2027-05-28', firstInstall: '', code: '11000-1000-51300-1010-000001-1411-00000', paid: '', fte: '', jobHours: '', ...o });

describe('final payout stipends', () => {
  const s = setup();
  const run = (stipends) => calculate(s, { mode: 'finalPayout', contract: contract(), lastDay: '2026-10-30', paid: { dollars: 0, source: 'typed' }, stipends });

  it('pays earned to the last day minus paid YTD, and prints one short line per stipend', () => {
    const r = run([stip({ paid: 50, paidSource: 'Payment Distribution Summary, job 6' }), stip({ description: 'Club sponsor', amount: 500 })]);
    const [a, b] = r.stipends;
    expect(a.payCents).toBe(a.earnedCents - 5000);
    expect(a.paidSource).toBe('Payment Distribution Summary, job 6');
    expect(b.paidCents).toBeUndefined();
    const m = printModel(r, { school: 'Made Up School', abbrev: 'MUS', fiscalYear: 'FY2027', preparedOn: '2026-12-19', sources: {} });
    expect(m.stipendPayout).toHaveLength(2);
    expect(m.stipendPayout[0]).toMatchObject({ description: 'Coach', paid: '50.00' });
    expect(m.stipendPayout[1].paid).toBe('0.00');
    // the salary balance, the stipends and their sum: the stipends are not hidden inside the salary balance
    const bal = Object.fromEntries(m.balance);
    expect(r.stipendPayCents).toBe(a.payCents + b.payCents);
    expect(r.totalPayoutCents).toBe(r.balanceCents + r.stipendPayCents);
    expect(Object.keys(bal).slice(-3)).toEqual(['Salary balance to be paid', 'Stipends balance to be paid', 'Total final payout (enter in AptaFund)']);
    expect(bal['Balance to be paid']).toBeUndefined();
    const html = printHTML(m);
    expect(html).toMatch(/Stipends balance to be paid<\/b> \(included in the Total final payout above\)/);
    expect(html).toMatch(/Earned to the last day<\/th><th class="num">Paid YTD<\/th><th class="num">Final payout/);
    expect(html).not.toMatch(/Total stipend payout|its own AptaFund job|AptaFund job: FTE|If this stipend has already/);
    expect(html).toMatch(/Salary balance \+ stipends balance = total final payout, entered in AptaFund as one job/);
    // AptaFund: one new job for the total, each stipend's balance on its own account code (same code merged)
    const job = r.aptafund.newJob;
    expect(job.salary * 100).toBeCloseTo(r.totalPayoutCents, 5);
    expect(job.accounts.filter((x) => x.code === stip().code)).toHaveLength(1);
    expect(job.accounts.find((x) => x.code === stip().code).cents).toBe(r.stipendPayCents);
    expect(job.accounts.reduce((t, x) => t + x.cents, 0)).toBe(r.totalPayoutCents);
    expect(Object.fromEntries(m.payout).Amount).toBe((r.totalPayoutCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }));
  });

  it('shows dates as M/D/YYYY in text, never inside attribute values', () => {
    expect(usDates('Paid through 2026-10-30; box value="2026-10-30"; code 11000-1000-51300')).toBe('Paid through 10/30/2026; box value="2026-10-30"; code 11000-1000-51300');
  });

  it('a one-time stipend already paid pays only what is left at a final payout; one not paid yet pays in full', () => {
    const one = (o) => stip({ description: 'Summer work', kind: 'one-time', amount: 600, start: '2026-07-01', end: '2026-07-24', ...o });
    const r = run([one({ paid: 600, paidSource: 'Payment Distribution Summary, job 2' }), one({ description: 'Training', paid: 250 }), one({ description: 'Unpaid' })]);
    expect(r.stops).toEqual([]);
    expect(r.stipends.map((x) => x.payCents)).toEqual([0, 35000, 60000]);
    expect(r.stipends[0]).toMatchObject({ earnedCents: 60000, paidCents: 60000, paidSource: 'Payment Distribution Summary, job 2' });
    expect(r.stipends[0].notes.join(' ')).toMatch(/already paid in full/);
    expect(r.stipendPayCents).toBe(95000);
    expect(run([one({ paid: 700 })]).stops.map((x) => x.id)).toContain('stipend-paid-over');
  });

  it('warns when the same stipend is listed twice', () => {
    const r = run([stip(), stip()]);
    expect(r.checks.some((c) => c.id === 'stipend-twice' && c.level === 'warn')).toBe(true);
    expect(run([stip(), stip({ amount: 900 })]).checks.some((c) => c.id === 'stipend-twice')).toBe(false);
  });
});
