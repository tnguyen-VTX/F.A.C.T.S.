// @vitest-environment jsdom
// Prorated salary screen: the typed route end to end, with a made-up school and calendar (no real data).
import { describe, it, expect, beforeAll } from 'vitest';
import * as XLSX from 'xlsx';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { applyPaySchedule, newManualType, markRange, setContractType } from '../src/lib/payrollSetupBuild.js';
import { weekdaysOfYear } from '../src/lib/calendarTemplate.js';
import { saveSetup } from '../src/lib/payrollSetupStore.js';

const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const input = (el, v) => { if (v !== undefined) el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
const $ = (s) => document.querySelector(s);
const flush = () => new Promise((r) => setTimeout(r, 60));
const file = (bytes, name) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
const pick = (el, f) => { Object.defineProperty(el, 'files', { value: [f], configurable: true }); input(el); };

// a made-up payroll setup: 1 contract type, a calendar of every weekday of FY2027 minus two closed ranges, 6 pay periods
function madeUpSetup(schoolId) {
  let s = newPayrollSetup(schoolId, 'FY2027');
  s = newManualType(s, 'Teachers', weekdaysOfYear('FY2027')).setup;
  s = markRange(s, 'teachers', '2026-07-01', '2026-08-02', 'closed', 'Summer').setup;
  s = markRange(s, 'teachers', '2027-05-29', '2027-06-30', 'closed', 'Summer').setup;
  const total = s.calendars.teachers.days.filter((d) => d.kind !== 'closed').length;
  s = setContractType(s, 'teachers', { declaredDays: total, payCalendar: 'Teacher', hoursPerDay: 7 });
  const mk = (no, from, thru, pay) => ({ no, from, thru, payDate: pay, benefitMonth: '', calendars: ['Teacher'] });
  s = applyPaySchedule(s, { balloonPayDate: '', holidays: [], periods: [mk(1, '2026-08-01', '2026-08-31', '2026-09-10'), mk(2, '2026-09-01', '2026-09-30', '2026-10-10'), mk(3, '2026-10-01', '2026-10-31', '2026-11-10')] });
  return { setup: s, total };
}

describe('prorated salary screen', () => {
  let total;
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    window.scrollTo = () => {};
    const st = await import('../src/state.js');
    const m = madeUpSetup(st.PF.active);
    total = m.total;
    saveSetup(st.storage, m.setup);
    await import('../src/main.js');
    await flush();
    click($('.nav button[data-v="prorated"]'));
  });

  it('opens before any report is loaded', () => {
    expect($('#main h1').textContent).toBe('Prorated salary');
    expect($('#prresult').textContent).toMatch(/Not clean/);
  });

  it('a typed new hire: says what is missing, then calculates and gives AptaFund values', () => {
    expect($('#prresult').textContent).toMatch(/Type the employee name/);
    input($('input[data-k="name"]'), 'Doe, Jane');
    input($('select[data-k="contractTypeId"]'), 'teachers');
    input($('input[data-k="salary"]'), '40000');
    input($('input[data-k="start"]'), '2026-09-01');
    input($('input[data-k="end"]'), '2026-10-30');
    input($('input[data-in="prLine"][data-i="0"][data-k="code"]'), '11000-1000-51100-1010-000001-1411-00000');
    input($('input[data-in="prLine"][data-i="0"][data-k="percent"]'), '100');
    const t = $('#prresult').textContent;
    expect(t).not.toMatch(/Not clean/);
    const days = 44; // weekdays from Sep 1 to Oct 30, 2026 (22 + 22), none closed
    expect(t).toMatch(/Balance to be paid/);
    const expectedCents = Math.round((40000 / total) * days * 100);
    expect(t).toMatch(/Work days44/);
    expect($('#prresult').textContent.replace(/,/g, '')).toContain((expectedCents / 100).toFixed(2));
    expect(t).toMatch(/Enter in AptaFund: new hire/);
    expect(t).toMatch(/Evenly Over N Periods/);
    expect(t).toMatch(/Entered by hand: Employee name, Contract type, Full-year salary/);
  });

  it('a final payout stops without a last day, and Paid YTD over the pro-rated salary stops', () => {
    click($('input[data-in="prMode"][value="finalPayout"]'));
    expect($('#prresult').textContent).toMatch(/Type the last day worked/);
    input($('input[data-in="prLast"]'), '2026-09-30');
    input($('input[data-in="prPaid"]'), '999999');
    expect($('#prresult').textContent).toMatch(/Paid YTD \(999999.00\) is more than the pro-rated salary \(4093.02\)/);
    expect($('#prresult').textContent).not.toMatch(/Enter in AptaFund/);
    input($('input[data-in="prPaid"]'), '100');
    expect($('#prresult').textContent).toMatch(/Enter in AptaFund: final payout/);
    expect($('#prresult').textContent).toMatch(/Final Payout\./);
  });

  it('matches a Payment Distribution Summary job by first and last name', async () => {
    const rows = [['Made Up School'], ['Payment Distribution Summary Report'], ['Accounting Cycle: FY26-27; Payroll Cycle: FY 26-27; Employee: Jane Doe'], [''],
      ['Employee', 'Job/Addenda', 'Ordinal Job ID', 'Payment Plan', 'Department', 'Paycheck Site', 'Type', 'Job Category'], ['Doe, Jane', 'Teacher', 1, 'Evenly', null, 'X', 'Salary', 'Regular'], [''],
      ['Payroll Period', 'Pay Date', 'Payable Days', 'Contract Days', 'Pay Averaged Hours', 'Expenditure', 'Actuals', 'Remaining'],
      ['Period 01', new Date(Date.UTC(2026, 8, 10)), 10, 10, 0, 500, 500, 500], ['Period 02', new Date(Date.UTC(2026, 9, 10)), 10, 10, 0, 500, 0, 500],
      ['Sub Total', '', 20, 20, 0, 1000, 500, ''], ['Grand Total', '', 20, 20, 0, 1000, 500, '']];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), 'Report');
    pick($('input[data-in="prSumFile"]'), file(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })), 'sum.xlsx'));
    await flush();
    expect($('#main').textContent).toMatch(/paid YTD 500\.00/);
    expect($('#prresult').textContent).toMatch(/Payment Distribution Summary sum.xlsx.*Teacher 1/);
  });

  it('a stipend at a final payout takes its Paid YTD from the report job whose plan is its amount', async () => {
    const block = (job, ord, rows) => [['Employee', 'Job/Addenda', 'Ordinal Job ID', 'Payment Plan', 'Department', 'Paycheck Site', 'Type', 'Job Category'], ['Doe, Jane', job, ord, 'Evenly', null, 'X', 'Salary', 'Regular'], [''],
      ['Payroll Period', 'Pay Date', 'Payable Days', 'Contract Days', 'Pay Averaged Hours', 'Expenditure', 'Actuals', 'Remaining'], ...rows];
    const rows = [['Made Up School'], ['Payment Distribution Summary Report'], ['Accounting Cycle: FY26-27; Payroll Cycle: FY 26-27; Employee: Jane Doe'], [''],
      ...block('Teacher', 1, [['Period 01', new Date(Date.UTC(2026, 8, 10)), 10, 10, 0, 500, 500, 500], ['Period 02', new Date(Date.UTC(2026, 9, 10)), 10, 10, 0, 500, 0, 500], ['Sub Total', '', 20, 20, 0, 1000, 500, '']]),
      ...block('Stipend', 2, [['Period 01', new Date(Date.UTC(2026, 8, 10)), 10, 10, 0, 300, 30, 270], ['Period 02', new Date(Date.UTC(2026, 9, 10)), 10, 10, 0, 300, 0, 270], ['Sub Total', '', 20, 20, 0, 600, 30, '']]),
      ['Grand Total', '', 40, 40, 0, 1600, 530, '']];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), 'Report');
    pick($('input[data-in="prSumFile"]'), file(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })), 'sum2.xlsx'));
    await flush();
    const pickJob = $('select[data-in="prSumPick"]');
    if (pickJob) input(pickJob, '1');
    click($('[data-act="prStipAdd"]'));
    input($('select[data-in="prStip"][data-k="kind"]'), 'continuous');
    input($('input[data-in="prStip"][data-k="description"]'), 'Coach');
    input($('input[data-in="prStip"][data-k="amount"]'), '600');
    // typed without a redraw: the box keeps its place and its hint follows the amount
    expect($('#prStipPaid-0').placeholder).toBe('30.00');
    expect($('#prStipNote-0').textContent).toMatch(/Stipend job 2 \(plan 600\.00\), paid 30\.00/);
    expect($('#prresult').textContent).toMatch(/already paid 30\.00/);
    // one AptaFund job for the total final payout; every date on the screen reads M/D/YYYY
    expect($('#prresult').textContent).toMatch(/Stipends balance to be paid/);
    expect($('#prresult').textContent).toMatch(/Salary \(the total final payout\)/);
    expect($('#prresult').textContent).not.toMatch(/own AptaFund job|AptaFund job: FTE/);
    expect($('#main').textContent).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    expect($('#prStipNote-0').textContent).toMatch(/\d{1,2}\/\d{1,2}\/\d{4}|no pay yet/);
    input($('input[data-in="prStip"][data-k="amount"]'), '601');
    expect($('#prStipPaid-0').placeholder).toBe('0.00');
    expect($('#prStipNote-0').textContent).toMatch(/No stipend job .* has this amount as its plan/);
    click($('[data-act="prStipDel"]'));
  });

  it('adds all of the employee\'s stipends from the stipend filler at once, never twice', async () => {
    const { STANDARD_HEADERS } = await import('../src/lib/contractFiller.js');
    const h = STANDARD_HEADERS.stipend;
    const row = (o) => h.map((x) => ({ 'Employee Name': 'Doe, Jane', 'Payout Schedule': 'Continuous', 'Start Date': new Date(Date.UTC(2026, 7, 3)), 'End Date': new Date(Date.UTC(2027, 4, 28)), ...o }[x] ?? null));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([h, row({ Description: 'Coach', 'CY Salary': 600 }), row({ Description: 'Club', 'CY Salary': 400 }), row({ 'Employee Name': 'Someone Else', Description: 'Other', 'CY Salary': 100 })], { cellDates: true }), 'Stipends');
    pick($('input[data-in="prStipFile"]'), file(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })), 'stip.xlsx'));
    await flush();
    const before = document.querySelectorAll('.stipend-card').length;
    click($('[data-act="prStipFrom"]'));
    expect(document.querySelectorAll('.stipend-card').length).toBe(before + 1);
    expect($('[data-act="prStipFromAll"]').textContent).toBe('Add the remaining stipend from the filler');
    click($('[data-act="prStipFromAll"]'));
    expect(document.querySelectorAll('.stipend-card').length).toBe(before + 2);
    expect($('[data-act="prStipFromAll"]')).toBeNull();
    expect($('#main').textContent).not.toMatch(/Other \(/);
    while ($('[data-act="prStipDel"]')) click($('[data-act="prStipDel"]'));
  });
});

describe('prorated salary without a setup', () => {
  it('points to the Payroll setup screen instead of calculating', async () => {
    const st = await import('../src/state.js');
    st.setFiscalYear(2031);
    click($('.nav button[data-v="payroll"]'));
    click($('.nav button[data-v="prorated"]'));
    expect($('#main').textContent).toMatch(/no payroll setup for FY2031/);
    expect($('#main button[data-v="payroll"]')).not.toBeNull();
    expect($('#prresult')).toBeNull();
    st.setFiscalYear(2027);
  });
});

describe('printing the result', () => {
  it('the print button is off while there is a stop, on when clean, and prints only the page', () => {
    click($('.nav button[data-v="payroll"]'));
    click($('.nav button[data-v="prorated"]'));
    // a fresh screen state has no name: not clean
    expect($('button[data-act="prPrint"]')?.disabled ?? true).toBe(true);
    expect($('#prprint').textContent).toBe('');
    input($('input[data-k="name"]'), 'Doe, Jane');
    input($('select[data-k="contractTypeId"]'), 'teachers');
    input($('input[data-k="salary"]'), '40000');
    input($('input[data-k="start"]'), '2026-09-01');
    input($('input[data-k="end"]'), '2026-10-30');
    input($('input[data-in="prLine"][data-i="0"][data-k="code"]'), '11000-1000-51100-1010-000001-1411-00000');
    input($('input[data-in="prLine"][data-i="0"][data-k="percent"]'), '100');
    expect($('button[data-act="prPrint"]').disabled).toBe(false);
    expect($('#prprint .pp h2').textContent).toBe('Prorated Salary Calculation');
    expect($('#prprint').textContent).toMatch(/Doe, Jane/);
    let during = null;
    window.print = () => { during = { cls: document.body.classList.contains('printing-pr'), title: document.title }; };
    click($('button[data-act="prPrint"]'));
    expect(during.cls).toBe(true);
    expect(during.title).toMatch(/- Doe, Jane - Prorated Salary - FY27$/);
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body.classList.contains('printing-pr')).toBe(false);
  });
});
