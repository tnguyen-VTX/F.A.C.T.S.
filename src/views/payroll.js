// Payroll setup screen (for the Prorated Salary Calculator): one setup per school and fiscal year.
// Upload the school's work calendars and pay schedule, confirm what the colors mean, set each contract type's pay calendar,
// map the school's filler headers, then save or share the setup file. Nothing is uploaded anywhere; no employee data is kept.
import * as XLSX from 'xlsx';
import { $, esc } from '../lib/format.js';
import { fileState } from './fileState.js';
import { FY, PF, UI, storage } from '../state.js';
import { READ_OPTS as CAL_OPTS, readCalendarWorkbook } from '../lib/calendarFile.js';
import { READ_OPTS as PAY_OPTS, readPayScheduleWorkbook } from '../lib/paySchedule.js';
import { FILLER_FIELDS, STIPEND_FIELDS, buildFillerTemplate, suggestColumns } from '../lib/contractFiller.js';
import { DAY_KINDS, compareSetups, exportSetup, newPayrollSetup, parseSetupFile, payCalendarNames, validateSetup } from '../lib/payrollSetup.js';
import { applyCalendarTab, applyPaySchedule, applyTemplateTypes, colorChecks, colorMapFor, markRange, markRangeMany, calendarDiffs, flipDay, newManualType, removeContractType, setContractType, proposeAdminDays, setHolidayPayOnly, setHolidayGroup, holidayGroups, parseDayAliases, dayAliasText, setManualPeriods, setPositions, parsePeriodsText, everyNDays, addHoliday, removeHoliday, withClosures } from '../lib/payrollSetupBuild.js';
import { TEMPLATE_READ_OPTS, buildTemplateWorkbook, readTemplateWorkbook, weekdaysOfYear } from '../lib/calendarTemplate.js';
import { loadSetup, saveSetup } from '../lib/payrollSetupStore.js';
import { calendarTotal } from '../lib/prorate.js';
import { applyPayPeriods, calendarRanges, checkPayCalendars, readPayPeriodsFile } from '../lib/payPeriodsReport.js';
import { keepOpen } from './keepOpen.js';
import { checkKey, usDates } from '../lib/proratedPrint.js';
import { savedJobTypes, setJobType } from '../lib/jobTypes.js';
import { calKey, reportCalendars, suggestCalendarType, typeForReportPosition } from '../lib/positionReport.js';

const fyKey = () => `FY${FY.value}`;
const KIND_LABEL = { instructional: 'Instructional day', 'non-instructional': 'Non-instructional work day', admin: 'Administrative contract day', closed: 'Closed (holiday, break)', unknown: 'Choose…' };
const PICK_KINDS = ['instructional', 'non-instructional', 'admin', 'closed'];
const FIELD_LABEL = {
  name: 'Employee name', salary: 'Full-year salary', start: 'Start date', end: 'End date', first: 'First name', last: 'Last name', middle: 'Middle name', position: 'Position', masterPosition: 'Master position', calendar: 'Calendar / contract type',
  workDays: 'Contract (work) days', teachingDays: 'Teaching days', nonTeachingDays: 'Non-teaching days', firstInstall: 'First installment', lastInstall: 'Last installment', installments: 'Number of installments', hoursDay: 'Hours per day', hoursWeek: 'Hours per week',
  hourlyRate: 'Hourly rate', totalFte: 'Total FTE', code1: 'Account code', code2: 'Account code 2', code3: 'Account code 3', jc1: 'Job class', jc2: 'Job class 2', jc3: 'Job class 3', fte1: 'FTE 1', fte2: 'FTE 2', fte3: 'FTE 3', sal1: 'Salary 1', sal2: 'Salary 2', sal3: 'Salary 3',
  add1: 'Additional pay amount 1', addD1: 'Additional pay description 1', addC1: 'Additional pay account code 1', add2: 'Additional pay amount 2', addD2: 'Additional pay description 2', addC2: 'Additional pay account code 2',
  description: 'Description', report: 'Reporting description', rate: 'Rate', qty: 'Quantity', schedule: 'Payout schedule', code: 'Account code',
};

// The state of this screen. The saved setup is the truth; uploaded workbooks are only kept while the screen is open.
export function pay() {
  const key = `${PF.active}/${fyKey()}`;
  if (!UI.pay || UI.pay.key !== key) {
    const saved = loadSetup(storage, PF.active, fyKey());
    UI.pay = { key, setup: saved || newPayrollSetup(PF.active, fyKey()), isNew: !saved, posNew: { title: '', contractTypeId: '' }, posBulk: '', posMsg: '', reads: [], sched: [], rep: null, schedPick: '', msg: '', calMsg: '', calResult: null, schedMsg: '', fillMsg: '', fill: null, plan: null, mark: { type: '', date: '', to: '', kind: 'closed', note: '' }, newType: '', newOpts: { declaredDays: '', firstDay: '', lastDay: '', hoursPerDay: '', payCalendar: '', useClosures: true }, tplMsg: '' };
  }
  return UI.pay;
}
const persist = () => {
  const p = pay();
  p.setup = { ...p.setup, schoolId: PF.active, fiscalYear: fyKey() };
  p.isNew = !saveSetup(storage, p.setup) && p.isNew;
};
const unconfirmed = (p) => Object.values(p.setup.colorMap).some((m) => m.kind === 'unknown' || !m.confirmed);
const levelMark = { stop: '⛔', warn: '⚠️', ok: '✓', info: 'ℹ' };

function checksHTML(p) {
  const list = [...validateSetup(p.setup).filter((c) => c.level !== 'ok'), ...(p.reads.length ? colorChecks(p.reads, p.setup.colorMap) : [])];
  // a warning the user has looked at can be marked good: saved with the setup (rules.goodChecks), back if its wording changes; a stop never can
  const good = new Set(p.setup.rules?.goodChecks || []);
  const isGood = (c) => c.level === 'warn' && good.has(checkKey(c));
  const stops = list.filter((c) => c.level === 'stop');
  const rest = list.filter((c) => c.level !== 'stop' && !isGood(c));
  const marked = list.filter(isGood);
  const addEx = (c) => (c.id === 'pay-rule-date' && c.date ? ` <button class="btn small" data-act="payAddException" data-date="${esc(c.date)}">Add as an exception</button>` : '');
  const row = (c) => `<li>${levelMark[c.level] || ''} ${esc(c.text)}${addEx(c)}${c.level === 'warn' ? ` <button class="btn small" data-act="payCheckOk" data-key="${esc(checkKey(c))}">Mark as good</button>` : ''}</li>`;
  return `<section class="panel"><h2>Checks</h2>${
    stops.length
      ? `<div class="warn"><b>This setup cannot be used yet:</b><ul>${stops.map(row).join('')}</ul></div>`
      : '<p class="muted">✓ Nothing stops this setup from being used.</p>'
  }${rest.length ? `<ul class="plain">${rest.map(row).join('')}</ul>` : ''}${
    marked.length
      ? `<details class="good-checks"><summary>✓ ${marked.length} warning${marked.length > 1 ? 's' : ''} marked good</summary><ul class="plain">${marked.map((c) => `<li class="muted">✓ ${esc(c.text)} <button class="btn small" data-act="payCheckUndo" data-key="${esc(checkKey(c))}">Undo</button></li>`).join('')}</ul><p class="muted">Saved with this school's payroll setup (and in the setup file).</p></details>`
      : ''
  }${goHTML(p)}</section>`;
}

// nothing stops the setup and every warning is marked good: offer the next step
function setupReady(p) {
  const list = [...validateSetup(p.setup).filter((c) => c.level !== 'ok'), ...(p.reads.length ? colorChecks(p.reads, p.setup.colorMap) : [])];
  const good = new Set(p.setup.rules?.goodChecks || []);
  return !list.some((c) => c.level === 'stop' || (c.level === 'warn' && !good.has(checkKey(c))));
}
const goHTML = (p) => (setupReady(p) ? '<div class="toolbar"><button class="btn primary" data-act="nav" data-v="prorated">Go on to Prorated salary</button></div>' : '');
// redraw what depends on the checks without redrawing the page
const redrawChecks = (p) => {
  const el = $('#paychecks');
  if (el) keepOpen(el, usDates(checksHTML(p)));
  const go = $('#paygo');
  if (go) go.innerHTML = goHTML(p);
};

function colorsHTML(p) {
  const m = p.setup.colorMap;
  const rgbs = Object.keys(m);
  if (!rgbs.length) return '';
  const counts = {};
  for (const r of p.reads) for (const c of r.read.colors) counts[c.rgb] = (counts[c.rgb] || 0) + c.count;
  const legendFor = (rgb) => {
    const names = new Set();
    for (const r of p.reads) for (const l of r.read.legend) if (l.rgb === rgb) names.add(l.name);
    return [...names].join(', ');
  };
  const rows = rgbs
    .map(
      (rgb) => `<tr><td><span class="swatch" style="display:inline-block;width:22px;height:22px;border:1px solid var(--line);border-radius:4px;vertical-align:middle;background:#${esc(rgb)}"></span> <span class="code">#${esc(rgb)}</span></td>
    <td class="num">${counts[rgb] ?? '—'}</td><td class="muted">${esc(legendFor(rgb) || (m[rgb].suggestion ? 'near: ' + (m[rgb].candidates || []).join(' / ') : ''))}</td>
    <td><select data-in="payColor" data-rgb="${esc(rgb)}" aria-label="What #${esc(rgb)} means">${[...PICK_KINDS, 'unknown'].map((k) => `<option value="${k}"${m[rgb].kind === k ? ' selected' : ''}>${esc(KIND_LABEL[k])}</option>`).join('')}</select></td>
    <td><label class="chk"><input type="checkbox" data-in="payColorOk" data-rgb="${esc(rgb)}"${m[rgb].confirmed ? ' checked' : ''}${m[rgb].kind === 'unknown' ? ' disabled' : ''}> Confirmed</label></td></tr>`,
    )
    .join('');
  return `<h3>What each color means</h3><p class="muted">The calendar's day types are only cell colors. Each one is a proposal from the file's legend until you confirm it; nothing is guessed. Uncolored weekdays count as instructional days. Weekends never count.</p>
  <div class="scroll"><table class="t"><thead><tr><th>Color</th><th>Days</th><th>Legend says</th><th>Means</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// The calendars just built, against the monthly counts typed on the sheet: one row per tab, then the months that do not match
// heading by heading (a month whose total agrees is the sheet typing its work days under another heading, not an error).
const ym = (m) => { const [y, mo] = m.split('-'); return `${Number(mo)}/${y}`; };
function calResultHTML(res) {
  if (!res || !res.length) return '';
  const n = (r, st) => r.months.filter((m) => m.status === st).length;
  const rows = res.map((r) => `<tr><td>${esc(r.sheet)}</td><td class="num">${r.total}</td><td class="num">${r.problems || ''}</td><td class="num">${n(r, 'match')}</td><td class="num">${n(r, 'total') || ''}</td><td class="num${n(r, 'differ') ? ' neg' : ''}">${n(r, 'differ') || ''}</td></tr>`).join('');
  const odd = res.flatMap((r) => r.months.filter((m) => m.status !== 'match').map((m) => ({ sheet: r.sheet, ...m })));
  const cell = (got, typed) => (typed == null ? `${got}` : `${got} / ${typed}`);
  const detail = odd.length
    ? `<details><summary>Months that do not match heading by heading (${odd.length})</summary><p class="muted">From the colors / typed on the sheet. "Total agrees" means the month has the right number of work days but the sheet types them under the other heading (a director's tab with every day under Non-Instructional, say); nothing needs fixing. "Differs" means the colors and the typed count disagree: check that month on the sheet.</p>
    <div class="scroll"><table class="t"><thead><tr><th>Contract type</th><th>Month</th><th class="num">Instructional</th><th class="num">Non-instructional</th><th class="num">Admin days</th><th class="num">Work days / typed total</th><th>Result</th></tr></thead><tbody>${odd
      .map((m) => `<tr><td>${esc(m.sheet)}</td><td>${esc(ym(m.month))}</td><td class="num">${cell(m.instructional, m.typedInstructional)}</td><td class="num">${cell(m.nonInstructional, m.typedNonInstructional)}</td><td class="num">${m.admin || ''}</td><td class="num">${m.work} / ${m.typedTotal}</td><td${m.status === 'differ' ? ' class="neg"' : ''}>${m.status === 'differ' ? 'Differs' : 'Total agrees'}</td></tr>`)
      .join('')}</tbody></table></div></details>`
    : '';
  return `<div class="scroll"><table class="t"><thead><tr><th>Contract type</th><th class="num">Work days</th><th class="num">Days whose color has no meaning set</th><th class="num">Months that match</th><th class="num">Total agrees, other heading</th><th class="num">Months that differ</th></tr></thead><tbody>${rows}</tbody></table></div>${detail}`;
}

function calendarsHTML(p) {
  const s = p.setup;
  const tabs = p.reads.length
    ? `<p class="muted">${p.reads.length} calendar tab(s) in the file: ${p.reads.map((r) => esc(r.sheet)).join(', ')}.</p>${colorsHTML(p)}
    <div class="toolbar"><button class="btn" data-act="payApplyCals"${unconfirmed(p) ? ' disabled title="Confirm every color first"' : ''}>Build the work calendars from this file</button>${unconfirmed(p) ? ' <span class="muted">Confirm every color first.</span>' : ''}</div>`
    : '';
  const types = s.contractTypes.length
    ? `<h3>Contract types</h3><div class="scroll"><table class="t"><thead><tr><th>Name</th><th>Contract days (declared)</th><th>Work days in calendar</th><th title="The calendar's administrative contract days (the green days in Gilbert's file)">Admin contract days count</th><th>First day</th><th>Last day</th><th>Pay calendar</th><th>Hours/day</th><th></th></tr></thead><tbody>${s.contractTypes
        .map((c) => {
          const total = calendarTotal(s.calendars[c.id]);
          const pays = payCalendarNames(s);
          const bad = c.declaredDays != null && total !== Number(c.declaredDays);
          return `<tr><td><input type="text" data-in="payCt" data-id="${esc(c.id)}" data-k="name" value="${esc(c.name)}" size="18"></td>
          <td><input type="number" min="1" data-in="payCt" data-id="${esc(c.id)}" data-k="declaredDays" value="${c.declaredDays ?? ''}" style="width:5em"></td>
          <td class="num${bad ? ' bad' : ''}" data-days="${esc(c.id)}">${total}${bad ? ' ≠' : ''}</td>
          <td>${s.calendars[c.id]?.days.some((d) => d.kind === 'admin' || d.adminOnly) ? `<input type="checkbox" data-in="payCt" data-id="${esc(c.id)}" data-k="adminDays"${c.adminDays !== false ? ' checked' : ''} title="Administrative contract days are work days for this contract type">` : '<span class="muted">none</span>'}</td>
          <td><input type="date" data-in="payCt" data-id="${esc(c.id)}" data-k="firstDay" value="${esc(c.firstDay)}"></td>
          <td><input type="date" data-in="payCt" data-id="${esc(c.id)}" data-k="lastDay" value="${esc(c.lastDay)}"></td>
          <td><select data-in="payCt" data-id="${esc(c.id)}" data-k="payCalendar"><option value="">Choose…</option>${pays.map((n) => `<option${c.payCalendar === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></td>
          <td><input type="number" min="0" step="0.25" data-in="payCt" data-id="${esc(c.id)}" data-k="hoursPerDay" value="${c.hoursPerDay ?? ''}" style="width:5em"></td>
          <td><button class="btn" data-act="payCtDel" data-id="${esc(c.id)}">Remove</button></td></tr>`;
        })
        .join('')}</tbody></table></div>
      <p class="muted">The declared days are what the school calls the contract (for example 190). The calendar's own count must match them. "Admin contract days count": untick it for a type that does not work the calendar's administrative contract days (teachers usually do not); its count then leaves them out. It is unticked for you when the declared days equal the count without them. The pay calendar comes from the pay schedule; pick it for each type.</p>`
    : '';
  const mk = p.mark;
  const fix = s.contractTypes.length
    ? `<h3>Mark days by hand</h3><p class="muted">Mark one day or a range (Winter Break, a PD week), or correct the file where it is wrong (a closure with no color, say). Weekends are skipped. Each change is recorded on the day and goes into the shared setup file.</p>
    <div class="filters"><label>Contract type<select data-in="payMark" data-k="type"><option value="">Choose…</option>${s.contractTypes.length > 1 ? `<option value="all"${mk.type === 'all' ? ' selected' : ''}>All contract types</option>` : ''}${s.contractTypes.map((c) => `<option value="${esc(c.id)}"${mk.type === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>From<input type="date" data-in="payMark" data-k="date" value="${esc(mk.date)}"></label>
    <label>To (optional)<input type="date" data-in="payMark" data-k="to" value="${esc(mk.to)}"></label>
    <label>Make it<select data-in="payMark" data-k="kind">${DAY_KINDS.map((k) => `<option value="${k}"${mk.kind === k ? ' selected' : ''}>${esc(KIND_LABEL[k] || k)}</option>`).join('')}</select></label>
    <label>Why<input type="text" data-in="payMark" data-k="note" value="${esc(mk.note)}" placeholder="Memorial Day" size="18"></label>
    <button class="btn" data-act="payMarkGo"${mk.type && mk.date ? '' : ' disabled'}>Mark ${mk.to ? 'these days' : 'the day'}</button></div>`
    : '';
  const no = p.newOpts || {};
  const manual = `<h3>No calendar file? Make it by hand</h3>
  <p class="muted">Two ways. <b>Template:</b> download a blank calendar, mark each day as Instructional, Non-instructional, Admin or Closed (holidays, breaks, school closed days), then open it here. <b>On this screen:</b> add a contract type (every weekday starts as an instructional day), then mark date ranges below.</p>
  <div class="toolbar"><button class="btn" data-act="payTplDownload">Download the blank calendar template</button> <label class="btn">Open a filled-in template…<input type="file" accept=".xlsx,.xlsm" data-in="payTplFile" hidden></label></div>
  <div class="filters"><label>New contract type<input type="text" data-in="payNewType" value="${esc(p.newType)}" placeholder="Teachers" size="18"></label>
    <label>Contract days<input type="number" min="1" style="width:5em" data-in="payNewOpt" data-k="declaredDays" value="${esc(no.declaredDays)}"></label>
    <label>First day<input type="date" data-in="payNewOpt" data-k="firstDay" value="${esc(no.firstDay)}"></label>
    <label>Last day<input type="date" data-in="payNewOpt" data-k="lastDay" value="${esc(no.lastDay)}"></label>
    <label>Hours/day<input type="number" min="0" step="0.25" style="width:5em" data-in="payNewOpt" data-k="hoursPerDay" value="${esc(no.hoursPerDay)}"></label>
    <label>Pay calendar<select data-in="payNewOpt" data-k="payCalendar"><option value="">Choose…</option>${payCalendarNames(s).map((n) => `<option${no.payCalendar === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    <span class="filters">Works ${[['1','Mon'],['2','Tue'],['3','Wed'],['4','Thu'],['5','Fri']].map(([v, n]) => `<label class="chk"><input type="checkbox" data-in="payNewOpt" data-k="wk${v}"${no['wk' + v] !== false ? ' checked' : ''}> ${n}</label>`).join(' ')}</span>
    <label class="chk"><input type="checkbox" data-in="payNewOpt" data-k="useClosures"${no.useClosures ? ' checked' : ''}> Start with the school's closure list closed (${(s.closures || []).length} dates)</label>
    <button class="btn" data-act="payNewType">Add it: every other weekday starts as instructional</button></div>
  <p class="muted">Calendars and positions can have different numbers of work days, so say how many this type has (the contract days) and its first and last day. Then mark the rest of the days it does not work (breaks, closed days, non-instructional days) below until the work days in the table equal the contract days. Leave the contract days empty only if you do not know them yet.</p>
  ${p.tplMsg ? `<p class="${/could not|no calendar|nothing/i.test(p.tplMsg) ? 'warn' : 'muted'}">${esc(p.tplMsg)}</p>` : ''}`;
  const diffs = calendarDiffs(s);
  const dtypes = s.contractTypes.filter((c) => s.calendars[c.id]);
  const differ = diffs.length
    ? `<h3>Where the calendars differ</h3><details><summary>${diffs.length} weekday(s) are a work day for some contract types and a day off for others</summary>
    <p class="muted">Calendars of one school can have different days off (a teacher break the administrators work, a contract that starts later). Check this list against what each group really works. Press a cell to turn that day into a day off or a work day for that type.</p>
    <div class="scroll"><table class="t"><thead><tr><th>Date</th>${dtypes.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>${diffs.slice(0, 300).map((d) => `<tr><td>${esc(d.date)}</td>${dtypes.map((c) => `<td><button class="btn" data-act="payFlip" data-id="${esc(c.id)}" data-date="${esc(d.date)}" title="Change this day for ${esc(c.name)}">${d.cells[c.id] ? 'works' : 'off'}</button></td>`).join('')}</tr>`).join('')}</tbody></table></div>${diffs.length > 300 ? `<p class="muted">First 300 of ${diffs.length} shown.</p>` : ''}</details>`
    : '';
  return `<section class="panel"><h2>Work calendars</h2>
  <div class="toolbar"><label class="btn">Choose the work calendar workbook (.xlsx)…<input type="file" accept=".xlsx,.xlsm" data-in="payCalFile" hidden></label> ${fileState(p.reads.length ? p.calFile || 'the calendar workbook' : '', Object.keys(p.setup.calendars || {}).length ? `In use: ${Object.keys(p.setup.calendars).length} work calendar(s) saved in this setup` : '')} <span class="muted">One tab per contract type. Read in this browser; nothing is uploaded.</span></div>
  ${p.calMsg ? `<p class="${/could not|no calendar/i.test(p.calMsg) ? 'warn' : 'muted'}">${esc(p.calMsg)}</p>` : ''}${calResultHTML(p.calResult)}${tabs}${manual}${types}${differ}${fix}</section>`;
}

// The Payroll Pay Periods Report: every pay period; the user says which pay calendars use which period numbers and picks the balloon date.
const repChecks = (p) => {
  const r = p.rep;
  if (!r?.periods?.length) return '';
  const cs = checkPayCalendars(r.periods, r.cals);
  const rows = r.cals.filter((c) => String(c.name).trim() && Number(c.from) <= Number(c.to));
  const sum = cs.some((x) => x.level === 'stop') ? '' : `<ul>${rows.map((c) => {
    const a = r.periods.find((x) => x.no === Number(c.from)), b = r.periods.find((x) => x.no === Number(c.to));
    return `<li><b>${esc(String(c.name).trim())}</b>: periods ${esc(c.from)} to ${esc(c.to)} (${Number(c.to) - Number(c.from) + 1} periods), ${esc(a?.from)} to ${esc(b?.thru)}, last pay date ${esc(b?.payDate)}</li>`;
  }).join('')}</ul>`;
  return `${cs.map((x) => `<p class="${x.level === 'stop' ? 'warn' : 'warn notice'}">${levelMark[x.level]} ${esc(x.text)}</p>`).join('')}${sum}<button class="btn primary" data-act="payRepUse"${cs.some((x) => x.level === 'stop') ? ' disabled' : ''}>Use these pay periods</button>`;
};
function repHTML(p) {
  const r = p.rep || { cals: [] };
  const has = r.periods?.length;
  return `<div class="toolbar"><label class="btn primary">Choose the pay schedule (.xlsx)…<input type="file" accept=".xlsx,.xls,.xlsm" data-in="payRepFile" hidden></label> ${fileState(p.sched.length || p.rep?.periods?.length ? p.repFile || 'the pay schedule' : '', p.setup.paySchedule?.periods?.length ? `In use: ${p.setup.paySchedule.periods.length} pay schedule rows saved in this setup` : '')} <span class="muted">Either the school's pay schedule workbook (a tab per year, such as "FY27", "FY27 Pay Schedule" or "FY27 Pay Periods", with a column per pay calendar): its pay calendars are added for you. Or AptaFund's Payroll Pay Periods Report: it lists every pay period but not which pay calendars use them, so you add that below.</span></div>
  ${r.msg ? `<p class="${/no |could not|not a/i.test(r.msg) ? 'warn' : 'muted'}">${esc(r.msg)}</p>` : ''}
  ${has ? `<h4>Pay calendars</h4><p class="muted">A pay calendar is a group of employees paid on the same dates (for example Teachers and Admin). Name each one and give its first and last period number from the report.</p>
  ${r.cals.map((c, i) => `<div class="filters"><label>Calendar name<input type="text" size="18" data-in="payRepCal" data-i="${i}" data-k="name" value="${esc(c.name)}" placeholder="Teachers"></label><label>First period<input type="number" min="1" style="width:6em" data-in="payRepCal" data-i="${i}" data-k="from" value="${esc(c.from)}"></label><label>Last period<input type="number" min="1" style="width:6em" data-in="payRepCal" data-i="${i}" data-k="to" value="${esc(c.to)}"></label><button class="btn small" data-act="payRepDel" data-i="${i}">Remove</button></div>`).join('')}
  <div class="toolbar"><button class="btn" data-act="payRepAdd">Add a pay calendar</button></div>
  <div class="filters"><label>Balloon pay date<select data-in="payRepBalloon"><option value="">None</option>${r.periods.map((x) => `<option value="${esc(x.payDate)}"${r.balloon === x.payDate ? ' selected' : ''}>${esc(x.payDate)} (period ${x.no})</option>`).join('')}</select></label><span class="muted">The one pay date the summer (balloon) installments share. Pick it from the report's pay dates.</span></div>
  <div id="payrepchecks">${repChecks(p)}</div>` : ''}`;
}

// The pay calendars of a school pay schedule tab with their first and last period and pay dates.
function schedCalsHTML(s) {
  const by = new Map();
  for (const r of s.periods) for (const n of r.calendars || []) {
    const e = by.get(n) || { regular: [], summer: 0 };
    if (r.from) e.regular.push(r); else e.summer += 1;
    by.set(n, e);
  }
  if (!by.size) return '<p class="warn">No pay calendar columns were found on this tab (a column per calendar, marked 1 on its periods).</p>';
  return `<p>Pay calendars that will be added:</p><ul>${[...by].map(([n, e]) => {
    const a = e.regular[0], b = e.regular[e.regular.length - 1];
    return `<li><b>${esc(n)}</b>: ${a ? `periods ${esc(a.no)} to ${esc(b.no)} (${e.regular.length} periods), ${esc(a.from)} to ${esc(b.thru)}, last pay date ${esc(b.payDate)}` : 'no regular periods'}${e.summer ? `, plus ${e.summer} summer installment(s)` : ''}</li>`;
  }).join('')}</ul>`;
}

// A holiday's name, and with its group when it is only for one group, without repeating a group the name already ends with
// ("School Closed/Holiday (Teacher)" for the Teacher group).
const holName = (h) => String(h.note || '').trim();
const holLabel = (h) => {
  const n = holName(h);
  if (!h.group) return n;
  return n.toLowerCase().endsWith(`(${String(h.group).toLowerCase()})`) ? n : `${n} (${h.group})`.trim();
};

// "Only for": Everyone, or one of the school's contract types / pay calendars. A group read from a file that matches none of
// them is kept and marked, so it can be corrected.
function groupSel(setup, cur, attrs) {
  const opts = holidayGroups(setup);
  const known = !cur || opts.some((o) => o.toLowerCase() === cur.toLowerCase());
  return `<select ${attrs}><option value=""${cur ? '' : ' selected'}>Everyone</option>${opts.map((o) => `<option value="${esc(o)}"${cur && o.toLowerCase() === cur.toLowerCase() ? ' selected' : ''}>${esc(o)}</option>`).join('')}${known ? '' : `<option value="${esc(cur)}" selected>${esc(cur)} (matches no contract type)</option>`}</select>`;
}

function scheduleHTML(p) {
  const ps = p.setup.paySchedule;
  const found = p.sched.length
    ? `<div class="filters"><label>Pay schedule tab<select data-in="paySchedPick">${p.sched.map((x) => `<option value="${esc(x.sheet)}"${p.schedPick === x.sheet ? ' selected' : ''}>${esc(x.sheet)} (${esc(x.fiscalYear)})</option>`).join('')}</select></label>
    <button class="btn" data-act="payUseSched">Use this pay schedule</button></div>${(() => {
      const x = p.sched.find((s) => s.sheet === p.schedPick);
      return x ? `<p class="muted">${x.schedule.periods.length} rows, balloon pay date ${esc(x.schedule.balloonPayDate || 'none in the file (set it below after using it, if a calendar has one)')}, ${x.schedule.holidays.length} holidays.${x.schedule.warnings?.length ? ' ' + esc(x.schedule.warnings.map((w) => w.text || w).join(' ')) : ''}</p>${schedCalsHTML(x.schedule)}` : '';
    })()}`
    : '';
  const cur = ps.periods.length
    ? `<p>In use: <b>${ps.periods.length}</b> rows · pay calendars: ${esc(payCalendarNames(p.setup).join(', ') || 'none')} · ${ps.holidays.length} holidays.</p>
    <div class="filters"><label>Balloon pay date<input type="date" data-in="payBalloon" value="${esc(ps.balloonPayDate)}"></label><span class="muted">The one pay date the summer installments share. Choose it yourself if the file has more than one.</span></div>
    <div class="filters"><label class="chk"><input type="checkbox" data-in="payRound"${p.setup.rules?.roundDailyRate ? ' checked' : ''}> Round the daily rate to cents before multiplying by the days</label><span class="muted">Some schools' workbooks do (daily rate = salary / contract days, rounded to the cent); RGS's does not. It changes the prorated dollars.</span></div>
    <div class="filters"><label>Balloon date AptaFund asks for<select data-in="payBalloonRule"><option value="lastPeriodEnd"${(p.setup.rules?.balloonDate || 'lastPeriodEnd') === 'lastPeriodEnd' ? ' selected' : ''}>End of the last regular pay period</option><option value="balloonPayDate"${p.setup.rules?.balloonDate === 'balloonPayDate' ? ' selected' : ''}>The balloon pay date</option><option value="fixed"${p.setup.rules?.balloonDate === 'fixed' ? ' selected' : ''}>A set month and day</option></select></label>${p.setup.rules?.balloonDate === 'fixed' ? `<label>Month/day<input type="text" size="6" placeholder="5/31" data-in="payBalloonFixed" value="${esc(p.setup.rules?.balloonFixed || '')}"></label>` : ''}<span class="muted">Only for calendars with a balloon. RGS uses the end of the last regular period (5/31); another school may use another date.</span></div>
    <div class="filters"><label><input type="checkbox" data-in="payThrough"${p.setup.rules?.payThroughSchedule ? ' checked' : ''}> A contract that runs to the end of its calendar is paid over every pay period through the end of the pay schedule (not only the periods inside the contract dates)</label><span class="muted">Cesar Chavez and Gilbert do (a full-year contract is still paid through the summer pay dates); a contract that ends earlier stops at its own pay period. Leave it off for a school that stops at the contract end.</span></div>
    <div class="filters"><label>Periods per pay calendar<input type="number" min="0" step="1" style="width:5em" data-in="payRule" data-k="periodsPerYear" value="${esc(ps.rule?.periodsPerYear ?? '')}"></label><label>Pay days of the month<input type="text" style="width:8em" data-in="payRule" data-k="payDays" placeholder="10, 25" value="${esc((ps.rule?.payDays || []).join(', '))}"></label><span class="muted">Optional check for this school (RGS: 24 periods, paid on the 10th and 25th, the business day before when that is a weekend or holiday). A pay date that differs is a warning, not a stop. Leave empty for a school with another schedule.</span></div>
    <details><summary>Holidays (${ps.holidays.length}): which ones close the school</summary><div class="scroll"><table class="t"><thead><tr><th>Date</th><th>Holiday</th><th>School is open</th></tr></thead><tbody>${ps.holidays.map((h) => `<tr><td>${esc(h.date)}</td><td>${esc(holLabel(h))}</td><td><input type="checkbox" data-in="payHolOpen" data-date="${esc(h.date)}"${h.payOnly ? ' checked' : ''}></td></tr>`).join('')}</tbody></table></div><p class="muted">Every holiday moves a pay date to the business day before. Check "School is open" for a day that is only a payroll or bank holiday: employees work it, so it is not a school closure.</p></details>
    <div class="filters"><label>Exception pay dates<input type="text" style="width:26em" data-in="payRule" data-k="exceptions" placeholder="2026-12-18 winter break, 2027-03-26 spring break" value="${esc((ps.rule?.exceptions || []).map((e) => e.date + (e.note ? ' ' + e.note : '')).join(', '))}"></label><span class="muted">Pay dates that are right even though they break the rule, such as the last day of school before a break. Type each as year-month-day, then an optional note.</span></div>`
    : '<p class="muted">No pay schedule yet.</p>';
  const m = p.man || {};
  const hand = `<details${ps.periods.length ? '' : ' open'}><summary>No pay schedule file? Enter it by hand</summary>
  <p class="muted">Pay calendars are the groups of employees paid on the same dates (RGS has one per work calendar; other schools may have "Teachers" and "Admin", or one for everyone). Name them, then give the periods either by pasting them or by an even length. Entering periods again replaces the current ones; the holidays, pay rule and balloon date stay.</p>
  <div class="filters"><label>Pay calendar name(s), separated by commas<input type="text" size="30" data-in="payMan" data-k="cals" placeholder="Teachers, Admin" value="${esc(m.cals || '')}"></label></div>
  <div class="filters"><label>Paste one period per line: period start, period end, pay date (a line with only a pay date is a summer row)<textarea rows="5" cols="52" data-in="payMan" data-k="paste" placeholder="2026-07-01, 2026-07-15, 2026-07-24">${esc(m.paste || '')}</textarea></label><button class="btn" data-act="payManPaste">Use these periods</button></div>
  <div class="filters"><b>Or evenly spaced:</b> <label>Days per period<input type="number" min="1" style="width:5em" data-in="payMan" data-k="n" value="${esc(m.n ?? '14')}"></label><label>First period starts<input type="date" data-in="payMan" data-k="first" value="${esc(m.first || '')}"></label><label>First pay date<input type="date" data-in="payMan" data-k="pay" value="${esc(m.pay || '')}"></label><label>Periods<input type="number" min="1" style="width:5em" data-in="payMan" data-k="count" value="${esc(m.count ?? '26')}"></label><button class="btn" data-act="payManEvery">Build the periods</button></div>
  ${p.manMsg ? `<p class="${/could not|give|line \d|no /i.test(p.manMsg) ? 'warn' : 'muted'}">${esc(p.manMsg)}</p>` : ''}</details>
  <details><summary>Add a holiday or closure (${ps.holidays.length} on the list)</summary>
  <div class="filters"><label>Date<input type="date" data-in="payMan" data-k="holDate" value="${esc(m.holDate || '')}"></label><label>Name<input type="text" size="18" data-in="payMan" data-k="holNote" value="${esc(m.holNote || '')}" placeholder="Winter break"></label><label>Only for${groupSel(p.setup, m.holGroup || '', 'data-in="payMan" data-k="holGroup"')}</label><button class="btn" data-act="payHolAdd"${m.holDate ? '' : ' disabled'}>Add it</button></div>
  ${ps.holidays.length ? `<div class="scroll"><table class="t"><thead><tr><th>Date</th><th>Holiday or closure</th><th>Only for</th><th></th></tr></thead><tbody>${ps.holidays.map((h) => `<tr><td>${esc(h.date)}</td><td>${esc(holName(h))}</td><td>${groupSel(p.setup, h.group || '', `data-in="payHolGroup" data-date="${esc(h.date)}" data-group="${esc(h.group || '')}"`)}</td><td><button class="btn small" data-act="payHolDel" data-date="${esc(h.date)}" data-group="${esc(h.group || '')}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : ''}</details>`;
  return `<section class="panel"><h2>Pay schedule</h2>
  ${repHTML(p)}
  ${p.schedMsg ? `<p class="${/no pay schedule tab|could not/i.test(p.schedMsg) ? 'warn' : 'muted'}">${esc(p.schedMsg)}</p>` : ''}${found}${cur}${hand}</section>`;
}

// Positions: which contract type (work calendar, pay calendar, hours) each position the school hires has.
const normPos = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// The Master Positions report's Calendar and Contract Days pairs, each pointed at a contract type (confirmed once, saved in the setup).
function reportCalsHTML(p, listed) {
  const pairs = reportCalendars(listed);
  const types = p.setup.contractTypes;
  if (!pairs.length || !types.length) return '';
  const set = p.setup.rules?.positionCalendars || {};
  const how = { name: 'same name', 'pay calendar': 'same pay calendar name', days: 'same contract days' };
  const rows = pairs.map((x) => {
    const chosen = set[x.key] && types.some((t) => t.id === set[x.key]) ? set[x.key] : '';
    const sug = chosen ? null : suggestCalendarType(p.setup, x.calendar, x.days);
    const v = chosen || sug?.id || '';
    return `<tr><td>${esc(x.calendar || '(none)')}</td><td>${x.days ?? ''}</td><td>${x.titles.length} <span class="muted">(${esc(x.titles.slice(0, 3).join(', '))}${x.titles.length > 3 ? ', …' : ''})</span></td><td><select data-in="payPosCal" data-key="${esc(x.key)}"><option value="">Choose…</option>${types.map((t) => `<option value="${esc(t.id)}"${v === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select> ${chosen ? '<span class="muted">confirmed</span>' : sug ? `<span class="muted">suggested (${esc(how[sug.how])})</span>` : '<span class="warn notice">choose one</span>'}</td></tr>`;
  }).join('');
  return `<h3>Calendars in the Master Positions report</h3><p class="muted">The report gives each active position an AptaFund calendar and its contract days. One calendar can hold several day counts, so each pair below points to one contract type. Adding the school's positions uses these; choosing one here also fills positions already listed that have no contract type yet.</p>
  <div class="scroll"><table class="t"><thead><tr><th>Calendar in the report</th><th>Contract days</th><th>Active positions</th><th>Contract type</th></tr></thead><tbody>${rows}</tbody></table></div>
  ${pairs.some((x) => !(set[x.key] && types.some((t) => t.id === set[x.key])) && suggestCalendarType(p.setup, x.calendar, x.days)) ? '<div class="toolbar"><button class="btn" data-act="payPosCalOk">Confirm the suggested contract types</button> <span class="muted">Saves them with the setup, so they stay even if a contract type is renamed or its days change.</span></div>' : ''}`;
}

// The Job Name + Work Days pairs from the Employee Job With Allocation Details report already matched to a contract type
// (confirmed on Prorated salary at a final payout); each can be changed or forgotten here.
function jobTypesHTML(p) {
  const saved = savedJobTypes(p.setup);
  if (!saved.length) return '';
  const types = p.setup.contractTypes;
  const rows = saved.map((x) => `<tr><td>${esc(x.jobName)}</td><td class="num">${x.workDays ?? ''}</td><td><select data-in="payJobType" data-key="${esc(x.key)}"${x.ok ? '' : ' class="bad"'}><option value="">Choose…</option>${types.map((t) => `<option value="${esc(t.id)}"${x.typeId === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>${x.ok ? '' : ' <span class="bad">its contract type is gone: choose again</span>'}</td><td><button class="link" data-act="payJobTypeDel" data-key="${esc(x.key)}">Forget</button></td></tr>`).join('');
  return `<h3>Jobs in the Employee Job With Allocation Details report</h3><p class="muted">At a final payout read from that report, each Job Name and its Work Days point to one contract type, confirmed once. Change one here, or forget it to be asked again.</p>
  <div class="scroll"><table class="t"><thead><tr><th>Job Name</th><th class="num">Work Days</th><th>Contract type</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function positionsHTML(p) {
  const types = p.setup.contractTypes;
  const pos = p.setup.positions || [];
  const sel = (i, v) => `<select data-in="payPos" data-i="${i}" data-k="contractTypeId"><option value="">Choose…</option>${types.map((t) => `<option value="${esc(t.id)}"${v === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`;
  const listed = (PF.profiles[PF.active]?.positions || []);
  const missing = listed.filter((x) => x.active !== false).filter((x) => !pos.some((y) => normPos(y.title) === normPos(x.title)));
  const fromRep = (title) => listed.find((y) => normPos(y.title) === normPos(title));
  const repCol = listed.some((y) => y.calendar || y.contractDays != null);
  const rows = pos.map((x, i) => `<tr><td><input type="text" size="30" data-in="payPos" data-i="${i}" data-k="title" value="${esc(x.title)}"></td>${repCol ? `<td class="muted">${(() => { const y = fromRep(x.title); return y ? esc([y.calendar, y.contractDays].filter((v) => v != null && v !== '').join(', ')) : ''; })()}</td>` : ''}<td>${sel(i, x.contractTypeId)}</td><td><input type="number" min="0" step="0.25" style="width:5em" data-in="payPos" data-i="${i}" data-k="hoursPerDay" value="${x.hoursPerDay ?? ''}" placeholder="type's"></td><td><button class="btn" data-act="payPosDel" data-i="${i}">Remove</button></td></tr>`).join('');
  return `<section class="panel"><h2>Positions</h2><p class="muted">The positions this school hires, each with its contract type. A contract type carries the work calendar, pay calendar and hours per day; a position can have its own hours per day (leave empty to use the contract type's). In the calculator, choosing a position picks its contract type; you can still change it for one employee.</p>
  ${types.length ? '' : '<p class="warn">Add the work calendars first: each position points to a contract type.</p>'}
  ${rows ? `<div class="scroll"><table class="t"><thead><tr><th>Position</th>${repCol ? '<th>Report calendar, days</th>' : ''}<th>Contract type</th><th>Hours/day</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No positions yet.</p>'}
  <div class="filters"><label>New position<input type="text" size="30" data-in="payPosNew" data-k="title" value="${esc(p.posNew.title)}" placeholder="Special Education Teacher"></label><label>Contract type<select data-in="payPosNew" data-k="contractTypeId"><option value="">Choose…</option>${types.map((t) => `<option value="${esc(t.id)}"${p.posNew.contractTypeId === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label><button class="btn" data-act="payPosAdd"${p.posNew.title.trim() ? '' : ' disabled'}>Add position</button></div>
  <details><summary>Paste a list</summary><p class="muted">One position per line: the title, a comma or tab, then the contract type's name (for example <code>Math Teacher, Teacher</code>). A type name that does not match is left blank for you to choose.</p>
  <textarea data-in="payPosBulk" rows="5" cols="60">${esc(p.posBulk)}</textarea><div><button class="btn" data-act="payPosBulkGo"${p.posBulk.trim() ? '' : ' disabled'}>Add these positions</button></div></details>
  ${listed.length ? `<div class="filters"><label>Contract days in the report that mean another count<input type="text" size="14" data-in="payDayAlias" placeholder="191=190" value="${esc(dayAliasText(p.setup.rules?.dayAliases))}"></label><span class="muted">A Master Positions report may print 191 for what is a 190-day calendar. Used when the positions are added below.</span></div>
  <div id="payposcals">${reportCalsHTML(p, listed)}</div>
  <div class="toolbar"><button class="btn" data-act="payPosFromSchool"${missing.length ? '' : ' disabled'}>Add the school's positions (${missing.length} not here yet)</button> <span class="muted">From the Positions list on the Schools screen, each with the contract type its report calendar points to. Choose the rest by hand.</span></div>` : '<p class="muted">The Schools screen can hold the full list of positions (open a Master Position report there).</p>'}
  ${jobTypesHTML(p)}
  ${p.posMsg ? `<p class="muted">${esc(p.posMsg)}</p>` : ''}</section>`;
}

function fillersHTML(p) {
  const f = p.fill;
  const body = f
    ? (() => {
        const fields = f.kind === 'stipend' ? STIPEND_FIELDS : FILLER_FIELDS;
        const cols = p.setup.fillerColumns[f.kind] || {};
        const sug = suggestColumns(f.ws, f.kind, cols);
        const must = f.kind === 'stipend' ? ['name', 'description', 'salary'] : ['name', 'salary', 'start', 'end'];
        return `<p class="muted">${esc(f.name)}: ${sug.headers.length} headers${sug.missing.length ? '. <b>Still missing: ' + esc(sug.missing.map((k) => FIELD_LABEL[k] || k).join(', ')) + '</b>' : '. Every required field is matched.'}</p>
        <div class="scroll"><table class="t"><thead><tr><th>Field</th><th>Header in this school's file</th></tr></thead><tbody>${fields
          .map(
            (k) => `<tr><td>${esc(FIELD_LABEL[k] || k)}${must.includes(k) ? ' <span class="muted">(required)</span>' : ''}</td><td><select data-in="payFillCol" data-kind="${f.kind}" data-k="${esc(k)}"><option value="">${sug.matched[k] && !cols[k] ? esc(sug.matched[k]) + ' (matched by name)' : 'None'}</option>${sug.headers.map((h) => `<option${cols[k] === h ? ' selected' : ''}>${esc(h)}</option>`).join('')}</select></td></tr>`,
          )
          .join('')}</tbody></table></div>`;
      })()
    : '';
  return `<section class="panel"><h2>Contract and stipend fillers</h2><p class="muted">Every school's filler spreadsheet has its own headers. Choose a sample file and say which header holds each field; this is saved with the school's setup.</p>
  <div class="filters"><label>This file is a<select data-in="payFillKind"><option value="contract"${(f?.kind || 'contract') === 'contract' ? ' selected' : ''}>contract filler</option><option value="stipend"${f?.kind === 'stipend' ? ' selected' : ''}>stipend filler</option></select></label>
  <label class="btn">Choose a sample filler (.xlsx)…<input type="file" accept=".xlsx,.xlsm" data-in="payFillFile" hidden></label> ${fileState(p.fill?.name || '')}</div>
  <p class="muted">No filler or contract to upload? Download a blank one, type each employee's contract (or stipend) in it, and open it where the calculator asks for the contract. It uses this school's header names above where you have set them. Or type the contract straight into the calculator.</p>
  <div class="toolbar"><button class="btn" data-act="payFillBlank" data-kind="contract">Download a blank contract filler</button> <button class="btn" data-act="payFillBlank" data-kind="stipend">Download a blank stipend filler</button></div>${p.fillMsg ? `<p class="muted">${esc(p.fillMsg)}</p>` : ''}${body}</section>`;
}

function shareHTML(p) {
  const plan = p.plan;
  return `<section class="panel"><h2>Save and share</h2><p class="muted">Saved in this browser for ${esc(PF.profiles[PF.active]?.name || PF.active)}, ${esc(fyKey())}${p.isNew ? ' (not saved yet)' : ''}. The setup file has no employee information, so it can go on SharePoint for the rest of the team.</p>
  <div class="toolbar"><button class="btn" data-act="payExport">Download the setup file</button> <label class="btn">Open a setup file…<input type="file" accept=".json,application/json" data-in="payImportFile" hidden></label></div>
  ${p.msg ? `<p class="${/not|cannot|refus/i.test(p.msg) ? 'warn' : 'muted'}">${esc(p.msg)}</p>` : ''}
  ${plan ? `<div class="warn notice"><b>This file would replace the setup in this browser:</b><ul>${plan.diffs.map((d) => `<li>${esc(d)}</li>`).join('')}</ul><button class="btn" data-act="payImportOk">Replace it</button> <button class="btn" data-act="payImportNo">Cancel</button></div>` : ''}</section>`;
}

export function viewPayroll() {
  // the Load reports step runs this screen's file handlers too: then this screen is not on view and draws nothing
  if (UI.view && UI.view !== 'payroll') return;
  const p = pay();
  const school = PF.profiles[PF.active]?.name || PF.active;
  keepOpen($('#main'), usDates(`<header class="ph"><h1>Payroll setup</h1><p class="sub">${esc(school)} · ${esc(fyKey())}. The work calendars, pay schedule and filler headers the Prorated Salary Calculator uses for this school. Choose the school and year in the sidebar.</p></header>
  <div id="paychecks">${checksHTML(p)}</div>${calendarsHTML(p)}${scheduleHTML(p)}${positionsHTML(p)}${fillersHTML(p)}${shareHTML(p)}<div id="paygo">${goHTML(p)}</div>`));
}
const refresh = () => {
  persist();
  viewPayroll();
};
const buf = async (t) => new Uint8Array(await t.files[0].arrayBuffer());

const setGood = (p, keys) => {
  p.setup = { ...p.setup, rules: { ...(p.setup.rules || {}), goodChecks: keys } };
  if (!keys.length) delete p.setup.rules.goodChecks;
  persist();
  redrawChecks(p);
};
export const PAY_ACT = {
  payCheckOk: (t) => {
    const p = pay();
    const keys = p.setup.rules?.goodChecks || [];
    if (!keys.includes(t.dataset.key)) setGood(p, [...keys, t.dataset.key]);
  },
  payAddException: (t) => {
    const p = pay();
    const rule = { ...(p.setup.paySchedule.rule || {}) };
    const ex = rule.exceptions || [];
    if (!ex.some((e) => e.date === t.dataset.date)) rule.exceptions = [...ex, { date: t.dataset.date, note: '' }].sort((a, b) => a.date.localeCompare(b.date));
    p.setup = { ...p.setup, paySchedule: { ...p.setup.paySchedule, rule } };
    refresh();
  },
  payCheckUndo: (t) => {
    const p = pay();
    setGood(p, (p.setup.rules?.goodChecks || []).filter((k) => k !== t.dataset.key));
  },
  payApplyCals: () => {
    const p = pay();
    if (unconfirmed(p)) return;
    let s = p.setup;
    const res = [];
    for (const r of p.reads) {
      const x = applyCalendarTab(s, r, s.colorMap);
      s = x.setup;
      res.push({ sheet: r.sheet, total: x.total, problems: x.problems.length, months: x.months });
    }
    p.setup = withClosures(s);
    p.calResult = res;
    p.calMsg = `Built ${res.length} calendar(s). How each one ties to the counts typed on the sheet is below.`;
    refresh();
  },
  payCtDel: (t) => {
    const p = pay();
    p.setup = withClosures(removeContractType(p.setup, t.dataset.id));
    refresh();
  },
  payFlip: (t) => {
    const p = pay();
    p.setup = flipDay(p.setup, t.dataset.id, t.dataset.date);
    persist();
    viewPayroll();
  },
  payMarkGo: () => {
    const p = pay();
    const m = p.mark;
    if (!m.type || !m.date) return;
    const r = m.type === 'all' ? markRangeMany(p.setup, 'all', m.date, m.to, m.kind, m.note.trim()) : markRange(p.setup, m.type, m.date, m.to, m.kind, m.note.trim());
    p.setup = withClosures(r.setup);
    const name = m.type === 'all' ? 'every contract type' : p.setup.contractTypes.find((c) => c.id === m.type)?.name || m.type;
    p.calMsg = r.count ? `${r.count} day(s) in ${name} are now "${m.kind}"${m.note.trim() ? ' (' + m.note.trim() + ')' : ''}.` : 'Nothing was changed: that range holds only weekend days.';
    refresh();
  },
  payTplDownload: () => {
    const p = pay();
    const s = p.setup;
    const types = s.contractTypes.map((c) => ({ name: c.name, declaredDays: c.declaredDays, hoursPerDay: c.hoursPerDay, payCalendar: c.payCalendar }));
    const calendars = Object.fromEntries(s.contractTypes.map((c) => [c.name, s.calendars[c.id]]).filter(([, v]) => v));
    const wb = buildTemplateWorkbook({ fiscalYear: fyKey(), schoolName: PF.profiles[PF.active]?.name || '', types, calendars });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `${PF.active}-work-calendar-template-${fyKey()}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  payFillBlank: (t) => {
    const kind = t.dataset.kind === 'stipend' ? 'stipend' : 'contract';
    const wb = buildFillerTemplate(kind, pay().setup.fillerColumns[kind] || {});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `${PF.active}-blank-${kind}-filler-${fyKey()}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  payPosAdd: () => {
    const p = pay();
    p.setup = setPositions(p.setup, [...(p.setup.positions || []), p.posNew]);
    p.posNew = { title: '', contractTypeId: '' };
    p.posMsg = '';
    refresh();
  },
  payPosDel: (t) => {
    const p = pay();
    p.setup = setPositions(p.setup, (p.setup.positions || []).filter((_, i) => i !== +t.dataset.i));
    refresh();
  },
  payJobTypeDel: (t) => {
    const p = pay();
    p.setup = setJobType(p.setup, t.dataset.key, '');
    persist();
    refresh();
  },
  payPosCalOk: () => {
    const p = pay();
    const map = { ...(p.setup.rules?.positionCalendars || {}) };
    for (const x of reportCalendars(PF.profiles[PF.active]?.positions || [])) {
      if (map[x.key] && p.setup.contractTypes.some((t) => t.id === map[x.key])) continue;
      const s = suggestCalendarType(p.setup, x.calendar, x.days);
      if (s) map[x.key] = s.id;
    }
    p.setup = { ...p.setup, rules: { ...(p.setup.rules || {}), positionCalendars: map } };
    persist();
    refresh();
  },
  payPosFromSchool: () => {
    const p = pay();
    const have = (p.setup.positions || []);
    // an inactive position (the report's Status) is left out; the contract type is the one whose contract days equal the position's
    const add = (PF.profiles[PF.active]?.positions || []).filter((x) => x.active !== false && !have.some((y) => normPos(y.title) === normPos(x.title))).map((x) => {
      const hit = typeForReportPosition(p.setup, x);
      // a stipend position is a job that must not count: 0.10 hours per day whatever the report says
      const hrs = /^stipends?\b/i.test(x.title.trim()) ? 0.1 : x.hoursPerDay;
      return { title: x.title, contractTypeId: hit?.id || '', ...(hrs != null ? { hoursPerDay: hrs } : {}) };
    });
    p.setup = setPositions(p.setup, [...have, ...add]);
    const matched = add.filter((x) => x.contractTypeId).length;
    p.posMsg = `Added ${add.length} position(s) from the school's list; ${matched} got a contract type from their report calendar and contract days${add.length - matched ? `, ${add.length - matched} need one chosen` : ''}.`;
    persist();
    refresh();
  },
  payPosBulkGo: () => {
    const p = pay();
    const norm = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const add = [];
    let blank = 0;
    for (const line of p.posBulk.split(/\r?\n/)) {
      const [title, type] = line.split(/\t|,/).map((x) => x.trim());
      if (!title) continue;
      const hit = p.setup.contractTypes.find((c) => norm(c.name) === norm(type) || norm(c.id) === norm(type));
      if (!hit) blank++;
      add.push({ title, contractTypeId: hit?.id || '' });
    }
    p.setup = setPositions(p.setup, [...(p.setup.positions || []), ...add]);
    p.posMsg = `Added ${add.length} position(s)${blank ? `; ${blank} have no contract type yet` : ''}.`;
    p.posBulk = '';
    refresh();
  },
  payManPaste: () => manPeriods(parsePeriodsText(pay().man?.paste)),
  payManEvery: () => {
    const m = pay().man || {};
    manPeriods(everyNDays(m.n ?? 14, m.first, m.pay, m.count ?? 26));
  },
  payHolAdd: () => {
    const p = pay(), m = p.man || {};
    p.setup = addHoliday(p.setup, m.holDate, m.holNote || '', m.holGroup || '');
    p.man = { ...m, holDate: '', holNote: '' };
    persist();
    viewPayroll();
  },
  payHolDel: (t) => {
    const p = pay();
    p.setup = removeHoliday(p.setup, t.dataset.date, t.dataset.group || '');
    persist();
    viewPayroll();
  },
  payNewType: () => {
    const p = pay();
    const no = p.newOpts || {};
    const num = (v) => (v === '' || v == null ? null : Number(v));
    const r = newManualType(p.setup, p.newType, weekdaysOfYear(fyKey()), { declaredDays: num(no.declaredDays), firstDay: no.firstDay, lastDay: no.lastDay, hoursPerDay: num(no.hoursPerDay), payCalendar: no.payCalendar, useClosures: !!no.useClosures, workWeek: [1, 2, 3, 4, 5].filter((v) => no['wk' + v] !== false) });
    if (r.error) p.tplMsg = r.error;
    else {
      p.setup = withClosures(r.setup);
      const want = num(no.declaredDays);
      const left = want == null ? '' : r.workDays === want ? ' That matches the contract days.' : r.workDays > want ? ` The type says ${want}, so mark ${r.workDays - want} more day(s) as closed or not a work day below.` : ` The type says ${want}, so ${want - r.workDays} day(s) too many are closed; mark some as work days.`;
      p.tplMsg = `Added "${p.newType.trim()}" with ${r.workDays} work days${r.closedFromList ? ` (${r.closedFromList} closed from the school's closure list)` : ''}.${left}${want == null ? ' Set its contract days in the table.' : ''}`;
      p.newType = '';
      p.newOpts = { ...no, declaredDays: '' };
    }
    refresh();
  },
  payRepAdd: () => {
    const p = pay();
    p.rep.cals.push({ name: '', from: '', to: '' });
    viewPayroll();
  },
  payRepDel: (t) => {
    const p = pay();
    p.rep.cals.splice(+t.dataset.i, 1);
    viewPayroll();
  },
  payRepUse: () => {
    const p = pay();
    const r = p.rep;
    if (!r?.periods?.length || checkPayCalendars(r.periods, r.cals).some((x) => x.level === 'stop')) return;
    p.setup = applyPayPeriods(p.setup, r.periods, r.cals, r.balloon);
    r.msg = `Using ${r.periods.length} pay periods${r.balloon ? `, balloon pay date ${r.balloon}` : ''}.`;
    refresh();
  },
  payUseSched: () => {
    const p = pay();
    const x = p.sched.find((s) => s.sheet === p.schedPick);
    if (!x) return;
    p.setup = applyPaySchedule(p.setup, x.schedule);
    p.schedMsg = `Using "${x.sheet}": its pay calendars were added (${payCalendarNames(p.setup).join(', ')}).`;
    p.sched = [];
    refresh();
  },
  payExport: () => {
    const p = pay();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportSetup(p.setup)], { type: 'application/json' }));
    a.download = `${PF.active}-payroll-setup-${fyKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  payImportOk: () => {
    const p = pay();
    if (!p.plan) return;
    p.setup = p.plan.setup;
    p.plan = null;
    p.msg = 'Replaced with the file you opened.';
    p.reads = [];
    refresh();
  },
  payImportNo: () => {
    pay().plan = null;
    pay().msg = 'Nothing was changed.';
    viewPayroll();
  },
};

// A school pay schedule workbook was read: offer its tabs, the current fiscal year first.
function pickSched(p, tabs, fileName) {
  p.sched = tabs;
  const mine = tabs.find((x) => x.fiscalYear === fyKey());
  p.schedPick = (mine || tabs[0]).sheet;
  p.schedMsg = `Read the pay schedule workbook ${fileName}: ${tabs.length} year tab(s). ${mine ? `Found ${fyKey()} ("${mine.sheet}").` : `${fyKey()} is not in this file; pick a tab.`} Check the pay calendars below, then choose "Use this pay schedule".`;
}

function manPeriods(r) {
  const p = pay();
  const names = String(p.man?.cals || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!names.length) p.manMsg = 'Give at least one pay calendar name first.';
  else if (r.problems.length) p.manMsg = r.problems.slice(0, 4).map((x) => x.text).join(' ');
  else if (!r.periods.length) p.manMsg = 'No periods were found.';
  else {
    p.setup = setManualPeriods(p.setup, names, r.periods);
    p.manMsg = `Using ${r.periods.length} period(s) for ${names.join(', ')}.`;
    persist();
  }
  viewPayroll();
}
export const PAY_IN = {
  payRepFile: async (t) => {
    const p = pay();
    const f = t.files?.[0];
    if (!f) return;
    p.schedMsg = '';
    p.sched = [];
    p.repFile = f.name;
    try {
      // A school's pay schedule workbook (a tab per fiscal year with a column per pay calendar) brings its calendars along.
      const tabs = readPayScheduleWorkbook(XLSX.read(await buf(t), PAY_OPTS));
      if (tabs.length) {
        p.rep = null;
        pickSched(p, tabs, f.name);
        viewPayroll();
        return;
      }
    } catch (e) { /* not a workbook this reader knows; try the AptaFund report below */ }
    try {
      const r = await readPayPeriodsFile(f);
      const cals = calendarRanges(p.setup);
      p.rep = { periods: r.periods, cals: cals.length ? cals : [{ name: '', from: '', to: '' }], balloon: p.setup.paySchedule?.balloonPayDate && r.periods.some((x) => x.payDate === p.setup.paySchedule.balloonPayDate) ? p.setup.paySchedule.balloonPayDate : '',
        msg: r.periods.length ? `Read ${r.periods.length} pay periods from ${f.name}${r.school ? ` (${r.school}${r.cycle ? ', ' + r.cycle : ''})` : ''}. ${r.warnings.join(' ')}` : r.warnings.join(' ') };
    } catch (e) {
      p.rep = { periods: [], cals: [], balloon: '', msg: `No pay periods could be read from ${f.name}: ${e.message || e}` };
    }
    viewPayroll();
  },
  payRepCal: (t) => {
    const p = pay();
    p.rep.cals[+t.dataset.i][t.dataset.k] = t.dataset.k === 'name' ? t.value : t.value === '' ? '' : Number(t.value);
    const el = $('#payrepchecks');
    if (el) el.innerHTML = usDates(repChecks(p));
  },
  payRepBalloon: (t) => {
    pay().rep.balloon = t.value;
  },
  payCalFile: async (t) => {
    const p = pay();
    if (!t.files?.[0]) return;
    p.calResult = null;
    try {
      const wb = XLSX.read(await buf(t), CAL_OPTS);
      const reads = readCalendarWorkbook(wb);
      if (!reads.length) {
        p.calMsg = 'No calendar tabs were found in that file (a calendar tab has the weekday header Su Mo Tu...). Nothing was loaded.';
      } else {
        p.reads = reads;
        p.calFile = t.files[0].name;
        p.setup = { ...p.setup, colorMap: colorMapFor(reads, p.setup.colorMap) };
        p.calMsg = `Read ${reads.length} calendar tab(s). Confirm what each color means, then build the calendars.`;
      }
    } catch (e) {
      p.calMsg = 'That file could not be read as a workbook.';
    }
    refresh();
  },
  payColor: (t) => {
    const p = pay();
    const k = t.dataset.rgb;
    p.setup = { ...p.setup, colorMap: { ...p.setup.colorMap, [k]: { ...p.setup.colorMap[k], kind: t.value, confirmed: false } } };
    refresh();
  },
  payColorOk: (t) => {
    const p = pay();
    const k = t.dataset.rgb;
    p.setup = { ...p.setup, colorMap: { ...p.setup.colorMap, [k]: { ...p.setup.colorMap[k], confirmed: t.checked } } };
    refresh();
  },
  payCt: (t) => {
    const p = pay();
    const k = t.dataset.k;
    const v = k === 'adminDays' ? t.checked : k === 'declaredDays' || k === 'hoursPerDay' ? (t.value === '' ? null : Number(t.value)) : t.value;
    p.setup = setContractType(p.setup, t.dataset.id, { [k]: v });
    persist();
    const c = $('#paychecks');
    if (c) c.innerHTML = usDates(checksHTML(p));
    if (k === 'payCalendar' || k === 'adminDays') return viewPayroll();
    // typed boxes: update what depends on them in place, so the box keeps its focus while the number is typed
    if (k === 'declaredDays') {
      // the count with the admin days left out is the declared days: untick "Admin contract days count" for this type
      const next = proposeAdminDays(p.setup, t.dataset.id);
      if (next !== p.setup) {
        p.setup = next;
        persist();
        const cb = document.querySelector(`input[data-in="payCt"][data-k="adminDays"][data-id="${t.dataset.id.replace(/"/g, '')}"]`);
        if (cb) cb.checked = false;
        const now = p.setup.contractTypes.find((x) => x.id === t.dataset.id);
        for (const f of ['firstDay', 'lastDay']) { const el = [...document.querySelectorAll(`input[data-in="payCt"][data-k="${f}"]`)].find((x) => x.dataset.id === t.dataset.id); if (el) el.value = now?.[f] || ''; }
        if (c) c.innerHTML = usDates(checksHTML(p));
      }
      const ct = p.setup.contractTypes.find((x) => x.id === t.dataset.id);
      const total = calendarTotal(p.setup.calendars[t.dataset.id]);
      const bad = ct?.declaredDays != null && total !== Number(ct.declaredDays);
      const cell = [...document.querySelectorAll('td[data-days]')].find((x) => x.dataset.days === t.dataset.id);
      if (cell) { cell.className = `num${bad ? ' bad' : ''}`; cell.textContent = `${total}${bad ? ' ≠' : ''}`; }
      const pc = $('#payposcals');
      if (pc) pc.innerHTML = usDates(reportCalsHTML(p, PF.profiles[PF.active]?.positions || []));
    }
  },
  payMark: (t) => {
    const mk = pay().mark;
    mk[t.dataset.k] = t.value;
    if (t.dataset.k === 'type' || t.dataset.k === 'kind') return viewPayroll();
    // a date being typed: only the button changes, so the box keeps its focus
    const b = document.querySelector('[data-act="payMarkGo"]');
    if (b) { b.disabled = !(mk.type && mk.date); b.textContent = `Mark ${mk.to ? 'these days' : 'the day'}`; }
  },
  payMan: (t) => {
    const p = pay();
    p.man = { ...(p.man || {}), [t.dataset.k]: t.value };
    if (t.dataset.k === 'holDate') { const b = document.querySelector('[data-act="payHolAdd"]'); if (b) b.disabled = !t.value; } // enables the Add button; no redraw, so the date keeps its focus
  },
  payNewOpt: (t) => {
    const p = pay();
    p.newOpts = { ...(p.newOpts || {}), [t.dataset.k]: t.type === 'checkbox' ? t.checked : t.value };
  },
  payNewType: (t) => {
    pay().newType = t.value;
  },
  payJobType: (t) => {
    const p = pay();
    p.setup = setJobType(p.setup, t.dataset.key, t.value);
    persist();
    refresh();
  },
  payPosCal: (t) => {
    const p = pay();
    const rules = { ...(p.setup.rules || {}) };
    const map = { ...(rules.positionCalendars || {}) };
    if (t.value) map[t.dataset.key] = t.value; else delete map[t.dataset.key];
    p.setup = { ...p.setup, rules: { ...rules, positionCalendars: map } };
    // positions already listed with no contract type, whose report calendar is this pair, take it
    const listed = PF.profiles[PF.active]?.positions || [];
    let n = 0;
    const pos = (p.setup.positions || []).map((x) => {
      if (x.contractTypeId || !t.value) return x;
      const src = listed.find((y) => normPos(y.title) === normPos(x.title));
      if (!src || calKey(src.calendar, src.contractDays) !== t.dataset.key) return x;
      n += 1;
      return { ...x, contractTypeId: t.value };
    });
    if (n) p.setup = setPositions(p.setup, pos);
    p.posMsg = n ? `${n} position(s) already listed took this contract type.` : '';
    persist();
    refresh();
  },
  payDayAlias: (t) => {
    const p = pay();
    p.setup = { ...p.setup, rules: { ...(p.setup.rules || {}), dayAliases: parseDayAliases(t.value) } };
    persist();
    // the suggestions by contract days use the aliases; redraw only the table so the box keeps its focus
    const el = $('#payposcals');
    if (el) el.innerHTML = usDates(reportCalsHTML(p, PF.profiles[PF.active]?.positions || []));
  },
  payPos: (t) => {
    const p = pay();
    p.setup = setPositions(p.setup, (p.setup.positions || []).map((x, i) => (i === +t.dataset.i ? { ...x, [t.dataset.k]: t.dataset.k === 'hoursPerDay' ? (t.value === '' ? null : Number(t.value)) : t.value } : x)));
    persist();
    redrawChecks(p);
  },
  payPosNew: (t) => {
    const p = pay();
    p.posNew = { ...p.posNew, [t.dataset.k]: t.value };
    if (t.dataset.k === 'title') document.querySelector('[data-act="payPosAdd"]').disabled = !t.value.trim();
  },
  payPosBulk: (t) => {
    const p = pay();
    p.posBulk = t.value;
    document.querySelector('[data-act="payPosBulkGo"]').disabled = !t.value.trim();
  },
  payTplFile: async (t) => {
    const p = pay();
    if (!t.files?.[0]) return;
    try {
      const r = readTemplateWorkbook(XLSX.read(await buf(t), TEMPLATE_READ_OPTS), { fiscalYear: fyKey() });
      if (!r) p.tplMsg = 'No calendar tabs were found in that file (each contract type needs a tab with Date and Kind columns). Nothing was loaded.';
      else {
        p.setup = applyTemplateTypes(p.setup, r.types);
        p.tplMsg = `Loaded ${r.types.map((t) => `${t.name}: ${t.counts.instructional + t.counts['non-instructional'] + t.counts.admin} work days`).join('; ')}.${r.problems.length ? ' ' + r.problems.length + ' problem(s): ' + r.problems.slice(0, 5).map((x) => x.text).join(' ') + (r.problems.length > 5 ? ' (and more)' : '') : ''}`;
      }
    } catch (e) {
      p.tplMsg = 'That file could not be read as a workbook.';
    }
    refresh();
  },
  paySchedPick: (t) => {
    pay().schedPick = t.value;
    viewPayroll();
  },
  payBalloonRule: (t) => {
    const p = pay();
    p.setup = { ...p.setup, rules: { ...(p.setup.rules || {}), balloonDate: t.value } };
    persist();
    viewPayroll();
  },
  payThrough: (t) => {
    const p = pay();
    p.setup = { ...p.setup, rules: { ...(p.setup.rules || {}), payThroughSchedule: !!t.checked } };
    persist();
    viewPayroll();
  },
  payBalloonFixed: (t) => {
    const p = pay();
    p.setup = { ...p.setup, rules: { ...(p.setup.rules || {}), balloonFixed: t.value.trim() } };
    persist();
  },
  payRound: (t) => {
    const p = pay();
    p.setup = { ...p.setup, rules: { ...(p.setup.rules || {}), roundDailyRate: !!t.checked } };
    persist();
    $('#paychecks').innerHTML = usDates(checksHTML(p));
  },
  payHolGroup: (t) => {
    const p = pay();
    p.setup = setHolidayGroup(p.setup, t.dataset.date, t.dataset.group, t.value);
    refresh();
  },
  payHolOpen: (t) => {
    const p = pay();
    p.setup = setHolidayPayOnly(p.setup, t.dataset.date, t.checked);
    persist();
    viewPayroll();
  },
  payRule: (t) => {
    const p = pay();
    const rule = { ...(p.setup.paySchedule.rule || {}) };
    if (t.dataset.k === 'periodsPerYear') rule.periodsPerYear = t.value === '' ? 0 : Number(t.value);
    else if (t.dataset.k === 'exceptions') rule.exceptions = t.value.split(/[,;\n]+/).map((x) => x.trim().match(/^(\d{4}-\d{2}-\d{2})\s*(.*)$/)).filter(Boolean).map((m) => ({ date: m[1], note: m[2] }));
    else rule.payDays = t.value.split(/[ ,;]+/).map(Number).filter((n) => n >= 1 && n <= 31);
    const empty = !(rule.periodsPerYear > 0) && !(rule.payDays || []).length && !(rule.exceptions || []).length;
    const { rule: _old, ...rest } = p.setup.paySchedule;
    p.setup = { ...p.setup, paySchedule: empty ? rest : { ...rest, rule } };
    persist();
    $('#paychecks').innerHTML = usDates(checksHTML(p));
  },
  payBalloon: (t) => {
    const p = pay();
    p.setup = { ...p.setup, paySchedule: { ...p.setup.paySchedule, balloonPayDate: t.value } };
    persist();
    $('#paychecks').innerHTML = usDates(checksHTML(p));
  },
  payFillKind: (t) => {
    const p = pay();
    if (p.fill) p.fill.kind = t.value;
    viewPayroll();
  },
  payFillFile: async (t) => {
    const p = pay();
    if (!t.files?.[0]) return;
    try {
      const wb = XLSX.read(await buf(t), { cellDates: true });
      const kind = $('select[data-in="payFillKind"]')?.value || 'contract';
      const pick = wb.SheetNames.find((n) => suggestColumns(wb.Sheets[n], kind, p.setup.fillerColumns[kind]).headerRow > 0) || wb.SheetNames[0];
      p.fill = { kind, name: `${t.files[0].name} (${pick})`, ws: wb.Sheets[pick] };
      p.fillMsg = '';
    } catch (e) {
      p.fill = null;
      p.fillMsg = 'That file could not be read as a workbook.';
    }
    viewPayroll();
  },
  payFillCol: (t) => {
    const p = pay();
    const kind = t.dataset.kind;
    const cols = { ...(p.setup.fillerColumns[kind] || {}) };
    if (t.value) cols[t.dataset.k] = t.value;
    else delete cols[t.dataset.k];
    p.setup = { ...p.setup, fillerColumns: { ...p.setup.fillerColumns, [kind]: cols } };
    refresh();
  },
  payImportFile: async (t) => {
    const p = pay();
    if (!t.files?.[0]) return;
    const r = parseSetupFile(await t.files[0].text(), { schoolId: PF.active, fiscalYear: fyKey() });
    if (!r.ok) {
      p.msg = r.error;
      p.plan = null;
    } else {
      p.plan = { setup: r.setup, diffs: compareSetups(p.isNew ? null : p.setup, r.setup) };
      p.msg = '';
    }
    viewPayroll();
  },
};
