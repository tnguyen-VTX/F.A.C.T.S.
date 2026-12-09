// @vitest-environment jsdom
// Positions: set up on Payroll setup, used by the Prorated salary screen (made-up school, no real data).
import { describe, it, expect, beforeAll } from 'vitest';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
import { applyPaySchedule, newManualType, setContractType } from '../src/lib/payrollSetupBuild.js';
import { weekdaysOfYear } from '../src/lib/calendarTemplate.js';
import { saveSetup } from '../src/lib/payrollSetupStore.js';

const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const input = (el, v) => { if (v !== undefined) el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
const $ = (s) => document.querySelector(s);
const flush = () => new Promise((r) => setTimeout(r, 60));

describe('positions', () => {
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    window.scrollTo = () => {};
    const st = await import('../src/state.js');
    let s = newPayrollSetup(st.PF.active, 'FY2027');
    s = newManualType(s, 'Teachers', weekdaysOfYear('FY2027')).setup;
    s = newManualType(s, 'Admins', weekdaysOfYear('FY2027')).setup;
    s = setContractType(s, 'teachers', { payCalendar: 'Teacher', hoursPerDay: 7 });
    s = applyPaySchedule(s, { balloonPayDate: '', holidays: [], periods: [{ no: 1, from: '2026-08-01', thru: '2026-08-31', payDate: '2026-09-10', benefitMonth: '', calendars: ['Teacher', 'Admins'] }] });
    saveSetup(st.storage, s);
    await import('../src/main.js');
    await flush();
  });
  it('Payroll setup adds a position with its contract type; a pasted list leaves an unknown type blank', async () => {
    click($('.nav button[data-v="payroll"]'));
    expect($('#main').textContent).toContain('Positions');
    input($('input[data-in="payPosNew"][data-k="title"]'), 'Classroom Teacher');
    input($('select[data-in="payPosNew"][data-k="contractTypeId"]'), 'teachers');
    click($('[data-act="payPosAdd"]'));
    expect($('input[data-in="payPos"][data-k="title"]').value).toBe('Classroom Teacher');
    expect($('select[data-in="payPos"][data-k="contractTypeId"]').value).toBe('teachers');
    input($('textarea[data-in="payPosBulk"]'), 'Office Manager, Admins\nCook, Kitchen');
    click($('[data-act="payPosBulkGo"]'));
    expect($('#main').textContent).toMatch(/Added 2 position\(s\); 1 have no contract type yet/);
    const sel = [...document.querySelectorAll('select[data-in="payPos"]')].map((x) => x.value);
    expect(sel).toEqual(['teachers', 'admins', '']);
  });
  it('the calculator picks the contract type from the position, unless the type was chosen by hand', async () => {
    click($('.nav button[data-v="prorated"]'));
    expect($('#prPositions option[value="Classroom Teacher"]')).not.toBeNull();
    input($('input[data-k="position"]'), 'Office Manager');
    expect($('select[data-k="contractTypeId"]').value).toBe('admins');
    expect($('#main').textContent).toContain("from the school's positions");
    input($('select[data-k="contractTypeId"]'), 'teachers');
    input($('input[data-k="position"]'), 'Office Manager');
    expect($('select[data-k="contractTypeId"]').value).toBe('teachers');
  });
});
