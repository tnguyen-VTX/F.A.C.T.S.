import { describe, it, expect } from 'vitest';
import { readPositionRows, parsePositionLines, positionLines, mergePositions } from '../src/lib/positionReport.js';
import { balloonDateFor } from '../src/lib/proratedCalc.js';
import { newProfile } from '../src/lib/profile.js';

describe('positions list (made-up report)', () => {
  it('finds the header row by name, with or without a code, and drops repeats and totals', () => {
    const r = readPositionRows([['Master Position Report'], [], ['Position Code', 'Position Title', 'Status'], ['T100', 'Math Teacher', 'A'], ['T101', 'Dean of Students', 'A'], ['T102', 'math teacher', 'A'], ['Total', '', '']]);
    expect(r.positions.map((p) => [p.title, p.code])).toEqual([['Math Teacher', 'T100'], ['Dean of Students', 'T101']]);
    expect(readPositionRows([['Description'], ['Cook'], ['Aide']]).positions.map((p) => p.title)).toEqual(['Cook', 'Aide']);
  });
  it("reads AptaFund's Master Positions layout (made-up rows): skips the report title lines, keeps contract days, hours, calendar and status", () => {
    const r = readPositionRows([['A School'], ['Master Positions Report'], ['[Cycle Name]: "FY26-27"; Created On: 12/18/2026'], [], ['Status', 'Name', 'Type', 'FTE', 'Hours Per Day', 'Begin Date', 'End Date', 'Contract Days', 'Calendar', 'Supplemental', 'Prefix'],
      ['Active Enabled', 'Dean', 'Salary', 1, 7.5, 46204, 46568, 240, 'Exec', 'Yes', 'Dn'], ['Inactive Disabled', 'Old Job', 'Salary', null, null, 46237, 46535, 191, 'Staff', 'No', 'OJ']]);
    expect(r.positions[0]).toMatchObject({ title: 'Dean', code: 'Dn', active: true, type: 'Salary', hoursPerDay: 7.5, contractDays: 240, calendar: 'Exec', begin: '2026-07-01', end: '2027-06-30' });
    expect(r.positions[1]).toMatchObject({ title: 'Old Job', active: false, contractDays: 191 });
  });
  it('says so when no column looks like a position', () => {
    const r = readPositionRows([['A', 'B'], [1, 2]]);
    expect(r.positions).toEqual([]);
    expect(r.warnings[0]).toMatch(/No Name, Position or Title column/);
  });
  it('typed lines, with an optional code, round-trip and merge without repeats', () => {
    const list = parsePositionLines('Math Teacher\nT9, Art Teacher\n\nDean of Students');
    expect(list.map((p) => [p.code, p.title])).toEqual([['', 'Math Teacher'], ['T9', 'Art Teacher'], ['', 'Dean of Students']]);
    expect(parsePositionLines(positionLines(list))).toEqual(list);
    const m = mergePositions(list, [{ title: 'math teacher', code: '' }, { title: 'Cook', code: 'C1' }]);
    expect([m.added, m.positions.length]).toEqual([1, 4]);
  });
  it('a profile has a positions list and an abbreviation', () => {
    expect(newProfile().positions).toEqual([]);
  });
});

describe('balloon date rule', () => {
  const plan = { balloonPeriods: 5, lumpSumDate: '2027-05-31' };
  const sched = { balloonPayDate: '2027-06-10' };
  it('is the end of the last regular period unless the school says otherwise', () => {
    expect(balloonDateFor({}, plan, sched)).toBe('2027-05-31');
    expect(balloonDateFor({ rules: { balloonDate: 'balloonPayDate' } }, plan, sched)).toBe('2027-06-10');
    expect(balloonDateFor({ rules: { balloonDate: 'fixed', balloonFixed: '5/15' } }, plan, sched)).toBe('2027-05-15');
    expect(balloonDateFor({ rules: { balloonDate: 'fixed', balloonFixed: 'x' } }, plan, sched)).toBe(null);
    expect(balloonDateFor({}, { balloonPeriods: 0 }, sched)).toBe(null);
  });
});

import { parseDayAliases, dayAliasText, setPositions } from '../src/lib/payrollSetupBuild.js';
import { positionHours } from '../src/lib/payrollSetup.js';
describe('contract-day aliases and a position\'s own hours', () => {
  it('191=190 style aliases round-trip', () => {
    expect(parseDayAliases('191=190, 195 -> 190')).toEqual({ 191: 190, 195: 190 });
    expect(dayAliasText({ 191: 190 })).toBe('191=190');
    expect(parseDayAliases('')).toEqual({});
  });
  it('positions keep their hours per day; empty means the type\'s', () => {
    const s = setPositions({ contractTypes: [{ id: 't' }] }, [{ title: 'Teacher', contractTypeId: 't', hoursPerDay: 6.75 }, { title: 'Cook', contractTypeId: 't', hoursPerDay: '' }]);
    expect(positionHours(s, 'teacher')).toBe(6.75);
    expect(positionHours(s, 'Cook')).toBe(null);
    expect(positionHours(s, 'Unknown')).toBe(null);
  });
});
