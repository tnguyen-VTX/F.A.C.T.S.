// The manual route for a school that has no color-coded work calendar file: a blank calendar template to fill in
// (one tab per contract type, a row per weekday with its kind and a note), and the reader for it. Pure: no DOM, no storage.
import * as XLSX from 'xlsx';
import { dateOf } from './contractFiller.js';
import { findColumns, findHeaderRow } from './columns.js';

export const TEMPLATE_READ_OPTS = { cellDates: true };
export const GUIDE_SHEET = 'How to fill';
export const TYPES_SHEET = 'Contract types';
export const KIND_WORDS = ['Instructional', 'Non-instructional', 'Admin', 'Closed'];
const KIND_BY_WORD = { Instructional: 'instructional', 'Non-instructional': 'non-instructional', Admin: 'admin', Closed: 'closed' };

const iso = (d) => d.toISOString().slice(0, 10);
// 'FY2027' to every weekday from 7/1/2026 to 6/30/2027. Weekends are never work days, so they are not listed.
export function weekdaysOfYear(fiscalYear) {
  const y = Number(String(fiscalYear).replace(/\D/g, ''));
  if (!(y >= 2000 && y <= 2100)) return [];
  const out = [];
  for (let t = Date.UTC(y - 1, 6, 1); t <= Date.UTC(y, 5, 30); t += 86400000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(iso(d));
  }
  return out;
}

// "Instructional", "instr", "I", "Non-Instructional", "non", "Closed", "holiday", "break", "Admin" ... to a day kind, or null.
export function parseKind(text) {
  const s = String(text ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^non|^n\b|^ni\b/.test(s)) return 'non-instructional';
  if (/^i\b|^instr/.test(s)) return 'instructional';
  if (/^c\b|^clos|^holiday|^break|^no school|^off/.test(s)) return 'closed';
  if (/^a\b|^admin/.test(s)) return 'admin';
  return null;
}

const safeSheet = (name, taken) => {
  let base = String(name || 'Contract type').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 28) || 'Contract type';
  let n = base, i = 2;
  while (taken.has(n.toLowerCase())) n = `${base.slice(0, 26)} ${i++}`;
  taken.add(n.toLowerCase());
  return n;
};

// types: [{ name, declaredDays, hoursPerDay, payCalendar }] (may be empty: two example tabs are made). Existing calendars
// ({ typeName: { days: [{date, kind, note}] } }) are written as they are; otherwise every weekday starts as Instructional.
export function buildTemplateWorkbook({ fiscalYear, schoolName = '', types = [], calendars = {} }) {
  const wb = XLSX.utils.book_new();
  const list = types.length ? types : [{ name: 'Teachers' }, { name: 'Administrators' }];
  const guide = [
    [`Work calendar template ${schoolName ? '· ' + schoolName : ''} · ${fiscalYear}`],
    [],
    ['1. On the "Contract types" tab, list each contract type (for example Teachers, 12-month staff) with the contract days the school calls it, the hours per day and, if you know it, the pay calendar name.'],
    ['2. Each contract type has its own tab, one row per weekday. Weekends are not listed (they never count).'],
    ['3. In the Kind column, type one of: Instructional, Non-instructional, Admin or Closed. Every weekday starts as Instructional.'],
    ['     Instructional = a student day. Non-instructional = a day staff work without students (professional development, work days). Admin = a day only administrative contracts work. Closed = holidays, breaks and school closed days.'],
    ['4. Use the Note column for the reason (Labor Day, Winter Break, PD Day). You can add a row for a work day that falls on a weekend.'],
    ['5. Add a tab for another contract type by copying a tab and naming it in the Contract types list.'],
    ['6. Save the file and open it on the Payroll setup screen in FACTS. Each tab is checked against the contract days before it is used.'],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guide), GUIDE_SHEET);
  const taken = new Set([GUIDE_SHEET.toLowerCase(), TYPES_SHEET.toLowerCase()]);
  const names = list.map((t) => safeSheet(t.name, taken));
  const trows = [['Name', 'Contract days', 'Hours per day', 'Pay calendar'], ...list.map((t, i) => [names[i], t.declaredDays ?? '', t.hoursPerDay ?? '', t.payCalendar ?? ''])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(trows), TYPES_SHEET);
  const days = weekdaysOfYear(fiscalYear);
  list.forEach((t, i) => {
    const cal = calendars[t.name] || calendars[names[i]];
    const rows = cal
      ? cal.days.map((d) => [new Date(d.date + 'T00:00:00Z'), Object.keys(KIND_BY_WORD).find((k) => KIND_BY_WORD[k] === d.kind) || '', d.note || ''])
      : days.map((d) => [new Date(d + 'T00:00:00Z'), 'Instructional', '']);
    const ws = XLSX.utils.aoa_to_sheet([['Date', 'Kind', 'Note'], ...rows], { cellDates: true });
    ws['!cols'] = [{ wch: 12 }, { wch: 20 }, { wch: 34 }];
    XLSX.utils.book_append_sheet(wb, ws, names[i]);
  });
  return wb;
}

const COLS = { date: { names: ['Date'], required: true }, kind: { names: ['Kind', 'Day kind', 'Type'], required: true }, note: { names: ['Note', 'Notes', 'Reason'] } };
const TYPE_COLS = { name: { names: ['Name', 'Contract type'], required: true }, days: { names: ['Contract days', 'Days'] }, hours: { names: ['Hours per day', 'Hours/Day'] }, pay: { names: ['Pay calendar'] } };
const text = (v) => (v == null ? '' : String(v).trim());
const numOrNull = (v) => { const n = Number(String(v ?? '').trim()); return String(v ?? '').trim() === '' || isNaN(n) ? null : n; };

// Returns { types: [{ name, sheet, declaredDays, hoursPerDay, payCalendar, calendar: { days }, counts }], problems: [{ id, text }] }
// or null when the workbook has no calendar tabs. Nothing is guessed: a blank or unknown Kind is a problem and the row is left out.
export function readTemplateWorkbook(wb, { fiscalYear = '' } = {}) {
  const problems = [];
  const types = [];
  const fy = new Set(weekdaysOfYear(fiscalYear));
  const meta = new Map();
  const ts = wb.Sheets[wb.SheetNames.find((n) => n.trim().toLowerCase() === TYPES_SHEET.toLowerCase())];
  if (ts) {
    const rows = XLSX.utils.sheet_to_json(ts, { header: 1, raw: true, defval: null });
    const hr = findHeaderRow(rows, TYPE_COLS);
    if (hr >= 0) {
      const { map: c } = findColumns(rows[hr], TYPE_COLS);
      for (const r of rows.slice(hr + 1)) {
        const name = text(r[c.name]);
        if (name) meta.set(name.toLowerCase(), { declaredDays: c.days == null ? null : numOrNull(r[c.days]), hoursPerDay: c.hours == null ? null : numOrNull(r[c.hours]), payCalendar: c.pay == null ? '' : text(r[c.pay]) });
      }
    }
  }
  for (const sheet of wb.SheetNames) {
    if ([GUIDE_SHEET, TYPES_SHEET].some((n) => n.toLowerCase() === sheet.trim().toLowerCase())) continue;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, raw: true, defval: null });
    const hr = findHeaderRow(rows, COLS);
    if (hr < 0) continue;
    const { map: c } = findColumns(rows[hr], COLS);
    const days = [];
    const seen = new Set();
    rows.slice(hr + 1).forEach((r, i) => {
      const rowNo = hr + 2 + i;
      const rawDate = r[c.date], rawKind = r[c.kind];
      if (rawDate == null && rawKind == null) return; // empty row
      const date = dateOf(rawDate);
      if (!date) return problems.push({ id: 'bad-date', text: `${sheet}, row ${rowNo}: the date "${text(rawDate)}" could not be read.` });
      const kind = parseKind(rawKind);
      if (!kind) return problems.push({ id: 'bad-kind', text: `${sheet}, row ${rowNo} (${date}): the Kind "${text(rawKind)}" is blank or not Instructional, Non-instructional, Admin or Closed. The day was left out.` });
      if (seen.has(date)) return problems.push({ id: 'dup-date', text: `${sheet}, row ${rowNo}: ${date} is listed twice; the first one is used.` });
      seen.add(date);
      const dow = new Date(date + 'T00:00:00Z').getUTCDay();
      if ((dow === 0 || dow === 6) && kind !== 'closed') return problems.push({ id: 'weekend', text: `${sheet}, row ${rowNo}: ${date} is a weekend; weekends never count as work days, so the row was left out.` });
      if (fiscalYear && !fy.has(date) && dow !== 0 && dow !== 6) problems.push({ id: 'outside-year', text: `${sheet}, row ${rowNo}: ${date} is outside ${fiscalYear}.` });
      days.push({ date, kind, ...(text(c.note == null ? '' : r[c.note]) ? { note: text(r[c.note]) } : {}) });
    });
    days.sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!days.length) { problems.push({ id: 'empty-tab', text: `${sheet}: no days were filled in.` }); continue; }
    const m = meta.get(sheet.trim().toLowerCase()) || {};
    if (fiscalYear) {
      const missing = [...fy].filter((d) => !seen.has(d));
      if (missing.length) problems.push({ id: 'missing-days', text: `${sheet}: ${missing.length} weekday(s) of ${fiscalYear} are not listed (first: ${missing[0]}). Unlisted days do not count as work days.` });
    }
    const counts = { instructional: 0, 'non-instructional': 0, admin: 0, closed: 0 };
    for (const d of days) counts[d.kind]++;
    types.push({ name: sheet.trim(), sheet, declaredDays: m.declaredDays ?? null, hoursPerDay: m.hoursPerDay ?? null, payCalendar: m.payCalendar || '', calendar: { days }, counts });
  }
  return types.length ? { types, problems } : null;
}
