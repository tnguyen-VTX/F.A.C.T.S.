import { describe, it, expect } from 'vitest';
import chart from '../src/data/ped-chart.json';
import { makePackedPedCheck, packedYear } from '../src/lib/pedChart.js';
import { validateBar, barLine, newBar } from '../src/lib/bar.js';
import { newProfile } from '../src/lib/profile.js';

const gilbert = newProfile({ id: 'g', name: 'Gilbert', districtCode: '001' });
const check = makePackedPedCheck(chart, gilbert.segments);

describe('the PED chart that ships with the app', () => {
  it('is the FY2027 listing', () => {
    expect(packedYear(chart)).toBe(2027);
  });
  it('allows a normal instruction salary string', () => {
    expect(check('11000-1000-51100-1010-001707-1411')).toBe(true);
  });
  it('rejects the strings OBMS called Invalid COA Line (program 0000 allows only job class 0000 on 51300 in 2300)', () => {
    for (const o of ['51300', '52111', '52112', '52210', '52220'])
      expect(check(`11000-2300-${o}-0000-004-1211`)).toBe(false);
  });
  it('rejects an unknown fund, and does not judge revenue strings (the packed chart has none)', () => {
    expect(check('99999-1000-51100-1010-001707-1411')).toBe(false);
    expect(check('11000-0000-44000-0000-001707-0000')).toBeNull();
  });
  it('stops a BAR with such a line, naming it, even though no listing was loaded', () => {
    const bad = '11000-2300-51300-0000-001004-1211';
    const bar = { ...newBar('T', '11000'), lines: [barLine(gilbert, bad, 1)] };
    const r = validateBar(bar, { profile: gilbert, coa: { ped: check, chart: null } });
    expect(r.find((c) => c.level === 'stop' && c.msg.includes('PED UCOA')).msg).toContain(bad);
  });
});
