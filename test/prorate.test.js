import { describe, it, expect } from 'vitest';
import {
  roundCents, toCents, dailyRate, hourlyRate, dockPay, prorate, balance, payPlan, installments,
  countWorkDays, monthCounts, nextWorkDay, calendarChecks, datesChecks, payChecks, finalPayoutPlan, stipendOneTime, calendarTotal,
} from '../src/lib/prorate.js';

// Made-up school year calendar: every weekday from 2026-08-03 to 2027-05-28 is a work day except two closures.
function weekdays(from, to, closed = []) {
  const days = [];
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    const dow = new Date(t).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    days.push({ date: iso, kind: closed.includes(iso) ? 'closed' : 'instructional' });
  }
  return { days };
}

// RGS-shaped pay schedule (FY27, 9-month and Director columns, the periods the tests need).
const row = (no, from, thru, payDate, cals) => ({ no, from, thru, payDate, calendars: cals });
const NINE = ['9 month'];
const schedule = {
  balloonPayDate: '2027-06-10',
  periods: [
    row(10, '2026-11-01', '2026-11-15', '2026-11-25', [...NINE, 'Director']),
    row(11, '2026-11-16', '2026-11-30', '2026-12-10', [...NINE, 'Director']),
    row(12, '2026-12-01', '2026-12-15', '2026-12-18', [...NINE, 'Director']),
    row(13, '2026-12-16', '2026-12-31', '2027-01-08', [...NINE, 'Director']),
    row(14, '2027-01-01', '2027-01-15', '2027-01-25', [...NINE, 'Director']),
    row(15, '2027-01-16', '2027-01-31', '2027-02-10', [...NINE, 'Director']),
    row(16, '2027-02-01', '2027-02-15', '2027-02-25', [...NINE, 'Director']),
    row(17, '2027-02-16', '2027-02-28', '2027-03-10', [...NINE, 'Director']),
    row(18, '2027-03-01', '2027-03-15', '2027-03-25', [...NINE, 'Director']),
    row(19, '2027-03-16', '2027-03-31', '2027-04-09', [...NINE, 'Director']),
    row(20, '2027-04-01', '2027-04-15', '2027-04-23', [...NINE, 'Director']),
    row(21, '2027-04-16', '2027-04-30', '2027-05-10', [...NINE, 'Director']),
    row(22, '2027-05-01', '2027-05-15', '2027-05-25', [...NINE, 'Director']),
    row(23, '2027-05-16', '2027-05-31', '2027-06-10', [...NINE, 'Director']),
    // four summer installment rows for the 9-month calendar, paid on the balloon date
    ...['June', 'July', 'July2', 'August'].map((m, i) => row(null, null, null, '2027-06-10', NINE)),
    row(24, '2027-06-01', '2027-06-15', '2027-06-25', ['Director']),
  ],
};

describe('rounding and rates', () => {
  it('rounds half away from zero', () => {
    expect(roundCents(15150.731707)).toBe(15150.73);
    expect(roundCents(0.285)).toBe(0.29);
    expect(roundCents(-0.285)).toBe(-0.29);
    expect(toCents(891.2194)).toBe(89122);
  });
  it('daily rate is full-year salary over the full contract days, unrounded', () => {
    expect(dailyRate(55000, 190)).toBeCloseTo(289.47368421, 8);
    expect(dailyRate(26100, 0)).toBeNull();
    expect(hourlyRate(127.32, 7.5)).toBeCloseTo(16.976, 3);
    expect(dockPay(2, 16.975609)).toBeCloseTo(33.95, 2);
  });
});

describe('trusted workbook cases (cached results from the RGS workbook)', () => {
  it('final payout A: 55,000 over 190 days, 38 days worked, 6,671.04 paid -> balance 4,328.96', () => {
    const pr = prorate([{ salary: 55000, contractDays: 190, workDays: 38, fte: 1 }]);
    expect(pr.proratedCents).toBe(1100000);
    const b = balance({ proratedCents: pr.proratedCents, paidYtd: 6671.04 });
    expect(b.balanceCents).toBe(432896);
    expect(b.paidOverProrated).toBe(false);
  });
  it('final payout B: 15,660 over 190 days, 63 days, 3,262.50 paid -> balance 1,930.03', () => {
    const pr = prorate([{ salary: 15660, contractDays: 190, workDays: 63 }]);
    expect(pr.proratedCents).toBe(519253);
    expect(balance({ proratedCents: pr.proratedCents, paidYtd: 3262.5 }).balanceCents).toBe(193003);
  });
  it('new hire: 27,135 over 190 days, 130 days -> 18,566.05', () => {
    expect(prorate([{ salary: 27135, contractDays: 190, workDays: 130, fte: 1 }]).proratedCents).toBe(1856605);
  });
  it('rehire: 75,100 over 190 days, 132 days -> 52,174.74', () => {
    expect(prorate([{ salary: 75100, contractDays: 190, workDays: 132 }]).proratedCents).toBe(5217474);
  });
  it('newest prorated tab: 26,100 over 190 days (not 205), 119 days -> 16,346.84; 17 periods 961.58, balloon 4,807.88', () => {
    const pr = prorate([{ salary: 26100, contractDays: 190, workDays: 119, fte: 1 }]);
    expect(pr.parts[0].daily).toBeCloseTo(137.368421, 5);
    expect(pr.proratedCents).toBe(1634684);
    const ins = installments(pr.proratedCents, 17, 5);
    expect(ins.each).toBe(96158);
    expect(ins.balloonCents).toBe(480788);
    expect(ins.totalCents).toBe(1634684);
  });
  it('two segments (FTE 1.0 then 0.8) are summed unrounded and rounded once -> 55,542.76', () => {
    const pr = prorate([
      { salary: 64916, contractDays: 205, workDays: 57, fte: 1 },
      { salary: 64916, contractDays: 205, workDays: 148, fte: 0.8 },
    ]);
    expect(pr.proratedCents).toBe(5554276);
    expect(pr.parts[1].gross).toBeCloseTo(37492.948292, 5);
  });
});

describe('Paid YTD over the pro-rated salary stops', () => {
  it('flags in whole cents', () => {
    expect(balance({ proratedCents: 100000, paidYtd: 1000.01 }).paidOverProrated).toBe(true);
    expect(balance({ proratedCents: 100000, paidYtd: 1000 }).paidOverProrated).toBe(false);
    const stop = payChecks(balance({ proratedCents: 100000, paidYtd: 1000.01 }));
    expect(stop.some((c) => c.level === 'stop' && c.id === 'paid-over')).toBe(true);
  });
});

describe('pay periods and installments (penny case)', () => {
  const plan = payPlan(schedule, '9 month', '2026-11-16', '2027-05-28');
  it('counts the periods that overlap the dates plus the summer rows', () => {
    expect(plan.periods).toBe(17); // periods 11-23 (13) + 4 summer rows
    expect(plan.balloonPeriods).toBe(5); // period 23 plus the 4 summer rows, all paid 6/10/2027
    expect(plan.totalChecks).toBe(13);
    expect(plan.beginDate).toBe('2026-11-16');
    expect(plan.lumpSumDate).toBe('2027-05-31'); // a period end date, not the pay date
    expect(plan.multiplier).toBe(5);
  });
  it('15,150.73 over 17 periods: 891.22 each, balloon 4,456.09, adds up to the cent', () => {
    const ins = installments(1515073, plan.periods, plan.balloonPeriods);
    expect(ins.each).toBe(89122);
    expect(ins.regular).toBe(12);
    expect(ins.balloonCents).toBe(445609);
    expect(ins.totalCents).toBe(1515073);
  });
  it('with no balloon the leftover cents go on the last installment', () => {
    const dir = payPlan(schedule, 'Director', '2026-11-16', '2027-05-28');
    expect(dir.balloonPeriods).toBe(0);
    const ins = installments(1000001, 3, 0);
    expect(ins.totalCents).toBe(1000001);
    expect(ins.checks.map((c) => c.cents)).toEqual([333334, 333334, 333333]);
  });
  it('a new hire on 1/16 begins at the period that starts 1/16', () => {
    expect(payPlan(schedule, '9 month', '2027-01-16', '2027-05-28').beginDate).toBe('2027-01-16');
  });
});

describe('final payout lump sum', () => {
  it('goes in the period containing the last day', () => {
    const f = finalPayoutPlan(
      { periods: [row(8, '2026-10-01', '2026-10-15', '2026-10-23', NINE), row(9, '2026-10-16', '2026-10-31', '2026-11-10', NINE)] },
      '9 month', '2026-10-26', 432896,
    );
    expect(f.ok).toBe(true);
    expect(f.lumpSumDate).toBe('2026-10-31');
    expect(f.payDate).toBe('2026-11-10');
    expect(finalPayoutPlan({ periods: [] }, '9 month', '2026-10-26', 1).ok).toBe(false);
  });
});

describe('work-day counting', () => {
  const cal = weekdays('2026-08-03', '2027-05-28', ['2026-11-26', '2026-12-25']);
  it('counts both ends and skips closures and weekends', () => {
    expect(countWorkDays(cal, '2026-11-23', '2026-11-27')).toBe(4); // Thanksgiving closed
    expect(countWorkDays(cal, '2026-11-23', '2026-11-23')).toBe(1);
    expect(countWorkDays(cal, '2026-11-28', '2026-11-29')).toBe(0);
    expect(countWorkDays(cal, '2027-05-28', '2026-08-03')).toBe(0);
  });
  it('month table adds up to the count', () => {
    const m = monthCounts(cal, '2026-11-16', '2027-01-31');
    expect(m.reduce((a, x) => a + x.days, 0)).toBe(countWorkDays(cal, '2026-11-16', '2027-01-31'));
    expect(m[0].month).toBe('2026-11');
  });
  it('a start on a non-work day counts from the next work day, with a warning', () => {
    expect(nextWorkDay(cal, '2026-11-26')).toBe('2026-11-27');
    const c = datesChecks(cal, { start: '2026-11-26', end: '2027-05-28', firstDay: '2026-08-03', lastDay: '2027-05-28' });
    expect(c.some((x) => x.id === 'start-not-work-day' && x.level === 'warn')).toBe(true);
  });
  it('stops on dates outside the contract window or out of order', () => {
    expect(datesChecks(cal, { start: '2026-07-01', end: '2027-05-28', firstDay: '2026-08-03' }).some((x) => x.id === 'start-early')).toBe(true);
    expect(datesChecks(cal, { start: '2027-05-01', end: '2027-04-01' }).some((x) => x.id === 'dates-order')).toBe(true);
    expect(datesChecks(cal, { start: '', end: '' })[0].level).toBe('stop');
  });
  it('calendar total is checked against the declared contract length', () => {
    const n = calendarTotal(cal);
    expect(calendarChecks(cal, { declaredDays: n })[0].level).toBe('ok');
    expect(calendarChecks(cal, { declaredDays: n + 1 })[0].level).toBe('stop');
  });
  it('a weekend work day warns', () => {
    const c = { days: [{ date: '2026-08-08', kind: 'instructional' }] }; // a Saturday
    expect(calendarChecks(c).some((x) => x.id === 'weekend-work-day')).toBe(true);
  });
});

describe('stipends', () => {
  const cal = weekdays('2026-08-03', '2026-08-28');
  it('one-time is paid in full when the employee is still there', () => {
    expect(stipendOneTime({ amount: 1000, periodThru: '2026-08-31', lastDay: null, start: '2026-08-03', end: '2026-08-28', cal })).toEqual({ cents: 100000, prorated: false });
  });
  it('one-time is prorated by work days when the last day comes before its pay period', () => {
    const r = stipendOneTime({ amount: 1000, periodThru: '2026-08-31', lastDay: '2026-08-14', start: '2026-08-03', end: '2026-08-28', cal });
    expect(r.prorated).toBe(true);
    expect(r.cents).toBe(50000); // 10 of 20 work days
  });
});
