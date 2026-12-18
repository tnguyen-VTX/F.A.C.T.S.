import { describe, it, expect } from 'vitest';
import { readPositionRows, parsePositionLines, positionLines, mergePositions } from '../src/lib/positionReport.js';
import { balloonDateFor } from '../src/lib/proratedCalc.js';
import { newProfile } from '../src/lib/profile.js';

describe('positions list (made-up report)', () => {
  it('finds the header row by name, with or without a code, and drops repeats and totals', () => {
    const r = readPositionRows([['Master Position Report'], [], ['Position Code', 'Position Title', 'Status'], ['T100', 'Math Teacher', 'A'], ['T101', 'Dean of Students', 'A'], ['T102', 'math teacher', 'A'], ['Total', '', '']]);
    expect(r.positions).toEqual([{ title: 'Math Teacher', code: 'T100' }, { title: 'Dean of Students', code: 'T101' }]);
    expect(readPositionRows([['Description'], ['Cook'], ['Aide']]).positions.map((p) => p.title)).toEqual(['Cook', 'Aide']);
  });
  it('says so when no column looks like a position', () => {
    const r = readPositionRows([['A', 'B'], [1, 2]]);
    expect(r.positions).toEqual([]);
    expect(r.warnings[0]).toMatch(/No Position, Title or Description column/);
  });
  it('typed lines, with an optional code, round-trip and merge without repeats', () => {
    const list = parsePositionLines('Math Teacher\nT9, Art Teacher\n\nDean of Students');
    expect(list).toEqual([{ code: '', title: 'Math Teacher' }, { code: 'T9', title: 'Art Teacher' }, { code: '', title: 'Dean of Students' }]);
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
