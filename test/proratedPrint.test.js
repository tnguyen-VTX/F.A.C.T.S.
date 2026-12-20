import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { printModel, printHTML, printFileName, usDate, monthLabel } from '../src/lib/proratedPrint.js';
import { calculate } from '../src/lib/proratedCalc.js';
import { newContract, setField } from '../src/lib/contractRecord.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { readCalendarWorkbook, READ_OPTS } from '../src/lib/calendarFile.js';
import { readPayScheduleWorkbook, READ_OPTS as PO } from '../src/lib/paySchedule.js';
import { colorMapFor, applyCalendarTab, applyPaySchedule, setContractType } from '../src/lib/payrollSetupBuild.js';

describe('print helpers', () => {
  it('formats dates and file names the way the business office names them', () => {
    expect(usDate('2026-11-16')).toBe('11/16/2026');
    expect(monthLabel('2026-11')).toBe('Nov 2026');
    expect(printFileName({ abbrev: 'RGS', name: 'Doe, Jane', fiscalYear: 'FY2027', mode: 'newHire' })).toBe('RGS - Doe, Jane - Prorated Salary - FY27');
    expect(printFileName({ abbrev: 'GSC', name: 'Doe, Jane', fiscalYear: 'FY2027', mode: 'finalPayout' })).toBe('GSC - Doe, Jane - Final Payout - FY27');
    expect(printFileName({ abbrev: 'GSC', name: 'Jane Q Doe', fiscalYear: 'FY2027', mode: 'finalPayout' })).toBe('GSC - Doe, Jane Q - Final Payout - FY27');
    expect(printFileName({ abbrev: 'GSC', name: '  Doe ,  Jane ', fiscalYear: 'FY2027' })).toBe('GSC - Doe, Jane - Prorated Salary - FY27');
    expect(printFileName({ abbrev: 'A/B', name: 'X: Y', fiscalYear: 'FY2027' })).not.toMatch(/[\\/:*?"<>|]/);
  });
  it('no page for a result with a stop', () => {
    expect(printModel({ ok: false, proratedCents: 1 }, {})).toBeNull();
    expect(printHTML(null)).toBe('');
  });
});

const CAL = 'fixtures/rgs-work-calendars-fy2027.xlsx', PAY = 'fixtures/rgs-pay-schedule.xlsx';
gate(!existsSync(CAL) || !existsSync(PAY))('the printed page for the real RGS cases', () => {
  const reads = readCalendarWorkbook(XLSX.read(readFileSync(CAL), READ_OPTS));
  const cm = colorMapFor(reads);
  for (const k of Object.keys(cm)) cm[k] = { ...cm[k], kind: k === 'FFC000' ? 'non-instructional' : cm[k].kind, confirmed: true };
  let setup = newPayrollSetup('rgs', 'FY2027');
  for (const r of reads) setup = applyCalendarTab(setup, r, cm).setup;
  setup = applyPaySchedule(setup, readPayScheduleWorkbook(XLSX.read(readFileSync(PAY), PO)).find((x) => x.fiscalYear === 'FY2027').schedule);
  const pays = { '240-day-12-month': 'Director', '225-day-12-month': '225-Day_12-Month', '205-day-11-month': '11 month', '190-day-9-month': '9 month' };
  for (const ct of setup.contractTypes) setup = setContractType(setup, ct.id, { payCalendar: pays[ct.id], hoursPerDay: 6.75 });
  const mk = (o = {}) => {
    let c = newContract();
    for (const [k, v] of Object.entries({ name: 'Made <Up>, Jane', position: 'Teacher', salary: 26100, fte: 1, contractTypeId: '190-day-9-month', start: '2026-11-16', end: '2027-05-28', ...o })) c = setField(c, k, v);
    return setField(c, 'lines', [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }]);
  };
  const ctx = { school: 'Made Up School', abbrev: 'MUS', fiscalYear: 'FY2027', preparedOn: '2026-12-07', balloonPayDate: '2027-06-10', sources: { contract: 'typed' } };

  it('new hire page: the numbers payroll needs, all from the result', () => {
    const m = printModel(calculate(setup, { mode: 'newHire', contract: mk() }), ctx);
    expect(m.title).toBe('Prorated Salary Calculation');
    expect(m.fileName).toBe('MUS - Made Up, Jane - Prorated Salary - FY27');
    expect(m.totalDays).toBe(119);
    expect(Object.fromEntries(m.balance)['Balance to be paid']).toBe('16,346.84');
    expect(Object.fromEntries(m.payout)).toMatchObject({ 'Pay periods': 17, 'Gross pay per check': '961.58', 'Balloon pay date': '6/10/2027', 'Periods paid on balloon': 5, 'Balloon payment': '4,807.88', 'Total checks': 13 });
    expect(Object.fromEntries(m.aptafund)).toMatchObject({ 'Lump Sum/Balloon Date': '5/31/2027', 'Balloon Payment Multiplier': 5, 'Number of Periods': 17 });
    expect(m.distribution).toHaveLength(13);
    expect(m.hand).toContain('Full-year salary');
  });
  it('final payout page: one lump sum, the new-job values, the original job closed', () => {
    const m = printModel(calculate(setup, { mode: 'finalPayout', contract: mk({ salary: 15660, start: '2026-08-03' }), lastDay: '2026-10-30', paid: { dollars: 3262.5, source: 'Payment Distribution Summary' } }), ctx);
    expect(m.title).toBe('Final Payout Calculation');
    expect(Object.fromEntries(m.payout)).toMatchObject({ 'Paid as': 'One lump sum', Amount: '1,930.03', 'Pay date': '11/10/2026' });
    expect(m.balance[1][0]).toMatch(/Payment Distribution Summary/);
    expect(Object.fromEntries(m.aptafund)).toMatchObject({ Comment: 'Final Payout.', 'Payment Plan': 'Lump Sum', 'Original job': expect.stringMatching(/Closed/) });
  });
  it('the HTML is escaped, one page of sections, and says what was typed by hand', () => {
    const html = printHTML(printModel(calculate(setup, { mode: 'newHire', contract: mk(), daysOverride: 120 }), ctx));
    expect(html).toContain('Made &lt;Up&gt;, Jane');
    expect(html).not.toContain('<Up>');
    for (const h of ['Full-time (annualized)', 'Balance', 'Actual (pro-rated)', 'Work days by month', 'Installments', 'Enter in AptaFund', 'Expected Payment Plan Distribution']) expect(html).toContain(h);
    expect(html).not.toMatch(/<h3>Warnings/); // no warnings or checks section on the printout
    expect(html).toContain('Work days typed by hand');
    expect(html).toContain('Entered by hand:');
    expect(html).toContain('nothing on this page is stored');
  });
  it('a mid-year start with stipends: the prorated total with a typed full-year salary, each job in its own column, the checks together', () => {
    // the old workbook's case: 240-day contract from 12/6, a prorated total that works out to 80,000.58, the salary schedule's 80,000.00 typed
    const base = mk({ contractTypeId: '240-day-12-month', salary: 45667, start: '2026-12-06', end: '2027-06-30', salaryProrated: true });
    const stipends = [
      { description: 'Coordinator', kind: 'continuous', amount: 1500, start: '2026-12-06', end: '2027-05-28', code: '11000-2100-51300-0000-000001-1218-00000' },
      { description: 'Sign-on', kind: 'continuous', amount: 2000, start: '2026-12-06', end: '2027-05-28', code: '11000-2100-51300-0000-000001-1218-00000' },
    ];
    const calc = calculate(setup, { mode: 'newHire', contract: base, hoursPerDay: 7.5, stipends });
    expect(calc.proratedContract.fullYear.toFixed(2)).toBe('80000.58');
    const r = calculate(setup, { mode: 'newHire', contract: { ...base, fullYearOverride: 80000 }, hoursPerDay: 7.5, stipends });
    expect(r.ok).toBe(true);
    expect([r.proratedCents, r.stipends[0].payCents, r.stipends[1].payCents]).toEqual([4566667, 73125, 97500]);
    expect(r.combined).toMatchObject({ salaryCents: 4566667, stipendCents: 170625, totalCents: 4737292 });
    // each job's checks are rounded to cents and the last one takes the difference: they add up to the job exactly
    expect(r.installments.totalCents).toBe(4566667);
    expect(r.combined.rows.reduce((t, x) => t + x.totalCents, 0)).toBe(4737292);
    const m = printModel(r, ctx);
    const bal = Object.fromEntries(m.balance);
    expect([bal['Salary balance to be paid'], bal['Stipends to be paid (2)'], bal['Total to be paid (salary and stipends)']]).toEqual(['45,666.67', '1,706.25', '47,372.92']);
    const ft = Object.fromEntries(m.fullTime);
    expect(ft['Full-year salary (typed by hand)']).toBe('80,000.00');
    expect(ft['Full-year equivalent (full time)']).toBeUndefined(); // only the amount used is shown
    expect(m.jobs.heads).toEqual(['Contract', 'Coordinator', 'Sign-on']);
    const row = (l) => m.jobs.rows.find((x) => x.label === l);
    expect(row('Pro-rated').cells).toEqual(['45,666.67', '731.25', '975.00']);
    expect(row('Pro-rated').total).toBe('47,372.92');
    expect(row('Full-year amount').total).toBe('83,500.00');
    expect(row('Work days').cells).toEqual([137, 117, 117]);
    // the stipends end 5/28, so they are paid over their own 12 periods (not the salary's 13, as the old workbook spread them)
    expect([r.plan.periods, r.stipends[0].plan.periods]).toEqual([13, 12]);
    expect(Object.fromEntries(m.payout)['Gross per check, all jobs (usual)']).toBe('3,655.01');
    const html = printHTML(m);
    expect(html).toMatch(/Each job/);
    expect(html).not.toMatch(/Stipends and additional pay/);
    expect(html).toMatch(/Expected Payment Plan Distribution \(salary and stipends\)/);
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
