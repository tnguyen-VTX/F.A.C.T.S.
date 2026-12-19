// Builds a school's payroll setup from what the user uploads and confirms (pure: no DOM, no storage).
// Nothing is decided here that the user has not confirmed: color meanings, contract days and pay calendars are proposals
// until they are set on the setup. Everything that varies by school is in the setup, never in code.
import { suggestMapping, buildCalendar, monthCheck, monthRows } from './calendarFile.js';
import { WORK_KINDS, calendarTotal } from './prorate.js';
import { dateOf } from './contractFiller.js';

const hexDist = (a, b) => {
  const n = (h, i) => parseInt(h.slice(i, i + 2), 16);
  return Math.hypot(n(a, 0) - n(b, 0), n(a, 2) - n(b, 2), n(a, 4) - n(b, 4));
};
export const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'type';

// The color meanings for a school: one table for all of its calendar tabs (a school uses the same colors on every tab).
// Starts from what the sheets' legends suggest; a color that tabs read differently becomes 'unknown'. Already confirmed
// meanings in `existing` ({ rgb: { kind, confirmed } }) are kept.
export function colorMapFor(reads, existing = {}) {
  const out = {};
  for (const { read } of reads) {
    const sug = suggestMapping(read);
    for (const [rgb, m] of Object.entries(sug)) {
      if (!out[rgb]) out[rgb] = { ...m };
      else if (out[rgb].kind !== m.kind) out[rgb] = { ...out[rgb], kind: 'unknown' };
    }
  }
  for (const [rgb, e] of Object.entries(existing)) if (out[rgb] && e.confirmed) out[rgb] = { ...out[rgb], kind: e.kind, confirmed: true };
  return out;
}

// Checks on the confirmed color meanings.
//  - one color per kind: a kind (for example "closed") drawn in two colors usually means a day was colored by hand.
//  - the legend: a day color that is not the legend's own swatch for that meaning is worth a look.
export function colorChecks(reads, colorMap) {
  const out = [];
  const byKind = {};
  for (const [rgb, m] of Object.entries(colorMap)) if (m.kind && m.kind !== 'unknown') (byKind[m.kind] ||= []).push(rgb);
  for (const [kind, colors] of Object.entries(byKind))
    if (colors.length > 1) out.push({ level: 'warn', id: 'many-colors-one-kind', text: `"${kind}" is shown in ${colors.length} colors (${colors.map((c) => '#' + c).join(', ')}). Use one color, or confirm each is right.` });
  for (const [rgb, m] of Object.entries(colorMap)) {
    if (m.kind === 'unknown') out.push({ level: 'stop', id: 'unknown-color', text: `Color #${rgb} has no confirmed meaning.` });
    else if (!m.confirmed) out.push({ level: 'stop', id: 'unconfirmed-color', text: `Color #${rgb} (${m.kind}) is only a proposal; confirm it.` });
  }
  for (const { sheet, read } of reads) {
    for (const c of read.colors) {
      const m = colorMap[c.rgb];
      if (!m || m.kind === 'unknown') continue;
      const sw = read.legend.filter((l) => l.kind === m.kind);
      if (sw.length && !sw.some((l) => l.rgb === c.rgb)) {
        const near = Math.min(...sw.map((l) => hexDist(c.rgb, l.rgb)));
        out.push({ level: 'info', id: 'not-legend-color', text: `${sheet}: the ${m.kind} days use #${c.rgb}, not the legend's own swatch (${near === 0 ? 'same' : Math.round(near) + ' away'}).` });
      }
    }
  }
  return out;
}

// "190-Day_9-Month" to 190; "Teacher" to null. Only a proposal for the declared contract days.
export function daysFromName(name) {
  const m = String(name ?? '').match(/(\d{3})\s*-?\s*day/i) || String(name ?? '').match(/\b(\d{3})\b/);
  return m ? Number(m[1]) : null;
}

// Administrative contract days count as work days only for contract types that include them (e.g. the 218-day administrator
// contract, not the 198-day teacher contract). A type that leaves them out keeps them on its calendar as closed days marked
// adminOnly, so the setting can be turned back on; they are never counted as school closures.
export function setAdminDays(cal, on) {
  return { ...cal, days: cal.days.map((d) => (on && d.adminOnly ? { date: d.date, kind: 'admin', ...(d.note ? { note: d.note } : {}) } : !on && d.kind === 'admin' ? { ...d, kind: 'closed', adminOnly: true } : d)) };
}
const hasAdmin = (cal) => cal.days.some((d) => d.kind === 'admin' || d.adminOnly);
const workDates = (cal) => cal.days.filter((d) => WORK_KINDS.includes(d.kind)).map((d) => d.date);

// Adds or refreshes one contract type from a calendar tab. Existing choices (pay calendar, hours, declared days) are kept;
// new types start with proposals only where the file shows them. Returns { setup, problems, check }.
export function applyCalendarTab(setup, { sheet, read }, colorMap, over = {}) {
  const { calendar, problems } = buildCalendar(read, colorMap);
  const id = over.id || slug(sheet);
  const old = setup.contractTypes.find((c) => c.id === id);
  // proposal: leave the administrative days out when that is what makes the count equal the declared days
  const declared = old?.declaredDays ?? over.declaredDays ?? daysFromName(sheet);
  const withAdmin = calendarTotal(calendar);
  const noAdmin = calendarTotal(setAdminDays(calendar, false));
  const adminDays = !hasAdmin(calendar) ? true : old?.adminDays ?? over.adminDays ?? !(declared != null && withAdmin !== declared && noAdmin === declared);
  const effective = setAdminDays(calendar, adminDays);
  const work = workDates(effective).sort();
  const ct = {
    id, name: old?.name || over.name || sheet,
    declaredDays: old?.declaredDays ?? over.declaredDays ?? daysFromName(sheet),
    firstDay: old?.firstDay || work[0] || '', lastDay: old?.lastDay || work[work.length - 1] || '',
    payCalendar: old?.payCalendar || over.payCalendar || '', hoursPerDay: old?.hoursPerDay ?? over.hoursPerDay ?? null, employeeGroup: old?.employeeGroup || over.employeeGroup || '',
    adminDays,
  };
  const next = {
    ...setup,
    contractTypes: old ? setup.contractTypes.map((c) => (c.id === id ? ct : c)) : [...setup.contractTypes, ct],
    calendars: { ...setup.calendars, [id]: effective },
  };
  return { setup: autoPayCalendars(next), problems, check: monthCheck(calendar, read.typed), months: monthRows(calendar, read.typed, adminDays), total: calendarTotal(effective) };
}

// Closures: every date every calendar marks closed, plus the pay schedule's holiday list. The school's own closure list is the
// source of truth for non-work days (validateSetup warns when a calendar has a work day on one).
export function closureList(setup) {
  const seen = new Map();
  // school-wide holidays first; a closure for one group only ("(Teacher)") keeps its group and is checked against that group's calendars
  const grouped = [];
  // a holiday marked payOnly (school is open; the bank or payroll is closed) still moves pay dates but is not a school closure
  for (const h of setup.paySchedule?.holidays || []) if (!h.payOnly) (h.group ? grouped.push(h) : seen.set(h.date, h.note || ''));
  // a day closed on only some calendars is not a school closure (e.g. before a group's contract starts); it is just not a work day for that group
  const cals = Object.values(setup.calendars);
  const closedIn = new Map();
  for (const cal of cals) for (const d of cal.days) if (d.kind === 'closed' && !d.adminOnly) closedIn.set(d.date, [(closedIn.get(d.date) || [0, ''])[0] + 1, (closedIn.get(d.date) || [0, ''])[1] || d.note || '']);
  for (const [date, [n, note]] of closedIn) if (!seen.has(date) && n === cals.length) seen.set(date, note);
  const all = [...[...seen].map(([date, note]) => ({ date, note })), ...grouped.map((g) => ({ date: g.date, note: g.note, group: g.group }))];
  return all.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.group || '') < (b.group || '') ? -1 : 1));
}
// Marks a pay-schedule holiday as pay only (school open) or a school closure again.
export function setHolidayPayOnly(setup, date, on) {
  return withClosures({ ...setup, paySchedule: { ...setup.paySchedule, holidays: setup.paySchedule.holidays.map((h) => (h.date === date ? (on ? { ...h, payOnly: true } : { date: h.date, note: h.note, ...(h.group ? { group: h.group } : {}) }) : h)) } });
}
export const withClosures = (setup) => ({ ...setup, closures: closureList(setup) });

// A correction the user makes by hand when the file is wrong (a closure that has no color). Recorded on the day.
export function markDay(setup, typeId, date, kind, note = '') {
  const cal = setup.calendars[typeId];
  if (!cal) return setup;
  const days = cal.days.some((d) => d.date === date)
    ? cal.days.map((d) => (d.date === date ? { ...d, kind, note: note || d.note || 'changed by hand' } : d))
    : [...cal.days, { date, kind, note: note || 'added by hand' }].sort((a, b) => (a.date < b.date ? -1 : 1));
  return { ...setup, calendars: { ...setup.calendars, [typeId]: { days } } };
}

// A contract type with no pay calendar yet takes the pay calendar of the same name (Director, Admin, Teacher), when there is exactly one.
const normName = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export function autoPayCalendars(setup, calendars) {
  const names = calendars || [...new Set((setup.paySchedule?.periods || []).flatMap((p) => p.calendars || []))];
  return { ...setup, contractTypes: setup.contractTypes.map((c) => {
    if (c.payCalendar && names.includes(c.payCalendar)) return c;
    const hit = names.filter((n) => normName(n) === normName(c.name) || normName(n) === normName(c.id));
    return hit.length === 1 ? { ...c, payCalendar: hit[0] } : c;
  }) };
}
// The school's positions: [{ title, contractTypeId }].
export function setPositions(setup, positions) {
  return { ...setup, positions: positions.map((p) => ({ title: String(p.title ?? '').trim(), contractTypeId: p.contractTypeId || '', ...(p.hoursPerDay != null && p.hoursPerDay !== '' && isFinite(p.hoursPerDay) ? { hoursPerDay: Number(p.hoursPerDay) } : {}) })) };
}
// "191=190, 195=190": contract days a school's Master Positions report prints that mean another day count on its calendars.
export function parseDayAliases(text) {
  const out = {};
  for (const m of String(text ?? '').matchAll(/(\d+)\s*(?:=|->|to)\s*(\d+)/g)) out[m[1]] = Number(m[2]);
  return out;
}
export const dayAliasText = (a) => Object.entries(a || {}).map(([k, v]) => `${k}=${v}`).join(', ');
export function applyPaySchedule(setup, schedule) {
  return autoPayCalendars(withClosures({ ...setup, paySchedule: { ...(setup.paySchedule?.rule ? { rule: setup.paySchedule.rule } : {}), balloonPayDate: schedule.balloonPayDate || '', periods: schedule.periods, holidays: (schedule.holidays || []).map((h) => (setup.paySchedule?.holidays || []).some((o) => o.date === h.date && (o.group || '') === (h.group || '') && o.payOnly) ? { ...h, payOnly: true } : h) } }));
}

export function setContractType(setup, id, patch) {
  if ('adminDays' in patch && setup.calendars[id]) {
    // the type's first and last day follow its own work days when they were the calendar's first and last work day
    const before = workDates(setup.calendars[id]).sort();
    const cal = setAdminDays(setup.calendars[id], !!patch.adminDays);
    const after = workDates(cal).sort();
    const ct = setup.contractTypes.find((c) => c.id === id);
    patch = { ...patch };
    if (ct && !('firstDay' in patch) && ct.firstDay === before[0] && after[0]) patch.firstDay = after[0];
    if (ct && !('lastDay' in patch) && ct.lastDay === before[before.length - 1] && after.length) patch.lastDay = after[after.length - 1];
    setup = { ...setup, calendars: { ...setup.calendars, [id]: cal } };
  }
  return { ...setup, contractTypes: setup.contractTypes.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

// When a type's declared days are entered: leave its administrative contract days out when that is what makes its count equal
// the declared days (the same proposal as when a calendar file is read). Returns the setup unchanged otherwise.
export function proposeAdminDays(setup, id) {
  const ct = setup.contractTypes.find((c) => c.id === id);
  const cal = setup.calendars[id];
  if (!ct || !cal || !hasAdmin(cal) || ct.adminDays === false || ct.declaredDays == null) return setup;
  const declared = Number(ct.declaredDays);
  if (calendarTotal(setAdminDays(cal, true)) === declared || calendarTotal(setAdminDays(cal, false)) !== declared) return setup;
  return setContractType(setup, id, { adminDays: false });
}
export function removeContractType(setup, id) {
  const { [id]: _drop, ...rest } = setup.calendars;
  return { ...setup, contractTypes: setup.contractTypes.filter((c) => c.id !== id), calendars: rest };
}

// ---- The manual route (no calendar file) -----------------------------------------------------------------------------

// Contract types and calendars from a filled-in template (calendarTemplate.js readTemplateWorkbook).
// A type already in the setup keeps its pay calendar and hours unless the template gives them.
export function applyTemplateTypes(setup, types) {
  let s = setup;
  for (const t of types) {
    const id = slug(t.name);
    const old = s.contractTypes.find((c) => c.id === id);
    const work = t.calendar.days.filter((d) => WORK_KINDS.includes(d.kind)).map((d) => d.date).sort();
    const ct = {
      id, name: t.name, declaredDays: t.declaredDays ?? old?.declaredDays ?? null, firstDay: old?.firstDay || work[0] || '', lastDay: old?.lastDay || work[work.length - 1] || '',
      payCalendar: t.payCalendar || old?.payCalendar || '', hoursPerDay: t.hoursPerDay ?? old?.hoursPerDay ?? null, employeeGroup: old?.employeeGroup || '',
    };
    s = { ...s, contractTypes: old ? s.contractTypes.map((c) => (c.id === id ? ct : c)) : [...s.contractTypes, ct], calendars: { ...s.calendars, [id]: t.calendar } };
  }
  return withClosures(s);
}

const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
// A new contract type built by hand: every weekday of the year starts as an instructional day, and the user then marks the
// closed days, non-instructional days and so on (markRange). `weekdays` is the year's weekday list (calendarTemplate.weekdaysOfYear).
export function newManualType(setup, name, weekdays, o = {}) {
  const id = slug(name);
  if (!String(name).trim() || setup.contractTypes.some((c) => c.id === id)) return { setup, error: !String(name).trim() ? 'Give the contract type a name.' : `There is already a contract type "${name}".` };
  // the questions a school with no calendar file answers up front: the contract's first and last day, its work days, hours, pay calendar
  const first = o.firstDay || weekdays[0] || '', last = o.lastDay || weekdays[weekdays.length - 1] || '';
  if (first && last && first > last) return { setup, error: 'The first day is after the last day.' };
  // the days of the week this contract works (0 = Sunday ... 6 = Saturday); a four-day school leaves Friday out. Default Monday to Friday.
  const dows = Array.isArray(o.workWeek) && o.workWeek.length ? o.workWeek.map(Number) : [1, 2, 3, 4, 5];
  const inWindow = weekdays.filter((d) => (!first || d >= first) && (!last || d <= last) && dows.includes(new Date(d + 'T00:00:00Z').getUTCDay()));
  const cleanName = String(name).trim();
  const shut = new Map();
  if (o.useClosures)
    for (const c of setup.closures || []) {
      const mine = !c.group || [cleanName, id].some((x) => x.toLowerCase() === String(c.group).trim().toLowerCase());
      if (mine) shut.set(c.date, c.note || 'closure');
    }
  const days = inWindow.map((date) => (shut.has(date) ? { date, kind: 'closed', note: shut.get(date) } : { date, kind: 'instructional' }));
  const ct = { id, name: cleanName, declaredDays: o.declaredDays ?? null, firstDay: first, lastDay: last, payCalendar: o.payCalendar || '', hoursPerDay: o.hoursPerDay ?? null, employeeGroup: '' };
  const next = { ...setup, contractTypes: [...setup.contractTypes, ct], calendars: { ...setup.calendars, [id]: { days } } };
  return { setup: autoPayCalendars(next), workDays: calendarTotal({ days }), closedFromList: days.filter((d) => d.kind === 'closed').length };
}

// Marks every weekday from `from` to `to` (inclusive) with a kind and a note; a single date when `to` is empty.
// Dates not in the calendar are added. Weekend dates are skipped unless the kind is closed (a weekend is never a work day).
export function markRange(setup, typeId, from, to, kind, note = '') {
  const cal = setup.calendars[typeId];
  if (!cal || !from) return { setup, count: 0 };
  const end = to && to >= from ? to : from;
  const map = new Map(cal.days.map((d) => [d.date, d]));
  let count = 0;
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(end + 'T00:00:00Z'); t += 86400000) {
    const date = isoDay(t);
    const dow = new Date(t).getUTCDay();
    if ((dow === 0 || dow === 6) && kind !== 'closed') continue;
    if (dow === 0 || dow === 6) { if (!map.has(date)) continue; } // a weekend already off needs no entry
    map.set(date, { ...(map.get(date) || {}), date, kind, note: note || map.get(date)?.note || (map.has(date) ? 'changed by hand' : 'added by hand') });
    count++;
  }
  const days = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  return { setup: { ...setup, calendars: { ...setup.calendars, [typeId]: { days } } }, count };
}

// ---- Pay schedule by hand (a school with no pay schedule file) ----------------------------------------------------------
// Pasted rows, one pay period per line: "from, thru, pay date" (tab, comma or semicolon between; dates as 2026-07-10 or 7/10/2026).
// A line with a single date is an undated summer row paid on that date. A fourth column is the benefit month. Returns { periods, problems }.
export function parsePeriodsText(text) {
  const periods = [], problems = [];
  String(text ?? '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = line.split(/[\t;,]/).map((x) => x.trim());
    const dates = cells.slice(0, 3).map((c) => (c ? dateOf(c) : ''));
    const benefit = cells[3] || '';
    if (cells.slice(0, 3).some((c, k) => c && !dates[k])) return problems.push({ line: i + 1, text: `Line ${i + 1}: a date could not be read ("${line.trim()}").` });
    const real = dates.filter(Boolean);
    if (real.length === 1) return periods.push({ from: '', thru: '', payDate: real[0], benefitMonth: benefit });
    if (real.length !== 3) return problems.push({ line: i + 1, text: `Line ${i + 1}: give the period start, period end and pay date (or only a pay date for a summer row).` });
    if (dates[0] > dates[1]) return problems.push({ line: i + 1, text: `Line ${i + 1}: the period starts after it ends.` });
    periods.push({ from: dates[0], thru: dates[1], payDate: dates[2], benefitMonth: benefit });
  });
  return { periods, problems };
}

// Periods of a fixed length (7 = weekly, 14 = every two weeks): the first starts on `firstStart`, its pay date is `firstPay`, and each
// next period and pay date follow `days` later. Pay dates that land on a holiday or weekend are the school's to correct in the list.
export function everyNDays(days, firstStart, firstPay, count) {
  const n = Number(days), c = Number(count);
  if (!(n >= 1) || !(c >= 1) || !firstStart || !firstPay) return { periods: [], problems: [{ text: 'Give the length in days, the first period start, the first pay date and how many periods.' }] };
  const add = (iso, k) => new Date(Date.parse(iso + 'T00:00:00Z') + k * 86400000).toISOString().slice(0, 10);
  return { periods: Array.from({ length: c }, (_, i) => ({ from: add(firstStart, i * n), thru: add(firstStart, i * n + n - 1), payDate: add(firstPay, i * n), benefitMonth: '' })), problems: [] };
}

// Replaces the pay periods with `periods`, once for each pay calendar name. The pay rule, the holidays and the balloon date stay.
export function setManualPeriods(setup, calendarNames, periods) {
  const names = (calendarNames || []).map((x) => String(x).trim()).filter(Boolean);
  const rows = [...periods].sort((a, b) => ((a.from || '9999') + a.payDate < (b.from || '9999') + b.payDate ? -1 : 1)).map((p, i) => ({ no: p.from ? i + 1 : null, ...p, calendars: names }));
  const dated = rows.filter((r) => r.from);
  dated.forEach((r, i) => { r.no = i + 1; });
  const pays = [...new Set(rows.filter((r) => !r.from).map((r) => r.payDate))];
  const ps = setup.paySchedule || {};
  const next = { ...setup, paySchedule: { ...ps, balloonPayDate: pays.length === 1 ? pays[0] : ps.balloonPayDate || '', periods: rows, holidays: ps.holidays || [] } };
  return autoPayCalendars(withClosures(next));
}

export function addHoliday(setup, date, note = '', group = '') {
  if (!date) return setup;
  const ps = setup.paySchedule || { periods: [], holidays: [] };
  if ((ps.holidays || []).some((h) => h.date === date && (h.group || '') === (group || ''))) return setup;
  const holidays = [...(ps.holidays || []), { date, note: note.trim(), ...(group.trim() ? { group: group.trim() } : {}) }].sort((a, b) => (a.date < b.date ? -1 : 1));
  return withClosures({ ...setup, paySchedule: { ...ps, holidays } });
}
// Who a holiday or closure is for: '' = everyone, or a contract type or pay calendar name. A row that already exists for the
// new group is not repeated (the changed one is dropped instead).
export function setHolidayGroup(setup, date, group = '', next = '') {
  const ps = setup.paySchedule;
  const g = String(next || '').trim();
  if ((group || '') === g) return setup;
  const dup = ps.holidays.some((h) => h.date === date && (h.group || '') === g);
  const holidays = dup
    ? ps.holidays.filter((h) => !(h.date === date && (h.group || '') === (group || '')))
    : ps.holidays.map((h) => {
        if (!(h.date === date && (h.group || '') === (group || ''))) return h;
        const { group: _old, ...rest } = h;
        // "School Closed/Holiday (Teacher)" moved to another group: the old group leaves the name too
        const old = String(group || '').trim();
        if (old && rest.note && rest.note.toLowerCase().endsWith(`(${old.toLowerCase()})`)) rest.note = rest.note.slice(0, -(old.length + 2)).trim();
        return g ? { ...rest, group: g } : rest;
      });
  return withClosures({ ...setup, paySchedule: { ...ps, holidays } });
}
// The choices for "Only for": the contract types' names and the pay calendars (either one matches a type), without repeats.
export function holidayGroups(setup) {
  const seen = new Map();
  for (const n of [...(setup.contractTypes || []).map((c) => c.name), ...(setup.contractTypes || []).map((c) => c.payCalendar), ...(setup.paySchedule?.periods || []).flatMap((p) => p.calendars || [])]) {
    const k = String(n || '').trim();
    if (k && !seen.has(k.toLowerCase())) seen.set(k.toLowerCase(), k);
  }
  return [...seen.values()];
}
export function removeHoliday(setup, date, group = '') {
  const ps = setup.paySchedule;
  return withClosures({ ...setup, paySchedule: { ...ps, holidays: ps.holidays.filter((h) => !(h.date === date && (h.group || '') === (group || ''))) } });
}

// ---- Calendars of one school can have different days off ----------------------------------------------------------------
// Dates where the contract types do not all agree on whether it is a work day: [{ date, cells: { typeId: true (work) | false } }].
export function calendarDiffs(setup) {
  const ids = setup.contractTypes.map((c) => c.id).filter((id) => setup.calendars[id]);
  if (ids.length < 2) return [];
  const kinds = new Map(ids.map((id) => [id, new Map(setup.calendars[id].days.map((d) => [d.date, d.kind]))]));
  const dates = new Set(ids.flatMap((id) => setup.calendars[id].days.map((d) => d.date)));
  const out = [];
  for (const date of [...dates].sort()) {
    const dow = new Date(date + 'T00:00:00Z').getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const cells = Object.fromEntries(ids.map((id) => [id, WORK_KINDS.includes(kinds.get(id).get(date))]));
    if (new Set(Object.values(cells)).size > 1) out.push({ date, cells });
  }
  return out;
}
// Makes one day a work day (instructional) or a day off (closed) for one contract type. The note records it was done by hand.
export function flipDay(setup, typeId, date) {
  const cal = setup.calendars[typeId];
  const cur = cal?.days.find((d) => d.date === date);
  const work = cur && WORK_KINDS.includes(cur.kind);
  return withClosures(markDay(setup, typeId, date, work ? 'closed' : 'instructional', 'changed by hand'));
}
// markRange on several contract types at once (every type when `typeIds` is 'all').
export function markRangeMany(setup, typeIds, from, to, kind, note = '') {
  const ids = typeIds === 'all' ? setup.contractTypes.map((c) => c.id) : typeIds;
  let s = setup, count = 0;
  for (const id of ids) { const r = markRange(s, id, from, to, kind, note); s = r.setup; count += r.count; }
  return { setup: s, count, types: ids.length };
}
