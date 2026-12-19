import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { readCalendarWorkbook, READ_OPTS } from '../src/lib/calendarFile.js';
import { readPayScheduleWorkbook, READ_OPTS as PO } from '../src/lib/paySchedule.js';
import { colorMapFor, applyCalendarTab, applyPaySchedule, setContractType, setHolidayPayOnly } from '../src/lib/payrollSetupBuild.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { calculate } from '../src/lib/proratedCalc.js';
import { readPaymentSummaryWorkbook } from '../src/lib/paymentSummary.js';

// Real CCC files (git-ignored): the calculator's new-hire plan must equal the plan AptaFund holds for the same job.
const CAL = 'fixtures/ccc-prorated-salary-colors.xlsm', REP = 'fixtures/ccc-payment-distribution-summary.xlsx';
gate(!fs.existsSync(CAL) || !fs.existsSync(REP))('CCC new hire against the AptaFund plan', () => {
  const reads = readCalendarWorkbook(XLSX.read(fs.readFileSync(CAL), READ_OPTS));
  const cm = colorMapFor(reads);
  for (const k of Object.keys(cm)) cm[k] = { ...cm[k], confirmed: true };
  cm.D9D9D9 = { ...cm.D9D9D9, kind: 'closed' };
  let s = newPayrollSetup('ccc', 'FY2027');
  for (const r of reads) s = applyCalendarTab(s, r, cm).setup;
  s = applyPaySchedule(s, readPayScheduleWorkbook(XLSX.read(fs.readFileSync(CAL), PO))[0].schedule);
  for (const d of ['2026-11-11', '2027-06-18']) s = setHolidayPayOnly(s, d, true);
  s = setContractType(s, '198-day', { payCalendar: 'Teachers/Ancillary', hoursPerDay: 7.9 });
  s = setContractType(s, '218-day', { payCalendar: 'Admin', hoursPerDay: 8 });
  const job = readPaymentSummaryWorkbook(fs.readFileSync(REP)).jobs.find((j) => /salary/i.test(j.type) && !/stipend|substitute/i.test(j.job));
  const contract = (o) => ({ name: 'Made Up', contractTypeId: '198-day', salary: job.salaryCents / 100, salaryProrated: true, fte: 1, start: '2026-08-24', end: '2027-06-09', lines: [{ code: '11000-1000-51100-1010-000001-1411-00000', percent: 100 }], ...o });
  const planned = job.periods.filter((p) => p.expenditure > 0);

  it('with the school rule on: same periods, same installments, same last installment, same contract days', () => {
    const r = calculate({ ...s, rules: { ...(s.rules || {}), payThroughSchedule: true } }, { mode: 'newHire', contract: contract() });
    expect(r.stops).toEqual([]);
    expect(r.plan.periods).toBe(planned.length);
    expect(r.plan.counted.map((p) => p.payDate)).toEqual(planned.map((p) => p.payDate));
    expect(r.installments.each).toBe(planned[0].expenditure);
    expect(r.installments.checks.at(-1).cents).toBe(planned.at(-1).expenditure);
    expect(r.checks.filter((c) => c.id === 'report-days')).toEqual([]);
  });
  it('without the rule the plan is shorter than AptaFund\'s', () => {
    const r = calculate(s, { mode: 'newHire', contract: contract() });
    expect(r.plan.periods).toBeLessThan(planned.length);
  });
});

// describe.skipIf still runs the body, which reads the real file at load; skip the body when the file is absent
function gate(skip) {
  return (name, fn) => {
    if (!skip) describe(name, fn);
  };
}
describe.skip('needs the real AptaFund files in fixtures/ (git-ignored)', () => { it('skipped', () => {}); });
