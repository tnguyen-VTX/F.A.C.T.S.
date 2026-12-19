import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { calKey, readPositionRows, reportCalendars, suggestCalendarType, typeForReportPosition } from '../src/lib/positionReport.js';

// Made-up school: three contract types, an AptaFund "Staff Calendar" that holds two day counts, and a director calendar.
const setup = (rules = {}) => ({
  contractTypes: [
    { id: '240-day', name: '240-Day', declaredDays: 240, payCalendar: 'Director' },
    { id: '205-day', name: '205-Day', declaredDays: 205, payCalendar: '11 month' },
    { id: '190-day', name: '190-Day', declaredDays: 190, payCalendar: '9 month' },
  ],
  rules,
});
const listed = [
  { title: 'Teacher', active: true, calendar: 'Staff Calendar', contractDays: 191 },
  { title: 'Counselor', active: true, calendar: 'Staff Calendar', contractDays: 205 },
  { title: 'Aide', active: true, calendar: 'Staff Calendar', contractDays: 191 },
  { title: 'Head of School', active: true, calendar: 'Exec Office', contractDays: 240 },
  { title: 'Old Job', active: false, calendar: 'Gone', contractDays: 180 },
];

describe('Master Positions report calendars -> contract types', () => {
  it('lists each active calendar and days pair once', () => {
    expect(reportCalendars(listed).map((x) => [x.key, x.titles.length])).toEqual([['Staff Calendar|191', 2], ['Staff Calendar|205', 1], ['Exec Office|240', 1]]);
  });
  it('suggests by name, then pay calendar name, then days (with aliases); nothing else', () => {
    expect(suggestCalendarType(setup(), '205-Day', 999)).toEqual({ id: '205-day', how: 'name' });
    expect(suggestCalendarType(setup(), 'Director', 999)).toEqual({ id: '240-day', how: 'pay calendar' });
    expect(suggestCalendarType(setup(), 'Exec Office', 240)).toEqual({ id: '240-day', how: 'days' });
    expect(suggestCalendarType(setup(), 'Staff Calendar', 191)).toBeNull();
    expect(suggestCalendarType(setup({ dayAliases: { 191: 190 } }), 'Staff Calendar', 191)).toEqual({ id: '190-day', how: 'days' });
  });
  it('a confirmed pair wins over the suggestion', () => {
    const s = setup({ positionCalendars: { [calKey('Exec Office', 240)]: '205-day', [calKey('Staff Calendar', 191)]: '190-day' } });
    expect(typeForReportPosition(s, listed[3])).toEqual({ id: '205-day', how: 'confirmed' });
    expect(typeForReportPosition(s, listed[0])).toEqual({ id: '190-day', how: 'confirmed' });
    // a confirmed type that was removed from the setup is ignored
    expect(typeForReportPosition(setup({ positionCalendars: { 'Exec Office|240': 'gone' } }), listed[3])).toEqual({ id: '240-day', how: 'days' });
  });
});

// RGS's real Master Positions report (git-ignored): every active position gets a contract type from its calendar and days, with the
// one alias the school uses (191 = 190). Contract types named like RGS's work calendar tabs.
const REP = 'fixtures/rgs-master-positions.xlsx';
if (fs.existsSync(REP)) {
  describe('RGS Master Positions report', () => {
    it('each active calendar and days pair points to one contract type', () => {
      const wb = XLSX.read(fs.readFileSync(REP));
      const pos = readPositionRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null })).positions;
      const rgs = { contractTypes: [['240-Day_12-Month', 240, 'Director'], ['225-Day_12-Month', 225, '225-Day_12-Month'], ['205-Day_11-Month', 205, '11 month'], ['190-Day_9-Month', 190, '9 month']].map(([name, d, pc]) => ({ id: name.toLowerCase(), name, declaredDays: d, payCalendar: pc })), rules: { dayAliases: { 191: 190 } } };
      const pairs = reportCalendars(pos);
      expect(pairs.length).toBeGreaterThan(1);
      for (const x of pairs) expect(suggestCalendarType(rgs, x.calendar, x.days)?.id, x.key).toBe(`${x.days === 191 ? 190 : x.days}-day_${x.days >= 225 ? 12 : x.days === 205 ? 11 : 9}-month`);
      expect(pos.filter((p) => p.active !== false).every((p) => typeForReportPosition(rgs, p))).toBe(true);
    });
  });
}
