// Reads the school's contract filler spreadsheet (one row per employee) and stipend filler (one row per stipend).
// Columns are found by header name, never position. Nothing is guessed: a value that cannot be read becomes a warning.
// Pure: no DOM, no storage. Dates are ISO strings, money is a number of dollars as typed (rounding happens in prorate.js).
import * as XLSX from 'xlsx';
import { findColumns, findHeaderRow } from './columns.js';
import { toIso } from './paySchedule.js';

export const READ_OPTS = { cellDates: true };

const text = (v) => (v == null ? '' : String(v).trim());
const num = (v) => {
  if (typeof v === 'number') return v;
  const s = text(v).replace(/[$,]/g, '');
  return s === '' || isNaN(Number(s)) ? null : Number(s);
};
// A date cell, text like 08/03/2026, or an Excel serial typed as a plain number.
export function dateOf(v) {
  const iso = toIso(v);
  if (iso) return iso;
  const n = typeof v === 'number' ? v : /^\d{5}$/.test(text(v)) ? Number(v) : null;
  if (n && n > 30000 && n < 80000) return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
  return null;
}

const FILLER = {
  name: { names: ['EE Name', 'Employee Name'], required: true },
  salary: { names: ['Salary'], required: true },
  start: { names: ['Start Date'], required: true },
  end: { names: ['End Date'], required: true },
  first: { names: ['First Name'] }, last: { names: ['Last Name'] }, middle: { names: ['Middle Name'] },
  position: { names: ['Position'] }, masterPosition: { names: ['Master Position'] },
  calendar: { names: ['Calendar'] },
  workDays: { names: ['Work Days', 'Contract Days'] }, teachingDays: { names: ['Teaching Days'] }, nonTeachingDays: { names: ['Non-Teaching Days'] },
  firstInstall: { names: ['First Install'] }, lastInstall: { names: ['Last Install'] }, installments: { names: ['# of Installments', 'Installments'] },
  hoursDay: { names: ['Hours/Day'] }, hoursWeek: { names: ['Hours/Week'] }, hourlyRate: { names: ['Hourly Rate'] },
  totalFte: { names: ['Total FTE'] },
  code1: { names: ['Account Code'] }, code2: { names: ['Account Code 2'] }, code3: { names: ['Account Code 3'] },
  jc1: { names: ['Job Class'] }, jc2: { names: ['Job Class 2'] }, jc3: { names: ['Job Class 3'] },
  fte1: { names: ['FTE 1'] }, fte2: { names: ['FTE 2'] }, fte3: { names: ['FTE 3'] },
  sal1: { names: ['Salary 1'] }, sal2: { names: ['Salary 2'] }, sal3: { names: ['Salary 3'] },
  add1: { names: ['Additional Pay Amount 1'] }, addD1: { names: ['Additional Pay Description 1'] }, addC1: { names: ['Additional Pay 1 Account Code'] },
  add2: { names: ['Additional Pay Amount 2'] }, addD2: { names: ['Additional Pay Description 2'] }, addC2: { names: ['Additional Pay 2 Account Code'] },
};

// Each school's filler has its own headers. A school's setup can name the header for any field ({ salary: 'Annual Pay' });
// that name is tried first, then the RGS names. The screen shows what was matched and the user confirms it.
function withColumns(spec, columns = {}) {
  const out = {};
  for (const [k, d] of Object.entries(spec)) out[k] = { ...d, names: columns[k] ? [columns[k], ...d.names] : d.names };
  return out;
}
export const FILLER_FIELDS = Object.keys(FILLER);
// What each field matched in this sheet's header row (null = not found), so a new school's file can be mapped and confirmed.
export function suggestColumns(ws, kind = 'contract', columns = {}) {
  const spec = withColumns(kind === 'stipend' ? STIPEND : FILLER, columns);
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  let hr = findHeaderRow(rows, spec);
  if (hr < 0) {
    // A new school's file: the names are not known yet, so offer the first row that looks like headers (3 or more text cells)
    // and let the user say which header is which.
    const look = rows.slice(0, 30).findIndex((r) => (r || []).filter((v) => typeof v === 'string' && v.trim()).length >= 3);
    if (look < 0) return { headerRow: -1, headers: [], matched: {}, missing: Object.entries(spec).filter(([, d]) => d.required).map(([k]) => k) };
    hr = look;
  }
  const { map } = findColumns(rows[hr], spec);
  const missing = Object.entries(spec).filter(([k, d]) => d.required && map[k] == null).map(([k]) => k);
  const matched = {};
  for (const k of Object.keys(spec)) matched[k] = map[k] == null ? null : text(rows[hr][map[k]]);
  return { headerRow: hr + 1, headers: rows[hr].map(text).filter(Boolean), matched, missing };
}

// ws: the filler sheet. Returns { employees, warnings } or null when the sheet has no filler header row.
export function readContractFiller(ws, { columns } = {}) {
  if (!ws || !ws['!ref']) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const spec = withColumns(FILLER, columns);
  const hr = findHeaderRow(rows, spec);
  if (hr < 0) return null;
  const { map: c, missing } = findColumns(rows[hr], spec);
  if (missing.length) return null;
  const get = (r, k) => (c[k] == null ? null : r[c[k]]);
  const warnings = [];
  const employees = [];
  rows.slice(hr + 1).forEach((r, i) => {
    const rowNo = hr + 2 + i; // the row number the user sees in Excel
    const name = text(get(r, 'name'));
    if (!name) return; // blank and total rows have no name
    const w = (msg) => warnings.push(`Row ${rowNo} (${name}): ${msg}`);
    const e = {
      row: rowNo, name, first: text(get(r, 'first')), last: text(get(r, 'last')), middle: text(get(r, 'middle')),
      position: text(get(r, 'position')) || text(get(r, 'masterPosition')),
      calendar: text(get(r, 'calendar')), // the contract's own label (Director, Admin, Teacher); school setup maps it to a pay calendar
      salary: num(get(r, 'salary')), workDays: num(get(r, 'workDays')),
      teachingDays: num(get(r, 'teachingDays')), nonTeachingDays: num(get(r, 'nonTeachingDays')),
      start: dateOf(get(r, 'start')), end: dateOf(get(r, 'end')),
      firstInstall: dateOf(get(r, 'firstInstall')), lastInstall: dateOf(get(r, 'lastInstall')), installments: num(get(r, 'installments')),
      hoursPerDay: num(get(r, 'hoursDay')), hoursPerWeek: num(get(r, 'hoursWeek')), hourlyRate: num(get(r, 'hourlyRate')),
      fte: num(get(r, 'totalFte')), lines: [], additionalPay: [],
    };
    for (const n of ['1', '2', '3']) {
      const code = text(get(r, 'code' + n));
      if (!code) continue;
      e.lines.push({ code, jobClass: text(get(r, 'jc' + n)), fte: num(get(r, 'fte' + n)), salary: num(get(r, 'sal' + n)) });
    }
    for (const n of ['1', '2']) {
      const amount = num(get(r, 'add' + n));
      if (amount) e.additionalPay.push({ amount, description: text(get(r, 'addD' + n)), code: text(get(r, 'addC' + n)) });
    }
    if (e.salary == null || e.salary <= 0) w('no full-year salary.');
    if (!e.start) w('the Start Date could not be read.');
    if (!e.end) w('the End Date could not be read.');
    if (e.start && e.end && e.end < e.start) w('the End Date is before the Start Date.');
    if (!e.workDays) w('no Work Days (contract days); the daily rate needs it.');
    if (!e.lines.length) w('no account code.');
    if (e.fte == null) {
      const f = e.lines.reduce((s, l) => s + (l.fte || 0), 0);
      if (f > 0) e.fte = f;
      else w('no FTE; type it in.');
    }
    // The lines' FTE and salary should add up to the contract's
    if (e.lines.length > 1 && e.fte != null) {
      const f = e.lines.reduce((s, l) => s + (l.fte || 0), 0);
      if (Math.abs(f - e.fte) > 0.0005) w(`the account lines add up to FTE ${f}, the contract says ${e.fte}.`);
    }
    employees.push(e);
  });
  if (!employees.length) warnings.push('No employees found.');
  return { employees, warnings };
}

const STIPEND = {
  name: { names: ['Employee Name', 'EE Name'], required: true },
  description: { names: ['Description'], required: true },
  salary: { names: ['CY Salary', 'Amount'], required: true },
  report: { names: ['Reporting Description'] },
  rate: { names: ['Rate'] }, qty: { names: ['Quanity', 'Quantity'] },
  schedule: { names: ['Payout Schedule'] },
  start: { names: ['Start Date'] }, end: { names: ['End Date'] },
  first: { names: ['First Installment'] }, last: { names: ['Last Installment'] },
  code: { names: ['Account Code'] },
  fte: { names: ['CY FTE', 'FTE'] }, hoursDay: { names: ['Hours/Day', 'Hours Per Day'] },
};

// Returns { stipends, warnings }. kind: 'one-time' | 'continuous' | 'hourly' | '' (when the schedule text is not one of those).
export function readStipendFiller(ws, { columns } = {}) {
  if (!ws || !ws['!ref']) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const spec = withColumns(STIPEND, columns);
  const hr = findHeaderRow(rows, spec);
  if (hr < 0) return null;
  const { map: c } = findColumns(rows[hr], spec);
  const get = (r, k) => (c[k] == null ? null : r[c[k]]);
  const warnings = [];
  const stipends = [];
  rows.slice(hr + 1).forEach((r, i) => {
    const rowNo = hr + 2 + i;
    const name = text(get(r, 'name'));
    if (!name) return;
    const sched = text(get(r, 'schedule'));
    const kind = /one[\s-]*time|lump/i.test(sched) ? 'one-time' : /continuous/i.test(sched) ? 'continuous' : /hour/i.test(sched) ? 'hourly' : '';
    const s = {
      row: rowNo, name, description: text(get(r, 'description')), reporting: text(get(r, 'report')),
      amount: num(get(r, 'salary')), rate: num(get(r, 'rate')), quantity: num(get(r, 'qty')),
      schedule: sched, kind, start: dateOf(get(r, 'start')), end: dateOf(get(r, 'end')),
      firstInstall: dateOf(get(r, 'first')), lastInstall: dateOf(get(r, 'last')), code: text(get(r, 'code')),
      fte: num(get(r, 'fte')), jobHours: num(get(r, 'hoursDay')), // the stipend's AptaFund job; blank = the school's stipend default (0 FTE, 0.10 hours)
    };
    const w = (msg) => warnings.push(`Row ${rowNo} (${name}, ${s.description || 'no description'}): ${msg}`);
    if (!s.kind) w(`the Payout Schedule "${sched}" is not One-Time, Continuous or Hourly; choose it.`);
    if (s.amount == null && !(s.rate && s.quantity)) w('no amount.');
    if (!s.code) w('no account code.');
    if (s.kind === 'continuous' && (!s.start || !s.end)) w('a continuous stipend needs a start and end date.');
    if (s.firstInstall && s.lastInstall && s.lastInstall < s.firstInstall && s.kind !== 'one-time') w('the Last Installment is before the First.');
    stipends.push(s);
  });
  if (!stipends.length) warnings.push('No stipends found.');
  return { stipends, warnings };
}

// First sheet of the workbook that reads as the wanted kind.
export function readFillerWorkbook(buf, kind = 'contract', opts = {}) {
  const wb = XLSX.read(buf, READ_OPTS);
  const read = kind === 'stipend' ? readStipendFiller : readContractFiller;
  for (const n of wb.SheetNames) { const r = read(wb.Sheets[n], opts); if (r) return { sheet: n, ...r }; }
  return null;
}
export const STIPEND_FIELDS = Object.keys(STIPEND);

// A blank filler for a school that has none: the school's own header names where its setup gives them, otherwise the standard
// ones. Headers only (no sample row), so it reads back with readContractFiller / readStipendFiller.
export const STANDARD_HEADERS = {
  contract: ['EE Name', 'Position', 'Salary', 'Account Code', 'Account Code 2', 'Account Code 3', 'Job Class', 'Calendar', 'Work Days', 'Start Date', 'End Date', 'First Install', 'Last Install', '# of Installments', 'Hours/Day', 'FTE 1', 'FTE 2', 'FTE 3', 'Total FTE'],
  stipend: ['Employee Name', 'Description', 'Reporting Description', 'Rate', 'Quanity', 'CY Salary', 'Payout Schedule', 'Start Date', 'End Date', 'First Installment', 'Last Installment', 'Account Code', 'CY FTE', 'Hours/Day'],
};
const FIELD_OF_HEADER = {
  contract: { 'EE Name': 'name', Position: 'position', Salary: 'salary', 'Account Code': 'code1', 'Account Code 2': 'code2', 'Account Code 3': 'code3', 'Job Class': 'jc1', Calendar: 'calendar', 'Work Days': 'workDays', 'Start Date': 'start', 'End Date': 'end', 'First Install': 'firstInstall', 'Last Install': 'lastInstall', '# of Installments': 'installments', 'Hours/Day': 'hoursDay', 'FTE 1': 'fte1', 'FTE 2': 'fte2', 'FTE 3': 'fte3', 'Total FTE': 'totalFte' },
  stipend: { 'Employee Name': 'name', Description: 'description', 'Reporting Description': 'report', Rate: 'rate', Quanity: 'qty', 'CY Salary': 'salary', 'Payout Schedule': 'schedule', 'Start Date': 'start', 'End Date': 'end', 'First Installment': 'first', 'Last Installment': 'last', 'Account Code': 'code', 'CY FTE': 'fte', 'Hours/Day': 'hoursDay' },
};
export function buildFillerTemplate(kind = 'contract', columns = {}) {
  const heads = STANDARD_HEADERS[kind].map((h) => columns[FIELD_OF_HEADER[kind][h]] || h);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([heads]);
  ws['!cols'] = heads.map((h) => ({ wch: Math.max(12, h.length + 2) }));
  XLSX.utils.book_append_sheet(wb, ws, kind === 'stipend' ? 'Stipends' : 'Contracts');
  return wb;
}
