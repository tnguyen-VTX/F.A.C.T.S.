import { describe, it, expect } from 'vitest';
import { fteChange, fteText, isSalaryObject, suggestFte } from '../src/lib/fte.js';
import { newProfile, validateProfile } from '../src/lib/profile.js';

describe('FTE change', () => {
  it('moves in proportion to the dollars: 2,073 of a 51,825 salary is 0.0400 of a position', () => {
    expect(fteChange(2073, 51825, 1)).toBe(0.04);
    expect(fteText(fteChange(2073, 51825, 1))).toBe('0.0400');
  });
  it('scales with the line FTE and follows the sign of the dollars', () => {
    expect(fteChange(2073, 51825, 0.5)).toBe(0.02);
    expect(fteChange(-2073, 51825, 1)).toBe(-0.04);
  });
  it('rounds half away from zero at 4 decimals', () => {
    expect(fteChange(1, 20000, 1)).toBe(0.0001); // 0.00005
    expect(fteChange(-1, 20000, 1)).toBe(-0.0001);
  });
  it('gives 0 when there is nothing to base it on', () => {
    expect(fteChange(100, 0, 1)).toBe(0);
    expect(fteChange(100, 5000, 0)).toBe(0);
    expect(fteChange(NaN, 5000, 1)).toBe(0);
    expect(fteText(NaN)).toBe('0.0000');
  });
});

describe('salary lines', () => {
  it('uses salary objects (511 by default, or what the profile lists)', () => {
    expect(isSalaryObject('51100')).toBe(true);
    expect(isSalaryObject('52100')).toBe(false);
    expect(isSalaryObject('52100', ['511', '521'])).toBe(true);
  });
  it('fills FTE for salary lines only and leaves hand-entered values alone', () => {
    const lines = [
      { code: 'a', obj: '51100', amount: 2073 },
      { code: 'b', obj: '52100', amount: 500 },
      { code: 'c', obj: '51100', amount: 1000, fte: 0.5, fteManual: true },
      { code: 'd', obj: '51100', amount: 10 },
    ];
    const out = suggestFte(lines, (code) => (code === 'd' ? null : { salary: 51825, fte: 1 }));
    expect(out.map((l) => l.fte)).toEqual([0.04, undefined, 0.5, undefined]);
  });
  it('the school profile lists FTE objects and validates them', () => {
    expect(newProfile({}).fteObjects).toEqual(['511']);
    expect(validateProfile(newProfile({ id: 'x', name: 'X', fteObjects: ['5x'] })).join()).toContain(
      'FTE objects',
    );
  });
});

describe('suggestFte from a line budget and the position FTE', () => {
  const lines = [
    { code: 'a-51100', obj: '51100', amount: -2073 },
    { code: 'b-51100', obj: '51100', amount: 500, fteManual: true, fte: 0.01 },
    { code: 'c-51300', obj: '51300', amount: 100 },
    { code: 'd-51100', obj: '51100', amount: 10 },
  ];
  const lookup = (code) =>
    ({ 'a-51100': { salary: 51825, fte: 1 }, 'b-51100': { salary: 1000, fte: 1 } })[code] || null;
  it('fills salary lines by share of budget, keeps manual and unknown lines', () => {
    const out = suggestFte(lines, lookup);
    expect(out[0].fte).toBe(-0.04);
    expect(out[1].fte).toBe(0.01);
    expect(out[2].fte).toBeUndefined();
    expect(out[3].fte).toBeUndefined();
  });
});

describe('suggestFte when a line has no budget', () => {
  const line = { code: 'a', obj: '51100', amount: 21065 };
  it('works from actuals + encumbrances when that is the base and says so', () => {
    const [o] = suggestFte([line], () => ({ salary: 21065, fte: 1.3, basis: 'spent' }));
    expect(o.fte).toBe(1.3);
    expect(o.fteBasis).toBe('spent');
  });
  it('records budget as the basis by default and null when there is no base', () => {
    expect(suggestFte([line], () => ({ salary: 100000, fte: 1 }))[0].fteBasis).toBe('budget');
    const [n] = suggestFte([line], () => ({ salary: null, fte: 1, basis: null }));
    expect(n.fteBasis).toBeNull();
    expect(n.fte).toBeUndefined();
  });
});

describe('suggestFte with no Line FTE typed', () => {
  it('takes the line as 1.0 FTE: the share of the budget that moves', () => {
    const [a] = suggestFte([{ code: 'a', obj: '51100', amount: -2073 }], () => ({ salary: 51825, fte: undefined }));
    expect(a.fte).toBe(-0.04);
    expect(a.fteAssumed).toBe(true);
    const [b] = suggestFte([{ code: 'a', obj: '51100', amount: -2073 }], () => ({ salary: 51825, fte: 0.5 }));
    expect(b.fte).toBe(-0.02);
    expect(b.fteAssumed).toBe(false);
  });
  it('still leaves the FTE alone when there is no budget or spending to work from', () => {
    const [c] = suggestFte([{ code: 'a', obj: '51100', amount: 10 }], () => ({ salary: null, fte: undefined, basis: null }));
    expect(c.fte).toBeUndefined();
    expect(c.fteBasis).toBeNull();
  });
});
