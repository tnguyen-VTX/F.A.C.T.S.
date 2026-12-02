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
    sub('[Fund] 11000 - Operational', 6500, 3000),
    sub('Grand Total', 6500, 3000),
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
  it('offers one transfer for all the over-budget functions of a fund', () => {
    expect($('button[data-act="bbBuildAll"]').textContent).toContain('all 2 functions');
    click($('button[data-act="bbBuildAll"]'));
    const d = st.UI.bb.draft;
    expect(d.type).toBe('T');
    expect(d.lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
    expect(d.lines.filter((l) => l.amount > 0).map((l) => l.func).sort()).toEqual(['1000', '3100']);
    expect(new Set(d.lines.map((l) => l.code)).size).toBe(d.lines.length);
    expect($('#bbdraft').textContent).toContain('2 functions');
  });
  it('adds a second function to a transfer built for the first', () => {
    click($('button[data-act="bbBuild"][data-func="1000"]:not([data-kind])'));
    expect(st.UI.bb.draft.lines.some((l) => l.func === '3100')).toBe(false);
    expect($('button[data-act="bbAddTransfer"][data-func="3100"]')).not.toBeNull();
    expect($('button[data-act="bbAddTransfer"][data-func="1000"]')).toBeNull(); // already in the transfer
    click($('button[data-act="bbAddTransfer"][data-func="3100"]'));
    const d = st.UI.bb.draft;
    expect(d.lines.filter((l) => l.amount > 0).map((l) => l.func).sort()).toEqual(['1000', '3100']);
    expect(d.lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
    expect($('button[data-act="bbAddTransfer"][data-func="3100"]')).toBeNull(); // now in the transfer
    expect($('#bbdef').textContent).toContain('In this transfer');
  });
});
