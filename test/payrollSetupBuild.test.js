import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { colorMapFor, colorChecks, daysFromName, applyCalendarTab, closureList, markDay, applyPaySchedule, setContractType, removeContractType } from '../src/lib/payrollSetupBuild.js';
import { newPayrollSetup, validateSetup, setupIsUsable } from '../src/lib/payrollSetup.js';
import { saveSetup, loadSetup, listSetups, deleteSetup } from '../src/lib/payrollSetupStore.js';
import { readCalendarWorkbook, READ_OPTS } from '../src/lib/calendarFile.js';
import { readPayScheduleWorkbook, READ_OPTS as PAY_OPTS } from '../src/lib/paySchedule.js';
import { countWorkDays } from '../src/lib/prorate.js';

const fake = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const read = (colors, legend) => ({ days: [], legend, colors: colors.map(([rgb, count]) => ({ rgb, count })), typed: {} });
const LEG = [{ name: 'School Closed', kind: 'closed', rgb: '8064A2' }, { name: 'Professional Development', kind: 'non-instructional', rgb: 'FFC000' }];

describe('color meanings', () => {
  it('proposes from the legend; keeps what the user confirmed', () => {
    const m = colorMapFor([{ sheet: 'A', read: read([['8064A2', 5]], LEG) }]);
    expect(m['8064A2']).toMatchObject({ kind: 'closed', confirmed: false });
    const again = colorMapFor([{ sheet: 'A', read: read([['8064A2', 5]], LEG) }], { '8064A2': { kind: 'closed', confirmed: true } });
    expect(again['8064A2'].confirmed).toBe(true);
  });
  it('two colors for one kind, and unconfirmed or unknown colors, are reported', () => {
    const reads = [{ sheet: 'A', read: read([['8064A2', 5], ['A78CBC', 1]], LEG) }];
    const map = { '8064A2': { kind: 'closed', confirmed: true }, A78CBC: { kind: 'closed', confirmed: true } };
    expect(colorChecks(reads, map).map((c) => c.id)).toContain('many-colors-one-kind');
    expect(colorChecks(reads, { ...map, A78CBC: { kind: 'unknown' } }).map((c) => c.id)).toContain('unknown-color');
    expect(colorChecks(reads, { '8064A2': { kind: 'closed', confirmed: false } }).map((c) => c.id)).toContain('unconfirmed-color');
    expect(colorChecks(reads, map).some((c) => c.id === 'not-legend-color' && /A78CBC/.test(c.text))).toBe(true);
  });
});

describe('building a setup', () => {
  const rd = { days: [{ date: '2026-08-03', weekend: false, rgb: null }, { date: '2026-08-04', weekend: false, rgb: '8064A2' }, { date: '2026-08-05', weekend: false, rgb: null }], legend: LEG, colors: [{ rgb: '8064A2', count: 1 }], typed: { '2026-08': { instructional: 2, nonInstructional: 0 } } };
  const map = { '8064A2': { kind: 'closed', confirmed: true } };
  it('daysFromName only proposes', () => {
    expect(daysFromName('190-Day_9-Month')).toBe(190);
    expect(daysFromName('Teacher')).toBeNull();
  });
  it('adds a contract type from a tab, keeps the user\'s choices on refresh, and ties out the month', () => {
    let { setup, check, total } = applyCalendarTab(newPayrollSetup('x', 'FY2027'), { sheet: '2-Day', read: rd }, map);
    expect([check, total]).toEqual([[], 2]);
    expect(setup.contractTypes[0]).toMatchObject({ id: '2-day', declaredDays: null, payCalendar: '', firstDay: '2026-08-03', lastDay: '2026-08-05' });
    setup = setContractType(setup, '2-day', { payCalendar: 'Teacher', hoursPerDay: 7 });
    setup = applyCalendarTab(setup, { sheet: '2-Day', read: rd }, map).setup;
    expect(setup.contractTypes).toHaveLength(1);
    expect(setup.contractTypes[0]).toMatchObject({ payCalendar: 'Teacher', hoursPerDay: 7 });
  });
  it('a hand correction is recorded and closures follow the calendars and holiday list', () => {
    let { setup } = applyCalendarTab(newPayrollSetup('x', 'FY2027'), { sheet: 'T', read: rd }, map);
    setup = markDay(setup, 't', '2026-08-05', 'closed', 'Memorial Day');
    expect(setup.calendars.t.days.find((d) => d.date === '2026-08-05')).toMatchObject({ kind: 'closed', note: 'Memorial Day' });
    expect(countWorkDays(setup.calendars.t, '2026-08-03', '2026-08-05')).toBe(1);
    setup = applyPaySchedule(setup, { balloonPayDate: '', periods: [], holidays: [{ date: '2026-09-07', note: 'Labor Day' }] });
    expect(setup.closures).toEqual([{ date: '2026-08-04', note: '' }, { date: '2026-08-05', note: 'Memorial Day' }, { date: '2026-09-07', note: 'Labor Day' }]);
    expect(removeContractType(setup, 't').contractTypes).toEqual([]);
  });
});

describe('storage', () => {
  it('keeps a setup per school and year', () => {
    const st = fake();
    const a = newPayrollSetup('s1', 'FY2027');
    expect(saveSetup(st, a)).toBe(true);
    expect(loadSetup(st, 's1', 'FY2027').schoolId).toBe('s1');
    expect(loadSetup(st, 's2', 'FY2027')).toBeNull();
    expect(listSetups(st, 's1')).toHaveLength(1);
    deleteSetup(st, 's1', 'FY2027');
    expect(loadSetup(st, 's1', 'FY2027')).toBeNull();
  });
});

const cal = 'fixtures/rgs-work-calendars-fy2027.xlsx', pay = 'fixtures/rgs-pay-schedule.xlsx';
describe.skipIf(!existsSync(cal) || !existsSync(pay))('real RGS setup, end to end', () => {
  it('builds a setup that passes every check once the user confirms colors and pay calendars', () => {
    const reads = readCalendarWorkbook(XLSX.read(readFileSync(cal), READ_OPTS));
    const colorMap = colorMapFor(reads);
    const gold = Object.entries(colorMap).filter(([, m]) => m.kind === 'unknown').map(([k]) => k);
    expect(gold).toEqual(['FFC000']); // the one color the legend cannot settle
    expect(colorChecks(reads, colorMap).some((c) => c.id === 'unknown-color')).toBe(true);
    for (const [k, m] of Object.entries(colorMap)) colorMap[k] = { ...m, kind: k === 'FFC000' ? 'non-instructional' : m.kind, confirmed: true };
    expect(colorChecks(reads, colorMap).filter((c) => c.level === 'stop')).toEqual([]);
    let setup = newPayrollSetup('rgs', 'FY2027');
    for (const r of reads) { const x = applyCalendarTab(setup, r, colorMap); expect(x.problems).toEqual([]); expect(x.check).toEqual([]); setup = x.setup; }
    const sched = readPayScheduleWorkbook(XLSX.read(readFileSync(pay), PAY_OPTS)).find((x) => x.fiscalYear === 'FY2027');
    setup = applyPaySchedule(setup, sched.schedule);
    const pays = { '240-day-12-month': 'Director', '225-day-12-month': '225-Day_12-Month', '205-day-11-month': '11 month', '190-day-9-month': '9 month' };
    for (const ct of setup.contractTypes) setup = setContractType(setup, ct.id, { payCalendar: pays[ct.id] });
    expect(validateSetup(setup).filter((c) => c.level === 'stop')).toEqual([]);
    expect(setupIsUsable(setup)).toBe(true);
    expect(setup.contractTypes.map((c) => c.declaredDays)).toEqual([240, 225, 205, 190]);
  });
});

describe('pay rule check', () => {
  const real = existsSync('fixtures/rgs-pay-schedule.xlsx');
  it.skipIf(!real)('RGS: 24 periods per calendar and the 10th/25th rule; only the Christmas-week date is flagged', async () => {
    const { payRuleChecks } = await import('../src/lib/payrollSetup.js');
    const sch = readPayScheduleWorkbook(XLSX.read(readFileSync('fixtures/rgs-pay-schedule.xlsx'), PAY_OPTS)).find((x) => x.fiscalYear === 'FY2027').schedule;
    expect(payRuleChecks({ ...sch, rule: { periodsPerYear: 24, payDays: [10, 25] } }).map((c) => c.id + ' ' + c.text.match(/\d{4}-\d{2}-\d{2}/)[0])).toEqual(['pay-rule-date 2026-12-18']);
    const withEx = payRuleChecks({ ...sch, rule: { periodsPerYear: 24, payDays: [10, 25], exceptions: [{ date: '2026-12-18', note: 'winter break' }] } });
    expect(withEx).toEqual([]);
    expect(payRuleChecks({ ...sch, rule: { periodsPerYear: 26 } })).toHaveLength(4);
    expect(payRuleChecks(sch)).toEqual([]);
  });
  it('moves a weekend or holiday pay day to the business day before', async () => {
    const { expectedPayDates } = await import('../src/lib/payrollSetup.js');
    const e = expectedPayDates({ payDays: [10, 25] }, [{ date: '2026-12-25' }], 2026);
    expect(['2026-07-24', '2026-10-09', '2026-10-23', '2026-12-24'].every((d) => e.has(d))).toBe(true);
    expect(e.has('2026-12-25')).toBe(false);
  });
});

describe('closures for one group only', () => {
  it('a "(Teacher)" closure is checked against the Teacher calendar only, and never counts as a school closure or a pay-date holiday', async () => {
    const { expectedPayDates } = await import('../src/lib/payrollSetup.js');
    let s = newPayrollSetup('x', 'FY2027');
    const cal = { days: [{ date: '2026-11-24', kind: 'instructional' }, { date: '2026-11-25', kind: 'instructional' }] };
    s = { ...s, contractTypes: [{ id: 'teacher', name: 'Teacher', payCalendar: 'Teacher' }, { id: 'admin', name: 'Admin', payCalendar: 'Admin' }], calendars: { teacher: cal, admin: cal } };
    s = applyPaySchedule(s, { periods: [], holidays: [{ date: '2026-11-24', note: 'School Closed/Holiday (Teacher)', group: 'Teacher' }] });
    expect(s.closures).toEqual([{ date: '2026-11-24', note: 'School Closed/Holiday (Teacher)', group: 'Teacher' }]);
    const w = validateSetup(s).filter((c) => c.id === 'closure-is-work-day');
    expect(w).toHaveLength(1);
    expect(w[0].text).toContain('Teacher');
    expect(expectedPayDates({ payDays: [24] }, s.paySchedule.holidays, 2026).has('2026-11-24')).toBe(true);
  });
});

import { setHolidayPayOnly as _hol, closureList as _cl } from '../src/lib/payrollSetupBuild.js';
describe('pay-only holidays', () => {
  it('stay in the pay schedule but are not school closures', () => {
    let s = { calendars: {}, paySchedule: { periods: [], holidays: [{ date: '2026-11-11', note: 'Veterans Day' }, { date: '2026-11-26', note: 'Thanksgiving' }] } };
    expect(_cl(s).map((c) => c.date)).toEqual(['2026-11-11', '2026-11-26']);
    s = _hol(s, '2026-11-11', true);
    expect(s.paySchedule.holidays[0].payOnly).toBe(true);
    expect(s.closures.map((c) => c.date)).toEqual(['2026-11-26']);
    s = _hol(s, '2026-11-11', false);
    expect(s.closures.map((c) => c.date)).toEqual(['2026-11-11', '2026-11-26']);
  });
});
