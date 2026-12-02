import { describe, it, expect } from 'vitest';
import { applyBarLines, buildCombined, buildTransfer, findDeficits, mergeLines } from '../src/lib/barLogic.js';
import { makeAsr } from './helpers/makeAsr.js';

const sum = (a, f = (x) => x) => a.reduce((s, x) => s + f(x), 0);
// two over-budget functions (2100, 3100) in different series from the donors (1000, 2600 is the same series as 2100)
const asr = () =>
  makeAsr({
    1000: [['56100', 50000, 0, 0], ['57331', 20000, 0, 0]],
    2100: [['56100', 100, 1100, 0]], // over by 1000
    3100: [['56100', 100, 700, 0]], // over by 600
    4000: [['57331', 700, 0, 0]],
  });

describe('one transfer for several over-budget functions', () => {
  it('adds the lines of each function, balances to zero, and gives every donor line only its room', () => {
    const a = asr();
    const r = buildCombined(a, '11000', ['2100', '3100'], [], { kind: 'T' });
    expect(r.added).toEqual(['2100', '3100']);
    expect(r.shortfall).toBe(0);
    expect(sum(r.lines, (l) => l.amount)).toBe(0);
    expect(sum(r.lines.filter((l) => l.amount > 0), (l) => l.amount)).toBe(1000 + 600);
    // no account line appears twice, and no donor line gives more than it had
    expect(new Set(r.lines.map((l) => l.code)).size).toBe(r.lines.length);
    for (const l of r.lines.filter((x) => x.amount < 0)) expect(-l.amount).toBeLessThanOrEqual(Math.floor(l.avail));
  });
  it('does not let the second transfer take room the first already used', () => {
    // one donor with exactly 1,500 of room for two needs of 1,000 and 600: the second can only get 500
    const tight = makeAsr({
      1000: [['56100', 1500, 0, 0]],
      2100: [['56100', 100, 1100, 0]],
      3100: [['56100', 100, 700, 0]],
    });
    const r = buildCombined(tight, '11000', ['2100', '3100'], [], { kind: 'T' });
    expect(r.shortfall).toBe(100);
    const donor = r.lines.find((l) => l.func === '1000');
    expect(donor.amount).toBe(-1500);
  });
  it('can add to a transfer that is already built, and functions that receive never give', () => {
    const a = asr();
    const d1 = findDeficits(a, ['11000']).find((x) => x.func === '2100');
    const first = buildTransfer(a, d1, { kind: 'T' });
    const r = buildCombined(a, '11000', ['3100'], first.lines, { kind: 'T' });
    expect(r.lines.some((l) => l.func === '2100' && l.amount < 0)).toBe(false);
    expect(sum(r.lines, (l) => l.amount)).toBe(0);
  });
  it('applyBarLines moves a function subtotal with its lines and leaves the original alone', () => {
    const a = asr();
    const before = a.funds.get('11000').funcs.find((f) => f.code === '1000').tot.avail;
    const code = a.funds.get('11000').funcs.find((f) => f.code === '1000').lines[0].code;
    const b = applyBarLines(a, '11000', [{ code, amount: -300 }]);
    expect(b.funds.get('11000').funcs.find((f) => f.code === '1000').tot.avail).toBe(before - 300);
    expect(a.funds.get('11000').funcs.find((f) => f.code === '1000').tot.avail).toBe(before);
  });
  it('merges a repeated line and drops one that nets to zero', () => {
    expect(mergeLines([{ code: 'A', amount: -5 }, { code: 'B', amount: 3 }, { code: 'A', amount: -2 }, { code: 'B', amount: -3 }])).toEqual([{ code: 'A', amount: -7 }]);
  });
});

describe('no donor shares a series with any receiving function of the BAR', () => {
  // receivers 2100 and 2600 (series 2) and 3100 (series 3); donors 1000, 2500 (series 2) and 4000
  const a = () =>
    makeAsr({
      1000: [['56100', 3000, 0, 0]],
      2100: [['56100', 100, 1100, 0]],
      2500: [['56100', 9000, 0, 0]],
      2600: [['56100', 100, 400, 0]],
      3100: [['56100', 100, 700, 0]],
      4000: [['56100', 3000, 0, 0]],
    });
  it('never takes from 2500, nor from 3xxx or 2xxx, when 2100, 2600 and 3100 all receive', () => {
    const r = buildCombined(a(), '11000', ['2100', '3100', '2600'], [], { kind: 'T' });
    const donors = new Set(r.lines.filter((l) => l.amount < 0).map((l) => l.func));
    const receivers = new Set(r.lines.filter((l) => l.amount > 0).map((l) => l.func));
    expect([...receivers].sort()).toEqual(['2100', '2600', '3100']);
    expect([...donors].sort()).toEqual(['1000', '4000']);
    for (const d of donors) for (const rc of receivers) expect(d[0]).not.toBe(rc[0]);
    expect(sum(r.lines, (l) => l.amount)).toBe(0);
  });
  it('reports a shortfall instead of using a same-series donor', () => {
    const only = makeAsr({
      2100: [['56100', 100, 1100, 0]],
      2500: [['56100', 9000, 0, 0]],
      3100: [['56100', 100, 700, 0]],
    });
    const r = buildCombined(only, '11000', ['2100', '3100'], [], { kind: 'T' });
    expect(r.lines.some((l) => l.func === '2500' && l.amount < 0)).toBe(false); // 2500 is in 2100's series
    expect(r.shortfall).toBe(1600);
  });
});
