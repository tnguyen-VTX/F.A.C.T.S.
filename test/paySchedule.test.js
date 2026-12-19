import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { READ_OPTS, readPaySchedule, readPayScheduleWorkbook, toIso } from '../src/lib/paySchedule.js';
import { payPlan } from '../src/lib/prorate.js';

const d = (s) => ({ t: 'd', v: new Date(s + 'T00:00:00Z') });
function sheet(rows, extra = {}) {
  const ws = {};
  rows.forEach((row, r) => row.forEach((x, c) => x !== null && x !== undefined && (ws[XLSX.utils.encode_cell({ r, c })] = x)));
  ws['!ref'] = `A1:K${rows.length + 1}`;
  return Object.assign(ws, extra);
}
const s = (v) => ({ t: 's', v });
const n = (v) => ({ t: 'n', v });
const header = [s('#'), s('From'), s('Thru'), s('Benefit Month'), s('Pay Date'), null, s('Thru Date vs. Pay Date'), s('Director'), s('9 month')];

describe('pay schedule reader', () => {
  const rows = [
    [s('RGS')], [s('Pay Schedule')], [], [], [], header,
    [n(1), d('2026-07-01'), d('2026-07-15'), s('July'), d('2026-07-24'), null, n(8), n(1)],
    [n(2), d('2026-07-16'), d('2026-07-31'), s('August'), d('2026-08-10'), null, n(12), n(1), n(1)],
    [null, null, null, s('June'), d('2026-08-31'), null, null, null, n(1)], // summer row
    [null, null, null, s('July'), d('2026-08-31'), null, null, null, n(1)],
    [s('Total'), null, null, null, null, null, null, n(2), n(3)],
  ];
  it('reads periods, calendar flags and the summer rows', () => {
    const r = readPaySchedule(sheet(rows));
    expect(r.calendars).toEqual(['Director', '9 month']);
    expect(r.periods).toHaveLength(4);
    expect(r.periods[0]).toMatchObject({ no: 1, from: '2026-07-01', thru: '2026-07-15', payDate: '2026-07-24', calendars: ['Director'] });
    expect(r.periods[2]).toMatchObject({ from: '', thru: '', payDate: '2026-08-31', calendars: ['9 month'] });
    expect(r.balloonPayDate).toBe('2026-08-31');
    expect(r.warnings).toEqual([]);
  });
  it('reads text dates like 7/4/2025', () => {
    expect(toIso('7/4/2025')).toBe('2025-07-04');
    expect(toIso('07/04/2025')).toBe('2025-07-04');
    expect(toIso('not a date')).toBeNull();
  });
  it('warns on a gap between periods and on a row that is not a full period', () => {
    const bad = JSON.parse(JSON.stringify(rows));
    const r = readPaySchedule(
      sheet([...rows.slice(0, 7), [n(2), d('2026-07-20'), d('2026-07-31'), s('Aug'), d('2026-08-10'), null, null, n(1)], [n(3), d('2026-08-01'), null, null, null, null, null, n(1)], rows[10]]),
    );
    expect(r.warnings.map((w) => w.id).sort()).toEqual(['period-gap', 'skipped-row']);
    expect(bad.length).toBeGreaterThan(0);
  });
  it('is not a pay schedule without the header', () => {
    expect(readPaySchedule(sheet([[s('hello')]]))).toBeNull();
  });
});

const real = 'fixtures/rgs-pay-schedule.xlsx';
gate(!fs.existsSync(real))('RGS pay schedule (real file)', () => {
  const wb = XLSX.read(fs.readFileSync(real), READ_OPTS);
  const all = readPayScheduleWorkbook(wb);
  const fy27 = all.find((x) => x.fiscalYear === 'FY2027').schedule;
  it('finds the year tabs', () => {
    expect(all.map((x) => x.fiscalYear)).toEqual(['FY2027', 'FY2026', 'FY2025', 'FY2024', 'FY2023']);
  });
  it('FY27: 24 numbered periods, 4 summer rows, balloon pay date 6/10/2027, four pay calendars, 12 holidays', () => {
    expect(fy27.periods.filter((p) => p.from)).toHaveLength(24);
    expect(fy27.periods.filter((p) => !p.from)).toHaveLength(4);
    expect(fy27.balloonPayDate).toBe('2027-06-10');
    expect(fy27.calendars.map((c) => c.trim())).toEqual(['Director', '225-Day_12-Month', '11 month', '9 month']);
    expect(fy27.holidays).toHaveLength(12);
    expect(fy27.warnings).toEqual([]);
  });
  it('FY27 feeds the pay plan: the 9-month employee from 11/16/2026 to 5/28/2027 has 17 periods, 5 on the balloon, 13 checks', () => {
    const plan = payPlan(fy27, '9 month', '2026-11-16', '2027-05-28');
    expect(plan.periods).toBe(17);
    expect(plan.balloonPeriods).toBe(5);
    expect(plan.totalChecks).toBe(13);
    expect(plan.lumpSumDate).toBe('2027-05-31');
  });
  it('older year tabs are read without failing; anything odd becomes a warning', () => {
    for (const y of all.slice(1)) {
      expect(y.schedule.periods.length).toBeGreaterThan(20);
    }
  });
});

import { existsSync as _ex } from 'node:fs';
gate(!_ex('fixtures/gsc-prorated-salary-fy27.xlsm'))('a different layout (Payroll Period / Period Begin Date / Period End Date, biweekly)', () => {
  it('reads 29 rows, three staggered pay calendars of 26 periods each, no balloon, no holidays in the file', () => {
    const [x] = readPayScheduleWorkbook(XLSX.read(fs.readFileSync('fixtures/gsc-prorated-salary-fy27.xlsm'), READ_OPTS));
    const s = x.schedule;
    expect(s.periods).toHaveLength(29);
    expect(s.calendars).toEqual(['Director', 'Admin', 'Teacher']);
    for (const c of s.calendars) expect(s.periods.filter((p) => p.calendars.includes(c))).toHaveLength(26);
    expect(s.periods[0]).toMatchObject({ no: 1, from: '2026-07-01', thru: '2026-07-11', payDate: '2026-07-17', calendars: ['Director'] });
    expect(s.periods[24]).toMatchObject({ from: '2027-05-30', thru: '2027-06-12', payDate: '2027-06-17' });
    expect(s.balloonPayDate).toBe('');
    expect(s.holidays).toEqual([]);
    expect(s.warnings).toEqual([]);
  });
});

gate(!_ex('fixtures/gsc-prorated-salary-closures.xlsm') || !_ex('fixtures/rgs-prorated-salary-closures.xlsm'))('the FY27 Closures tab', () => {
  it('RGS: 12 school-wide closures; GSC: the same 12 plus 38 closures for the Teacher group only', () => {
    const rgs = readPayScheduleWorkbook(XLSX.read(fs.readFileSync('fixtures/rgs-prorated-salary-closures.xlsm'), READ_OPTS))[0].schedule;
    expect(rgs.holidays).toHaveLength(12);
    expect(rgs.holidays.some((h) => h.group)).toBe(false);
    const gsc = readPayScheduleWorkbook(XLSX.read(fs.readFileSync('fixtures/gsc-prorated-salary-closures.xlsm'), READ_OPTS))[0].schedule;
    expect(gsc.holidays).toHaveLength(50);
    expect(gsc.holidays.filter((h) => h.group === 'Teacher')).toHaveLength(38);
    expect(gsc.holidays.filter((h) => !h.group)).toHaveLength(12);
  });
});

gate(!_ex('fixtures/ccc-prorated-salary-fy27.xlsm'))('a "Pay Periods" tab (the third school, CCC)', () => {
  it('reads 26 rows and two pay calendars of 24 periods; semi-monthly on the 10th and 25th with no pay-rule warnings', async () => {
    const { payRuleChecks } = await import('../src/lib/payrollSetup.js');
    const [x] = readPayScheduleWorkbook(XLSX.read(fs.readFileSync('fixtures/ccc-prorated-salary-fy27.xlsm'), READ_OPTS));
    expect(x.sheet).toBe('FY27 Pay Periods');
    expect(x.schedule.periods).toHaveLength(26);
    expect(x.schedule.calendars).toEqual(['Admin', 'Teachers/Ancillary']);
    for (const c of x.schedule.calendars) expect(x.schedule.periods.filter((p) => p.calendars.includes(c))).toHaveLength(24);
    expect(x.schedule.holidays).toHaveLength(14);
    expect(payRuleChecks({ ...x.schedule, rule: { periodsPerYear: 24, payDays: [10, 25] } })).toEqual([]);
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
