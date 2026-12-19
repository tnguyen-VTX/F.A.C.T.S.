import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { applyPayPeriods, calendarRanges, checkPayCalendars, readPayPeriodsRows } from '../src/lib/payPeriodsReport.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';

const serial = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000) + 25569;
const HEAD = ['Status', 'Payroll Period', 'Period Begin Date', 'Period End Date', 'Period Pay Date', 'Payable Days'];
const line = (n, a, b, c) => ['Active', `Period ${String(n).padStart(2, '0')}`, serial(a), serial(b), serial(c), 10];
const rows = [['Some School'], ['Payroll Pay Periods Report'], ['[Cycle Name]: "FY2027"; Created On: 12/1/2026'], [''], HEAD,
  line(1, '2026-07-01', '2026-07-14', '2026-07-20'), line(2, '2026-07-15', '2026-07-28', '2026-08-03'), line(3, '2026-07-29', '2026-08-11', '2026-08-17'), line(4, '2026-08-12', '2026-08-25', '2026-08-31')];

describe('Payroll Pay Periods Report', () => {
  const r = readPayPeriodsRows(rows);
  it('reads the periods with their numbers, dates and pay dates', () => {
    expect(r.periods).toEqual([
      { no: 1, from: '2026-07-01', thru: '2026-07-14', payDate: '2026-07-20' }, { no: 2, from: '2026-07-15', thru: '2026-07-28', payDate: '2026-08-03' },
      { no: 3, from: '2026-07-29', thru: '2026-08-11', payDate: '2026-08-17' }, { no: 4, from: '2026-08-12', thru: '2026-08-25', payDate: '2026-08-31' }]);
    expect([r.school, r.cycle, r.warnings]).toEqual(['Some School', 'FY2027', []]);
  });
  it('warns about a gap, and about a file that is not this report', () => {
    const gap = readPayPeriodsRows([HEAD, line(1, '2026-07-01', '2026-07-14', '2026-07-20'), line(2, '2026-07-16', '2026-07-28', '2026-08-03')]);
    expect(gap.warnings.join(' ')).toMatch(/gap or overlap between period 1/);
    expect(readPayPeriodsRows([['Name', 'Pay'], ['a', 1]]).warnings[0]).toMatch(/No "Period Begin Date"/);
  });
  it('puts each period in the calendars whose period numbers include it; the balloon date and holidays are kept', () => {
    let s = newPayrollSetup('x', 'FY2027');
    s = { ...s, paySchedule: { balloonPayDate: '', periods: [], holidays: [{ date: '2026-09-07', note: 'Labor Day' }] } };
    const cals = [{ name: 'Admin', from: 1, to: 4 }, { name: 'Teachers', from: 2, to: 3 }];
    s = applyPayPeriods(s, r.periods, cals, '2026-08-31');
    expect(s.paySchedule.periods.map((p) => [p.no, p.calendars])).toEqual([[1, ['Admin']], [2, ['Admin', 'Teachers']], [3, ['Admin', 'Teachers']], [4, ['Admin']]]);
    expect(s.paySchedule.balloonPayDate).toBe('2026-08-31');
    expect(s.paySchedule.holidays).toHaveLength(1);
    expect(calendarRanges(s)).toEqual([{ name: 'Admin', from: 1, to: 4 }, { name: 'Teachers', from: 2, to: 3 }]);
  });
  it('checks the calendar rows: names, whole numbers in range, order, periods in no calendar', () => {
    const lv = (cals) => checkPayCalendars(r.periods, cals).map((x) => x.level + ':' + x.text.slice(0, 24));
    expect(lv([{ name: '', from: 1, to: 2 }])[0]).toMatch(/^stop:Calendar 1 has no name/);
    expect(lv([{ name: 'A', from: 1, to: 9 }])[0]).toMatch(/^stop:A: the first and last/);
    expect(lv([{ name: 'A', from: 3, to: 2 }])[0]).toMatch(/^stop:A: the first period/);
    expect(lv([{ name: 'A', from: 1, to: 2 }, { name: 'a', from: 3, to: 4 }])[0]).toMatch(/^stop:Two calendars/);
    expect(checkPayCalendars(r.periods, [{ name: 'A', from: 1, to: 3 }])).toEqual([{ level: 'warn', text: 'Period 4 is in no calendar, so no contract is paid in it.' }]);
    expect(checkPayCalendars(r.periods, [{ name: 'A', from: 1, to: 4 }])).toEqual([]);
  });
});

const real = 'fixtures/gsc-payroll-pay-periods.xlsx';
describe.skipIf(!fs.existsSync(real))('the real report (fixture, git-ignored)', () => {
  it('reads every row of the report, in order, with no warnings', () => {
    const wb = XLSX.read(fs.readFileSync(real), { type: 'buffer', cellDates: true });
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
    const head = raw.findIndex((x) => x.includes('Payroll Period'));
    const data = raw.slice(head + 1).filter((x) => x[1]);
    const r = readPayPeriodsRows(raw);
    expect(r.periods.length).toBe(data.length);
    expect(r.warnings).toEqual([]);
    expect(r.periods.map((p) => p.no)).toEqual(data.map((x) => Number(String(x[1]).match(/(\d+)$/)[1])));
    r.periods.forEach((p, i) => expect(p.payDate >= p.thru).toBe(true));
  });
});
