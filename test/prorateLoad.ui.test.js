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
    expect([...document.querySelectorAll('.drop[data-card]')].map((x) => x.dataset.card)).toEqual(['calendars', 'schedule', 'positions', 'setupFile', 'filler', 'stipend', 'contracts', 'jobs', 'summary']);
    expect($('input[data-card="contracts"]').multiple).toBe(true);
    expect($('#main').textContent).toMatch(/Pay schedule: not loaded, set it up by hand on Payroll setup/);
    expect($('.manual-setup b').textContent).toBe('Manual setup: no reports to provide');
    expect($('.manual-setup button[data-act="nav"][data-v="payroll"]').textContent).toBe('Set up by hand');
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

  it('the employee jobs report: codes on the profile, jobs kept in the page for a final payout unless saved', async () => {
    const { UI, PF } = await import('../src/state.js');
    const { pr } = await import('../src/views/prorated.js');
    const A = '11000-1000-51100-1010-001707-1411', S = '11000-1000-51300-1010-001707-1411';
    const head = ['Job Status', 'Display Name', 'Job Name', 'Designation', 'FTE', 'Hours Per Day', 'Allocated Amount', 'Percentage (%)', 'Account Code', 'Rate', 'Salary', 'Start Date', 'End Date', 'Job Type', 'Work Days', 'Primary'];
    const jobsWb = () => xlsx({ Report: [['Gilbert L. Sena High School'], ['Employee Job With Allocation Details Report'], ['[Cycle Name]: "FY2027", [Job Status]: Starts With Approved; Created On: 12/19/2026'], [], head,
      ['Approved', 'Doe, Jane', 'Teachers', null, 1, 7.5, 1, 100, A, 200, 40600, d(2026, 7, 24), d(2027, 6, 11), 'Salary', 203, 'Yes'],
      ['Approved', 'Doe, Jane', 'Stipend', 'Club Sponsor', 0, 0.1, 1, 100, S, 4.926, 1000, d(2026, 7, 24), d(2027, 6, 11), 'Salary', 203, 'No']] });
    await pick('jobs', file(jobsWb(), 'jobs.xlsx'));
    expect(body('jobs')).toMatch(/jobs\.xlsx: Read 2 account codes; \d+ new, saved on the school profile\. 2 Approved jobs for 1 employee, for a final payout on Prorated salary\./);
    expect(PF.profiles[PF.active].accountCodes.map((c) => c.code)).toEqual(expect.arrayContaining([A, S]));
    expect(pr().jobs.jobs.map((j) => j.title)).toEqual(['Teachers', 'Stipend - Club Sponsor']);
    expect([...store.keys()].filter((k) => k.includes(':jobs:'))).toEqual([]); // kept only in the page
    const box = $('input[data-in="prlSave"][data-card="jobs"]');
    box.checked = true;
    input(box);
    await flush();
    const keys = [...store.keys()].filter((k) => k.includes(':jobs:'));
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(new RegExp(`^prr:${PF.active}:FY2027:jobs:\\d+$`));
    UI.pr = null; // as after a reload
    UI.prl = null;
    const { viewProLoad } = await import('../src/views/prorateLoad.js');
    viewProLoad();
    await flush();
    expect(pr().jobs.jobs).toHaveLength(2);
    expect($('#main').textContent).toMatch(/Employee jobs and payroll account codes: \d+ account codes on the school profile; 2 Approved jobs for 1 employee from jobs\.xlsx, saved in this browser/);
    click($('[data-act="prlRemove"][data-card="jobs"]'));
    await flush();
    expect([...store.keys()].filter((k) => k.includes(':jobs:'))).toEqual([]);
  });

  it('a jobs report that loads with something to check shows yellow, not red; [JobStatus] counts as the filter', async () => {
    const A = '11000-1000-51100-1010-001707-1411';
    const head = ['Job Status', 'Display Name', 'Job Name', 'Designation', 'FTE', 'Hours Per Day', 'Allocated Amount', 'Percentage (%)', 'Account Code', 'Rate', 'Salary', 'Start Date', 'End Date', 'Job Type', 'Work Days', 'Primary'];
    const wb = (param) => xlsx({ Report: [['Gilbert L. Sena High School'], ['Employee Job With Allocation Details Report'], [param], [], head,
      ['Approved', 'Doe, Jane', 'Teachers', null, 1, 7.5, 1, 100, A, 200, 40600, d(2026, 7, 24), d(2027, 6, 11), 'Salary', 203, 'Yes']] });
    await pick('jobs', file(wb('[Cycle Name]: "FY2027"; Created On: 12/20/2026'), 'nofilter.xlsx'));
    const card = () => $('[data-act="prlRemove"][data-card="jobs"]')?.closest('section, .card, details') || $('#main');
    expect(card().querySelector('p.warn.caution')?.textContent).toMatch(/not run with the filter Job Status starts with Approved/);
    expect(card().querySelector('p.status.err')).toBeNull();
    await pick('jobs', file(wb('[Cycle Name]: "FY26-27", [JobStatus]: Starts With Approved; Created On: 12/20/2026'), 'filter.xlsx'));
    expect(body('jobs')).not.toMatch(/not run with the filter/);
    expect(card().querySelector('p.warn.caution')).toBeNull();
  });
});
