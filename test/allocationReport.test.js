import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { readAllocationRows, parseCodeLines, codeLines, mergeCodes, badCodes } from '../src/lib/allocationReport.js';
import { gilbertPreset, validateProfile } from '../src/lib/profile.js';

const prof = gilbertPreset();
const HEAD = ['Job Status', 'Display Name', 'Job Name', 'Designation', 'FTE', 'Hours Per Day', 'Allocated Amount', 'Percentage (%)', 'Account Code', 'Rate', 'Salary'];
const row = (name, job, des, code) => ['Approved', name, job, des, 1, 7.5, 1000, 100, code, 1, 1000];
const rows = [
  ['Some School'], ['Employee Job With Allocation Details Report'], ['[Cycle Name]: "FY2027"; Created On: 12/1/2026'], [''], HEAD,
  row('Doe, Jane', 'Teacher', '', '11000-1000-51100-1010-001707-1411'),
  row('Roe, Rick', 'Teacher', '', '11000-1000-51100-1010-001707-1411'),
  row('Doe, Jane', 'Stipend', 'Club Sponsor', '11000-2100-51300-0000-001707-1218'),
  row('Poe, Pat', 'Stipend', 'Coach', '11000-2100-51300-0000-001707-1218'),
  row('Poe, Pat', 'Admin', '', '11000-2400-51100-0000-001707-1217'),
  row('Poe, Pat', 'Admin', '', '11000-2400-51100-0000-001707-1217-00000'), // another layout: skipped
];

describe('Employee Job With Allocation Details report', () => {
  const r = readAllocationRows(rows, prof);
  it('keeps each distinct code once with the job names that use it, and no employee data', () => {
    expect(r.codes).toEqual([
      { code: '11000-1000-51100-1010-001707-1411', label: 'Teacher' },
      { code: '11000-2100-51300-0000-001707-1218', label: 'Stipend: Club Sponsor; Stipend: Coach' },
      { code: '11000-2400-51100-0000-001707-1217', label: 'Admin' },
    ]);
    expect(JSON.stringify(r)).not.toMatch(/Doe|Roe|Poe/);
  });
  it('skips codes that do not fit the school\'s layout and says so; names the report', () => {
    expect(r.skipped).toBe(1);
    expect(r.warnings.join(' ')).toMatch(/1 line.*skipped/);
    expect([r.school, r.cycle]).toEqual(['Some School', 'FY2027']);
  });
  it('a report with no Account Code column, or only another school\'s codes, gives a warning and no codes', () => {
    expect(readAllocationRows([['Name', 'Pay'], ['a', 1]], prof).warnings[0]).toMatch(/No "Account Code" column/);
    const other = readAllocationRows([HEAD, row('x', 'Teacher', '', '1-2-3')], prof);
    expect(other.codes).toEqual([]);
    expect(other.warnings[0]).toMatch(/None of the 1/);
  });
});

describe('typed and merged lists', () => {
  it('round-trips "code, label" lines and merges without repeats, keeping labels', () => {
    const list = parseCodeLines('11000-1000-51100-1010-001707-1411, Teacher\n11000-2100-51300-0000-001707-1218\n\n');
    expect(list).toEqual([{ code: '11000-1000-51100-1010-001707-1411', label: 'Teacher' }, { code: '11000-2100-51300-0000-001707-1218', label: '' }]);
    expect(parseCodeLines(codeLines(list))).toEqual(list);
    const m = mergeCodes(list, [{ code: '11000-2100-51300-0000-001707-1218', label: 'Stipend: Coach' }, { code: '24101-1000-51100-1010-001707-1411', label: 'Title I' }]);
    expect(m.added).toBe(1);
    expect(m.codes.find((c) => c.code.startsWith('11000-2100')).label).toBe('Stipend: Coach');
  });
  it('a code outside the school\'s layout is an error on the profile', () => {
    const p = { ...prof, id: 'x', accountCodes: [{ code: '1-2', label: '' }] };
    expect(badCodes(p.accountCodes, p)).toEqual(['1-2']);
    expect(validateProfile(p).join(' ')).toMatch(/Payroll account code.*1-2/);
    expect(validateProfile({ ...prof, id: 'x', accountCodes: [{ code: '11000-1000-51100-1010-001707-1411', label: '' }] }).join(' ')).not.toMatch(/Payroll account/);
  });
});

const real = 'fixtures/gsc-employee-job-allocation.xlsx';
describe.skipIf(!fs.existsSync(real))('the real report (fixture, git-ignored)', () => {
  it('lists every distinct code of the report once, and no names', () => {
    const wb = XLSX.read(fs.readFileSync(real), { type: 'buffer' });
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
    const head = raw.findIndex((x) => x.includes('Account Code'));
    const ci = raw[head].indexOf('Account Code'), ni = raw[head].indexOf('Display Name');
    const expected = new Set(raw.slice(head + 1).map((x) => x[ci]).filter(Boolean));
    const r = readAllocationRows(raw, prof);
    expect(new Set(r.codes.map((c) => c.code))).toEqual(expected);
    expect(r.skipped).toBe(0);
    const names = new Set(raw.slice(head + 1).map((x) => String(x[ni] || '').split(',')[0].trim()).filter((n) => n.length > 3));
    for (const n of names) expect(JSON.stringify(r)).not.toContain(n);
  });
});
