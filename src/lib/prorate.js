// Prorated salary rules (pure: no DOM, no storage). Plan: plans/prorated-salary-calculator.md.
// Dates are ISO strings (YYYY-MM-DD) so they compare as text. Money is rounded to cents once, at the end.

export const WORK_KINDS = ['instructional', 'non-instructional', 'admin']; // anything else (closed, holiday, weekend) is not a work day

// Round to cents, half away from zero (same as Excel ROUND); the tiny nudge keeps 0.285 style values stable.
export function roundCents(x) {
  const s = x < 0 ? -1 : 1;
  return (s * Math.round(Math.abs(x) * 100 + 1e-7)) / 100;
}
export const toCents = (x) => Math.round(roundCents(x) * 100);
export const fromCents = (c) => c / 100;

// ---- Calendar: { days: [{ date, kind }] } ------------------------------------------------------------------------------

export function workDayList(cal) {
  return (cal?.days || [])
    .filter((d) => WORK_KINDS.includes(d.kind))
    .map((d) => d.date)
    .sort();
}
export const calendarTotal = (cal) => workDayList(cal).length;

// Work days from start through end, both ends counted.
export function countWorkDays(cal, start, end) {
  if (!start || !end || start > end) return 0;
  return workDayList(cal).filter((d) => d >= start && d <= end).length;
}
export function monthCounts(cal, start, end) {
  const out = new Map();
  for (const d of workDayList(cal)) {
    if (d < start || d > end) continue;
    const m = d.slice(0, 7);
    out.set(m, (out.get(m) || 0) + 1);
  }
  return [...out].map(([month, days]) => ({ month, days }));
}
export const isWorkDay = (cal, iso) => workDayList(cal).includes(iso);
export function nextWorkDay(cal, iso) {
  return workDayList(cal).find((d) => d >= iso) || null;
}

// ---- Rates ------------------------------------------------------------------------------------------------------------

// Full-year, full-time salary / the contract's full days. Never reduced by FTE. Unrounded.
export function dailyRate(fullYearSalary, contractDays) {
  if (!(fullYearSalary >= 0) || !(contractDays > 0)) return null;
  return fullYearSalary / contractDays;
}
export function hourlyRate(daily, hoursPerDay) {
  if (daily == null || !(hoursPerDay > 0)) return null;
  return daily / hoursPerDay;
}
export const dockPay = (hours, hourly) => (hours > 0 && hourly != null ? hours * hourly : 0);

// ---- Pro-rating -------------------------------------------------------------------------------------------------------

// segments: [{ salary, contractDays, workDays, fte }] (a mid-year FTE or salary change is a second segment).
// Each segment keeps its unrounded amount; the total is rounded once.
// opts.roundDaily: the school rounds the daily rate to cents before multiplying (some schools' workbooks do; RGS does not).
export function prorate(segments, opts = {}) {
  const parts = segments.map((s) => {
    const raw = dailyRate(s.salary, s.contractDays);
    const daily = opts.roundDaily && raw != null ? roundCents(raw) : raw;
    const fte = s.fte == null || s.fte === '' ? 1 : Number(s.fte);
    const gross = daily == null ? 0 : daily * (s.workDays || 0) * fte;
    return { ...s, fte, daily, gross };
  });
  const total = parts.reduce((a, p) => a + p.gross, 0);
  return { parts, proratedCents: toCents(total) };
}

// Balance to be paid, in cents. paid and dock are dollar amounts.
export function balance({ proratedCents, paidYtd = 0, dock = 0 }) {
  const paidC = toCents(paidYtd);
  const dockC = toCents(dock);
  return {
    proratedCents,
    paidCents: paidC,
    dockCents: dockC,
    balanceCents: proratedCents - paidC - dockC,
    paidOverProrated: paidC > proratedCents, // stop: send to research, never calculate around it
  };
}

// ---- Pay periods -------------------------------------------------------------------------------------------------------
// schedule: { balloonPayDate, periods: [{ no, from, thru, payDate, calendars: ['9 month', ...] }] }
// A summer installment row has from and thru empty and payDate = the balloon pay date.

// opts.through: the school pays a contract that runs to the end of its calendar (end on or after opts.yearEnd, the contract type's last day)
// over every pay period from the start to the end of the pay schedule, not only those inside the contract dates (CCC: a contract ending
// 6/9 is still paid through the 8/10 pay date; Gilbert: through 7/30). A contract that ends earlier stops at its own pay period
// (a Gilbert term ending 12/18 is paid through 12/31). Setup rule `payThroughSchedule`.
export function payPlan(schedule, payCalendar, start, end, opts = {}) {
  const through = !!opts.through && (!opts.yearEnd || end >= opts.yearEnd);
  const mine = (schedule.periods || []).filter((p) => p.calendars?.includes(payCalendar));
  const dated = mine.filter((p) => p.from && p.thru);
  // Summer rows (no dates) belong to the contract only when it runs into the last regular period; a contract that ends earlier leaves them out.
  const lastFrom = dated.length ? dated[dated.length - 1].from : null;
  const withSummer = !lastFrom || end >= lastFrom;
  const counted = mine.filter((p) => (p.from && p.thru ? p.thru >= start && (through || p.from <= end) : through || withSummer));
  const balloonDate = schedule.balloonPayDate;
  // Periods paid together on the balloon pay date. One period alone is just a regular period (no balloon).
  const onBalloon = counted.filter((p) => balloonDate && p.payDate === balloonDate).length;
  const balloonPeriods = onBalloon > 1 ? onBalloon : 0;
  const real = counted.filter((p) => p.from && p.thru);
  const lastRegular = real[real.length - 1] || null; // last period with real dates; summer rows have none
  return {
    counted,
    periods: counted.length,
    balloonPeriods,
    totalChecks: counted.length - balloonPeriods + (balloonPeriods > 0 ? 1 : 0),
    beginDate: real[0]?.from || null, // AptaFund "Pay Period Begin Date"
    lumpSumDate: balloonPeriods > 0 ? lastRegular?.thru || null : null, // AptaFund "Lump Sum/Balloon Date": a period end date
    multiplier: balloonPeriods, // AptaFund "Balloon Payment Multiplier"
  };
}

// Equal installments in cents; leftover cents land on the LAST installment (the balloon check when there is one).
export function installments(balanceCents, periods, balloonPeriods = 0) {
  if (!(periods > 0)) return { each: 0, regular: 0, balloonCents: 0, checks: [], totalCents: 0 };
  const each = Math.round(balanceCents / periods); // balance / periods rounded to cents
  const leftover = balanceCents - each * periods;
  const regular = periods - balloonPeriods;
  const checks = [];
  for (let i = 0; i < regular; i++) checks.push({ cents: each, count: 1, kind: 'regular' });
  let balloonCents = 0;
  if (balloonPeriods > 0) {
    balloonCents = each * balloonPeriods + leftover;
    checks.push({ cents: balloonCents, count: balloonPeriods, kind: 'balloon' });
  } else if (checks.length) {
    checks[checks.length - 1].cents += leftover;
  }
  return { each, regular, balloonCents, checks, totalCents: checks.reduce((a, c) => a + c.cents, 0) };
}

// ---- Final payout ------------------------------------------------------------------------------------------------------

// The period (for the employee's pay calendar) that contains the last day worked.
export function periodContaining(schedule, payCalendar, iso) {
  return (
    (schedule.periods || []).find((p) => p.calendars?.includes(payCalendar) && p.from && p.thru && p.from <= iso && iso <= p.thru) || null
  );
}

// The whole balance is paid in one period: the one containing the last day (AptaFund plan "Lump Sum").
export function finalPayoutPlan(schedule, payCalendar, lastDay, balanceCents) {
  const p = periodContaining(schedule, payCalendar, lastDay);
  if (!p) return { ok: false, error: `No pay period on the ${payCalendar} schedule contains ${lastDay}` };
  return { ok: true, period: p, lumpSumDate: p.thru, payDate: p.payDate, amountCents: balanceCents };
}

// ---- Stipends ------------------------------------------------------------------------------------------------------------

// One-time (lump sum): paid in full in its pay period. If the last day comes before that period it is prorated by work days
// within the stipend's own dates and paid on the pay date of the period the last day is in (proration basis to confirm).
export function stipendOneTime({ amount, periodThru, lastDay, start, end, cal }) {
  if (!lastDay || lastDay >= periodThru) return { cents: toCents(amount), prorated: false };
  const total = countWorkDays(cal, start, end);
  const worked = countWorkDays(cal, start, lastDay);
  return { cents: total > 0 ? toCents((amount * worked) / total) : 0, prorated: true, worked, total };
}
// Continuous: the same logic as the contract, over the stipend's own dates (use prorate with one segment).
// Hourly: paid as hours come in; information only.
export const stipendHourly = () => ({ cents: 0, informationOnly: true });

// ---- Checks (stop / warn / ok) ------------------------------------------------------------------------------------------

const chk = (level, id, text) => ({ level, id, text });

export function calendarChecks(cal, { declaredDays, firstDay, lastDay } = {}) {
  const out = [];
  const total = calendarTotal(cal);
  if (declaredDays != null) {
    out.push(
      total === declaredDays
        ? chk('ok', 'calendar-total', `Calendar has ${total} work days, as declared`)
        : chk('stop', 'calendar-total', `Calendar has ${total} work days but the contract type says ${declaredDays}`),
    );
  }
  for (const d of cal?.days || []) {
    const dow = new Date(d.date + 'T00:00:00Z').getUTCDay();
    if (WORK_KINDS.includes(d.kind) && (dow === 0 || dow === 6)) out.push(chk('warn', 'weekend-work-day', `${d.date} is a weekend but is a ${d.kind} day`));
    if (firstDay && d.date < firstDay && WORK_KINDS.includes(d.kind)) out.push(chk('warn', 'before-first-day', `${d.date} is a work day before the first day ${firstDay}`));
    if (lastDay && d.date > lastDay && WORK_KINDS.includes(d.kind)) out.push(chk('warn', 'after-last-day', `${d.date} is a work day after the last day ${lastDay}`));
  }
  return out;
}

// A typed contract end before the contract type's last day (with work days left) is probably the contract text's date, not AptaFund's.
export function endShortCheck(cal, { end, lastDay }) {
  if (!end || !lastDay || end >= lastDay) return [];
  const left = (cal?.days || []).filter((d) => d.date > end && d.date <= lastDay && WORK_KINDS.includes(d.kind)).length;
  return left > 0 ? [chk('warn', 'end-short', `End ${end} is ${left} work day${left === 1 ? '' : 's'} before the contract type's last day ${lastDay}. If this is not a short or fixed-term contract, check the end date: AptaFund jobs for a full contract usually run to the last day, and an earlier end can give fewer installments.`)] : [];
}

export function datesChecks(cal, { start, end, firstDay, lastDay, warnShort = true }) {
  const out = [];
  if (!start || !end) return [chk('stop', 'dates-missing', 'Start and end dates are both needed')];
  if (start > end) out.push(chk('stop', 'dates-order', 'Start date is after the end date'));
  if (firstDay && start < firstDay) out.push(chk('stop', 'start-early', `Start ${start} is before the contract type's first day ${firstDay}`));
  if (lastDay && end > lastDay) out.push(chk('stop', 'end-late', `End ${end} is after the contract type's last day ${lastDay}`));
  if (warnShort) out.push(...endShortCheck(cal, { end, lastDay }));
  if (!isWorkDay(cal, start)) {
    const n = nextWorkDay(cal, start);
    out.push(chk('warn', 'start-not-work-day', `Start ${start} is not a work day; counting from ${n || 'no later work day'}`));
  }
  return out;
}

export function payChecks({ paidOverProrated, balanceCents, daysOverride, paidCents, proratedCents }) {
  const out = [];
  if (paidOverProrated) out.push(chk('stop', 'paid-over', paidCents != null && proratedCents != null ? `Paid YTD (${(paidCents / 100).toFixed(2)}) is more than the pro-rated salary (${(proratedCents / 100).toFixed(2)}) by ${((paidCents - proratedCents) / 100).toFixed(2)}: research before anything is entered (for example a regular payment dated after the last day that has already gone out, or a start date that differs from AptaFund's)` : 'Paid YTD is more than the pro-rated salary: research before anything is entered'));
  else if (balanceCents < 0) out.push(chk('stop', 'negative-balance', 'Balance to be paid is negative'));
  if (daysOverride) out.push(chk('warn', 'days-override', 'Contract days were typed by hand, not counted from the calendar'));
  return out;
}
