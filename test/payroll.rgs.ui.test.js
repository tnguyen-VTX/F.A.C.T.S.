// @vitest-environment jsdom
// The Payroll setup screen with the real RGS files (git-ignored fixtures; skipped when absent): the whole flow a user follows.
import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

const CAL = 'fixtures/rgs-work-calendars-fy2027.xlsx', PAY = 'fixtures/rgs-pay-schedule.xlsx', POS = 'fixtures/rgs-master-positions.xlsx';
const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const input = (el, v) => { if (v !== undefined) el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
const check = (el, on) => { el.checked = on; el.dispatchEvent(new Event('input', { bubbles: true })); };
const $ = (s) => document.querySelector(s);
const flush = () => new Promise((r) => setTimeout(r, 80));
const file = (path) => { const b = new Uint8Array(readFileSync(path)); return { name: path, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const pick = (el, f) => { Object.defineProperty(el, 'files', { value: [f], configurable: true }); input(el); };

describe.skipIf(!existsSync(CAL) || !existsSync(PAY))('RGS payroll setup flow', () => {
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    window.scrollTo = () => {};
    await import('../src/state.js');
    await import('../src/main.js');
    await flush();
    click($('.nav button[data-v="payroll"]'));
  });
  it('colors must be confirmed before calendars are built; then every month ties and the pay calendars finish the setup', async () => {
    pick($('input[data-in="payCalFile"]'), file(CAL));
    await flush();
    expect($('button[data-act="payApplyCals"]').disabled).toBe(true);
    // the one color the legend cannot settle is shown as "Choose…"
    const unknown = [...document.querySelectorAll('select[data-in="payColor"]')].filter((s) => s.value === 'unknown');
    expect(unknown.map((s) => s.dataset.rgb)).toEqual(['FFC000']);
    input(unknown[0], 'non-instructional');
    // the screen redraws after each choice, as it does for a user clicking one at a time
    for (const rgb of [...document.querySelectorAll('input[data-in="payColorOk"]')].map((c) => c.dataset.rgb)) check($(`input[data-in="payColorOk"][data-rgb="${rgb}"]`), true);
    expect($('button[data-act="payApplyCals"]').disabled).toBe(false);
    click($('button[data-act="payApplyCals"]'));
    // the tie-out is a table: one row per tab; every month matches, so no month table and no "Differs"
    const row = [...document.querySelectorAll('#main table.t tr')].find((tr) => tr.cells[0]?.textContent === '190-Day_9-Month');
    expect([...row.cells].map((c) => c.textContent)).toEqual(['190-Day_9-Month', '190', '', '12', '', '']);
    expect($('#main').textContent).not.toMatch(/Months that do not match|Differs/);
    pick($('input[data-in="payRepFile"]'), file(PAY));
    await flush();
    input($('select[data-in="paySchedPick"]'), 'FY27 Pay Schedule');
    click($('button[data-act="payUseSched"]'));
    const pays = { '240-day-12-month': 'Director', '225-day-12-month': '225-Day_12-Month', '205-day-11-month': '11 month', '190-day-9-month': '9 month' };
    for (const [id, name] of Object.entries(pays)) input($(`select[data-in="payCt"][data-id="${id}"][data-k="payCalendar"]`), name);
    expect($('#paychecks').textContent).toMatch(/Nothing stops this setup/);
    // the 10th/25th rule flags the Christmas-week pay date; "Add as an exception" puts it in Exception pay dates
    input($('input[data-in="payRule"][data-k="periodsPerYear"]'), '24');
    input($('input[data-in="payRule"][data-k="payDays"]'), '10, 25');
    expect($('#paychecks').textContent).toMatch(/under Pay schedule \(below the holidays\)/);
    click($('#paychecks button[data-act="payAddException"][data-date="2026-12-18"]'));
    expect($('input[data-in="payRule"][data-k="exceptions"]').value).toBe('2026-12-18');
    expect($('#paychecks button[data-act="payAddException"]')).toBeNull();
    // once every warning is marked good, both places offer the next step
    for (let b; (b = $('#paychecks button[data-act="payCheckOk"]')); ) {
      expect($('#paygo button')).toBeNull();
      click(b);
    }
    expect($('#paychecks button[data-act="nav"][data-v="prorated"]').textContent).toBe('Go on to Prorated salary');
    expect($('#paygo button[data-act="nav"][data-v="prorated"]')).toBeTruthy();
    click($('#paygo button[data-act="nav"]'));
    expect($('#main h1').textContent).toMatch(/Prorated salary/i);
    click($('.nav button[data-v="payroll"]'));
  });
  it.skipIf(!existsSync(POS))('the Master Positions report\'s calendar and contract days give each active position its contract type', async () => {
    const XLSX = await import('xlsx');
    const { readPositionRows } = await import('../src/lib/positionReport.js');
    const { PF } = await import('../src/state.js');
    const wb = XLSX.read(readFileSync(POS));
    const listed = readPositionRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null })).positions;
    PF.profiles[PF.active].positions = listed;
    click($('.nav button[data-v="payroll"]'));
    const sel = (key) => $(`select[data-in="payPosCal"][data-key="${key}"]`);
    // 191 is not a contract type's day count until the school says 191 = 190
    expect(sel('Staff Calendar|191').value).toBe('');
    expect(sel('Executive Director|240').value).toBe('240-day-12-month');
    input($('input[data-in="payDayAlias"]'), '191=190');
    expect(sel('Staff Calendar|191').value).toBe('190-day-9-month');
    expect(sel('Staff Calendar|205').value).toBe('205-day-11-month');
    click($('button[data-act="payPosFromSchool"]'));
    const active = listed.filter((x) => x.active !== false).length;
    const chosen = [...document.querySelectorAll('select[data-in="payPos"][data-k="contractTypeId"]')];
    expect(chosen).toHaveLength(active);
    expect(chosen.every((s) => s.value)).toBe(true);
    // confirming the suggestions saves them with the setup
    expect($('#main').textContent).not.toMatch(/confirmed/);
    click($('button[data-act="payPosCalOk"]'));
    expect([...document.querySelectorAll('select[data-in="payPosCal"]')].every((s) => s.nextElementSibling?.textContent === 'confirmed')).toBe(true);
    expect($('button[data-act="payPosCalOk"]')).toBeNull();
  });
});
