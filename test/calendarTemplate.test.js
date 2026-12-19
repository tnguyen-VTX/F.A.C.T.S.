import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { weekdaysOfYear, parseKind, buildTemplateWorkbook, readTemplateWorkbook, TEMPLATE_READ_OPTS } from '../src/lib/calendarTemplate.js';
import { applyTemplateTypes, newManualType, markRange } from '../src/lib/payrollSetupBuild.js';
import { newPayrollSetup, validateSetup } from '../src/lib/payrollSetup.js';
import { calendarTotal, countWorkDays } from '../src/lib/prorate.js';

// write to bytes and read back, as a file the user saved and opened
const roundTrip = (wb) => XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true }), TEMPLATE_READ_OPTS);

describe('calendar template', () => {
  it('lists the weekdays of a fiscal year', () => {
    const d = weekdaysOfYear('FY2027');
    expect([d.length, d[0], d.at(-1)]).toEqual([261, '2026-07-01', '2027-06-30']);
    expect(weekdaysOfYear('nonsense')).toEqual([]);
  });
  it('understands the words people type', () => {
    expect(['Instructional', 'instr', 'I', 'Non-instructional', 'non', 'NI', 'Closed', 'holiday', 'Break', 'Admin'].map(parseKind)).toEqual(['instructional', 'instructional', 'instructional', 'non-instructional', 'non-instructional', 'non-instructional', 'closed', 'closed', 'closed', 'admin']);
    expect(parseKind('')).toBeNull();
    expect(parseKind('maybe')).toBeNull();
  });
  it('a blank template, filled in by hand, reads back and ties to the contract days', () => {
    const wb = roundTrip(buildTemplateWorkbook({ fiscalYear: 'FY2027', schoolName: 'Made Up', types: [{ name: 'Teachers', declaredDays: 259 }] }));
    expect(wb.SheetNames).toEqual(['How to fill', 'Contract types', 'Teachers']);
    // the user closes Labor Day and marks a PD day, in the sheet
    const ws = wb.Sheets.Teachers;
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, cellDates: true });
    const at = (iso) => rows.findIndex((r) => r[0] instanceof Date && r[0].toISOString().slice(0, 10) === iso);
    ws['B' + (at('2026-09-07') + 1)] = { t: 's', v: 'Closed' };
    ws['C' + (at('2026-09-07') + 1)] = { t: 's', v: 'Labor Day' };
    ws['B' + (at('2026-08-03') + 1)] = { t: 's', v: 'non-instructional' };
    const r = readTemplateWorkbook(wb, { fiscalYear: 'FY2027' });
    expect(r.problems).toEqual([]);
    const t = r.types[0];
    expect(t.counts).toEqual({ instructional: 259, 'non-instructional': 1, admin: 0, closed: 1 });
    expect(t.declaredDays).toBe(259);
    const s = applyTemplateTypes(newPayrollSetup('x', 'FY2027'), r.types);
    expect(calendarTotal(s.calendars.teachers)).toBe(260);
    expect(s.closures).toEqual([{ date: '2026-09-07', note: 'Labor Day' }]);
    expect(validateSetup(s).some((c) => c.id === 'calendar-total' && c.level === 'stop')).toBe(true); // 260 work days, 259 declared: the screen says so
  });
  it('does not guess: blank kinds, bad dates, duplicates and weekends are reported and left out', () => {
    const ws = XLSX.utils.aoa_to_sheet([['Date', 'Kind', 'Note'], ['2026-08-03', 'Instructional'], ['2026-08-04', ''], ['soon', 'Closed'], ['2026-08-05', 'Instructional'], ['2026-08-05', 'Closed'], ['2026-08-08', 'Instructional']]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Staff');
    const r = readTemplateWorkbook(wb, { fiscalYear: '' });
    expect(r.types[0].calendar.days.map((d) => d.date)).toEqual(['2026-08-03', '2026-08-05']);
    expect(r.problems.map((p) => p.id).sort()).toEqual(['bad-date', 'bad-kind', 'dup-date', 'weekend']);
  });
  it('is not fooled by a workbook with no calendar tabs', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b']]), 'Other');
    expect(readTemplateWorkbook(wb)).toBeNull();
  });
});

describe('building a calendar by hand on the screen', () => {
  const days = weekdaysOfYear('FY2027');
  it('starts all instructional, then ranges are marked', () => {
    let { setup, error } = newManualType(newPayrollSetup('x', 'FY2027'), 'Teachers', days);
    expect(error).toBeUndefined();
    expect(calendarTotal(setup.calendars.teachers)).toBe(261);
    let r = markRange(setup, 'teachers', '2026-12-21', '2027-01-01', 'closed', 'Winter Break');
    expect(r.count).toBe(10); // 12/21 to 1/1 has 10 weekdays
    setup = markRange(r.setup, 'teachers', '2026-09-07', '', 'closed', 'Labor Day').setup;
    expect(calendarTotal(setup.calendars.teachers)).toBe(261 - 11);
    expect(setup.calendars.teachers.days.find((d) => d.date === '2026-09-07')).toMatchObject({ kind: 'closed', note: 'Labor Day' });
  });
  it('refuses a missing or repeated name; weekends are not marked as work days', () => {
    const base = newManualType(newPayrollSetup('x', 'FY2027'), 'Teachers', days).setup;
    expect(newManualType(base, '  ', days).error).toMatch(/name/);
    expect(newManualType(base, 'teachers', days).error).toMatch(/already/);
    const r = markRange(base, 'teachers', '2026-08-08', '2026-08-09', 'instructional'); // a Saturday and Sunday
    expect(r.count).toBe(0);
  });
});

describe('manual contract type questions', () => {
  it('keeps only the window, closes the closure list, and carries days, hours and pay calendar', () => {
    const days = weekdaysOfYear('FY2027');
    let base = newPayrollSetup('x', 'FY2027');
    base = { ...base, closures: [{ date: '2026-09-07', note: 'Labor Day' }, { date: '2026-11-26', note: 'Thanksgiving' }, { date: '2026-10-12', note: 'PD', group: 'Admins' }] };
    const r = newManualType(base, 'Teachers', days, { declaredDays: 190, firstDay: '2026-08-10', lastDay: '2027-05-28', hoursPerDay: 7.5, payCalendar: 'T', useClosures: true });
    const ct = r.setup.contractTypes[0];
    expect([ct.declaredDays, ct.firstDay, ct.lastDay, ct.hoursPerDay]).toEqual([190, '2026-08-10', '2027-05-28', 7.5]);
    const cal = r.setup.calendars.teachers.days;
    expect(cal[0].date).toBe('2026-08-10');
    expect(cal.at(-1).date).toBe('2027-05-28');
    expect(r.closedFromList).toBe(2); // the Admins-only closure is not this type's
    expect(r.workDays).toBe(cal.length - 2);
    expect(newManualType(base, 'X', days, { firstDay: '2027-01-01', lastDay: '2026-08-01' }).error).toMatch(/first day/);
    // no options: every weekday, as before
    expect(newManualType(base, 'All', days).workDays).toBe(days.length);
  });
});

import { parsePeriodsText, everyNDays, setManualPeriods, addHoliday, removeHoliday } from '../src/lib/payrollSetupBuild.js';
import { payPlan } from '../src/lib/prorate.js';
describe('manual setup for any school', () => {
  it('a four-day week leaves Friday off the calendar', () => {
    const days = weekdaysOfYear('FY2027');
    const r = newManualType(newPayrollSetup('x', 'FY2027'), 'Four day', days, { workWeek: [1, 2, 3, 4] });
    expect(r.setup.calendars['four-day'].days.every((d) => new Date(d.date + 'T00:00:00Z').getUTCDay() !== 5)).toBe(true);
    expect(r.workDays).toBeLessThan(days.length * 0.85);
  });
  it('pasted periods, a summer row, even periods, and holidays', () => {
    const r = parsePeriodsText('2026-07-01, 2026-07-15, 7/24/2026\n2026-07-16\t2026-07-31\t2026-08-07\n2026-06-30\nbad, line');
    expect(r.problems.length).toBe(1);
    expect(r.periods.length).toBe(3);
    expect(r.periods[2]).toMatchObject({ from: '', thru: '', payDate: '2026-06-30' });
    const e = everyNDays(14, '2026-07-01', '2026-07-17', 26);
    expect(e.periods.length).toBe(26);
    expect(e.periods[1]).toMatchObject({ from: '2026-07-15', thru: '2026-07-28', payDate: '2026-07-31' });
    let s = setManualPeriods(newPayrollSetup('x', 'FY2027'), ['Teachers', 'Admin'], [...r.periods.slice(0, 2), ...e.periods.slice(2, 4)]);
    expect(s.paySchedule.periods[0]).toMatchObject({ no: 1, calendars: ['Teachers', 'Admin'] });
    s = setManualPeriods(s, ['Teachers'], r.periods);
    expect(s.paySchedule.balloonPayDate).toBe('2026-06-30');
    expect(payPlan(s.paySchedule, 'Teachers', '2026-07-01', '2026-07-31').periods ?? payPlan(s.paySchedule, 'Teachers', '2026-07-01', '2026-07-31')).toBeTruthy();
    s = addHoliday(s, '2026-12-21', 'Winter break', '');
    expect(s.closures.map((c) => c.date)).toContain('2026-12-21');
    s = removeHoliday(s, '2026-12-21');
    expect(s.closures.map((c) => c.date)).not.toContain('2026-12-21');
  });
});

import { calendarDiffs, flipDay, markRangeMany } from '../src/lib/payrollSetupBuild.js';
describe('calendars of one school with different days off', () => {
  it('lists days the types disagree on, flips one, and marks all types at once', () => {
    const days = weekdaysOfYear('FY2027');
    let s = newPayrollSetup('x', 'FY2027');
    s = newManualType(s, 'Teachers', days, { firstDay: '2026-08-10', lastDay: '2027-05-28' }).setup;
    s = newManualType(s, 'Admin', days, { firstDay: '2026-07-01', lastDay: '2027-06-30' }).setup;
    s = markRange(s, 'teachers', '2026-12-21', '2026-12-23', 'closed', 'Break').setup;
    const d = calendarDiffs(s);
    expect(d.some((x) => x.date === '2026-12-22' && x.cells.teachers === false && x.cells.admin === true)).toBe(true);
    expect(d.some((x) => x.date === '2026-07-06')).toBe(true); // before the teachers' first day
    s = flipDay(s, 'admin', '2026-12-22');
    expect(calendarDiffs(s).some((x) => x.date === '2026-12-22')).toBe(false);
    s = flipDay(s, 'admin', '2026-12-22');
    expect(calendarDiffs(s).some((x) => x.date === '2026-12-22')).toBe(true);
    const r = markRangeMany(s, 'all', '2026-12-24', '2026-12-24', 'closed', 'Christmas Eve');
    expect(r.types).toBe(2);
    expect(calendarDiffs(r.setup).some((x) => x.date === '2026-12-24')).toBe(false);
  });
});
