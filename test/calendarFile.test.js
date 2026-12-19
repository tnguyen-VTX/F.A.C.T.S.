import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { READ_OPTS, readCalendarSheet, suggestMapping, buildCalendar, monthCheck, monthRows, readCalendarWorkbook } from '../src/lib/calendarFile.js';

// A made-up one-month calendar laid out like the Vertex42 sheets: title row, weekday header row, week rows, labelled counts, a legend.
function madeUpSheet({ closedRgb = '8064A2', pdRgb = 'FFC000', legendPd = 'F79646' } = {}) {
  const ws = {};
  const put = (r, c, cell) => (ws[XLSX.utils.encode_cell({ r, c })] = cell);
  const fill = (rgb) => ({ patternType: 'solid', fgColor: { rgb } });
  put(0, 1, { t: 'd', v: new Date('2026-09-01T00:00:00Z') }); // month title (a date, must not be read as a day)
  ['Su', 'M', 'Tu', 'W', 'Th', 'F', 'Sa'].forEach((x, i) => put(1, 1 + i, { t: 's', v: x }));
  // Sept 2026: Tue 1 .. Wed 30. Row of weeks starting Sunday Aug 30 (blank), so first week has 1..5 (Tue..Sat)
  let r = 2;
  let col = 3; // Tuesday
  for (let day = 1; day <= 30; day++) {
    const date = new Date(Date.UTC(2026, 8, day));
    const cell = { t: 'd', v: date };
    if (day === 7) cell.s = fill(closedRgb); // Labor Day (Monday)
    if (day === 21) cell.s = fill(pdRgb); // a PD day
    put(r, col, cell);
    col++;
    if (col > 7) {
      col = 1;
      r++;
    }
  }
  put(9, 1, { t: 's', v: 'September Instructional Days' });
  put(9, 7, { t: 'n', v: 20 });
  put(10, 1, { t: 's', v: 'Non-Instructional Days' });
  put(10, 7, { t: 'n', v: 1 });
  put(12, 2, { t: 'z', s: fill('8064A2') });
  put(12, 3, { t: 's', v: 'School Closed/Holiday' });
  put(13, 2, { t: 'z', s: fill(legendPd) });
  put(13, 3, { t: 's', v: 'Professional Development Days' });
  ws['!ref'] = 'A1:J20';
  return ws;
}

describe('calendar sheet reader', () => {
  it('reads days (not the month title), colors, legend and typed counts', () => {
    const read = readCalendarSheet(madeUpSheet());
    expect(read.days).toHaveLength(30);
    expect(read.days.filter((d) => d.weekend)).toHaveLength(8); // Sept 2026 has 8 weekend days
    expect(read.colors.map((c) => c.rgb).sort()).toEqual(['8064A2', 'FFC000']);
    expect(read.legend.map((l) => l.kind).sort()).toEqual(['closed', 'non-instructional']);
    expect(read.typed['2026-09']).toEqual({ instructional: 20, nonInstructional: 1 });
  });
  it('proposes meanings from the legend, even when a day color is near but not equal to its swatch', () => {
    const m = suggestMapping(readCalendarSheet(madeUpSheet()));
    expect(m['8064A2'].kind).toBe('closed');
    expect(m.FFC000.kind).toBe('non-instructional'); // only two legend entries, so no ambiguity here
    expect(m.FFC000.confirmed).toBe(false);
  });
  it('an unrelated color stays unknown, and a day with an unconfirmed color is not guessed', () => {
    const read = readCalendarSheet(madeUpSheet({ pdRgb: '00B0F0' }));
    const m = suggestMapping(read);
    expect(m['00B0F0'].kind).toBe('unknown');
    const { problems } = buildCalendar(read, m);
    expect(problems.map((p) => p.id)).toEqual(['unmapped-color']);
  });
  it('builds the calendar and ties to the typed monthly counts', () => {
    const read = readCalendarSheet(madeUpSheet());
    const { calendar, problems } = buildCalendar(read, suggestMapping(read));
    expect(problems).toEqual([]);
    expect(calendar.days.filter((d) => d.kind === 'closed')).toHaveLength(1);
    expect(monthCheck(calendar, read.typed)).toEqual([]); // 22 weekdays - 1 closed - 1 PD = 20 instructional, 1 non-instructional
  });
  it('reports a month where the colors and the typed counts disagree', () => {
    const read = readCalendarSheet(madeUpSheet());
    const { calendar } = buildCalendar(read, suggestMapping(read));
    const bad = monthCheck(calendar, { '2026-09': { instructional: 21, nonInstructional: 1 } });
    expect(bad).toEqual([{ month: '2026-09', kind: 'instructional', got: 20, typed: 21 }]);
  });
  it('month rows: a month whose work days are typed under the other heading is "total", a wrong total is "differ"', () => {
    const cal = { days: [
      { date: '2026-07-20', kind: 'admin' }, { date: '2026-07-21', kind: 'closed', adminOnly: true },
      { date: '2026-07-27', kind: 'non-instructional' }, { date: '2026-07-28', kind: 'instructional' },
    ] };
    const typed = { '2026-07': { instructional: 0, nonInstructional: 4 } };
    const [m] = monthRows(cal, typed, true);
    expect(m).toMatchObject({ instructional: 1, nonInstructional: 1, admin: 2, work: 4, typedTotal: 4, status: 'total' });
    expect(monthRows(cal, typed, false)[0]).toMatchObject({ work: 2, status: 'differ' }); // admin days not worked by this type
    expect(monthRows(cal, { '2026-07': { instructional: 1, nonInstructional: 1 } }, false)[0].status).toBe('match');
    expect(monthRows(cal, { '2026-07': { instructional: null, nonInstructional: 1 } }, true)[0].status).toBe('match'); // a blank typed count is not checked
  });
  it('a sheet with no weekday header is not a calendar', () => {
    expect(readCalendarSheet({ '!ref': 'A1:B2', A1: { t: 's', v: 'hello' } })).toBeNull();
  });
});

// Real RGS calendars (git-ignored); skipped when the file is not there.
const real = 'fixtures/rgs-work-calendars-fy2027.xlsx';
gate(!fs.existsSync(real))('RGS FY2027 work calendars (real file)', () => {
  const wb = XLSX.read(fs.readFileSync(real), READ_OPTS);
  const cals = readCalendarWorkbook(wb);
  const byName = (n) => cals.find((c) => c.sheet.startsWith(n));
  const run = (n) => {
    const read = byName(n).read;
    const mapping = suggestMapping(read);
    mapping.FFC000 = { ...mapping.FFC000, kind: 'non-instructional', confirmed: true }; // what the user confirms in the screen
    const { calendar, problems } = buildCalendar(read, mapping);
    return { read, calendar, problems, check: monthCheck(calendar, read.typed) };
  };
  it('finds the four contract calendars', () => {
    expect(cals.map((c) => c.sheet)).toEqual(['240-Day_12-Month', '225-Day_12-Month', '205-Day_11-Month', '190-Day_9-Month']);
  });
  it('the golden day color is NOT guessed (it sits between the Graduation and PD swatches); it needs the user', () => {
    const read = byName('240-Day').read;
    const m = suggestMapping(read);
    expect(m.FFC000.kind).toBe('unknown');
    expect(m.FFC000.candidates).toContain('Professional Development Days');
    expect(buildCalendar(read, m).problems.length).toBeGreaterThan(0);
  });
  it('once the user confirms gold = non-instructional, 240, 225 and 205-day colors tie to the typed counts', () => {
    for (const n of ['240-Day', '225-Day', '205-Day']) {
      const r = run(n);
      expect(r.problems).toEqual([]);
      expect(r.check).toEqual([]);
    }
  });
  it('the corrected 190-day sheet (5/31 Memorial Day colored closed) ties to the typed counts', () => {
    const r = run('190-Day');
    expect(r.problems).toEqual([]);
    expect(r.check).toEqual([]);
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}

// Real Gilbert calendars (git-ignored): the Director and Admin tabs type every work day under Non-Instructional Days, so the months
// tie on the total, not heading by heading; the Teacher tab ties heading by heading once its admin days are left out.
const gsc = 'fixtures/gsc-work-calendars-fy2027.xlsx';
gate(!fs.existsSync(gsc))('Gilbert FY2027 work calendars (real file)', () => {
  const cals = readCalendarWorkbook(XLSX.read(fs.readFileSync(gsc), READ_OPTS));
  const rows = (n, admin) => {
    const read = cals.find((c) => c.sheet === n).read;
    const m = suggestMapping(read);
    for (const k of Object.keys(m)) if (m[k].kind === 'unknown') m[k] = { ...m[k], kind: 'non-instructional' };
    return monthRows(buildCalendar(read, m).calendar, read.typed, admin);
  };
  it('no month differs on the total; Director and Admin differ only by heading', () => {
    for (const [n, admin] of [['Director', true], ['Admin', true], ['Teacher', false]]) expect(rows(n, admin).filter((r) => r.status === 'differ')).toEqual([]);
    expect(rows('Teacher', false).every((r) => r.status === 'match')).toBe(true);
    expect(rows('Director', true).some((r) => r.status === 'total')).toBe(true);
  });
  it('Memorial Day is 5/31/2027 on every tab, and 5/24 is a work day', () => {
    for (const c of cals) {
      const d = Object.fromEntries(c.read.days.map((x) => [x.date, x.rgb]));
      expect(d['2027-05-31']).toBeTruthy();
      expect(d['2027-05-24']).toBeNull();
    }
  });
});
