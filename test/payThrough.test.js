import { describe, it, expect } from 'vitest';
import { payPlan } from '../src/lib/prorate.js';
import { stipendResult } from '../src/lib/proratedCalc.js';

// A made-up school: semi-monthly periods through August, one pay calendar
const per = (no, from, thru, payDate) => ({ no, from, thru, payDate, calendars: ['Staff'] });
const sched = { balloonPayDate: '', periods: [
  per(1, '2026-08-16', '2026-08-31', '2026-09-10'), per(2, '2026-09-01', '2026-09-15', '2026-09-25'), per(3, '2026-09-16', '2026-09-30', '2026-10-09'),
  per(4, '2026-10-01', '2026-10-15', '2026-10-23'), per(5, '2026-10-16', '2026-10-31', '2026-11-10'), per(6, '2026-11-01', '2026-11-15', '2026-11-25') ] };

describe('pay through the end of the pay schedule (a school rule)', () => {
  it('default: only periods inside the contract dates; with the rule: every period from the start to the end of the schedule', () => {
    expect(payPlan(sched, 'Staff', '2026-08-24', '2026-10-20').periods).toBe(5);
    const t = payPlan(sched, 'Staff', '2026-08-24', '2026-10-20', { through: true });
    expect(t.periods).toBe(6);
    expect(t.counted.map((p) => p.no)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(payPlan(sched, 'Staff', '2026-09-20', '2026-10-20', { through: true }).periods).toBe(4);
  });
  it('a contract that ends before the calendar\'s last day stops at its own pay period (yearEnd)', () => {
    expect(payPlan(sched, 'Staff', '2026-08-24', '2026-10-20', { through: true, yearEnd: '2026-11-13' }).periods).toBe(5);
    expect(payPlan(sched, 'Staff', '2026-08-24', '2026-11-13', { through: true, yearEnd: '2026-11-13' }).periods).toBe(6);
  });
});

describe('a continuous stipend at a final payout', () => {
  const cal = { days: ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'].map((date) => ({ date, kind: 'instructional' })) };
  const setup = { paySchedule: sched, rules: {} };
  const base = { description: 'Club', kind: 'continuous', amount: 400, start: '2026-09-01', end: '2026-10-30', code: 'x' };
  const ctx = { setup, cal, payCalendar: 'Staff', lastDay: '2026-09-03', contractDays: 8, hoursPerDay: 7, contractStart: '2026-09-01', contractEnd: '2026-10-30' };
  it('pays the whole earned amount when nothing was paid so far, with a reminder', () => {
    const r = stipendResult(base, ctx);
    expect(r.payCents).toBe(15000);
    expect(r.notes.join(' ')).toMatch(/type what was paid/);
  });
  it('a stipend whose stated amount is the total for its dates pays that total over those dates', () => {
    const r = stipendResult({ ...base, isTotal: true, lastDay: null }, { ...ctx, lastDay: null });
    expect(r.annualCents).toBe(40000); // the stated total (not prorated again): 4 work days in its dates of the 8 contract days
    expect(r.payCents).toBe(40000);
  });
  it('pays only earned minus paid, and stops when more was paid than earned', () => {
    const r = stipendResult({ ...base, paid: 60 }, ctx);
    expect([r.earnedCents, r.paidCents, r.payCents]).toEqual([15000, 6000, 9000]);
    expect(stipendResult({ ...base, paid: 200 }, ctx).checks.map((c) => c.id)).toContain('stipend-paid-over');
    // a few cents over (rounding between pay periods) is not an overpayment
    const rounded = stipendResult({ ...base, paid: 150.03 }, ctx);
    expect([rounded.payCents, rounded.checks.length]).toEqual([0, 0]);
  });
});

import { datesChecks } from '../src/lib/prorate.js';
describe('end date before the contract type\'s last day', () => {
  const cal = { days: ['2027-06-07', '2027-06-08', '2027-06-09', '2027-06-10', '2027-06-11'].map((date) => ({ date, kind: 'instructional' })) };
  const ids = (end) => datesChecks(cal, { start: '2027-06-07', end, lastDay: '2027-06-11' }).map((c) => c.id);
  it('warns when work days are left after the end, and not at the last day', () => {
    expect(ids('2027-06-09')).toContain('end-short');
    expect(ids('2027-06-11')).not.toContain('end-short');
  });
  it('says how many work days earlier', () => {
    expect(datesChecks(cal, { start: '2027-06-07', end: '2027-06-10', lastDay: '2027-06-11' }).find((c) => c.id === 'end-short').text).toMatch(/1 work day before/);
  });
});

describe('endShortCheck', () => {
  const cal = { days: ['2027-06-08', '2027-06-09', '2027-06-10', '2027-06-11'].map((date) => ({ date, kind: 'instructional' })) };
  it('counts work days after the end up to the type\'s last day, and is quiet at or past it', async () => {
    const { endShortCheck } = await import('../src/lib/prorate.js');
    expect(endShortCheck(cal, { end: '2027-06-09', lastDay: '2027-06-11' })[0].id).toBe('end-short');
    expect(endShortCheck(cal, { end: '2027-06-11', lastDay: '2027-06-11' })).toEqual([]);
  });
});
