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
    pick($('input[data-in="payPayFile"]'), file(payWb(), 'pay.xlsx'));
    await flush();
    expect($('#main').textContent).toMatch(/Found FY2027/);
    click($('button[data-act="payUseSched"]'));
    expect($('#main').textContent).toMatch(/In use: 2 rows/);
    expect($('#main').textContent).toMatch(/pay calendars: Teacher/);
  });

  it('refuses a file that is not a calendar workbook, and a setup file for another school', async () => {
    pick($('input[data-in="payCalFile"]'), file(payWb(), 'notacalendar.xlsx'));
    await flush();
    expect($('#main').textContent).toMatch(/No calendar tabs were found/);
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
