import { describe, it, expect } from 'vitest';
import { setContractType, proposeAdminDays } from '../src/lib/payrollSetupBuild.js';
import { calendarTotal } from '../src/lib/prorate.js';

// Made-up calendar: two administrative contract days, then eight instructional days.
const days = [
  { date: '2026-08-03', kind: 'admin' }, { date: '2026-08-04', kind: 'admin' },
  ...['05', '06', '07', '10', '11', '12', '13', '14'].map((d) => ({ date: `2026-08-${d}`, kind: 'instructional' })),
];
const setup = (declaredDays = null) => ({
  contractTypes: [{ id: 'teacher', name: 'Teacher', declaredDays, firstDay: '2026-08-03', lastDay: '2026-08-14', adminDays: true }],
  calendars: { teacher: { days } },
});

describe('administrative contract days on a contract type', () => {
  it('unticking leaves them out of the count and moves the first day to the first own work day', () => {
    const s = setContractType(setup(), 'teacher', { adminDays: false });
    expect(calendarTotal(s.calendars.teacher)).toBe(8);
    expect(s.contractTypes[0]).toMatchObject({ adminDays: false, firstDay: '2026-08-05', lastDay: '2026-08-14' });
    const back = setContractType(s, 'teacher', { adminDays: true });
    expect(calendarTotal(back.calendars.teacher)).toBe(10);
    expect(back.contractTypes[0].firstDay).toBe('2026-08-03');
  });
  it('a first day the user chose is kept', () => {
    const s0 = setup();
    s0.contractTypes[0].firstDay = '2026-08-10';
    expect(setContractType(s0, 'teacher', { adminDays: false }).contractTypes[0].firstDay).toBe('2026-08-10');
  });
  it('declared days equal to the count without them untick the box; other counts change nothing', () => {
    const s = proposeAdminDays(setup(8), 'teacher');
    expect(s.contractTypes[0].adminDays).toBe(false);
    expect(calendarTotal(s.calendars.teacher)).toBe(8);
    for (const d of [10, 9, null]) { const s1 = setup(d); expect(proposeAdminDays(s1, 'teacher')).toBe(s1); }
  });
});
