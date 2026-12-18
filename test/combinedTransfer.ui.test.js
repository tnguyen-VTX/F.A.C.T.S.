// @vitest-environment jsdom
// The BAR Builder screen, driven with a made-up Account Summary.
import { describe, it, expect, beforeAll } from 'vitest';
import * as XLSX from 'xlsx';

const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const input = (el, v) => {
  if (v !== undefined) el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const $ = (s) => document.querySelector(s);
const flush = (ms = 150) => new Promise((r) => setTimeout(r, ms));

const PARAMS =
  'Cycle: FY26-27; Begin Date: 07/01/2026; End Date: 06/30/2027; Account Expression: [All]; Created On: 10/9/2026 12:51:18 PM';
const H = [
  'Account Code',
  'Description',
  'Actual (Date Range)',
  'Budget (YTD)',
  'Actual (YTD)',
  'Encumbrance (YTD)',
  'Available (YTD)',
];
const line = (fn, obj, b, a) => [`11000-${fn}-${obj}-1010-512001-1411`, 'Line', a, b, a, 0, b - a];
const sub = (label, b, a) => [`Subtotal of Element: ${label}`, '', a, b, a, 0, b - a];
const xlsx = () => {
  const rows = [
    ['Gilbert L. Sena Charter High School'],
    ['Account Summary Report'],
    [PARAMS],
    H,
    line('1000', '56100', 1000, 1300),
    sub('[Function] 1000 - Instruction', 1000, 1300),
    line('2600', '56100', 5000, 1000),
    sub('[Function] 2600 - Operations', 5000, 1000),
    line('3100', '56100', 500, 700),
    sub('[Function] 3100 - Food', 500, 700),
    line('2100', '56100', 100, 300),
    sub('[Function] 2100 - Support', 100, 300),
    line('2200', '56100', 100, 250),
    sub('[Function] 2200 - Support 2', 100, 250),
    line('4000', '56100', 2000, 0),
    sub('[Function] 4000 - Capital', 2000, 0),
    sub('[Fund] 11000 - Operational', 8700, 3550),
    sub('Grand Total', 8700, 3550),
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Account Summary Report');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
};

let st;
describe('one transfer for several over-budget functions (screen)', () => {
  beforeAll(async () => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    window.scrollTo = () => {};
    st = await import('../src/state.js');
    await import('../src/main.js');
    await flush();
    const bytes = xlsx();
    const f = new File([bytes], 'a.xlsx');
    f.arrayBuffer = async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const el = $('input[data-kind="asr"]');
    Object.defineProperty(el, 'files', { value: [f], configurable: true });
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    if ($('button[data-act="impAccept"][data-kind="asr"]')) click($('button[data-act="impAccept"][data-kind="asr"]'));
    click($('.nav button[data-v="bars"]'));
    window.confirm = () => true;
  });
  it('offers one transfer for all the over-budget functions of a fund, with no donor in a receiving series', () => {
    expect($('button[data-act="bbBuildAll"]').textContent).toContain('Build one transfer BAR for all 4 functions');
    click($('button[data-act="bbBuildAll"]'));
    const d = st.UI.bb.draft;
    expect(d.type).toBe('T');
    expect(d.lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
    expect(d.lines.filter((l) => l.amount > 0).map((l) => l.func).sort()).toEqual(['1000', '2100', '2200', '3100']);
    expect(d.lines.filter((l) => l.amount < 0).map((l) => l.func)).toEqual(['4000']); // 2600 is in 2100's series
    expect(new Set(d.lines.map((l) => l.code)).size).toBe(d.lines.length);
    expect($('#bbdraft').textContent).toContain('4 functions');
    // the OBMS series check finds nothing to stop
    expect($('#bbdraft').textContent).not.toContain('Same Func Xfer');
  });
  it('adds a function to a transfer and plans again when a donor is in the new function\'s series', () => {
    click($('button[data-act="bbBuild"][data-func="3100"]:not([data-kind])'));
    expect(st.UI.bb.draft.lines.some((l) => l.func === '2600' && l.amount < 0)).toBe(true); // 2600 has the most room
    expect($('button[data-act="bbAddTransfer"][data-func="3100"]')).toBeNull(); // already in the transfer
    click($('button[data-act="bbAddTransfer"][data-func="2100"]'));
    const d = st.UI.bb.draft;
    expect(d.lines.filter((l) => l.amount > 0).map((l) => l.func).sort()).toEqual(['2100', '3100']);
    expect(d.lines.some((l) => l.func === '2600' && l.amount < 0)).toBe(false);
    expect(d.lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
    expect($('#bbdraft').textContent).toContain('planned again');
  });
  it('maintenance BARs only combine functions of one series: no combined button when each over-budget function is in its own series', () => {
    const sel = $('select[data-in="bbType"]');
    sel.value = 'M';
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    // 1000 and 3100 are alone in their series, so only the 2xxx pair gets a combined button
    const all = $('button[data-act="bbBuildAll"]');
    expect(all.textContent).toContain('Build one maintenance BAR for all 2 2xxx functions');
    expect(all.dataset.series).toBe('2');
    click(all);
    expect(st.UI.bb.draft.lines.filter((l) => l.amount > 0).map((l) => l.func).sort()).toEqual(['2100', '2200']);
    click($('button[data-act="bbBuild"][data-kind="M"][data-func="2100"]'));
    const d = st.UI.bb.draft;
    expect(d.type).toBe('M');
    expect(d.lines.filter((l) => l.amount > 0).map((l) => l.func)).toEqual(['2100']);
    expect(d.lines.some((l) => l.func === '2600' && l.amount < 0)).toBe(true); // 2600 is in 2100's series
    sel.value = 'T';
  });
});
