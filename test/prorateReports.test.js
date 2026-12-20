// Which report a file is, which card takes it, and the keys for saved employee reports (lib/prorateReports.js).
// Made-up files, plus the real exports in fixtures/ when they are there (git-ignored; only the kind is checked).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { CARDS, cardFor, checkForCard, empKey, expiredEmpKeys, identifyReport, parseEmpKey, restoreKeys } from '../src/lib/prorateReports.js';
import { STANDARD_HEADERS } from '../src/lib/contractFiller.js';
import { gilbertPreset } from '../src/lib/profile.js';

const xlsx = (sheets) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), name);
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true }));
};
const d = (y, m, day) => new Date(Date.UTC(y, m - 1, day));
const enc = (s) => new TextEncoder().encode(s);

describe('identifyReport (made-up files)', () => {
  it('knows the Employee Job With Allocation Details report by its columns, even with codes that do not fit the school open', () => {
    const head = ['Job Status', 'Display Name', 'Job Name', 'Designation', 'FTE', 'Hours Per Day', 'Allocated Amount', 'Percentage (%)', 'Account Code', 'Rate', 'Salary', 'Start Date', 'End Date', 'Job Type', 'Work Days', 'Primary'];
    const f = xlsx({ Report: [['Made Up School'], ['[Cycle Name]: "FY26-27", [JobStatus]: Starts With Approved'], [], head, ['Approved', 'Doe, Jane', 'Teacher', null, 1, 7, 0, 100, '11000-1000-51100-1010-000001-1411-00000', 200, 38000, d(2026, 8, 3), d(2027, 5, 28), 'Salary', 190, 'Yes']] });
    expect(identifyReport('jobs.xlsx', f, { profile: gilbertPreset() })).toBe('allocation'); // a 7-part code, Gilbert's layout has 6
    expect(identifyReport('jobs.xlsx', f)).toBe('allocation');
  });
  it('knows a PDF, a setup file, a pay schedule workbook and the fillers', () => {
    expect(identifyReport('x.pdf', enc('%PDF-1.7 ...'))).toBe('contract');
    expect(identifyReport('noext', enc('%PDF-1.4'))).toBe('contract');
    expect(identifyReport('setup.json', enc('{"format":"x"}'))).toBe('setupFile');
    const sched = xlsx({ 'FY27 Pay Schedule': [['Made Up School'], ['#', 'From', 'Thru', 'Benefit Month', 'Pay Date', null, 'Thru Date vs. Pay Date', 'Teacher'], [1, d(2026, 8, 1), d(2026, 8, 15), 'August', d(2026, 8, 25), null, 10, 1]] });
    expect(identifyReport('s.xlsx', sched)).toBe('paySchedule');
    const h = STANDARD_HEADERS.contract;
    expect(identifyReport('f.xlsx', xlsx({ FY27: [h, h.map(() => null)] }))).toBe('contractFiller');
    const sh = STANDARD_HEADERS.stipend;
    expect(identifyReport('st.xlsx', xlsx({ Stipends: [sh, sh.map(() => null)] }))).toBe('stipendFiller');
    expect(identifyReport('junk.xlsx', xlsx({ Sheet1: [['nothing', 'here']] }), { profile: gilbertPreset() })).toBe('unknown');
    expect(identifyReport('junk.csv', enc('a,b\n1,2\n'))).toBe('unknown');
  });
});

describe('checkForCard', () => {
  it('every kind has one card, and a file on another card is named', () => {
    const kinds = CARDS.flatMap((c) => c.kinds);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(checkForCard('schedule', 'payPeriods')).toEqual({ ok: true, kind: 'payPeriods' });
    expect(checkForCard('calendars', 'unknown')).toEqual({ unknown: true });
    const w = checkForCard('calendars', 'payPeriods');
    expect(w.wrong).toBe(true);
    expect(w.card).toBe(cardFor('payPeriods'));
    expect(w.text).toBe('This looks like a Payroll Pay Periods Report: drop it on Pay schedule. Nothing was loaded on Work calendars.');
    expect(checkForCard('filler', 'allocation').text).toMatch(/^This looks like an Employee Job/);
  });
});

describe('saved employee report keys', () => {
  it('round-trips, restores the newest of each kind (every contract), and prunes after 30 days', () => {
    const now = Date.UTC(2026, 11, 19);
    const day = 86400000;
    const keys = [
      empKey('a', 'FY2027', 'filler', now - 2 * day),
      empKey('a', 'FY2027', 'filler', now - day),
      empKey('a', 'FY2027', 'contracts', now - day),
      empKey('a', 'FY2027', 'contracts', now - day + 1),
      empKey('a', 'FY2026', 'summary', now - day),
      empKey('b', 'FY2027', 'summary', now - 31 * day),
      'rpt:a:2027:asr:1',
    ];
    expect(parseEmpKey(keys[0])).toEqual({ key: keys[0], school: 'a', fy: 'FY2027', kind: 'filler', at: now - 2 * day });
    expect(parseEmpKey('rpt:a:2027:asr:1')).toBeNull();
    expect(restoreKeys(keys, 'a', 'FY2027').map((x) => x.key).sort()).toEqual([keys[1], keys[2], keys[3]].sort());
    expect(restoreKeys(keys, 'b', 'FY2027').map((x) => x.key)).toEqual([keys[5]]);
    expect(expiredEmpKeys(keys, now)).toEqual([keys[5]]);
  });
});

// Real exports (git-ignored). Each is named for what it is.
const dir = path.resolve(__dirname, '../fixtures');
const want = [
  [/pay-schedule/, 'paySchedule'],
  [/payment-distribution-summary/, 'summary'],
  [/employee-job-allocation/, 'allocation'],
  [/payroll-pay-periods/, 'payPeriods'],
  [/work-calendars/, 'calendar'],
  [/contract-filler/, 'contractFiller'],
  [/stipends-filler/, 'stipendFiller'],
  [/master-positions/, 'positions'],
  [/\.pdf$/, 'contract'],
];
const real = fs.existsSync(dir)
  ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => want.some(([re]) => re.test(path.basename(f))) && /\.(xlsx|xlsm|csv|pdf)$/i.test(f))
  : [];
describe.skipIf(!real.length)('identifyReport (real exports in fixtures/)', () => {
  it.each(real)('%s', (f) => {
    const kind = want.find(([re]) => re.test(path.basename(f)))[1];
    expect(identifyReport(path.basename(f), new Uint8Array(fs.readFileSync(path.join(dir, f))), { profile: gilbertPreset() })).toBe(kind);
  });
});
