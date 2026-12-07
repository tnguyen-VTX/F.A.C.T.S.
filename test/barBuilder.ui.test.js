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
    line('1000', '51100', 1000, 1300),
    sub('[Function] 1000 - Instruction', 1000, 1300),
    line('2600', '51100', 5000, 1000),
    sub('[Function] 2600 - Operations', 5000, 1000),
    sub('[Fund] 11000 - Operational', 6000, 2300),
    sub('Grand Total', 6000, 2300),
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Account Summary Report');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
};

let st;
describe('BAR Builder screen', () => {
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
    if ($('button[data-act="impAccept"][data-kind="asr"]'))
      click($('button[data-act="impAccept"][data-kind="asr"]'));
    click($('.nav button[data-v="bars"]'));
  });

  it('lists the over-budget function', () => {
    expect($('#main h1').textContent).toBe('BAR Builder');
    expect($('#bbdef').textContent).toContain('1000');
    expect($('button[data-act="bbBuild"]')).not.toBeNull();
  });
  it('builds a balanced transfer and keeps it as a draft', () => {
    click($('button[data-act="bbBuild"]'));
    const d = st.UI.bb.draft;
    expect(d.type).toBe('T');
    expect(d.lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
    expect(d.lines.some((l) => l.amount > 0)).toBe(true);
    expect(st.S().bbDraft.lines.length).toBe(d.lines.length);
    expect($('#bbdraft').textContent).toContain('11000');
    // no Line FTE typed yet: the FTE adj is already the share of the line's budget that moves (-300 of 5000), taken as 1.0 FTE
    expect(d.lines.find((l) => l.amount < 0).fte).toBe(-0.06);
    expect($('#bbdraft').textContent).toContain('taken as 1.0 FTE');
  });
  it('does not outline a salary line red when its FTE is a suggested negative number, and does not ask on download', () => {
    const d = st.UI.bb.draft;
    expect(d.lines.some((l) => l.fte < 0)).toBe(true);
    expect($('#bbdraft input.fte.bad')).toBeNull();
    let asked = false;
    window.confirm = () => ((asked = true), true);
    URL.createObjectURL = () => 'blob:test';
    URL.revokeObjectURL = () => {};
    click($('[data-act="bbDownload"]'));
    expect(asked).toBe(false);
  });
  it('outlines a blank contact first and last name, and a blank justification, in red until they are filled in', () => {
    const first = () => $('input[data-k="contact.first"]');
    const mid = () => $('input[data-k="contact.middle"]');
    const last = () => $('input[data-k="contact.last"]');
    const just = () => $('textarea[data-k="justification"]');
    expect(first().classList.contains('bad')).toBe(true);
    expect(last().classList.contains('bad')).toBe(true);
    expect(mid().classList.contains('bad')).toBe(false); // optional
    input(first(), 'Ann');
    expect(first().classList.contains('bad')).toBe(false);
    input(last(), 'Lee');
    expect(last().classList.contains('bad')).toBe(false);
    input(just(), '');
    expect(just().classList.contains('bad')).toBe(true);
    input(just(), 'Words.');
    expect(just().classList.contains('bad')).toBe(false);
  });
  it('works out the FTE adj of a salary line from the Line FTE typed on it', () => {
    const d = st.UI.bb.draft,
      i = d.lines.findIndex((l) => l.amount < 0);
    input($(`input[data-in="bbLineFte"][data-i="${i}"]`), '2');
    expect(d.lines[i].lineFte).toBe(2);
    // -300 of a 5000 budget x 2 FTE
    expect(d.lines[i].fte).toBe(-0.12);
    expect($(`input[data-in="bbFte"][data-i="${i}"]`).value).toBe('-0.12');
    input($(`input[data-in="bbFte"][data-i="${i}"]`), '-0.1');
    input($(`input[data-in="bbLineFte"][data-i="${i}"]`), '3');
    expect(st.UI.bb.lineFte[d.lines[i].code]).toBe(3);
    expect(d.lines[i].fte).toBe(-0.18);
  });
  it('works the FTE adj from actuals + encumbrances when the line has no budget, and says so', () => {
    const d = st.UI.bb.draft,
      i = d.lines.findIndex((l) => l.amount > 0);
    const acct = st.D.asr.funds.get('11000').lines.find((x) => x.code === d.lines[i].code);
    const was = acct.budget;
    acct.budget = 0;
    input($(`input[data-in="bbLineFte"][data-i="${i}"]`), '2');
    // +300 of 1,300 spent x 2 FTE
    expect(d.lines[i].fte).toBe(0.4615);
    expect($(`.fnote[data-i="${i}"]`).textContent).toContain('actuals + encumbrances');
    acct.budget = was;
    input($(`input[data-in="bbLineFte"][data-i="${i}"]`), '2');
    expect($(`.fnote[data-i="${i}"]`).textContent).toContain('line budget');
  });
  it('blocks the download while the justification would break the file, then allows it', () => {
    const dl = () => $('button[data-act="bbDownload"]');
    const ta = $('textarea[data-k="justification"]');
    input(ta, 'Move funds, as approved');
    expect(dl().disabled).toBe(true);
    click($('button[data-act="bbSuggest"]'));
    expect(st.UI.bb.draft.justification.length).toBeGreaterThan(0);
    expect(st.UI.bb.draft.justification).not.toMatch(/[",|]/);
    expect(dl().disabled).toBe(false);
  });
  it('fills the longer narrative from the chosen template', () => {
    expect($('select[data-in="bbNarrTpl"]').textContent).toContain('Transfer (negative function)');
    click($('button[data-act="bbNarrFill"]'));
    const t = $('textarea[data-k="narrative"]').value;
    expect(t).toContain(
      'Gilbert L. Sena Charter High School is requesting a transfer from the Operations (2600) function in the amount of $300 to Instruction (1000) function',
    );
    expect(st.UI.bb.draft.narrative).toBe(t);
    input($('textarea[data-k="narrative"]'), t + ' Edited.');
    expect(st.UI.bb.draft.narrative.endsWith('Edited.')).toBe(true);
  });
  it('suggests the negative-function template, stores the fill and warns when the lines change', () => {
    expect($('select[data-in="bbNarrTpl"]').value).toBe('transfer-negative');
    expect(st.UI.bb.draft.narrativeFill.id).toBe('transfer-negative');
    expect($('#bbnarrstale').hidden).toBe(true);
    const amt = $('input[data-in="bbAmt"][data-i="0"]');
    const was = amt.value;
    input(amt, String(Number(was) + 50));
    expect($('#bbnarrstale').hidden).toBe(false);
    input(amt, was);
    expect($('#bbnarrstale').hidden).toBe(true);
  });
  it('suggests an OBMS-style file name and lets it be edited', () => {
    const f = $('input[data-k="fileName"]');
    expect(f.placeholder).toMatch(/^[A-Za-z0-9-]+_-_OBMS_UPLOAD_-_11000_T\.csv$/);
    expect($('#bbsum').textContent).toContain(f.placeholder);
    input(f, 'My BAR: Oct');
    expect(st.UI.bb.draft.fileName).toBe('My BAR: Oct');
    expect($('#bbsum').textContent).toContain('My_BAR_Oct.csv');
    input(f, '');
    expect($('#bbsum').textContent).toContain(f.placeholder);
  });
  it('rejects an added line that does not fit the code layout', () => {
    input($('[data-in="bbAddSeg"][data-i="0"]'), '123');
    input($('[data-in="bbAddAmt"]'), '5');
    click($('button[data-act="bbAddLine"]'));
    expect(st.UI.bb.note).toContain('does not match');
  });
  it('has one box per code section and keeps the sections after Add line', () => {
    const parts = ['11000', '1000', '51100', '1010', '001707', '1411'];
    expect(document.querySelectorAll('input[data-in="bbAddSeg"]').length).toBe(parts.length);
    parts.forEach((v, i) => input($(`[data-in="bbAddSeg"][data-i="${i}"]`), v));
    input($('[data-in="bbAddAmt"]'), '7');
    const n = st.UI.bb.draft.lines.length;
    click($('button[data-act="bbAddLine"]'));
    expect(st.UI.bb.draft.lines.length).toBe(n + 1);
    expect(st.UI.bb.draft.lines.at(-1)).toMatchObject({ code: parts.join('-'), amount: 7 });
    expect($('[data-in="bbAddSeg"][data-i="2"]').value).toBe('51100'); // still there for the next line
    expect($('[data-in="bbAddAmt"]').value).toBe('');
    input($('[data-in="bbAddSeg"][data-i="2"]'), '52111');
    input($('[data-in="bbAddAmt"]'), '-7');
    click($('button[data-act="bbAddLine"]'));
    expect(st.UI.bb.draft.lines.at(-1).code).toBe('11000-1000-52111-1010-001707-1411');
    st.UI.bb.draft.lines.splice(n, 2);
  });
  it('adds pasted rows of codes and amounts and leaves unreadable rows in the box', () => {
    const n = st.UI.bb.draft.lines.length;
    input(
      $('textarea[data-in="bbPaste"]'),
      '11000-1000-51300-1010-001707-1411\t($5,033.00)\n11000-1000-52111-1010-001707-1411\t$1,277.00\n11000-1000-52500-1010-001707-1411\n12-34\t5',
    );
    click($('button[data-act="bbAddPasted"]'));
    const added = st.UI.bb.draft.lines.slice(n);
    expect(added.map((l) => l.amount)).toEqual([-5033, 1277, 0]);
    expect(st.UI.bb.note).toContain('Added 3 lines');
    expect(st.UI.bb.note).toContain('12-34');
    expect($('textarea[data-in="bbPaste"]').value).toBe('12-34\t5');
    expect($('button[data-act="bbUndoAdd"]').textContent).toContain('3 lines');
    click($('button[data-act="bbUndoAdd"]'));
    expect(st.UI.bb.draft.lines.length).toBe(n);
    expect(st.UI.bb.note).toContain('Removed the 3 lines');
    click($('button[data-act="bbRedoAdd"]'));
    expect(st.UI.bb.draft.lines.length).toBe(n + 3);
    expect($('button[data-act="bbRedoAdd"]')).toBeNull();
    click($('button[data-act="bbUndoAdd"]'));
    expect(st.UI.bb.draft.lines.length).toBe(n);
    st.UI.bb.add.paste = '';
    st.UI.bb.addUndo = [];
  });
  it('undo takes off only the last add and skips lines already removed', () => {
    const n = st.UI.bb.draft.lines.length;
    input($('textarea[data-in="bbPaste"]'), '11000-1000-51300-1010-001707-1411\t5\n11000-1000-52111-1010-001707-1411\t6');
    click($('button[data-act="bbAddPasted"]'));
    click($('button[data-act="bbDel"][data-i="' + n + '"]'));
    expect($('button[data-act="bbUndoAdd"]').textContent).toContain('1 line)');
    click($('button[data-act="bbUndoAdd"]'));
    expect(st.UI.bb.draft.lines.length).toBe(n);
    expect($('button[data-act="bbUndoAdd"]')).toBeNull();
  });
  it('loads the PED listing here and stops a line that is not in it', async () => {
    expect($('#bbsum').textContent).toContain('not checked');
    const H2 =
      'ChartOfAccountsName,AccountType,FundCode,FundName,FunctionCode,FunctionName,ObjectCode,ObjectName,ProgramCode,ProgramName,JobClassCode,JobClassName';
    const csv = [H2, 'PED Uniform 2026-2027,Expenditure,11000,Op,9999,Other,99999,Other,0000,None,0000,None'].join('\n');
    const f = new File([csv], 'listing.csv');
    f.stream = () =>
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(csv));
          c.close();
        },
      });
    const el = $('input[data-in="bbPedFile"]');
    Object.defineProperty(el, 'files', { value: [f], configurable: true });
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await flush(300);
    expect($('#bbcoawrap').textContent).toContain('PED listing loaded');
    expect($('#bbsum').textContent).toContain('Not in the PED UCOA');
    expect($('button[data-act="bbDownload"]').disabled).toBe(true);
    st.D.pedData = null; // later tests run without the listing
    click($('button[data-act="bbDiscard"]')?.closest('div') ? $('button[data-act="bbUndoAdd"]') || document.body : document.body);
  });
  it('saves the BAR and lists it with a log', () => {
    click($('button[data-act="bbSave"]'));
    expect(st.S().bars).toHaveLength(1);
    expect($('#bbsaved').textContent).toContain('Built');
    expect(st.UI.bb.draft.savedId).toBe(st.S().bars[0].id);
    click($('button[data-act="bbSave"]'));
    expect(st.S().bars).toHaveLength(1);
  });
  it('adds a status and then freezes the lines', () => {
    const id = st.S().bars[0].id;
    const sel = $(`select[data-st="status"][data-id="${id}"]`);
    sel.value = 'Uploaded - Staging Validated';
    $(`input[data-st="note"][data-id="${id}"]`).value = 'OBMS upload';
    click($('button[data-act="bbAddStatus"]'));
    expect(st.S().bars[0].status).toBe('Uploaded - Staging Validated');
    expect($('#bbsaved').textContent).toContain('OBMS upload');
    click($('button[data-act="bbSave"]'));
    expect(st.UI.bb.note).toContain('frozen');
  });
  it('reopens a saved BAR', () => {
    st.UI.bb.draft = null;
    click($('button[data-act="bbOpen"]'));
    expect(st.UI.bb.draft.lines.length).toBeGreaterThan(0);
  });
  it('keeps a frozen BAR read-only and refuses to delete it', () => {
    expect($('#bbdraft input[data-in="bbAmt"]').disabled).toBe(true);
    expect($('#bbdraft textarea').disabled).toBe(true);
    expect($('#bbdraft button[data-act="bbSave"]').disabled).toBe(true);
    const before = st.S().bars.length;
    click($('#bbsaved button[data-act="bbRemove"]'));
    expect(st.S().bars).toHaveLength(before);
    expect(st.UI.bb.note).toContain('cannot be deleted');
  });
  it('backs up only BARs, drafts and settings', async () => {
    const { backupFile } = await import('../src/views/barBuilder.js');
    const f = backupFile();
    expect(f.name).toMatch(/^facts-backup-\d{4}-\d\d-\d\d\.json$/);
    const data = JSON.parse(f.text);
    expect(data.app).toBe('FACTS');
    expect(JSON.stringify(data)).not.toContain('"je"');
    st.__backup = f.text;
  });
  it('shows a conflict on restore and keeps both when asked', async () => {
    const { bbRestoreRead, bbRestoreApply } = await import('../src/views/barBuilder.js');
    st.S().bars[0].updatedAt += 5000;
    bbRestoreRead(st.__backup);
    expect($('#bbbackup').textContent).toContain('1 differ');
    $('input[type="radio"][value="both"]').checked = true;
    bbRestoreApply();
    expect(st.S().bars).toHaveLength(2);
    bbRestoreRead('not json');
    expect($('#bbbackup').textContent).toContain('not a FACTS backup');
  });
  it('switching schools clears the working BAR', () => {
    st.switchSchool(st.PF.active);
    expect(st.UI.bb).toBeNull();
  });
});
