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
    expect(t).toMatch(/Enter in AptaFund: mid-year start/);
    expect($('fieldset.mode-pick legend').textContent).toBe('What are you calculating?');
    expect([...document.querySelectorAll('fieldset.mode-pick b')].map((b) => b.textContent)).toEqual(['Mid-year start', 'Final payout']);
    expect(t).toMatch(/Evenly Over N Periods/);
    expect(t).toMatch(/Entered by hand: Employee name, Contract type, Full-year salary/);
  });

  it('puts the "salary above" checkbox right under the salary (FTE comes before it in the grid)', () => {
    const grid = $('input[data-k="salaryProrated"]').closest('.grid2');
    const items = [...grid.children];
    const at = (sel) => items.findIndex((el) => el.querySelector(sel));
    expect(at('input[data-k="salary"]')).toBe(3); // right column, second row
    expect(at('input[data-k="fte"]')).toBe(4); // left column, third row
    expect(at('input[data-k="salaryProrated"]')).toBe(5); // right column, under the salary
    expect(at('input[data-in="prHours"]')).toBe(4); // same left cell as the FTE, under it
    expect(at('input[data-k="start"]')).toBe(6); // start and end share the next row
    expect(at('input[data-k="end"]')).toBe(7);
  });

  it('puts the full-year salary box in the same cell as the "salary above" checkbox, under the salary', () => {
    const chk = () => $('input[data-k="salaryProrated"]');
    chk().checked = true; input(chk());
    const items = [...$('input[data-k="salaryProrated"]').closest('.grid2').children];
    const at = (sel) => items.findIndex((el) => el.querySelector(sel));
    expect(at('#prFyIn')).toBe(5);
    expect(at('input[data-k="salaryProrated"]')).toBe(5);
    expect(at('input[data-in="prHours"]')).toBe(4);
    expect(at('input[data-k="start"]')).toBe(6);
    chk().checked = false; input(chk());
    expect($('#prFyIn')).toBeNull();
  });

  it('a mid-year start keeps Paid YTD and dock closed, and opens them when one is filled', () => {
    const box = () => $('details.paid-dock');
    expect(box().open).toBe(false);
    expect(box().querySelector('summary').textContent).toMatch(/Already paid on this contract, or dock pay\?/);
    expect($('#main').textContent).not.toMatch(/Paid and dock/);
    input($('input[data-in="prDock"]'), '2');
    click($('input[data-in="prMode"][value="finalPayout"]'));
    click($('input[data-in="prMode"][value="newHire"]'));
    expect(box().open).toBe(true);
    input($('input[data-in="prDock"]'), '');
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

describe('marking a warning as good', () => {
  it('clears it from the checks, lists it as marked good with Undo, never prints it, and never offers it for a stop', () => {
    click($('.nav button[data-v="payroll"]'));
    click($('.nav button[data-v="prorated"]'));
    input($('input[data-k="name"]'), 'Doe, Jane');
    input($('select[data-k="contractTypeId"]'), 'teachers');
    input($('input[data-k="salary"]'), '40000');
    input($('input[data-k="start"]'), '2026-09-05'); // a Saturday: a warning
    input($('input[data-k="end"]'), '2026-10-30');
    input($('input[data-in="prLine"][data-i="0"][data-k="code"]'), '11000-1000-51100-1010-000001-1411-00000');
    input($('input[data-in="prLine"][data-i="0"][data-k="percent"]'), '100');
    const btns = [...document.querySelectorAll('button[data-act="prCheckOk"]')];
    expect(btns.length).toBeGreaterThan(0);
    const text = btns[0].closest('li').textContent.replace('Mark as good', '').replace(/^\S+\s/, '').trim();
    expect($('#prprint').textContent).not.toMatch(/Warnings/); // the printout has no warnings section
    click(btns[0]);
    expect(document.querySelectorAll('button[data-act="prCheckOk"]').length).toBe(btns.length - 1);
    expect($('.good-checks summary').textContent).toMatch(/1 warning marked good/);
    expect($('.good-checks').textContent).toContain(text.slice(0, 30));
    expect($('#prprint').textContent).not.toMatch(/Warnings/);
    // a stop has no button
    input($('input[data-in="prLine"][data-i="0"][data-k="percent"]'), '90');
    expect([...document.querySelectorAll('#prresult li')].filter((li) => /⛔/.test(li.textContent)).every((li) => !li.querySelector('button'))).toBe(true);
    input($('input[data-in="prLine"][data-i="0"][data-k="percent"]'), '100');
    click($('button[data-act="prCheckUndo"]'));
    expect($('.good-checks')).toBeNull();
    expect(document.querySelectorAll('button[data-act="prCheckOk"]').length).toBe(btns.length);
  });
});

describe('final payout from the jobs report (Employee Job With Allocation Details)', () => {
  it('picks the employee, fills the job, confirms the contract type once, adds the stipends', async () => {
    const st = await import('../src/state.js');
    const { pr } = await import('../src/views/prorated.js');
    const { loadSetup } = await import('../src/lib/payrollSetupStore.js');
    const { countWorkDays } = await import('../src/lib/prorate.js');
    st.UI.pr = null;
    click($('.nav button[data-v="payroll"]'));
    click($('.nav button[data-v="prorated"]'));
    click($('input[data-in="prMode"][value="finalPayout"]'));
    // the two contract sources: the jobs report (recommended at a final payout) or the filler / PDF, one at a time
    expect($('#main').textContent).toMatch(/Fill in the contract from one source/);
    expect($('.src-card .src-tag.rec').textContent).toBe('Recommended for a final payout');
    expect($('#main').textContent).toMatch(/Nothing filled in yet/);
    expect(document.querySelectorAll('.src-card.on').length).toBe(0);
    const cal = pr().setup.calendars.teachers;
    const days = countWorkDays(cal, '2026-08-03', '2027-05-28');
    const A = '11000-1000-51100-1010-001707-1411', B = '24101-1000-51100-2000-001707-1411', S = '11000-1000-51300-1010-001707-1411';
    const d = (y, m, day) => new Date(Date.UTC(y, m - 1, day));
    const head = ['Job Status', 'Display Name', 'Job Name', 'Designation', 'FTE', 'Hours Per Day', 'Allocated Amount', 'Percentage (%)', 'Account Code', 'Rate', 'Salary', 'Start Date', 'End Date', 'Job Type', 'Work Days', 'Primary'];
    const job = (o) => ['Approved', 'Doe, Jane', 'Teachers', null, 0.5, 3.75, 1, 60, A, 20000 / days, 20000, d(2026, 8, 3), d(2027, 5, 28), 'Salary', days, 'Yes'].map((v, i) => (o[i] !== undefined ? o[i] : v));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Gilbert L. Sena High School'], ['Employee Job With Allocation Details Report'], ['[Cycle Name]: "FY2027", [Job Status]: Starts With Approved'], [], head,
      job({}), job({ 7: 40, 8: B }), job({ 2: 'Stipend', 3: 'Club Sponsor', 4: 0, 5: 0.1, 7: 100, 8: S, 9: 1000 / days, 10: 1000, 15: 'No' })], { cellDates: true }), 'Report');
    const jobsTag = () => $('input[data-in="prJobsFile"]').closest('.toolbar').querySelector('.file-state');
    expect(jobsTag().textContent).toBe('Not loaded');
    pick($('input[data-in="prJobsFile"]'), file(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })), 'jobs.xlsx'));
    await flush();
    expect(jobsTag().textContent).toBe('✓ Loaded: jobs.xlsx');
    expect(jobsTag().className).toBe('file-state ok');
    expect($('#main').textContent).toMatch(/2 Approved job\(s\) for 1 employee\(s\) read from jobs\.xlsx/);
    input($('select[data-in="prJobsPick"]'), 'Doe, Jane');
    expect($('#main').textContent).toMatch(new RegExp(`Teachers: 8/3/2026 to 5/28/2027, ${days} Work Days, salary 20,000\\.00, FTE 0\\.5`));
    click($('[data-act="prUseJob"]'));
    expect(pr().contract).toMatchObject({ fromJob: true, salary: 20000, workDays: days, fte: 0.5, contractTypeId: 'teachers' });
    expect(pr().contract.lines).toEqual([{ code: A, percent: 60 }, { code: B, percent: 40 }]);
    expect($('input[data-in="prC"][data-k="workDays"]').value).toBe(String(days));
    expect($('#main').textContent).toMatch(/Job salary from the jobs report/);
    expect($('#main').textContent).toMatch(/The contract below is filled from AptaFund's jobs report\./);
    expect([...document.querySelectorAll('.src-card.on')].map((x) => x.querySelector('.src-head b').textContent)).toEqual(["1. AptaFund's jobs report"]);
    expect($('.src-card.on .src-tag.use').textContent).toBe('In use');
    // the Job Name + Work Days match: suggested (a contract type of that name), confirmed once, saved in the school's setup
    expect($('#main').textContent).toMatch(/Suggested from a contract type of that name/);
    click($('[data-act="prJobTypeOk"]'));
    expect(loadSetup(st.storage, st.PF.active, 'FY2027').rules.jobTypes).toEqual({ [`Teachers|${days}`]: 'teachers' });
    expect($('#main').textContent).toMatch(/Contract type Teachers: the school's match for Teachers/);
    click($('[data-act="prJobStips"]'));
    expect(pr().stipends.map((s) => [s.description, s.amount, s.jobWorkDays, s.code])).toEqual([['Stipend - Club Sponsor', 1000, days, S]]);
    expect($('[data-act="prJobStips"]')).toBeNull(); // nothing left to add
    input($('input[data-in="prLast"]'), '2026-09-30');
    const worked = countWorkDays(cal, '2026-08-03', '2026-09-30');
    const r = $('#prresult').textContent;
    expect(r).toMatch(new RegExp(`daily amount = job salary / the job's ${days} Work Days`));
    const earned = Math.round((20000 / days) * worked * 100);
    expect(r).toContain((earned / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }));
    expect(r).toMatch(/Enter in AptaFund: final payout/);
    expect(r).toContain(A);
    expect(r).toContain(B);
    expect(r).toContain(S);
    expect($('#prprint').textContent).toMatch(/Daily rate \(Salary \/ Work Days\)/);
    expect($('#prprint').textContent).toMatch(/Employee Job With Allocation Details report \(jobs\.xlsx\)/);

    // the filler replaces the job's values (never a mix), and the jobs report is suggested as the better source
    const { STANDARD_HEADERS } = await import('../src/lib/contractFiller.js');
    const h = STANDARD_HEADERS.contract;
    const fw = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(fw, XLSX.utils.aoa_to_sheet([h, h.map((x) => ({ 'EE Name': 'Doe, Jane', Position: 'Teacher', Salary: 50000, 'Account Code': A, 'Start Date': d(2026, 8, 3), 'End Date': d(2027, 5, 28), 'Total FTE': 0.5 }[x] ?? null))], { cellDates: true }), 'Contracts');
    pick($('input[data-in="prFillerFile"]'), file(new Uint8Array(XLSX.write(fw, { type: 'array', bookType: 'xlsx', cellDates: true })), 'filler.xlsx'));
    await flush();
    input($('select[data-in="prFillerPick"]'), '0');
    click($('[data-act="prUseFiller"]'));
    expect(pr().contract.fromJob).toBeFalsy();
    expect(pr().contract.salary).toBe(50000);
    expect($('input[data-in="prC"][data-k="workDays"]')).toBeNull(); // the job-only boxes are gone
    expect($('#main').textContent).toMatch(/The contract below is filled from the contract filler\./);
    expect($('.warn.caution').textContent).toMatch(/For a final payout it is the better source/);
    expect([...document.querySelectorAll('.src-card.on')].map((x) => x.querySelector('.src-head b').textContent)).toEqual(['2. Contract filler or signed contract PDF']);
    // and back: the job replaces the filler's values
    click($('[data-act="prUseJob"]'));
    expect(pr().contract).toMatchObject({ fromJob: true, salary: 20000 });
    expect($('.warn.caution')).toBeNull();
  });
});

describe('a contract PDF that states the salary (Cesar Chavez and Gordon Bernell layouts, made-up text)', () => {
  it('"Use these values" fills the salary, the FTE and the hours; the stipend form is added as its checked type', async () => {
    const { pr, PR_ACT } = await import('../src/views/prorated.js');
    const { readContractLines } = await import('../src/lib/contractPdf.js');
    const lines = [
      'MADE UP COMMUNITY SCHOOL', 'Licensed School Instructor Contract',
      'Mexico, herein called Council, and Pat Example, herein called Instructor, agree:',
      'A. The Council employs the Instructor at a 0.50 FTE for the school years(s) 2026-2027 beginning 8/3/2026 and ending on 5/28/2027',
      "the Instructor's salary shall be $50,000.00 based on the following factors, plus special increment(s) of: Mentoring Stipend of $1,500.00, less required",
      'shall be paid the Instructor in 24 installments. The first installment shall be due and payable on 8/14/2026.',
      'is based on 186.50 workdays, 8.00 hours per day; a daily average of 7.60 hours',
      'D. Salary to be paid from account: 11000-1000-51100-1010-000001-1411-00000 (100.0%)',
      'MADE UP COMMUNITY SCHOOL', 'Additional Services Authorization Form', 'Employee Name: Pat Example',
      '\uF0FC One-Time Payment \uF072 Continuous Payment', 'Start Date End Date Hourly Pay Rate # Hours/Day Total Contract Amount*',
      '8/3/2026 5/28/2027 N/A N/A $1,500', 'Description', 'Mentoring Stipend', 'Account Code', '11000-1000-51300-1010-000001-1411-00000',
      'Document e-signed by Pat Example (pat@example.org)', 'Signature Date: 2026-07-20', 'Document e-signed by Dee Director (dee@example.org)', 'Signature Date: 2026-07-21',
    ];
    const p = pr();
    p.mode = 'newHire';
    p.stipends = [];
    p.pdf = readContractLines(lines);
    PR_ACT.prUsePdf();
    expect(pr().contract).toMatchObject({ name: 'Pat Example', salary: 50000, salaryProrated: false, fte: 0.5, hoursPerDay: 7.6, workDays: 186.5 });
    expect(pr().contract.source.salary).toBe('pdf');
    expect(pr().pdfMsg).toMatch(/Now choose the contract type\.$/);
    expect(document.body.textContent).toMatch(/the base salary, without the stipends/);
    PR_ACT.prPdfStips();
    expect(pr().stipends.map((s) => [s.description, s.kind, s.amount])).toEqual([['Mentoring Stipend', 'one-time', 1500]]);
  });
});

describe('the full-year salary of a prorated total can be typed over (manual override)', () => {
  it('shows the calculated amount, offers "Use this full-year salary" only when another amount is typed, and drops it when the total changes', async () => {
    const { pr, PR_ACT } = await import('../src/views/prorated.js');
    const { newContract } = await import('../src/lib/contractRecord.js');
    const p = pr();
    p.mode = 'newHire';
    p.stipends = [];
    p.contract = { ...newContract(), name: 'Example, Pat', contractTypeId: 'teachers', salary: 10000, fte: 1, start: '2026-10-01', end: '2027-05-28', salaryProrated: true, lines: [{ code: '', percent: 100 }] };
    PR_ACT.prFyClear();
    const box = $('#prFyIn');
    expect(box).not.toBeNull();
    const calc = box.value;
    expect(calc).toMatch(/^\d+\.\d\d$/);
    expect($('#prFyUse').hidden).toBe(true);
    expect($('#prFyNote').textContent).toMatch(/Calculated from the prorated total/);
    input(box, '15000');
    expect($('#prFyUse').hidden).toBe(false);
    click($('#prFyUse'));
    expect(pr().contract.fullYearOverride).toBe(15000);
    expect($('#prFyIn').value).toBe('15000.00');
    expect(document.body.textContent).toMatch(/Manual override in use/);
    expect(document.body.textContent).toMatch(/typed by hand \(manual override\)/);
    // typing the calculated amount back is no override
    input($('#prFyIn'), calc);
    click($('#prFyUse'));
    expect(pr().contract.fullYearOverride).toBeNull();
    // a new prorated total drops a typed override
    input($('#prFyIn'), '15000'); click($('#prFyUse'));
    const sal = document.querySelector('[data-in="prC"][data-k="salary"]');
    input(sal, '12000');
    expect(pr().contract.fullYearOverride).toBeNull();
  });
});
