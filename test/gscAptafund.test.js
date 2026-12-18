import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { readCalendarWorkbook, READ_OPTS } from '../src/lib/calendarFile.js';
import { readPayScheduleWorkbook, READ_OPTS as PO } from '../src/lib/paySchedule.js';
import { colorMapFor, applyCalendarTab, applyPaySchedule, autoPayCalendars, setContractType } from '../src/lib/payrollSetupBuild.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { calculate } from '../src/lib/proratedCalc.js';
import { readPaymentSummaryWorkbook } from '../src/lib/paymentSummary.js';

// Real Gilbert files (git-ignored): a fixed-term teacher whose contract salary is the term total. The calculator's new-hire plan must
// equal the plan AptaFund first held for the job (the report's first period's remaining amount is that original plan total).
const CAL = 'fixtures/gsc-work-calendars-fy2027.xlsx', PAY = 'fixtures/gsc-prorated-salary-closures.xlsm', REP = 'fixtures/gsc-payment-distribution-summary.xlsx';
describe.skipIf(![CAL, PAY, REP].every((f) => fs.existsSync(f)))('Gilbert new hire against the AptaFund plan', () => {
  const reads = readCalendarWorkbook(XLSX.read(fs.readFileSync(CAL), READ_OPTS));
  const cm = colorMapFor(reads);
  for (const k of Object.keys(cm)) cm[k] = { ...cm[k], confirmed: true };
  let s = newPayrollSetup('gsc', 'FY2027');
  for (const r of reads) s = applyCalendarTab(s, r, cm).setup;
  s = applyPaySchedule(s, readPayScheduleWorkbook(XLSX.read(fs.readFileSync(PAY), PO)).find((x) => x.fiscalYear === 'FY2027').schedule);
  s = autoPayCalendars(s);
  for (const c of s.contractTypes) s = setContractType(s, c.id, { hoursPerDay: 7.5 });
  const job = readPaymentSummaryWorkbook(fs.readFileSync(REP)).jobs[0];
  const planned = job.periods.filter((p) => p.expenditure > 0);
  const original = job.periods.find((p) => p.remaining != null)?.remaining;

  it('same periods, installment, last installment, and contract days per period as AptaFund', () => {
    const r = calculate(s, { mode: 'newHire', contract: { name: 'Made Up', contractTypeId: 'teacher', salary: original / 100, salaryProrated: true, fte: 1, start: '2026-07-24', end: '2026-12-18', lines: [{ code: '11000-1000-51100-2000-001707-1412-00000', percent: 100 }] } });
    expect(r.stops).toEqual([]);
    expect(r.plan.counted.map((p) => p.payDate)).toEqual(planned.map((p) => p.payDate));
    expect(r.installments.each).toBe(planned[0].expenditure);
    expect(r.installments.checks.at(-1).cents).toBe(planned.at(-1).expenditure);
    expect(r.workDays).toBe(job.periods.reduce((a, p) => a + (p.contractDays || 0), 0));
  });
});
