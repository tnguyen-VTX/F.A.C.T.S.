import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { existsSync, readFileSync } from 'node:fs';
import { readPaymentSummary, readPaymentSummaryWorkbook, findJob, paidYtdCheck } from '../src/lib/paymentSummary.js';

function sheet(blocks, extra = {}) {
  const rows = [['Made-up School'], ['Payment Distribution Summary Report'], ['Accounting Cycle: FY26-27; Payroll Cycle: FY 26-27; Employee: Doe, Jane; Job/Addenda: [All]; Created On: 1/1/2027'], [''],];
  for (const b of blocks) {
    rows.push(['Employee', 'Job/Addenda', 'Ordinal Job ID', 'Payment Plan', 'Department', 'Paycheck Site', 'Type', 'Job Category']);
    rows.push([b.emp, b.job, b.ord, 'Evenly Over N Periods - Balloon', null, 'X', 'Salary', 'Regular'], [''], ['Payroll Period', 'Pay Date', 'Payable Days', 'Contract Days', 'Pay Averaged Hours', 'Expenditure', 'Actuals', 'Remaining']);
    let paid = 0; const total = b.pay.reduce((s, p) => s + p[0], 0);
    for (const [exp, act] of b.pay) { paid += act; rows.push([`Period ${rows.length}`, new Date(Date.UTC(2026, 8, rows.length)), 10, 10, 0, exp, act, Math.round((total - paid) * 100) / 100]); }
    rows.push(['Sub Total', '', 0, 0, 0, extra.subExp ?? total, extra.subAct ?? paid, '']);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  return ws;
}
const blocks = [{ emp: 'Doe, Jane', job: 'Teacher ', ord: 1, pay: [[100.5, 100.5], [100.5, 100.5], [100.5, 0], [301.5, 0]] }, { emp: 'Doe, Jane', job: 'Stipend', ord: 2, pay: [[50, 50], [50, 0]] }];

describe('payment distribution summary', () => {
  it('reads each job block; Paid YTD is the sum of Actuals', () => {
    const r = readPaymentSummary(sheet(blocks));
    expect(r.cycle).toBe('FY26-27');
    expect(r.jobs.map((j) => [j.job, j.ordinal, j.paidYtdCents, j.salaryCents])).toEqual([['Teacher', 1, 20100, 60300], ['Stipend', 2, 5000, 10000]]);
    expect(r.jobs[0].remainingCents).toBe(40200);
    expect(r.jobs[0].lastPeriodPaid).toMatch(/^Period/);
    expect(r.warnings).toEqual([]);
  });
  it('warns when a block does not match its Sub Total', () => {
    const r = readPaymentSummary(sheet(blocks, { subAct: 1 }));
    expect(r.warnings.some((w) => /Sub Total/.test(w))).toBe(true);
  });
  it('matches a job exactly, never by guess', () => {
    const r = readPaymentSummary(sheet(blocks));
    expect(findJob(r, { employee: 'doe, jane', job: 'teacher' }).job.ordinal).toBe(1);
    expect(findJob(r, { employee: 'Doe, Jane' }).choices).toHaveLength(2);
    expect(findJob(r, { employee: 'Someone Else' }).none).toBe(true);
  });
  it('flags Paid YTD above the pro-rated salary', () => {
    expect(paidYtdCheck(10001, 10000)).toMatch(/Research/);
    expect(paidYtdCheck(10000, 10000)).toBeNull();
  });
  it('is not fooled by another sheet', () => {
    expect(readPaymentSummary(XLSX.utils.aoa_to_sheet([['hello']]))).toBeNull();
  });
});

const file = 'fixtures/payment-distribution-summary.xlsx';
gate(!existsSync(file))('real sample report', () => {
  const r = readPaymentSummaryWorkbook(readFileSync(file));
  it('reads three jobs for one employee with no warnings', () => {
    expect(r.jobs).toHaveLength(3);
    expect(r.warnings).toEqual([]);
  });
  it('Paid YTD and plan totals match the report', () => {
    expect(r.jobs.map((j) => [j.paidYtdCents, j.salaryCents])).toEqual([[815444, 2795800], [175000, 600000], [58331, 200000]]);
    expect(r.grand.actuals).toBe(1048775);
  });
  it('paid through the last period with actuals, and the typo "Peroid" is cleaned', () => {
    expect(r.jobs[0].paidThrough).toBe('2026-11-25');
    expect(r.jobs[0].periods.at(-1).period).toBe('Period 27');
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
