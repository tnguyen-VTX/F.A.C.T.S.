// Reads a school's pay schedule workbook (one tab per fiscal year: "FY27", "FY27 Pay Schedule" or "FY27 Pay Periods") into the shape payroll setup uses:
// { balloonPayDate, periods: [{ no, from, thru, payDate, benefitMonth, calendars: [] }], holidays: [{ date, note }] }.
// Tolerates the older RGS tabs (text dates, stray rows) and says what it skipped or could not tell. Pure: no DOM, no storage.
import * as XLSX from 'xlsx';

export const READ_OPTS = { cellDates: true };

const isoOf = (d) => d.toISOString().slice(0, 10);
// A real date cell, or text like 7/4/2025 or 07/04/2025.
export function toIso(v) {
  if (v instanceof Date && !isNaN(v)) return isoOf(v);
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v.trim())) return v.trim();
  }
  return null;
}
const nextDay = (iso) => isoOf(new Date(Date.parse(iso + 'T00:00:00Z') + 86400000));

export function readPaySchedule(ws, holidaysWs = null) {
  if (!ws || !ws['!ref']) return null;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const at = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
  const val = (r, c) => at(r, c)?.v;
  // header row: RGS has '#' in column A and 'From' in column B; other schools name them (Payroll Period, Period Begin Date, Period End Date, Pay Date)
  const txt = (r, c) => String(val(r, c) ?? '').trim();
  const find = (r, re) => { for (let c = 0; c <= range.e.c; c++) if (re.test(txt(r, c))) return c; return -1; };
  let hr = -1, cNo = 0, cFrom = 1, cThru = -1, cPay = -1, cVs = -1, cMonth = -1, calFrom = -1;
  for (let r = range.s.r; r <= Math.min(range.e.r, 30); r++) if (txt(r, 0) === '#' && /^from$/i.test(txt(r, 1))) hr = r;
  if (hr >= 0) {
    cThru = find(hr, /^thru$/i); cMonth = find(hr, /benefit month/i); cPay = find(hr, /^pay date$/i); cVs = find(hr, /thru date vs/i);
    calFrom = (cVs >= 0 ? cVs : cPay) + 1;
  } else {
    for (let r = range.s.r; r <= Math.min(range.e.r, 30); r++) {
      const f = find(r, /^(period begin date|begin date|period start|start date)$/i), t = find(r, /^(period end date|end date)$/i), p = find(r, /^pay date$/i);
      if (f >= 0 && t >= 0 && p >= 0) { hr = r; cFrom = f; cThru = t; cPay = p; cNo = find(r, /^(payroll period|period|#)$/i); cMonth = find(r, /benefit month/i); const w = find(r, /^work days$/i); calFrom = Math.max(p, w) + 1; break; }
    }
  }
  if (hr < 0 || cThru < 0 || cPay < 0) return null;
  // pay calendars: every non-empty header cell after the pay date (and work days / "Thru Date vs. Pay Date") column
  const calCols = [];
  for (let c = calFrom; c <= range.e.c; c++) {
    const name = txt(hr, c);
    if (name) calCols.push({ c, name });
  }
  const periods = [];
  const warnings = [];
  let totalRow = -1;
  for (let r = hr + 1; r <= range.e.r; r++) {
    const a = val(r, cNo >= 0 ? cNo : 0);
    if (String(val(r, 0) ?? '').trim().toLowerCase() === 'total' || String(a ?? '').trim().toLowerCase() === 'total') { totalRow = r; break; }
    const from = toIso(val(r, cFrom));
    const thru = toIso(val(r, cThru));
    const payDate = toIso(val(r, cPay));
    const calendars = calCols.filter(({ c }) => Number(val(r, c)) === 1).map((x) => x.name);
    const label = XLSX.utils.encode_row(r);
    if (from && thru) {
      if (!payDate) warnings.push({ id: 'no-pay-date', row: r + 1, text: `Row ${r + 1}: period ${a ?? ''} has no readable pay date` });
      periods.push({ no: typeof a === 'number' ? a : null, from, thru, payDate, benefitMonth: String(val(r, cMonth) ?? '').trim(), calendars, row: r + 1 });
    } else if (!from && !thru && payDate && calendars.length) {
      // a summer installment row: no period dates, paid on the balloon pay date
      periods.push({ no: null, from: '', thru: '', payDate, benefitMonth: String(val(r, cMonth) ?? '').trim(), calendars, row: r + 1 });
    } else if (from || thru || payDate || calendars.length) {
      warnings.push({ id: 'skipped-row', row: r + 1, text: `Row ${r + 1} was skipped (${[from && 'from', thru && 'thru', payDate && 'pay date', calendars.length && 'flags'].filter(Boolean).join(', ')} but not a full period)` });
    }
  }
  // the balloon pay date is the single pay date shared by the summer rows
  const summer = periods.filter((p) => !p.from);
  const dates = [...new Set(summer.map((p) => p.payDate))];
  let balloonPayDate = '';
  if (dates.length === 1) balloonPayDate = dates[0];
  else if (dates.length > 1) {
    warnings.push({ id: 'balloon-dates', text: `Summer installment rows have ${dates.length} different pay dates (${dates.join(', ')}); the balloon date must be chosen by hand` });
  }
  // regular periods of one calendar should follow each other with no gap or overlap
  for (const { name } of calCols) {
    const rows = periods.filter((p) => p.from && p.calendars.includes(name)).sort((x, y) => (x.from < y.from ? -1 : 1));
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].from !== nextDay(rows[i - 1].thru)) warnings.push({ id: 'period-gap', text: `${name}: period ${rows[i - 1].no} ends ${rows[i - 1].thru} but period ${rows[i].no} starts ${rows[i].from}` });
    }
  }
  const holidays = holidaysWs ? readHolidays(holidaysWs) : readHolidays(ws, totalRow);
  return { balloonPayDate, periods, holidays, calendars: calCols.map((x) => x.name), warnings };
}

// Holiday list: a date in column A and a name in column B, on its own tab (afterRow -1) or below the schedule's Total row.
export function readHolidays(ws, afterRow = -1) {
  if (!ws || !ws['!ref']) return [];
  const range = XLSX.utils.decode_range(ws['!ref']);
  const out = [];
  for (let r = Math.max(range.s.r, afterRow + 1); r <= range.e.r; r++) {
    const date = toIso(ws[XLSX.utils.encode_cell({ r, c: 0 })]?.v);
    const note = ws[XLSX.utils.encode_cell({ r, c: 1 })]?.v;
    // "School Closed/Holiday (Teacher)": a closure for one group only, not the whole school
    if (date && typeof note === 'string' && note.trim()) {
      const g = note.trim().match(/\(([^)]+)\)\s*$/);
      out.push(g ? { date, note: note.trim(), group: g[1].trim() } : { date, note: note.trim() });
    }
  }
  return out;
}

// Every pay schedule tab of a workbook: [{ sheet, fiscalYear, schedule }]. A tab named for a fiscal year ("FY27", "FY27 Pay Schedule",
// "FY27 Pay Periods", "FY 2027 ...") whose rows read as pay periods; "FY27 Holidays" (or Closures) is its holiday list, and other
// tabs of the year (a school calendar) are not pay schedules. Each pay calendar is a column of the schedule marked 1 on its periods.
const NOT_SCHEDULE = /holiday|closure|calendar/i;
export function readPayScheduleWorkbook(wb) {
  const out = [];
  for (const name of wb.SheetNames) {
    const m = name.trim().match(/^FY\s?(\d{2}|\d{4})\b/i);
    if (!m || NOT_SCHEDULE.test(name)) continue;
    const yy = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
    const hol = wb.SheetNames.find((n) => new RegExp(`^FY\\s?${m[1]}\\s+(Holidays|Closures)$`, 'i').test(n.trim()));
    const schedule = readPaySchedule(wb.Sheets[name], hol ? wb.Sheets[hol] : null);
    if (schedule && schedule.periods.length) out.push({ sheet: name, fiscalYear: `FY${yy}`, schedule });
  }
  return out;
}
