// @vitest-environment jsdom
// The calculator's Load reports step: each card takes its own report and names a file meant for another card; employee
// reports are kept only in the page unless "Save this report in this browser" is ticked. Made-up files only.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { STANDARD_HEADERS } from '../src/lib/contractFiller.js';

// IndexedDB stand-in (jsdom has none): a Map behind the same IDB object the app uses
const store = new Map();
vi.mock('../src/lib/idb.js', () => ({
  IDB: {
    put: async (k, v) => store.set(k, structuredClone(v)),
    get: async (k) => store.get(k),
    keys: async () => [...store.keys()],
    del: async (k) => store.delete(k),
    moveLegacy: async () => {},
  },
}));

const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const input = (el) => el.dispatchEvent(new Event('input', { bubbles: true }));
const $ = (s) => document.querySelector(s);
const flush = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const file = (bytes, name) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), text: async () => new TextDecoder().decode(bytes) });
const pick = async (card, f) => {
  const el = $(`input[data-in="prlFile"][data-card="${card}"]`);
  Object.defineProperty(el, 'files', { value: [f], configurable: true });
  input(el);
  await flush(150);
};
const body = (card) => $(`#prl-${card} .slotbody`).textContent;
const xlsx = (sheets) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), name);
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true }));
};
const d = (y, m, day) => new Date(Date.UTC(y, m - 1, day));
const payWb = () => xlsx({ 'FY27 Pay Schedule': [['Made Up School'], ['Pay Schedule'], ['School Year: 2026-2027'], [], [null, 'Mon-Sun'],
  ['#', 'From', 'Thru', 'Benefit Month', 'Pay Date', null, 'Thru Date vs. Pay Date', 'Teacher'],
  [1, d(2026, 8, 1), d(2026, 8, 15), 'August', d(2026, 8, 25), null, 10, 1],
  [2, d(2026, 8, 16), d(2026, 8, 31), 'September', d(2026, 9, 10), null, 10, 1], ['Total']] });
const fillerWb = () => {
  const h = STANDARD_HEADERS.contract;
  const row = h.map((x) => ({ 'EE Name': 'Doe, Jane', Position: 'Teacher', Salary: 40000, 'Start Date': d(2026, 9, 1), 'End Date': d(2027, 5, 28) }[x] ?? null));
  return xlsx({ Contracts: [h, row] });
};

describe('Load reports (Prorated Salary Calculator)', () => {
  beforeAll(async () => {
    vi.stubEnv('MODE', 'prorate');
    localStorage.clear();
    globalThis.indexedDB = {}; // the screen only checks that the browser has IndexedDB; the calls go to the stand-in above
    document.body.innerHTML = '<div id="app"></div>';
    window.scrollTo = () => {};
    await import('../src/main.js');
    await flush();
  });

  it('opens with one card per report, setup reports first', () => {
    expect($('#main h1').textContent).toBe('Load reports');
    expect([...document.querySelectorAll('.drop[data-card]')].map((x) => x.dataset.card)).toEqual(['calendars', 'schedule', 'positions', 'codes', 'setupFile', 'filler', 'stipend', 'contracts', 'summary']);
    expect($('input[data-card="contracts"]').multiple).toBe(true);
    expect($('#main').textContent).toMatch(/Pay schedule: not loaded, set it up by hand on Payroll setup/);
  });

  it('a file on the wrong card is named and nothing loads', async () => {
    await pick('calendars', file(payWb(), 'schedule.xlsx'));
    expect(body('calendars')).toMatch(/This looks like a pay schedule workbook: drop it on Pay schedule\. Nothing was loaded on Work calendars\./);
    await pick('positions', file(fillerWb(), 'filler.xlsx'));
    expect(body('positions')).toMatch(/contract filler: drop it on Contract filler/);
  });

  it('the pay schedule card reads the workbook into Payroll setup, where it is still confirmed', async () => {
    await pick('schedule', file(payWb(), 'schedule.xlsx'));
    expect(body('schedule')).toMatch(/Found FY2027/);
    expect($('#main').textContent).toMatch(/Use this pay schedule/);
    click($('.nav button[data-v="payroll"]'));
    expect($('#main').textContent).toMatch(/Read the pay schedule workbook schedule\.xlsx/);
    click($('.nav button[data-v="prload"]'));
  });

  it('an employee report is kept in the page only, until "Save this report in this browser" is ticked', async () => {
    await pick('filler', file(fillerWb(), 'filler.xlsx'));
    expect(body('filler')).toMatch(/1 employee row/);
    expect([...store.keys()].filter((k) => k.startsWith('prr:'))).toEqual([]);
    expect(JSON.stringify(localStorage)).not.toMatch(/Doe/);
    const box = $('input[data-in="prlSave"][data-card="filler"]');
    box.checked = true;
    input(box);
    await flush();
    const keys = [...store.keys()].filter((k) => k.startsWith('prr:'));
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^prr:.+:FY2027:filler:\d+$/);
    expect(store.get(keys[0]).data.employees[0].fields?.name || store.get(keys[0]).data.employees[0]).toBeTruthy();
    expect($('#main').textContent).toMatch(/Contract filler: 1 employee row from filler\.xlsx, saved in this browser/);
  });

  it('the filler loaded here is the Prorated salary screen\'s filler', async () => {
    const { pr } = await import('../src/views/prorated.js');
    expect(pr().filler.employees).toHaveLength(1);
    expect(pr().fillerMsg).toMatch(/1 employee row\(s\) read/);
  });

  it('a saved report comes back when the page opens again, and Remove takes it off', async () => {
    const { UI } = await import('../src/state.js');
    UI.pr = null; // as after a reload
    UI.prl = null;
    const { viewProLoad } = await import('../src/views/prorateLoad.js');
    viewProLoad();
    await flush();
    expect($('#main').textContent).toMatch(/Contract filler: 1 employee row from filler\.xlsx, saved in this browser/);
    click($('[data-act="prlRemove"][data-card="filler"]'));
    await flush();
    expect([...store.keys()].filter((k) => k.startsWith('prr:'))).toEqual([]);
    expect($('#main').textContent).toMatch(/Contract filler: 1 employee row from filler\.xlsx, not saved/);
  });

  it('saved reports older than 30 days are pruned', async () => {
    const { UI, PF } = await import('../src/state.js');
    store.set(`prr:${PF.active}:FY2027:summary:${Date.now() - 31 * 86400000}`, { name: 'old.xlsx', data: { jobs: [] } });
    UI.prl = null;
    const { viewProLoad } = await import('../src/views/prorateLoad.js');
    viewProLoad();
    await flush();
    expect([...store.keys()].filter((k) => k.startsWith('prr:'))).toEqual([]);
  });
});
