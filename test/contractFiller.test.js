import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { existsSync, readFileSync } from 'node:fs';
import { readContractFiller, readStipendFiller, readFillerWorkbook, dateOf, suggestColumns } from '../src/lib/contractFiller.js';

const H = ['EE Name', 'Salary', 'Account Code', 'Account Code 2', 'Position', 'Job Class', 'Calendar', 'Work Days', 'Start Date', 'End Date', 'First Install', 'Last Install', '# of Installments', 'Hours/Day', 'FTE 1', 'FTE 2', 'Salary 1', 'Salary 2', 'Total FTE'];
const row = (o) => H.map((h) => o[h] ?? null);
const ws = (rows) => XLSX.utils.aoa_to_sheet([H, ...rows.map(row)]);
const base = { 'EE Name': 'Doe, Jane', Salary: 40000, 'Account Code': '11000-1000-51100-1010-000001-1411-00000', Position: 'Teacher', 'Job Class': '1411', Calendar: 'Teacher', 'Work Days': 190, 'Start Date': '08/03/2026', 'End Date': '05/28/2027', 'First Install': '08/25/2026', 'Last Install': '06/10/2027', '# of Installments': '24', 'Hours/Day': 6.75, 'FTE 1': 1, 'Salary 1': 40000, 'Total FTE': 1 };

describe('contract filler', () => {
  it('reads text dates, serial dates and text numbers', () => {
    expect(dateOf('08/03/2026')).toBe('2026-08-03');
    expect(dateOf(46266)).toBe('2026-09-01');
    expect(dateOf('nonsense')).toBeNull();
    const r = readContractFiller(ws([base, { ...base, 'EE Name': 'Roe, Rick', 'Start Date': 46266 }]));
    expect(r.warnings).toEqual([]);
    expect(r.employees[0]).toMatchObject({ name: 'Doe, Jane', salary: 40000, workDays: 190, start: '2026-08-03', end: '2027-05-28', installments: 24, fte: 1, calendar: 'Teacher' });
    expect(r.employees[1].start).toBe('2026-09-01');
  });
  it('splits an employee across account lines and checks FTE', () => {
    const split = { ...base, 'Account Code 2': '24101-1000-51100-1010-000001-1411-00000', 'FTE 1': 0.4, 'FTE 2': 0.6, 'Total FTE': 1 };
    const r = readContractFiller(ws([split]));
    expect(r.employees[0].lines.map((l) => l.fte)).toEqual([0.4, 0.6]);
    expect(r.warnings).toEqual([]);
    expect(readContractFiller(ws([{ ...split, 'Total FTE': 0.8 }])).warnings[0]).toMatch(/add up to FTE 1/);
  });
  it('warns, with the Excel row number, instead of guessing', () => {
    const r = readContractFiller(ws([{ ...base, Salary: null, 'End Date': 'soon', 'Work Days': null }]));
    expect(r.warnings.join('|')).toMatch(/Row 2 \(Doe, Jane\): no full-year salary/);
    expect(r.warnings.join('|')).toMatch(/End Date could not be read/);
    expect(r.warnings.join('|')).toMatch(/no Work Days/);
  });
  it('skips total and blank rows; refuses a sheet that is not a filler', () => {
    expect(readContractFiller(ws([base, { Salary: 40000 }])).employees).toHaveLength(1);
    expect(readContractFiller(XLSX.utils.aoa_to_sheet([['a', 'b']]))).toBeNull();
  });
});

describe('another school\'s headers', () => {
  const sh = XLSX.utils.aoa_to_sheet([['Staff', 'Annual Pay', 'Account Code', 'Start Date', 'End Date', 'Contract Days'], ['Roe, Rick', 52000, '11000-1000-51100-1010-000002-1411-00000', '08/03/2026', '05/28/2027', 185]]);
  it('does not read a sheet whose headers are unknown until the school names them', () => {
    expect(readContractFiller(sh)).toBeNull();
    const sg = suggestColumns(sh);
    expect(sg.missing).toEqual(expect.arrayContaining(['name', 'salary']));
    expect(sg.headers).toContain('Annual Pay'); // offered so the user can map it
  });
  it('reads it once the school setup names the headers', () => {
    const columns = { name: 'Staff', salary: 'Annual Pay', workDays: 'Contract Days' };
    expect(suggestColumns(sh, 'contract', columns).missing).toEqual([]);
    const r = readContractFiller(sh, { columns });
    expect(r.employees[0]).toMatchObject({ name: 'Roe, Rick', salary: 52000, workDays: 185, start: '2026-08-03' });
  });
});

describe('stipend filler', () => {
  const SH = ['Employee Name', 'Description', 'Reporting Description', 'Rate', 'Quanity', 'CY Salary', 'Payout Schedule', 'Start Date', 'End Date', 'First Installment', 'Last Installment', 'Account Code'];
  const s = (...rows) => XLSX.utils.aoa_to_sheet([SH, ...rows]);
  it('reads one-time and continuous stipends and flags an unknown schedule', () => {
    const r = readStipendFiller(s(
      ['Doe, Jane', 'Stipend - Club', 'Club', null, 1, 1000, 'Continuous', '2026-08-03', '2027-05-28', '2026-08-25', '2027-06-10', '11000-1000-51300-1010-000001-1411-00000'],
      ['Doe, Jane', 'Stipend - Training', 'Training', null, null, 500, 'One-Time', '2026-07-23', '2026-07-24', '2026-08-25', '2026-08-25', '11000-1000-51300-1010-000001-1411-00000'],
      ['Doe, Jane', 'Stipend - Odd', 'Odd', null, null, 100, 'Sometimes', null, null, null, null, '11000-1000-51300-1010-000001-1411-00000']));
    expect(r.stipends.map((x) => [x.kind, x.amount])).toEqual([['continuous', 1000], ['one-time', 500], ['', 100]]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/Row 4 .*Payout Schedule "Sometimes"/);
  });
  it('reads a stipend job FTE and hours per day when the filler has them (blank stays blank)', () => {
    const r = readStipendFiller(XLSX.utils.aoa_to_sheet([[...SH, 'CY FTE', 'Hours/Day'],
      ['Doe, Jane', 'Stipend - Club', 'Club', null, 1, 1000, 'Continuous', '2026-08-03', '2027-05-28', '2026-08-25', '2027-06-10', '11000-1000-51300-1010-000001-1411-00000', 0.05, 0.5],
      ['Doe, Jane', 'Stipend - Training', 'Training', null, null, 500, 'One-Time', '2026-07-23', '2026-07-24', '2026-08-25', '2026-08-25', '11000-1000-51300-1010-000001-1411-00000', null, null]]));
    expect(r.stipends.map((x) => [x.fte, x.jobHours])).toEqual([[0.05, 0.5], [null, null]]);
  });
});

const f1 = 'fixtures/rgs-contract-filler.xlsx', f2 = 'fixtures/rgs-stipends-filler.xlsx';
describe.skipIf(!existsSync(f1) || !existsSync(f2))('real RGS fillers', () => {
  it('reads every employee row of the contract filler', () => {
    const r = readFillerWorkbook(readFileSync(f1), 'contract');
    expect(r.sheet).toBe('RGS-Contract Filler');
    expect(r.employees.length).toBe(22);
    console.log('contract filler warnings:', r.warnings);
  });
  it('reads the stipend filler', () => {
    const r = readFillerWorkbook(readFileSync(f2), 'stipend');
    expect(r.stipends.length).toBeGreaterThan(5);
    console.log('stipend warnings:', r.warnings);
  });
});
