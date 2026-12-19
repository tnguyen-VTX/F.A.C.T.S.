import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { readPayScheduleWorkbook, READ_OPTS } from '../src/lib/paySchedule.js';
import { readPayPeriodsRows } from '../src/lib/payPeriodsReport.js';
import { applyPaySchedule } from '../src/lib/payrollSetupBuild.js';
import { newPayrollSetup, payCalendarNames } from '../src/lib/payrollSetup.js';

// The schools' own pay schedule workbooks (git-ignored): each has a tab per fiscal year with a column per pay calendar, and the reader
// must find the FY2027 tab whatever it is named ("FY27", "FY27 Pay Schedule", "FY27 Pay Periods") and add its calendars.
const F = { gsc: 'fixtures/gsc-pay-schedule-fy27.xlsx', rgs: 'fixtures/rgs-pay-schedule-fy27.xlsx', ccc: 'fixtures/ccc-pay-schedule-fy27.xlsx' };
const REPORT = 'fixtures/gsc-payroll-pay-periods.xlsx';

const fy27 = (file) => readPayScheduleWorkbook(XLSX.read(fs.readFileSync(file), READ_OPTS)).find((x) => x.fiscalYear === 'FY2027');
// { calendar: [first period, last period, regular periods, summer rows] }
function ranges(schedule) {
  const by = {};
  for (const p of schedule.periods) for (const c of p.calendars) {
    const e = (by[c] ||= [Infinity, -Infinity, 0, 0]);
    if (p.from) { e[0] = Math.min(e[0], p.no); e[1] = Math.max(e[1], p.no); e[2] += 1; } else e[3] += 1;
  }
  return by;
}

gate(!fs.existsSync(F.gsc))('Gilbert pay schedule workbook (tab "FY27")', () => {
  it('reads 29 periods with the Director, Admin and Teacher calendars', () => {
    const x = fy27(F.gsc);
    expect(x.sheet).toBe('FY27');
    expect(x.schedule.periods).toHaveLength(29);
    expect(ranges(x.schedule)).toEqual({ Director: [1, 26, 26, 0], Admin: [2, 27, 26, 0], Teacher: [3, 28, 26, 0] });
    expect(x.schedule.holidays.length).toBeGreaterThan(0);
    const s = applyPaySchedule(newPayrollSetup('gsc', 'FY2027'), x.schedule);
    expect(payCalendarNames(s).sort()).toEqual(['Admin', 'Director', 'Teacher']);
  });
  it.skipIf(!fs.existsSync(REPORT))('has the same dates as AptaFund\'s Payroll Pay Periods Report', () => {
    const wb = XLSX.read(fs.readFileSync(REPORT), { cellDates: true });
    const rep = readPayPeriodsRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null })).periods;
    const mine = fy27(F.gsc).schedule.periods.map((p) => [p.from, p.thru, p.payDate]);
    expect(mine).toEqual(rep.map((p) => [p.from, p.thru, p.payDate]));
  });
});

gate(!fs.existsSync(F.rgs))('RGS pay schedule workbook (tab "FY27 Pay Schedule")', () => {
  it('reads 24 periods, the summer rows and the balloon pay date', () => {
    const x = fy27(F.rgs);
    expect(x.sheet).toBe('FY27 Pay Schedule');
    expect(x.schedule.periods.filter((p) => p.from)).toHaveLength(24);
    expect(x.schedule.balloonPayDate).toBe('2027-06-10');
    expect(ranges(x.schedule)).toEqual({ Director: [1, 24, 24, 0], '225-Day_12-Month': [2, 23, 22, 2], '11 month': [3, 23, 21, 3], '9 month': [4, 23, 20, 4] });
  });
});

gate(!fs.existsSync(F.ccc))('Cesar Chavez pay schedule workbook (tab "FY27 Pay Periods")', () => {
  it('reads 26 periods with the Admin and Teachers/Ancillary calendars (the totals row is not a period)', () => {
    const x = fy27(F.ccc);
    expect(x.sheet).toBe('FY27 Pay Periods');
    expect(x.schedule.periods).toHaveLength(26);
    expect(ranges(x.schedule)).toEqual({ Admin: [1, 24, 24, 0], 'Teachers/Ancillary': [3, 26, 24, 0] });
  });
});

describe('pay schedule tab names', () => {
  const tab = (rows) => XLSX.utils.aoa_to_sheet(rows, { cellDates: true });
  const rows = [['#', 'From', 'Thru', 'Pay Date', 'Staff'], [1, new Date(Date.UTC(2026, 6, 1)), new Date(Date.UTC(2026, 6, 15)), new Date(Date.UTC(2026, 6, 24)), 1]];
  it('takes a tab named for the year and leaves out holidays, closures and calendars', () => {
    const wb = XLSX.utils.book_new();
    for (const n of ['FY27', 'FY26 Pay Periods', 'FY 2025 Pay Schedule', 'FY27 Holidays', 'FY27 School Calendar', 'Teacher', 'FY27x']) XLSX.utils.book_append_sheet(wb, tab(rows), n);
    expect(readPayScheduleWorkbook(wb).map((x) => [x.sheet, x.fiscalYear])).toEqual([['FY27', 'FY2027'], ['FY26 Pay Periods', 'FY2026'], ['FY 2025 Pay Schedule', 'FY2025']]);
  });
  it('drops a year tab that has no pay periods', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, tab([['Notes'], ['nothing here']]), 'FY27 Notes');
    expect(readPayScheduleWorkbook(wb)).toEqual([]);
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
