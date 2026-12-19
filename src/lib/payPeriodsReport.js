// The school's pay periods, from AptaFund's Payroll Pay Periods Report (.xlsx). The report lists every pay period with its dates and pay date
// but not which pay calendars use it, so the user names each calendar and says its first and last period number, and picks the balloon pay date.
// Pure apart from readPayPeriodsFile.
import * as XLSX from 'xlsx';
import { toIso } from './paySchedule.js';
import { autoPayCalendars, withClosures } from './payrollSetupBuild.js';

const HEADS = { period: /^payroll\s*period$/i, from: /^period\s*begin\s*date$/i, thru: /^period\s*end\s*date$/i, pay: /^period\s*pay\s*date$/i, status: /^status$/i };
const dateOf = (v) => (typeof v === 'number' && v > 30000 && v < 80000 ? new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10) : toIso(v));
const add = (iso, k) => new Date(Date.parse(iso + 'T00:00:00Z') + k * 86400000).toISOString().slice(0, 10);

// rows: array of arrays. Returns { periods: [{ no, from, thru, payDate }], school, cycle, warnings }.
export function readPayPeriodsRows(rows) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  let at = -1, col = {};
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const head = (rows[r] || []).map(text);
    const f = Object.fromEntries(Object.entries(HEADS).map(([k, re]) => [k, head.findIndex((h) => h && re.test(h))]));
    if (f.from >= 0 && f.thru >= 0 && f.pay >= 0) { at = r; col = f; break; }
  }
  if (at < 0) return { periods: [], school: '', cycle: '', warnings: ['No "Period Begin Date", "Period End Date" and "Period Pay Date" columns were found in the first 30 rows. This is not a Payroll Pay Periods Report, or its columns were renamed.'] };
  const first = rows.slice(0, at).map((r) => (r || []).map(text).filter(Boolean).join(' ')).filter(Boolean);
  const school = first[0] || '';
  const cycle = (first.join(' ').match(/Cycle Name\]?:?\s*"?([^";]+)/i) || [])[1] || '';
  const warnings = [];
  const periods = [];
  for (const row of rows.slice(at + 1)) {
    const from = dateOf(row?.[col.from]), thru = dateOf(row?.[col.thru]), payDate = dateOf(row?.[col.pay]);
    if (!from && !thru && !payDate) continue;
    const label = col.period >= 0 ? text(row[col.period]) : '';
    if (!from || !thru || !payDate) { warnings.push(`${label || 'A row'} has a date that could not be read and was skipped.`); continue; }
    if (from > thru) { warnings.push(`${label || 'A row'} starts after it ends and was skipped.`); continue; }
    const n = Number((label.match(/(\d+)\s*$/) || [])[1]);
    periods.push({ no: n > 0 ? n : periods.length + 1, from, thru, payDate });
  }
  periods.sort((a, b) => (a.from < b.from ? -1 : 1));
  if (!periods.length) warnings.push('The report has no pay periods.');
  const nos = new Set(periods.map((p) => p.no));
  if (nos.size !== periods.length) warnings.push('Some period numbers repeat; the periods are numbered in date order instead.'), periods.forEach((p, i) => { p.no = i + 1; });
  for (let i = 1; i < periods.length; i++) if (periods[i].from !== add(periods[i - 1].thru, 1)) { warnings.push(`There is a gap or overlap between period ${periods[i - 1].no} (ends ${periods[i - 1].thru}) and period ${periods[i].no} (starts ${periods[i].from}).`); break; }
  return { periods, school, cycle, warnings };
}

export async function readPayPeriodsFile(file) {
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return readPayPeriodsRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }));
}

// The calendars as they stand in a setup: [{ name, from, to }] by first and last period number (to fill the form).
export function calendarRanges(setup) {
  const by = new Map();
  for (const p of setup?.paySchedule?.periods || []) for (const n of p.calendars || []) {
    const e = by.get(n) || { name: n, from: p.no, to: p.no };
    e.from = Math.min(e.from, p.no); e.to = Math.max(e.to, p.no);
    by.set(n, e);
  }
  return [...by.values()];
}

// Checks of the calendar rows against the periods: [{ level: 'stop' | 'warn', text }]. A stop blocks "Use these pay periods".
export function checkPayCalendars(periods, cals) {
  const out = [];
  const rows = (cals || []).filter((c) => String(c.name).trim() || c.from !== '' || c.to !== '');
  if (!periods.length) return [{ level: 'stop', text: 'Open the Payroll Pay Periods Report first.' }];
  if (!rows.length) return [{ level: 'stop', text: 'Add at least one pay calendar.' }];
  const max = Math.max(...periods.map((p) => p.no)), min = Math.min(...periods.map((p) => p.no));
  const names = new Set();
  rows.forEach((c, i) => {
    const nm = String(c.name).trim(), f = Number(c.from), t = Number(c.to);
    if (!nm) out.push({ level: 'stop', text: `Calendar ${i + 1} has no name.` });
    else if (names.has(nm.toLowerCase())) out.push({ level: 'stop', text: `Two calendars are named "${nm}".` });
    else names.add(nm.toLowerCase());
    if (!(f >= min && t >= min && f <= max && t <= max) || !Number.isInteger(f) || !Number.isInteger(t)) out.push({ level: 'stop', text: `${nm || 'Calendar ' + (i + 1)}: the first and last period numbers must be whole numbers from ${min} to ${max}.` });
    else if (f > t) out.push({ level: 'stop', text: `${nm || 'Calendar ' + (i + 1)}: the first period (${f}) is after the last (${t}).` });
  });
  if (out.some((x) => x.level === 'stop')) return out;
  const unused = periods.filter((p) => !rows.some((c) => p.no >= Number(c.from) && p.no <= Number(c.to))).map((p) => p.no);
  if (unused.length) out.push({ level: 'warn', text: `Period${unused.length === 1 ? '' : 's'} ${unused.join(', ')} ${unused.length === 1 ? 'is' : 'are'} in no calendar, so no contract is paid in ${unused.length === 1 ? 'it' : 'them'}.` });
  return out;
}

// Replaces the pay periods with the report's, each in the calendars whose period numbers include it. The holidays, pay rule and rules stay.
// The balloon pay date is one of the periods' pay dates, or '' for none.
export function applyPayPeriods(setup, periods, cals, balloonPayDate = '') {
  const rows = (cals || []).filter((c) => String(c.name).trim());
  const list = periods.map((p) => ({ no: p.no, from: p.from, thru: p.thru, payDate: p.payDate, benefitMonth: '', calendars: rows.filter((c) => p.no >= Number(c.from) && p.no <= Number(c.to)).map((c) => String(c.name).trim()) }));
  const ps = setup.paySchedule || {};
  return autoPayCalendars(withClosures({ ...setup, paySchedule: { ...ps, balloonPayDate: balloonPayDate || '', periods: list, holidays: ps.holidays || [] } }));
}
