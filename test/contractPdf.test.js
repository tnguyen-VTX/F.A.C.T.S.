import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readContractLines, dateText, sameName } from '../src/lib/contractPdf.js';

const services = [
  'MADE UP SCHOOL', 'Additional Services Authorization Form', 'Employee Information', 'Employee Name: Pat Q Example', 'Services Information',
  '☒ One-Time Payment ☐ Continuous Payment', 'Start Date End Date Hourly Pay Rate # Hours/Day Total Contract Amount*', '9/1/2026 9/3/2026 N/A N/A $ 875.00',
  '*Not to Exceed', 'Description (duties must exceed current job description)', 'Training Day', 'Business Office Use Only', 'Account Code',
  '27523-1000-51300-1010-068004-1411-00000', 'Agreement', 'Signature', '11/16/2026', 'Employee: Pat Example (Nov 16, 2026 20:47:27 MST) Date:', '11/17/2026', 'Director: Dee Director (Nov 17, 2026 11:33:06 MST) Date:',
];
const certified = [
  'MADE UP SCHOOL', 'Certified Employee Contract', 'School Year 2026-2027',
  'Made Up Charter School (“School”) of New Mexico and Example, Pat herein called Teacher [or', 'other licensed employee] agree:',
  'A. The School through its Director employs Instructor [or other licensed position] for the school year', '2026-2027, beginning September 28, 2026 and ending on May 28, 2027, subject to adjustment for',
  'shall be $51,737.37 less required or authorized deductions, and is based upon the following factors,',
  'Job Title FTE Account Code % Total Salary', 'Teacher 0.60 11000-1000-51100-1010-068004-1411-00001 60.00% $31,042.42', 'Teacher 0.40 24101-1000-51100-1010-068004-1411-00001 40.00% $20,694.95',
  'The contracted salary for the school year shall be paid to the employee in 21 installments. The first', 'installment shall be due and payable on October 9, 2026. The contract salary for the school year is',
  'based upon a school year of teaching days plus non-teaching days for a total of 151 working days',
  'By: Director: ______Dee Director (Oct 17, 2026 10:17:45 MDT) Date: ____', 'Instructor ______ Date:',
];
certified[7] = 'C. In accordance with the approved salary schedule, the Instructor’s prorated salary ' + certified[7];

describe('contract PDF text', () => {
  it('reads an Additional Services form with the source of each value', () => {
    const r = readContractLines(services);
    expect(r.kind).toBe('services');
    expect(r.fields.name.value).toBe('Pat Q Example');
    expect(r.fields.kind.value).toBe('one-time');
    expect([r.fields.start.value, r.fields.end.value, r.fields.amount.value, r.fields.hourlyRate.value]).toEqual(['2026-09-01', '2026-09-03', 875, null]);
    expect(r.fields.amount.source).toMatch(/875\.00/);
    expect(r.fields.description.value).toBe('Training Day');
    expect(r.fields.code.value).toBe('27523-1000-51300-1010-068004-1411-00000');
    expect(r.signed).toEqual({ employee: true, director: true });
    expect(r.warnings).toEqual([]);
  });
  it('reads a Certified Employee Contract: dates, prorated salary, account lines, installments, days; says it is unsigned', () => {
    const r = readContractLines(certified);
    expect(r.kind).toBe('certified');
    expect(r.fields.name.value).toBe('Example, Pat');
    expect([r.fields.start.value, r.fields.end.value]).toEqual(['2026-09-28', '2027-05-28']);
    expect([r.fields.salary.value, r.fields.salaryIsProrated.value]).toEqual([51737.37, true]);
    expect(r.fields.lines.value.map((l) => [l.fte, l.percent, l.amount])).toEqual([[0.6, 60, 31042.42], [0.4, 40, 20694.95]]);
    expect([r.fields.installments.value, r.fields.firstInstall.value, r.fields.workDays.value]).toEqual([21, '2026-10-09', 151]);
    expect(r.signed).toEqual({ director: true, employee: false });
    expect(r.warnings.join()).toMatch(/Not fully signed/);
  });
  it('a PDF with no text is a scan: nothing guessed', () => {
    const r = readContractLines([]);
    expect(r.kind).toBe('scanned');
    expect(r.fields).toEqual({});
  });
  it('a layout it does not know is not guessed at either', () => {
    expect(readContractLines(['one', 'two', 'three', 'four words here', 'five words here']).kind).toBe('unknown');
  });
  it('flags account lines that do not add up to the salary', () => {
    const bad = certified.map((l) => l.replace('$20,694.95', '$20,000.00'));
    expect(readContractLines(bad).warnings.join()).toMatch(/add up to/);
  });
  it('dates and names', () => {
    expect(dateText('September 28, 2026')).toBe('2026-09-28');
    expect(dateText('Oct 17, 2026')).toBe('2026-10-17');
    expect(dateText('9/1/2026')).toBe('2026-09-01');
    expect(sameName('Example, Pat Q', 'Pat Q Example')).toBe(true);
    expect(sameName('Example, Pat', 'Example, Patrick')).toBe(false);
    expect(sameName('Kusunoki-Marin, Maya', 'Kusunoki-Martin, Maya')).toBe(false); // a spelling difference is the user's call
  });
});

const dir = 'fixtures/contracts';
describe.skipIf(!existsSync(dir))('real contract PDFs', () => {
  const read = async (f) => (await import('../src/lib/pdfText.js')).pdfToLines(readFileSync(`${dir}/${f}`));
  it('the e-signed stipend form reads fully', async () => {
    const r = readContractLines(await read('stipend-signed.pdf'));
    expect(r.kind).toBe('services');
    expect([r.fields.kind.value, r.fields.start.value, r.fields.end.value, r.fields.amount.value]).toEqual(['one-time', '2026-09-01', '2026-09-03', 875]);
    expect(r.signed).toEqual({ employee: true, director: true });
    expect(r.warnings).toEqual([]);
  });
  it('the unsigned prorated teacher contract reads figures and reports it is unsigned', async () => {
    const r = readContractLines(await read('teacher-prorated-unsigned.pdf'));
    expect(r.kind).toBe('certified');
    expect([r.fields.start.value, r.fields.end.value, r.fields.salary.value, r.fields.installments.value, r.fields.workDays.value]).toEqual(['2026-09-28', '2027-05-28', 51737.37, 21, 151]);
    expect(r.fields.lines.value).toHaveLength(1);
    expect(r.signed.employee).toBe(false);
  });
  it('the two scanned contracts are recognized as scans', async () => {
    for (const f of ['director.pdf', 'admin-signed.pdf']) expect(readContractLines(await read(f)).kind).toBe('scanned');
  });
});

describe('e-signed PDFs (audit trail) and a job title that wraps (made-up text)', () => {
  it('reads the signers from the audit trail: the employee by name, the other signer as director', () => {
    const lines = ['SOME SCHOOL', 'Additional Services Authorization Form', 'Employee Name: Pat Example', '☐ One-Time Payment ☒ Continuous Payment',
      '1/4/2027 5/28/2027 N/A N/A $ 900.00', 'Description (duties must exceed current job description)', 'Club', 'Business Office Use Only', 'Account Code', '11000-1000-51300-0000-000001-1411-00000',
      'Document e-signed by Pat Example (pat@school.example)', 'Signature Date: 2026-12-09 - 2:09:36 PM GMT', 'Document e-signed by Sam Boss (sam@school.example)', 'Signature Date: 2026-12-14 - 6:17:00 PM GMT'];
    const r = readContractLines(lines);
    expect(r.signed).toEqual({ employee: true, director: true });
    expect(r.signatures.map((s) => [s.role, s.name, s.date])).toEqual([['Employee', 'Pat Example', '2026-12-09'], ['Director', 'Sam Boss', '2026-12-14']]);
    expect(r.warnings).toEqual([]);
  });
  it('one signer only is still reported as not fully signed', () => {
    const r = readContractLines(['S', 'Additional Services Authorization Form', 'Employee Name: Pat Example', '☒ One-Time Payment', '1/4/2027 1/5/2027 N/A N/A $ 50.00', 'Document e-signed by Pat Example (p@x.example)', 'Signature Date: 2026-12-09 - 1:00:00 PM GMT']);
    expect(r.signed).toEqual({ employee: true, director: false });
  });
  it('a wrapped job title around the account row is put back together', () => {
    const r = readContractLines(['S', 'Certified Employee Contract', 'School Year 2026-2027', 'Rio Gallinas Charter School (“School”) of New Mexico and Example, Pat herein called Dean of',
      'beginning December 6, 2026 and ending on June 30, 2027', 'salary shall be $45,667.00 less', 'Job Title FTE Account Code % Total Prorated Salary', 'Dean of', '1.00 11000-2100-51100-0000-068004-1218-00000 100.0% $45,666.67', 'Students',
      'paid to the employee in 13 installments.', 'total of 137 working days']);
    expect(r.fields.lines.value[0]).toMatchObject({ title: 'Dean of Students', fte: 1, amount: 45666.67 });
    expect(r.warnings.some((w) => /job title/i.test(w))).toBe(false);
  });
});

// A contract that "begins ... and ends ...", then stipend agreements in the same PDF, e-signed (made-up text).
const combined = [
  'EXAMPLE CHARTER HIGH SCHOOL', '2026-2027',
  'Example Charter High School, a New Mexico public charter school located in',
  'Somewhere, New Mexico (the “School”) and Pat Q Example, a (“Teachers”)',
  'agree to the following terms and conditions for the position of Teachers.',
  '1. This contract begins 08/03/2026 and ends 06/04/2027 as specified by the',
  'make-up days. The salary shall be paid in 24 installments, commencing: 08/25/2026 and terminating on',
  '06/25/2027. Account Code: 11000-1000-51100-1010-000001-1411-00000',
  '3. ... the salary is based upon a level and is',
  '$50,000.00 less required or authorized deductions.',
  'contract salary is based upon a school year of: 180 teaching',
  'days plus 5 non-teaching days for a total of 185 working days and subject to the approved',
  'STIPEND AGREEMENT',
  'This agreement is made between Example Charter High School and',
  'The STAFF MEMBER agrees to work as Club - Sponsor. The period of this',
  'agreement shall be from 8/3/2026 through 6/4/2027.',
  'STAFF shall be paid a Stipend of $ 1,200.00 less applicable federal and state withholdings, evenly',
  'distributed over 24 installments beginning 8/25/2026 and terminating on 6/25/2027.',
  'Account Code: 11000-2100-51300-0000-000001-1214-00000',
  'STIPEND AGREEMENT',
  'The STAFF MEMBER agrees to work as Testing - Coordinator. The period of this agreement',
  'shall be from 1/4/2027 through 5/28/2027.',
  'STAFF shall be paid a Stipend of $500.00 less applicable federal and state withholdings, evenly',
  'Account Code: 11000-2100-51300-0000-000001-1214-00000',
  'Document e-signed by Sam Director (sam@example.org)',
  'Signature Date: 2026-07-20 - 10:33:07 PM GMT',
  'Document e-signed by Pat Example (pat@example.org)',
  'Signature Date: 2026-07-24 - 6:19:24 PM GMT',
];
describe('a "This contract begins" contract with stipend agreements (made-up text)', () => {
  it('reads the contract, each stipend and the signers', () => {
    const r = readContractLines(combined);
    expect(r.kind).toBe('agreement');
    const v = Object.fromEntries(Object.entries(r.fields).map(([k, f]) => [k, f.value]));
    expect(v).toMatchObject({ name: 'Pat Q Example', position: 'Teachers', start: '2026-08-03', end: '2027-06-04', installments: 24, firstInstall: '2026-08-25', salary: 50000, salaryIsProrated: false, workDays: 185 });
    expect(v.lines).toEqual([{ title: 'Teachers', code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
    expect(r.fields.start.source).toMatch(/contract begins/);
    expect(r.stipends.map((s) => [s.description, s.start, s.end, s.amount, s.installments, s.firstInstall, s.code])).toEqual([
      ['Club - Sponsor', '2026-08-03', '2027-06-04', 1200, 24, '2026-08-25', '11000-2100-51300-0000-000001-1214-00000'],
      ['Testing - Coordinator', '2027-01-04', '2027-05-28', 500, null, '', '11000-2100-51300-0000-000001-1214-00000'],
    ]);
    expect(r.signed).toEqual({ employee: true, director: true });
    expect(r.warnings).toEqual([]);
  });
  it('the contract states no FTE, so none is filled in', async () => {
    const { fromPdf } = await import('../src/lib/contractRecord.js');
    const c = fromPdf(readContractLines(combined));
    expect(c.source.fte).toBeUndefined();
    expect(c.lines).toEqual([{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
    expect(c.statedSalary).toEqual({ amount: 50000, prorated: false });
  });
  it('a stipend it cannot read fully is named in a warning; one signer is not fully signed', () => {
    const r = readContractLines(combined.filter((l) => !/Stipend of \$500/.test(l) && !/Pat Example/.test(l)));
    expect(r.warnings.join(' ')).toMatch(/Stipend 2 \(Testing - Coordinator\): could not read its amount/);
    expect(r.warnings.join(' ')).toMatch(/Not fully signed \(employee not signed/);
  });
});

const gsc = 'fixtures/contracts/gsc-combined-signed.pdf';
describe.skipIf(!existsSync(gsc))('real Gilbert combined contract and stipends PDF', () => {
  it('reads with no warnings: dates, account code, every stipend with its dates, amount and code, both signers', async () => {
    const r = readContractLines(await (await import('../src/lib/pdfText.js')).pdfToLines(readFileSync(gsc)));
    expect(r.kind).toBe('agreement');
    expect(r.warnings).toEqual([]);
    expect(r.fields.start.value < r.fields.end.value).toBe(true);
    expect(r.fields.lines.value).toHaveLength(1);
    expect(r.stipends.length).toBeGreaterThan(0);
    for (const s of r.stipends) expect(s.description && s.start && s.end && s.amount > 0 && s.code).toBeTruthy();
    expect(r.signed).toEqual({ employee: true, director: true });
  });
});
