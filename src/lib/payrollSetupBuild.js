// Builds a school's payroll setup from what the user uploads and confirms (pure: no DOM, no storage).
// Nothing is decided here that the user has not confirmed: color meanings, contract days and pay calendars are proposals
// until they are set on the setup. Everything that varies by school is in the setup, never in code.
import { suggestMapping, buildCalendar, monthCheck } from './calendarFile.js';
import { WORK_KINDS, calendarTotal } from './prorate.js';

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

const workDates = (cal) => cal.days.filter((d) => WORK_KINDS.includes(d.kind)).map((d) => d.date);

// Adds or refreshes one contract type from a calendar tab. Existing choices (pay calendar, hours, declared days) are kept;
// new types start with proposals only where the file shows them. Returns { setup, problems, check }.
export function applyCalendarTab(setup, { sheet, read }, colorMap, over = {}) {
  const { calendar, problems } = buildCalendar(read, colorMap);
  const id = over.id || slug(sheet);
  const old = setup.contractTypes.find((c) => c.id === id);
  const work = workDates(calendar).sort();
  const ct = {
    id, name: old?.name || over.name || sheet,
    declaredDays: old?.declaredDays ?? over.declaredDays ?? daysFromName(sheet),
    firstDay: old?.firstDay || work[0] || '', lastDay: old?.lastDay || work[work.length - 1] || '',
    payCalendar: old?.payCalendar || over.payCalendar || '', hoursPerDay: old?.hoursPerDay ?? over.hoursPerDay ?? null, employeeGroup: old?.employeeGroup || over.employeeGroup || '',
  };
  const next = {
    ...setup,
    contractTypes: old ? setup.contractTypes.map((c) => (c.id === id ? ct : c)) : [...setup.contractTypes, ct],
    calendars: { ...setup.calendars, [id]: calendar },
  };
  return { setup: next, problems, check: monthCheck(calendar, read.typed), total: calendarTotal(calendar) };
}

// Closures: every date any calendar marks closed, plus the pay schedule's holiday list. The school's own closure list is the
// source of truth for non-work days (validateSetup warns when a calendar has a work day on one).
export function closureList(setup) {
  const seen = new Map();
  for (const h of setup.paySchedule?.holidays || []) seen.set(h.date, h.note || '');
  for (const cal of Object.values(setup.calendars)) for (const d of cal.days) if (d.kind === 'closed' && !seen.has(d.date)) seen.set(d.date, d.note || '');
  return [...seen].map(([date, note]) => ({ date, note })).sort((a, b) => (a.date < b.date ? -1 : 1));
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

export function applyPaySchedule(setup, schedule) {
  return withClosures({ ...setup, paySchedule: { balloonPayDate: schedule.balloonPayDate || '', periods: schedule.periods, holidays: schedule.holidays || [] } });
}

export function setContractType(setup, id, patch) {
  return { ...setup, contractTypes: setup.contractTypes.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}
export function removeContractType(setup, id) {
  const { [id]: _drop, ...rest } = setup.calendars;
  return { ...setup, contractTypes: setup.contractTypes.filter((c) => c.id !== id), calendars: rest };
}
