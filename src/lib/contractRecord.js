// One employee contract as the Prorated Salary Calculator uses it, however it arrived: typed by hand, a row of the school's
// contract filler, or an executed PDF read as text. Every field remembers where it came from, so the printed support can say
// "entered by hand" and nothing typed is mistaken for something read from a file. Pure: no DOM, no storage.
import { roundCents } from './prorate.js';
import { positionType } from './payrollSetup.js';

export const SOURCES = ['hand', 'filler', 'pdf'];
export const FIELDS = ['name', 'position', 'contractTypeId', 'salary', 'fte', 'start', 'end', 'workDays', 'hoursPerDay', 'installments', 'firstInstall', 'lines'];
export const FIELD_LABEL = {
  name: 'Employee name', position: 'Position', contractTypeId: 'Contract type', salary: 'Full-year salary', fte: 'FTE', start: 'Contract start date', end: 'Contract end date',
  workDays: 'Contract days', hoursPerDay: 'Hours per day', installments: 'Number of installments', firstInstall: 'First installment date', lines: 'Account codes',
};

export function newContract() {
  return { name: '', position: '', contractTypeId: '', salary: null, fte: 1, start: '', end: '', workDays: null, hoursPerDay: null, installments: null, firstInstall: '', lines: [{ code: '', percent: 100 }], source: {} };
}
// Set one field and remember how it got there.
export function setField(c, key, value, source = 'hand') {
  return { ...c, [key]: value, source: { ...c.source, [key]: source } };
}

// A suggestion for which contract type a filler's "Calendar" label (Teacher, Admin, Director) or contract days mean.
// Only a suggestion: the screen shows it and the user confirms. Returns { id, how } or null.
export function suggestType(setup, label, workDays) {
  const types = setup.contractTypes || [];
  const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const byName = types.filter((t) => label && (norm(t.name) === norm(label) || norm(t.id) === norm(label)));
  if (byName.length === 1) return { id: byName[0].id, how: 'name' };
  const byDays = types.filter((t) => workDays != null && Number(t.declaredDays) === Number(workDays));
  if (byDays.length === 1) return { id: byDays[0].id, how: 'days' };
  return null;
}

// A row of the school's contract filler (contractFiller.readContractFiller) as a contract. Nothing is invented: what the row
// does not hold stays empty for the user.
export function fromFiller(e, setup) {
  let c = newContract();
  const put = (k, v) => { if (v != null && v !== '') c = setField(c, k, v, 'filler'); };
  put('name', e.name); put('position', e.position); put('salary', e.salary); put('fte', e.fte); put('start', e.start); put('end', e.end);
  put('workDays', e.workDays); put('hoursPerDay', e.hoursPerDay); put('installments', e.installments); put('firstInstall', e.firstInstall);
  if (e.lines?.length) {
    const total = e.lines.reduce((s, l) => s + (l.fte || 0), 0);
    c = setField(c, 'lines', e.lines.map((l) => ({ code: l.code, percent: total > 0 && l.fte != null ? roundCents((l.fte / total) * 10000) / 100 : e.lines.length === 1 ? 100 : null })), 'filler');
  }
  const byPosition = positionType(setup, e.position); // the school's own list of positions comes first
  if (byPosition) c = { ...setField(c, 'contractTypeId', byPosition, 'setup'), typeSuggestion: 'position' };
  const s = byPosition ? null : suggestType(setup, e.calendar, e.workDays);
  if (s) c = { ...c, contractTypeId: s.id, source: { ...c.source, contractTypeId: 'filler' }, typeSuggestion: s.how };
  return c;
}

// The text-PDF contract's fields (contractPdf.readContractLines). The PDF states the prorated salary, not the full-year one,
// so the salary is NOT taken from it: the full-year salary is always typed or comes from the filler.
export function fromPdf(read) {
  let c = newContract();
  const f = read.fields || {};
  const put = (k, v) => { if (v != null && v !== '') c = setField(c, k, v, 'pdf'); };
  put('name', f.name?.value); put('start', f.start?.value); put('end', f.end?.value); put('workDays', f.workDays?.value);
  put('installments', f.installments?.value); put('firstInstall', f.firstInstall?.value);
  if (f.lines?.value?.length) {
    c = setField(c, 'lines', f.lines.value.map((l) => ({ code: l.code, percent: l.percent })), 'pdf');
    if (f.lines.value[0].title) c = setField(c, 'position', f.lines.value[0].title, 'pdf');
    // a contract that states no FTE per line (the "This contract begins" layout) leaves the FTE for the user
    if (f.lines.value.some((l) => Number(l.fte) > 0)) c = setField(c, 'fte', Math.round(f.lines.value.reduce((s, l) => s + (l.fte || 0), 0) * 10000) / 10000, 'pdf');
  }
  if (f.salary?.value != null) c.statedSalary = { amount: f.salary.value, prorated: !!f.salaryIsProrated?.value }; // shown for comparison only
  // Cesar Chavez's Licensed School contracts and Gordon Bernell's Certified Administrator contract state the salary itself
  // (the base salary, without the stipends; or "prorated salary", the contract's own prorated total) and Cesar Chavez's the FTE
  if (read.kind === 'licensed' || read.kind === 'administrator') {
    put('position', f.position?.value); put('hoursPerDay', f.hoursPerDay?.value);
    if (Number(f.fte?.value) > 0) put('fte', Number(f.fte.value));
    if (f.salary?.value != null) { put('salary', f.salary.value); if (f.salaryIsProrated?.value) c.salaryProrated = true; }
  }
  return c;
}

const iso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const chk = (level, id, text) => ({ level, id, text });

// Checks before a contract is used. 'stop' means it cannot be used yet. isCode(code) is the school's account code check (optional).
export function validateContract(c, setup, { isCode } = {}) {
  const out = [];
  const type = (setup.contractTypes || []).find((t) => t.id === c.contractTypeId);
  if (!String(c.name || '').trim()) out.push(chk('stop', 'name', 'Type the employee name.'));
  if (!(Number(c.salary) > 0)) out.push(chk('stop', 'salary', 'Type the full-year salary (the daily rate always uses the full-year salary).'));
  if (!(Number(c.fte) > 0 && Number(c.fte) <= 1)) out.push(chk('stop', 'fte', 'FTE must be more than 0 and no more than 1.'));
  if (!c.contractTypeId) out.push(chk('stop', 'type', 'Choose the contract type (it sets the work calendar and the pay calendar).'));
  else if (!type) out.push(chk('stop', 'type-unknown', `Contract type "${c.contractTypeId}" is not in this school's payroll setup.`));
  if (!iso(c.start)) out.push(chk('stop', 'start', 'Type the contract start date.'));
  if (!iso(c.end)) out.push(chk('stop', 'end', 'Type the contract end date.'));
  if (iso(c.start) && iso(c.end) && c.end < c.start) out.push(chk('stop', 'dates-order', 'The end date is before the start date.'));
  if (type) {
    if (iso(c.start) && iso(type.firstDay) && c.start < type.firstDay) out.push(chk('warn', 'before-window', `The start date is before this contract type's first day (${type.firstDay}).`));
    if (iso(c.end) && iso(type.lastDay) && c.end > type.lastDay) out.push(chk('warn', 'after-window', `The end date is after this contract type's last day (${type.lastDay}).`));
    // a job read from AptaFund's report holds its own Work Days (fewer for a job that started or ends mid-year): checked against the calendar in the calculation instead
    if (!c.fromJob && c.workDays != null && type.declaredDays != null && Number(c.workDays) !== Number(type.declaredDays))
      out.push(chk('warn', 'days-differ', `The contract says ${c.workDays} days but ${type.name} is ${type.declaredDays} days in this school's setup. The setup's days are used; check which is right.`));
  }
  const lines = (c.lines || []).filter((l) => l.code || l.percent);
  if (!lines.length || !lines.every((l) => l.code)) out.push(chk('stop', 'codes', 'Type at least one account code, and a code for every line.'));
  else {
    const total = lines.reduce((s, l) => s + (Number(l.percent) || 0), 0);
    // AptaFund's report can show a job split over codes as 99.99% (each percentage rounded to 2 places); the cents still add up
    if (Math.abs(total - 100) > (c.fromJob ? 0.02 : 0.005)) out.push(chk('stop', 'percent', `The account code percents add up to ${total}, not 100.`));
    if (isCode) for (const l of lines) if (!isCode(l.code)) out.push(chk('warn', 'code-format', `"${l.code}" does not fit this school's account code layout.`));
  }
  if (c.installments != null && c.installments !== '' && !(Number(c.installments) >= 1)) out.push(chk('stop', 'installments', 'The number of installments must be 1 or more.'));
  if (c.statedSalary && Number(c.salary) > 0) {
    const s = c.statedSalary;
    if (s.prorated && !c.salaryProrated && Math.abs(s.amount - c.salary) <= 1) out.push(chk('warn', 'salary-is-prorated', `The salary typed (${c.salary}) is the contract's own prorated salary, not a full-year salary. Tick "The salary is the contract's prorated total", or type the full-year salary.`));
    if (!s.prorated && Math.abs(s.amount - c.salary) > 0.5) out.push(chk('warn', 'salary-differs', `The contract states ${s.amount} but the full-year salary typed is ${c.salary}.`));
  }
  return out;
}
export const contractIsUsable = (c, setup, opts) => !validateContract(c, setup, opts).some((x) => x.level === 'stop');
// Which fields were typed by hand, for the printed support ("entered by hand").
export const handFields = (c) => FIELDS.filter((k) => c.source?.[k] === 'hand' && (k === 'lines' ? (c.lines || []).some((l) => l.code) : c[k] != null && c[k] !== '')).map((k) => FIELD_LABEL[k]);
