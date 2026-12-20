// @vitest-environment jsdom
// Payroll setup screen, using a tiny made-up calendar and pay schedule (no real data).
import { describe, it, expect, beforeAll } from 'vitest';
import * as XLSX from 'xlsx';

const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const input = (el, v) => {
  if (v !== undefined) el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const $ = (s) => document.querySelector(s);
const flush = () => new Promise((r) => setTimeout(r, 60));
const pick = (el, file) => { Object.defineProperty(el, 'files', { value: [file], configurable: true }); input(el); };

// A one-month made-up pay schedule workbook
const payWb = () => {
  const rows = [['Made Up School'], ['Pay Schedule'], ['School Year: 2026-2027'], [], [null, 'Mon-Sun'],
    ['#', 'From', 'Thru', 'Benefit Month', 'Pay Date', null, 'Thru Date vs. Pay Date', 'Teacher'],
    [1, new Date(Date.UTC(2026, 7, 1)), new Date(Date.UTC(2026, 7, 15)), 'August', new Date(Date.UTC(2026, 7, 25)), null, 10, 1],
    [2, new Date(Date.UTC(2026, 7, 16)), new Date(Date.UTC(2026, 7, 31)), 'September', new Date(Date.UTC(2026, 8, 10)), null, 10, 1],
    ['Total']];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), 'FY27 Pay Schedule');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true }));
};
// jsdom's File has no arrayBuffer(), so hand the screen a small stand-in
const file = (bytes, name) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), text: async () => new TextDecoder().decode(bytes) });

describe('payroll setup screen', () => {
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    window.scrollTo = () => {};
    await import('../src/state.js');
    await import('../src/main.js');
    await flush();
    click($('.nav button[data-v="payroll"]'));
  });

  it('opens before any report is loaded and says what is missing', () => {
    expect($('#main h1').textContent).toBe('Payroll setup');
    expect($('#paychecks').textContent).toMatch(/cannot be used yet/);
    expect($('#paychecks').textContent).toMatch(/No contract types/);
  });

  it('reads a pay schedule tab and uses it', async () => {
    const tagBy = (inp) => $(`input[data-in="${inp}"]`).closest('.toolbar').querySelector('.file-state');
    expect(tagBy('payRepFile').textContent).toBe('Not loaded');
    expect(tagBy('payRepFile').className).toBe('file-state none');
    pick($('input[data-in="payRepFile"]'), file(payWb(), 'pay.xlsx'));
    await flush();
    expect(tagBy('payRepFile').textContent).toBe('✓ Loaded: pay.xlsx');
    expect($('#main').textContent).toMatch(/Found FY2027/);
    click($('button[data-act="payUseSched"]'));
    expect($('#main').textContent).toMatch(/In use: 2 rows/);
    expect($('#main').textContent).toMatch(/pay calendars: Teacher/);
  });

  it('refuses a file that is not a calendar workbook, and a setup file for another school', async () => {
    pick($('input[data-in="payCalFile"]'), file(payWb(), 'notacalendar.xlsx'));
    await flush();
    expect($('#main').textContent).toMatch(/No calendar tabs were found/);
    expect($('input[data-in="payCalFile"]').closest('.toolbar').querySelector('.file-state').textContent).toBe('Not loaded'); // a file that did not read is not "loaded"
    pick($('input[data-in="payImportFile"]'), file(new TextEncoder().encode(JSON.stringify({ format: 'facts-payroll-setup', version: 1, schoolId: 'someone-else', fiscalYear: 'FY2027' })), 's.json'));
    await flush();
    expect($('#main').textContent).toMatch(/for school "someone-else"/);
  });

  it('saves in this browser and keeps the pay schedule after a redraw', async () => {
    click($('.nav button[data-v="schools"]'));
    click($('.nav button[data-v="payroll"]'));
    expect($('#main').textContent).toMatch(/In use: 2 rows/);
    expect(localStorage.getItem('barbuilder.payroll.v1')).toMatch(/Teacher/);
  });

  it('maps a school\'s own filler headers', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Staff', 'Annual Pay', 'Account Code', 'Start Date', 'End Date', 'Contract Days'], ['Roe, Rick', 1, 'x', '08/03/2026', '05/28/2027', 185]]), 'Fill');
    pick($('input[data-in="payFillFile"]'), file(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), 'filler.xlsx'));
    await flush();
    expect($('#main').textContent).toMatch(/Still missing: Employee name, Full-year salary/);
    input($('select[data-in="payFillCol"][data-k="name"]'), 'Staff');
    input($('select[data-in="payFillCol"][data-k="salary"]'), 'Annual Pay');
    expect($('#main').textContent).toMatch(/Every required field is matched/);
    expect(JSON.parse(localStorage.getItem('barbuilder.payroll.v1')).setups['gilbert-l-sena/FY' + new Date().getFullYear()] ?? JSON.parse(localStorage.getItem('barbuilder.payroll.v1')).setups[Object.keys(JSON.parse(localStorage.getItem('barbuilder.payroll.v1')).setups)[0]]).toBeTruthy();
  });
});

describe('payroll setup by hand (no calendar file)', () => {
  it('adds a contract type, marks a range closed, and the work-day count follows', () => {
    input($('input[data-in="payNewType"]'), 'Teachers');
    click($('button[data-act="payNewType"]'));
    expect($('#main').textContent).toMatch(/Added "Teachers"/);
    expect($('#main').textContent).toMatch(/Work days in calendar/);
    expect($('tr td input[data-k="name"][value="Teachers"]')).not.toBeNull();
    expect($('tr td.num').textContent).toMatch(/261/);
    input($('select[data-in="payMark"][data-k="type"]'), 'teachers');
    input($('input[data-in="payMark"][data-k="date"]'), '2026-12-21');
    input($('input[data-in="payMark"][data-k="to"]'), '2027-01-01');
    input($('input[data-in="payMark"][data-k="note"]'), 'Winter Break');
    click($('button[data-act="payMarkGo"]'));
    expect($('#main').textContent).toMatch(/10 day\(s\) in Teachers are now "closed" \(Winter Break\)/);
    expect($('tr td.num').textContent).toMatch(/251/);
    // typed one digit at a time, as a person types: the same box stays on the page (no redraw), so it keeps its focus
    const box = $('input[data-in="payCt"][data-k="declaredDays"]');
    box.focus();
    for (const v of ['2', '25', '251']) {
      input(box, v);
      expect($('input[data-in="payCt"][data-k="declaredDays"]')).toBe(box);
      expect(document.activeElement).toBe(box);
    }
    expect($('tr td.num').textContent).toBe('251');
    input(box, '260');
    expect($('tr td.num').textContent).toBe('251 ≠');
    expect($('tr td.num').classList.contains('bad')).toBe(true);
    expect($('#paychecks').textContent).toMatch(/calendar has 251 work days but the type says 260/);
    // the date boxes of "mark days" and "add a holiday" do not redraw either; their buttons follow
    const from = $('input[data-in="payMark"][data-k="date"]');
    input(from, '2027-03-15');
    expect($('input[data-in="payMark"][data-k="date"]')).toBe(from);
    expect($('button[data-act="payMarkGo"]').disabled).toBe(false);
  });
  it('refuses a repeated name and a non-calendar template file', async () => {
    input($('input[data-in="payNewType"]'), 'teachers');
    click($('button[data-act="payNewType"]'));
    expect($('#main').textContent).toMatch(/already a contract type/);
    pick($('input[data-in="payTplFile"]'), file(payWb(), 'notatemplate.xlsx'));
    await flush();
    expect($('#main').textContent).toMatch(/No calendar tabs were found in that file \(each contract type/);
  });
});

describe('blank fillers', () => {
  it('offers a blank contract filler and a blank stipend filler to download', () => {
    expect($('button[data-act="payFillBlank"][data-kind="contract"]')).not.toBeNull();
    expect($('button[data-act="payFillBlank"][data-kind="stipend"]')).not.toBeNull();
  });
});

describe('pay schedule by hand (no pay schedule file)', () => {
  it('takes pasted periods for named pay calendars, then a holiday', () => {
    input($('input[data-in="payMan"][data-k="cals"]'), 'Staff');
    input($('textarea[data-in="payMan"][data-k="paste"]'), '2026-07-01, 2026-07-15, 2026-07-24\n2026-07-16, 2026-07-31, 2026-08-07');
    click($('button[data-act="payManPaste"]'));
    expect($('#main').textContent).toMatch(/Using 2 period\(s\) for Staff/);
    expect($('#main').textContent).toMatch(/pay calendars: Staff/);
    input($('input[data-in="payMan"][data-k="holDate"]'), '2026-12-21');
    click($('button[data-act="payHolAdd"]'));
    expect($('#main').textContent).toMatch(/12\/21\/2026/);
    click($('button[data-act="payManEvery"]'));
    expect($('#main').textContent).toMatch(/Give the length in days/);
  });
});

describe('Job Name and Work Days matches (Employee Job With Allocation Details report)', () => {
  it('lists the saved matches; one can be changed or forgotten', async () => {
    const { pay } = await import('../src/views/payroll.js');
    const { setJobType } = await import('../src/lib/jobTypes.js');
    const id = pay().setup.contractTypes[0].id;
    pay().setup = setJobType(setJobType(pay().setup, 'Teachers|203', id), 'Guidance Counselor|208', 'gone');
    click($('.nav button[data-v="prorated"]'));
    click($('.nav button[data-v="payroll"]'));
    expect($('#main').textContent).toMatch(/Jobs in the Employee Job With Allocation Details report/);
    const sel = $('select[data-in="payJobType"][data-key="Teachers|203"]');
    expect(sel.value).toBe(id);
    expect($('select[data-in="payJobType"][data-key="Guidance Counselor|208"]').className).toBe('bad');
    expect($('#main').textContent).toMatch(/its contract type is gone: choose again/);
    input($('select[data-in="payJobType"][data-key="Guidance Counselor|208"]'), id);
    expect(pay().setup.rules.jobTypes['Guidance Counselor|208']).toBe(id);
    click($('button[data-act="payJobTypeDel"][data-key="Teachers|203"]'));
    expect(pay().setup.rules.jobTypes).toEqual({ 'Guidance Counselor|208': id });
    expect($('select[data-in="payJobType"][data-key="Teachers|203"]')).toBeNull();
  });
});

describe('marking a setup warning as good', () => {
  it('saves the mark with the setup, keeps a stop unmarkable, and Undo brings the warning back', async () => {
    const { pay } = await import('../src/views/payroll.js');
    const { loadSetup } = await import('../src/lib/payrollSetupStore.js');
    const st = await import('../src/state.js');
    const p = pay();
    p.setup = { ...p.setup, positions: [...(p.setup.positions || []), { title: 'Made Up Coach', contractTypeId: 'gone', hoursPerDay: 1 }] };
    click($('.nav button[data-v="prorated"]'));
    click($('.nav button[data-v="payroll"]'));
    const btn = [...document.querySelectorAll('#paychecks button[data-act="payCheckOk"]')].find((b) => /Made Up Coach/.test(b.closest('li').textContent));
    expect(btn).toBeTruthy();
    expect([...document.querySelectorAll('#paychecks .warn li')].every((li) => !li.querySelector('button'))).toBe(true); // stops have no button
    click(btn);
    expect($('#paychecks').textContent).toMatch(/1 warning marked good/);
    expect([...document.querySelectorAll('#paychecks button[data-act="payCheckOk"]')].some((b) => /Made Up Coach/.test(b.closest('li').textContent))).toBe(false);
    const saved = loadSetup(st.storage, p.setup.schoolId, p.setup.fiscalYear);
    expect(saved.rules.goodChecks.some((k) => /Made Up Coach/.test(k))).toBe(true);
    click($('#paychecks button[data-act="payCheckUndo"]'));
    expect(pay().setup.rules.goodChecks).toBeUndefined();
    expect($('#paychecks .good-checks')).toBeNull();
  });
});
