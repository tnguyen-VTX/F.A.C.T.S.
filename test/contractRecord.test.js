import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { newContract, setField, suggestType, fromFiller, fromPdf, validateContract, contractIsUsable, handFields } from '../src/lib/contractRecord.js';
import { buildFillerTemplate, readContractFiller, readStipendFiller } from '../src/lib/contractFiller.js';
import { readContractLines } from '../src/lib/contractPdf.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';

const setup = { ...newPayrollSetup('x', 'FY2027'), contractTypes: [
  { id: 'teachers', name: 'Teachers', declaredDays: 190, firstDay: '2026-08-03', lastDay: '2027-05-28', payCalendar: 'Nine' },
  { id: 'director', name: 'Director', declaredDays: 240, firstDay: '2026-07-01', lastDay: '2027-06-30', payCalendar: 'Dir' }] };
const typed = () => {
  let c = newContract();
  for (const [k, v] of Object.entries({ name: 'Doe, Jane', salary: 50000, fte: 1, contractTypeId: 'teachers', start: '2026-09-28', end: '2027-05-28' })) c = setField(c, k, v);
  return setField(c, 'lines', [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
};

describe('contract typed by hand', () => {
  it('a complete typed contract is usable and every field says "hand"', () => {
    const c = typed();
    expect(contractIsUsable(c, setup)).toBe(true);
    expect(handFields(c)).toEqual(['Employee name', 'Contract type', 'Full-year salary', 'FTE', 'Contract start date', 'Contract end date', 'Account codes']);
  });
  it('says exactly what is missing', () => {
    const ids = (c) => validateContract(c, setup).filter((x) => x.level === 'stop').map((x) => x.id);
    expect(ids(newContract())).toEqual(['name', 'salary', 'type', 'start', 'end', 'codes']);
    expect(ids({ ...typed(), salary: 0 })).toEqual(['salary']);
    expect(ids({ ...typed(), fte: 1.2 })).toEqual(['fte']);
    expect(ids({ ...typed(), end: '2026-01-01' })).toEqual(['dates-order']);
    expect(ids({ ...typed(), contractTypeId: 'gone' })).toEqual(['type-unknown']);
    expect(ids({ ...typed(), lines: [{ code: 'a', percent: 60 }, { code: 'b', percent: 30 }] })).toEqual(['percent']);
  });
  it('warns, not stops, for dates outside the type window, differing contract days and a bad code layout', () => {
    const c = { ...typed(), start: '2026-07-15', end: '2027-06-10', workDays: 205 };
    const w = validateContract(c, setup, { isCode: (x) => x.split('-').length === 6 }).filter((x) => x.level === 'warn').map((x) => x.id).sort();
    expect(w).toEqual(['after-window', 'before-window', 'code-format', 'days-differ']);
  });
});

describe('contract from a file', () => {
  it('a filler row fills what it holds and suggests (not decides) the contract type', () => {
    const c = fromFiller({ name: 'Doe, Jane', salary: 50000, fte: 0.8, start: '2026-08-03', end: '2027-05-28', workDays: 190, calendar: 'Teacher', lines: [{ code: 'A', fte: 0.5 }, { code: 'B', fte: 0.3 }] }, setup);
    expect(c.source.salary).toBe('filler');
    expect(c.contractTypeId).toBe('teachers');
    expect(c.typeSuggestion).toBe('days'); // "Teacher" is not exactly "Teachers"; the 190 days point to it
    expect(c.lines.map((l) => l.percent)).toEqual([62.5, 37.5]);
    expect(suggestType(setup, 'Whatever', 999)).toBeNull();
  });
  it('a PDF fills dates and codes but never the full-year salary', () => {
    const lines = ['MADE UP', 'Certified Employee Contract', 'School Year 2026-2027', 'X Charter School (“School”) of New Mexico and Example, Pat herein called Teacher [or', 'o agree:', 'A. for the school year', '2026-2027, beginning September 28, 2026 and ending on May 28, 2027, subject to', 'the Instructor’s prorated salary shall be $51,737.37 less required or authorized deductions, and', 'Job Title FTE Account Code % Total Salary', 'Teacher 1.00 11000-1000-51100-1010-068004-1411-00001 100.00% $51,737.37', 'shall be paid to the employee in 21 installments. The first', 'installment shall be due and payable on October 9, 2026. based', 'for a total of 151 working days'];
    const c = fromPdf(readContractLines(lines));
    expect([c.name, c.start, c.end, c.installments, c.firstInstall, c.workDays, c.position, c.fte]).toEqual(['Example, Pat', '2026-09-28', '2027-05-28', 21, '2026-10-09', 151, 'Teacher', 1]);
    expect(c.salary).toBeNull();
    expect(c.statedSalary).toEqual({ amount: 51737.37, prorated: true });
    expect(validateContract(c, setup).some((x) => x.id === 'salary' && x.level === 'stop')).toBe(true);
  });
});

describe('blank filler templates', () => {
  const back = (wb) => XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  it('standard headers read back as an empty filler (headers only, no sample row)', () => {
    const wb = back(buildFillerTemplate('contract'));
    expect(readContractFiller(wb.Sheets.Contracts).employees).toEqual([]);
    expect(readStipendFiller(back(buildFillerTemplate('stipend')).Sheets.Stipends).stipends).toEqual([]);
  });
  it("uses the school's own header names where its setup has them", () => {
    const wb = back(buildFillerTemplate('contract', { name: 'Staff', salary: 'Annual Pay' }));
    const heads = XLSX.utils.sheet_to_json(wb.Sheets.Contracts, { header: 1 })[0];
    expect(heads.slice(0, 3)).toEqual(['Staff', 'Position', 'Annual Pay']);
    // a typed row reads through the school's own names
    XLSX.utils.sheet_add_aoa(wb.Sheets.Contracts, [['Roe, Rick', 'Teacher', 52000, '11000-1000-51100-1010-000002-1411-00000', null, null, null, 'Teacher', 185, '08/03/2026', '05/28/2027']], { origin: 'A2' });
    const r = readContractFiller(wb.Sheets.Contracts, { columns: { name: 'Staff', salary: 'Annual Pay' } });
    expect(r.employees[0]).toMatchObject({ name: 'Roe, Rick', salary: 52000, workDays: 185 });
  });
});
