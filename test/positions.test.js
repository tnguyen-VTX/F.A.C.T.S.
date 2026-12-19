import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { newPayrollSetup, positionType, setupIsUsable, validateSetup } from '../src/lib/payrollSetup.js';
import { applyCalendarTab, applyPaySchedule, autoPayCalendars, colorMapFor, setContractType, setPositions } from '../src/lib/payrollSetupBuild.js';
import { calculate } from '../src/lib/proratedCalc.js';
import { newContract, setField, fromFiller } from '../src/lib/contractRecord.js';
import { readCalendarWorkbook, READ_OPTS as CO } from '../src/lib/calendarFile.js';
import { readPayScheduleWorkbook } from '../src/lib/paySchedule.js';

describe('positions name their contract type', () => {
  const base = () => ({ ...newPayrollSetup('x', 'FY2027'), contractTypes: [{ id: 'teacher', name: 'Teacher', payCalendar: '' }, { id: 'admin', name: 'Admin', payCalendar: '' }] });
  it('matches a title ignoring case and punctuation, and only to a contract type that exists', () => {
    const s = setPositions(base(), [{ title: ' Math Teacher ', contractTypeId: 'teacher' }, { title: 'Registrar', contractTypeId: 'gone' }]);
    expect(positionType(s, 'math  teacher')).toBe('teacher');
    expect(positionType(s, 'Registrar')).toBeNull();
    expect(positionType(s, '')).toBeNull();
    expect(positionType(s, 'Principal')).toBeNull();
  });
  it('warns about a blank, repeated or typeless position', () => {
    const s = setPositions(base(), [{ title: 'A', contractTypeId: 'teacher' }, { title: 'a', contractTypeId: 'teacher' }, { title: 'B', contractTypeId: '' }, { title: '', contractTypeId: 'admin' }]);
    const ids = validateSetup(s).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['position-dup', 'position-type', 'position-blank']));
  });
  it('a filler row takes its contract type from the position list first', () => {
    const s = setPositions(base(), [{ title: 'Instructional Assistant', contractTypeId: 'admin' }]);
    const c = fromFiller({ name: 'Doe, J', position: 'instructional assistant', calendar: 'Teacher' }, s);
    expect(c.contractTypeId).toBe('admin');
    expect(c.source.contractTypeId).toBe('setup');
  });
  it('a contract type with no pay calendar takes the pay calendar of the same name', () => {
    const s = autoPayCalendars(base(), ['Director', 'Admin', 'Teacher ']);
    expect(s.contractTypes.map((c) => c.payCalendar)).toEqual(['Teacher ', 'Admin']);
  });
});

const CAL = 'fixtures/gsc-work-calendars-fy2027.xlsx', PAY = 'fixtures/gsc-prorated-salary-closures.xlsm';
gate(!existsSync(CAL) || !existsSync(PAY))('the second school (GSC) from its real files', () => {
  const reads = readCalendarWorkbook(XLSX.read(readFileSync(CAL), CO)).filter((r) => !/holiday/i.test(r.sheet));
  const cm = colorMapFor(reads);
  for (const k of Object.keys(cm)) cm[k] = { ...cm[k], confirmed: true };
  let setup = newPayrollSetup('gsc', 'FY2027');
  for (const r of reads) setup = applyCalendarTab(setup, r, cm).setup;
  setup = applyPaySchedule(setup, readPayScheduleWorkbook(XLSX.read(readFileSync(PAY), CO))[0].schedule);
  setup = setPositions(setup, [{ title: 'Teacher', contractTypeId: 'teacher' }, { title: 'Director of Operations', contractTypeId: 'director' }, { title: 'Office Manager', contractTypeId: 'admin' }]);
  for (const ct of setup.contractTypes) setup = setContractType(setup, ct.id, { hoursPerDay: 7.5, declaredDays: null });

  it('pay calendars are assigned by name, so the setup has no stops', () => {
    expect(setup.contractTypes.map((c) => [c.id, c.payCalendar])).toEqual([['director', 'Director'], ['admin', 'Admin'], ['teacher', 'Teacher']]);
    expect(validateSetup(setup).filter((c) => c.level === 'stop')).toEqual([]);
    expect(setupIsUsable(setup)).toBe(true);
  });
  it('a position leads to its calendar, and the calculator uses it', () => {
    const id = positionType(setup, 'office manager');
    expect(id).toBe('admin');
    let c = newContract();
    for (const [k, v] of Object.entries({ name: 'Doe, Jane', position: 'Office Manager', contractTypeId: id, salary: 52000, fte: 1, start: '2026-10-05', end: '2027-06-11' })) c = setField(c, k, v);
    c = setField(c, 'lines', [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
    const r = calculate(setup, { mode: 'newHire', contract: c });
    expect(r.stops.map((x) => x.id)).not.toContain('no-pay-calendar');
    expect(r.type.id).toBe('admin');
    expect(r.workDays).toBeGreaterThan(100);
    expect(r.plan.periods).toBeGreaterThan(10);
    expect(r.aptafund.paymentPlan.name).toBe('Evenly Over N Periods');
  });
  it('dock pay in dollars comes off the balance', () => {
    let c = newContract();
    for (const [k, v] of Object.entries({ name: 'Doe, Jane', contractTypeId: 'teacher', salary: 52000, fte: 1, start: '2026-10-05', end: '2027-05-28' })) c = setField(c, k, v);
    c = setField(c, 'lines', [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
    const a = calculate(setup, { mode: 'newHire', contract: c });
    const b = calculate(setup, { mode: 'newHire', contract: c, dockDollars: 100 });
    expect(a.balanceCents - b.balanceCents).toBe(10000);
    expect(b.dockNote).toBe('$100.00 typed');
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
