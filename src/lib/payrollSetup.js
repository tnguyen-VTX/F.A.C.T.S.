// School payroll setup for the Prorated Salary Calculator (pure: no DOM, no storage).
// One setup per school and fiscal year. It holds contract types, work calendars, the pay schedule and the calendar-to-pay-calendar
// mapping. It never holds employee data, so it is safe to export and share (through SharePoint).
import { WORK_KINDS, calendarTotal } from './prorate.js';

export const SETUP_FORMAT = 'facts-payroll-setup';
export const SETUP_VERSION = 1;
export const DAY_KINDS = [...WORK_KINDS, 'closed'];

export function newPayrollSetup(schoolId, fiscalYear) {
  return {
    format: SETUP_FORMAT,
    version: SETUP_VERSION,
    schoolId,
    fiscalYear, // 'FY2027' (7/1/2026 to 6/30/2027)
    savedAt: '',
    // { id, name, declaredDays, firstDay, lastDay, payCalendar, hoursPerDay, employeeGroup }
    contractTypes: [],
    // contract type id -> { days: [{ date, kind, note }] }
    calendars: {},
    // school-wide closures and holidays (source of truth for non-work days) [{ date, note }]
    closures: [],
    // { balloonPayDate, periods: [{ no, from, thru, payDate, benefitMonth, calendars: [] }], holidays: [{ date, note }] }
    paySchedule: { balloonPayDate: '', periods: [], holidays: [] },
    // positions this school hires: [{ title, contractTypeId }]. A position names its contract type (work calendar, pay calendar, hours).
    positions: [],
    // how this school calculates (optional): { roundDailyRate: true } rounds the daily rate to cents before multiplying by the days
    rules: {},
    // what each calendar fill color means for this school: rgb -> { kind, confirmed }
    colorMap: {},
    // filler spreadsheets: the school's own header names, field -> header text ({ contract: { salary: 'Annual Pay' }, stipend: {} })
    fillerColumns: { contract: {}, stipend: {} },
  };
}

export const setupKey = (schoolId, fiscalYear) => `${schoolId}/${fiscalYear}`;

export function payCalendarNames(setup) {
  return [...new Set((setup.paySchedule?.periods || []).flatMap((p) => p.calendars || []))];
}

const chk = (level, id, text) => ({ level, id, text });
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

// Checks run on upload and before use. 'stop' means the setup cannot be used yet.
export function validateSetup(setup) {
  const out = [];
  if (!setup || setup.format !== SETUP_FORMAT) return [chk('stop', 'format', 'This is not a payroll setup file')];
  if (!setup.contractTypes.length) out.push(chk('stop', 'no-contract-types', 'No contract types are set up'));
  const pays = payCalendarNames(setup);
  const ids = new Set();
  for (const ct of setup.contractTypes) {
    const where = `Contract type ${ct.name || ct.id}`;
    if (ids.has(ct.id)) out.push(chk('stop', 'dup-contract-type', `${where} is listed twice`));
    ids.add(ct.id);
    const cal = setup.calendars[ct.id];
    if (!cal || !cal.days?.length) {
      out.push(chk('stop', 'no-calendar', `${where} has no work calendar`));
    } else {
      const bad = cal.days.filter((d) => !isIso(d.date) || !DAY_KINDS.includes(d.kind));
      if (bad.length) out.push(chk('stop', 'bad-calendar-row', `${where}: ${bad.length} calendar row(s) have an unreadable date or day kind`));
      const dup = cal.days.length - new Set(cal.days.map((d) => d.date)).size;
      if (dup) out.push(chk('stop', 'dup-calendar-date', `${where}: ${dup} date(s) appear more than once in the calendar`));
      const total = calendarTotal(cal);
      if (ct.declaredDays != null)
        out.push(
          total === Number(ct.declaredDays)
            ? chk('ok', 'calendar-total', `${where}: ${total} work days, as declared`)
            : chk('stop', 'calendar-total', `${where}: calendar has ${total} work days but the type says ${ct.declaredDays}`),
        );
      // the school's closure list is the source of truth: a closure date must not be a work day in the calendar
      const work = new Set(cal.days.filter((d) => WORK_KINDS.includes(d.kind)).map((d) => d.date));
      const mine = (c) => !c.group || [ct.name, ct.id, ct.payCalendar, ct.employeeGroup].some((x) => x && String(x).trim().toLowerCase() === c.group.toLowerCase());
      for (const c of setup.closures) if (mine(c) && work.has(c.date)) out.push(chk('warn', 'closure-is-work-day', `${where}: ${c.date} (${c.note || 'closure'}) is on the closure list but is a work day`));
    }
    if (!ct.payCalendar) out.push(chk('stop', 'no-pay-calendar', `${where} has no pay calendar`));
    else if (!pays.includes(ct.payCalendar)) out.push(chk('stop', 'unknown-pay-calendar', `${where}: pay calendar "${ct.payCalendar}" is not in the pay schedule`));
    if (!isIso(ct.firstDay) || !isIso(ct.lastDay) || ct.firstDay > ct.lastDay) out.push(chk('stop', 'contract-window', `${where}: first and last day are missing or out of order`));
  }
  const ps = setup.paySchedule || {};
  if (!ps.periods?.length) out.push(chk('stop', 'no-pay-schedule', 'No pay schedule is set up'));
  // Only a school with summer rows (pay dates with no pay period) needs a balloon pay date; a school paid on its periods all year (CCC) has none.
  if (ps.periods?.some((x) => !x.from) && !isIso(ps.balloonPayDate)) out.push(chk('warn', 'no-balloon-date', 'The pay schedule has summer pay dates but no balloon pay date'));
  for (const p of ps.periods || []) {
    const real = p.from || p.thru;
    if (real && (!isIso(p.from) || !isIso(p.thru) || p.from > p.thru)) out.push(chk('stop', 'period-dates', `Pay period ${p.no ?? '?'}: From and Thru are missing or out of order`));
    if (!isIso(p.payDate)) out.push(chk('stop', 'period-pay-date', `Pay period ${p.no ?? 'summer row'}: no pay date`));
  }
  const seenTitles = new Set();
  for (const pos of setup.positions || []) {
    const k = normTitle(pos.title);
    if (!k) out.push(chk('warn', 'position-blank', 'A position has no title'));
    else if (seenTitles.has(k)) out.push(chk('warn', 'position-dup', `Position "${pos.title}" is listed twice`));
    seenTitles.add(k);
    if (k && !(setup.contractTypes || []).some((c) => c.id === pos.contractTypeId)) out.push(chk('warn', 'position-type', `Position "${pos.title}" has no contract type`));
  }
  out.push(...payRuleChecks(ps));
  // periods of one pay calendar must not overlap
  for (const cal of pays) {
    const rows = ps.periods.filter((p) => p.calendars?.includes(cal) && p.from && p.thru).sort((a, b) => (a.from < b.from ? -1 : 1));
    for (let i = 1; i < rows.length; i++) if (rows[i].from <= rows[i - 1].thru) out.push(chk('stop', 'period-overlap', `Pay calendar ${cal}: period ${rows[i - 1].no} and ${rows[i].no} overlap`));
  }
  return out;
}
// Optional per-school pay rule: ps.rule = { periodsPerYear, payDays: [10, 25] } (pay on those days of the month; a weekend or a school holiday moves it
// to the business day before), and rule.exceptions = [{ date, note }] are pay dates that are fine as they are (e.g. the last day of school before winter break). It only checks the typed schedule: a date that differs (a holiday-week exception) is a warning, never a stop.
const dayIso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
export function expectedPayDates(rule, holidays, year) {
  const hol = new Set((holidays || []).filter((h) => !h.group).map((h) => h.date));
  const out = new Set();
  for (let m = 0; m < 12; m++)
    for (const d of rule.payDays || []) {
      let t = Date.UTC(year, m, d);
      while ([0, 6].includes(new Date(t).getUTCDay()) || hol.has(new Date(t).toISOString().slice(0, 10))) t -= 86400000;
      out.add(new Date(t).toISOString().slice(0, 10));
    }
  return out;
}
export function payRuleChecks(ps) {
  const rule = ps?.rule, out = [];
  if (!rule || !ps.periods?.length) return out;
  if (rule.periodsPerYear > 0) {
    const cals = new Set(ps.periods.flatMap((p) => p.calendars || []));
    for (const c of cals) {
      const n = ps.periods.filter((p) => p.calendars?.includes(c)).length;
      if (n !== Number(rule.periodsPerYear)) out.push(chk('warn', 'pay-rule-count', `Pay calendar ${c} has ${n} periods; this school's rule says ${rule.periodsPerYear}.`));
    }
  }
  if ((rule.payDays || []).length) {
    const years = [...new Set(ps.periods.filter((p) => isIso(p.payDate)).map((p) => +p.payDate.slice(0, 4)))];
    const ok = new Set([...years.flatMap((y) => [...expectedPayDates(rule, ps.holidays, y)]), ...(rule.exceptions || []).map((e) => e.date)]);
    const seen = new Set();
    for (const p of ps.periods) {
      if (!p.from || !isIso(p.payDate) || seen.has(p.payDate)) continue;
      seen.add(p.payDate);
      if (!ok.has(p.payDate)) out.push({ ...chk('warn', 'pay-rule-date', `Pay date ${p.payDate} (period ${p.no}) is not a ${rule.payDays.join('th / ')}th pay day, moved back for a weekend or holiday. If it is a known exception (the last day before a break), click Add as an exception, or type it in Exception pay dates under Pay schedule (below the holidays).`), date: p.payDate });
    }
  }
  return out;
}
// Position title -> contract type id (case and punctuation ignored); null when the title is not in the school's list.
const normTitle = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function positionType(setup, title) {
  const t = normTitle(title);
  if (!t) return null;
  const hit = (setup.positions || []).find((p) => normTitle(p.title) === t && (setup.contractTypes || []).some((c) => c.id === p.contractTypeId));
  return hit ? hit.contractTypeId : null;
}
// The position's own hours per day (null = the contract type's).
export function positionHours(setup, title) {
  const t = normTitle(title);
  if (!t) return null;
  const hit = (setup.positions || []).find((p) => normTitle(p.title) === t);
  return hit && hit.hoursPerDay != null && isFinite(hit.hoursPerDay) ? Number(hit.hoursPerDay) : null;
}
export const setupIsUsable = (setup) => !validateSetup(setup).some((c) => c.level === 'stop');

// ---- Export / import (the file people share) ---------------------------------------------------------------------------

export function exportSetup(setup, now = new Date()) {
  return JSON.stringify({ ...setup, savedAt: now.toISOString() }, null, 2);
}

// expect: { schoolId, fiscalYear } the screen is working on; a file for another school or year is refused.
export function parseSetupFile(text, expect = {}) {
  let o;
  try {
    o = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not readable as a payroll setup (not valid JSON)' };
  }
  if (!o || o.format !== SETUP_FORMAT) return { ok: false, error: 'This is not a FACTS payroll setup file' };
  if (typeof o.version !== 'number' || o.version > SETUP_VERSION) return { ok: false, error: 'This file was made by a newer version of FACTS; nothing was loaded' };
  if (expect.schoolId && o.schoolId !== expect.schoolId) return { ok: false, error: `This file is for school "${o.schoolId}", not "${expect.schoolId}"; nothing was loaded` };
  if (expect.fiscalYear && o.fiscalYear !== expect.fiscalYear) return { ok: false, error: `This file is for ${o.fiscalYear}, not ${expect.fiscalYear}; nothing was loaded` };
  const base = newPayrollSetup(o.schoolId, o.fiscalYear);
  return { ok: true, setup: { ...base, ...o, paySchedule: { ...base.paySchedule, ...(o.paySchedule || {}) } } };
}

// What changes if `next` replaces `current`: shown before an import is accepted.
export function compareSetups(current, next) {
  const diffs = [];
  if (!current) return [`New setup: ${next.contractTypes.length} contract type(s), ${next.paySchedule.periods.length} pay schedule row(s)`];
  const cur = new Map(current.contractTypes.map((c) => [c.id, c]));
  const nxt = new Map(next.contractTypes.map((c) => [c.id, c]));
  for (const [id, c] of nxt) {
    if (!cur.has(id)) diffs.push(`Added contract type ${c.name || id}`);
    else {
      const a = cur.get(id);
      if (JSON.stringify(a) !== JSON.stringify(c)) diffs.push(`Changed contract type ${c.name || id}`);
      const ta = calendarTotal(current.calendars[id]);
      const tb = calendarTotal(next.calendars[id]);
      if (ta !== tb) diffs.push(`Calendar ${c.name || id}: ${ta} to ${tb} work days`);
      else if (JSON.stringify(current.calendars[id]) !== JSON.stringify(next.calendars[id])) diffs.push(`Calendar ${c.name || id}: same total, different days`);
    }
  }
  for (const [id, c] of cur) if (!nxt.has(id)) diffs.push(`Removed contract type ${c.name || id}`);
  if (JSON.stringify(current.paySchedule) !== JSON.stringify(next.paySchedule)) diffs.push('Pay schedule changed');
  if (JSON.stringify(current.closures) !== JSON.stringify(next.closures)) diffs.push('Closure list changed');
  if (JSON.stringify(current.rules?.jobTypes || {}) !== JSON.stringify(next.rules?.jobTypes || {})) diffs.push('Job Name and Work Days matches changed');
  if (JSON.stringify(current.rules?.goodChecks || []) !== JSON.stringify(next.rules?.goodChecks || [])) diffs.push('Warnings marked good changed');
  if (!diffs.length) diffs.push('No differences');
  return diffs;
}
