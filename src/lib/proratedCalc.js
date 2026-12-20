// The Prorated Salary Calculator's engine: a contract and the school's payroll setup in, a result out (pure: no DOM, no storage).
// Two kinds: a NEW HIRE (what to put as the prorated contract amount, with the installment plan) and a FINAL PAYOUT (an employee
// leaves early: the balance goes out as one lump sum in the pay period holding the last day). Every number comes from prorate.js
// rules; every stop or warning is listed, and a result with a stop is not clean. Employee data is only used, never kept.
import {
  WORK_KINDS, balance, calendarChecks, calendarTotal, countWorkDays, dailyRate, datesChecks, endShortCheck, dockPay, finalPayoutPlan, fromCents,
  hourlyRate, installments, monthCounts, nextWorkDay, payChecks, payPlan, periodContaining, prorate, stipendOneTime, toCents,
} from './prorate.js';
import { validateContract } from './contractRecord.js';
import { validateSetup } from './payrollSetup.js';
import { compareReportDays } from './paymentSummary.js';

const chk = (level, id, text) => ({ level, id, text });
const money = (c) => (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Splits cents over account lines by percent; the leftover cent(s) go on the largest line so the lines add up exactly.
export function allocate(cents, lines) {
  const out = lines.map((l) => ({ ...l, cents: Math.round((cents * (Number(l.percent) || 0)) / 100) }));
  const diff = cents - out.reduce((s, l) => s + l.cents, 0);
  if (diff && out.length) {
    const big = out.reduce((a, b, i) => (b.cents > out[a].cents ? i : a), 0);
    out[big].cents += diff;
  }
  return out;
}

// Account lines with the same code become one line; each line's percent is its share of the total.
export function mergeAccounts(parts, total) {
  const by = new Map();
  for (const x of parts) {
    const k = x.code || '';
    if (by.has(k)) by.get(k).cents += x.cents;
    else by.set(k, { ...x, cents: x.cents });
  }
  return [...by.values()].map((x) => ({ ...x, percent: total ? Math.round((x.cents / total) * 10000) / 100 : 0 }));
}

// One stipend or additional pay. kind: 'one-time' | 'continuous' | 'hourly'.
// one-time: paid in full in the pay period its first installment date falls in; prorated if the last day comes earlier.
// continuous: like an annual contract. The amount is the full-year amount; the pay is amount x work days in the stipend's dates
//   (default: the contract's dates, ending at the last day at a final payout) / the contract type's days, as an installment plan.
// hourly: like an hourly contract. Rate x hours per day x work days in its dates is an estimate; it is paid as hours come in, so no balance is set up.
const numOr = (v, d) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));
const paidOf = (s) => (s.paid === '' || s.paid == null || !isFinite(Number(s.paid)) ? null : toCents(Number(s.paid)));
// A stipend at a final payout: what it earned to the last day, less what it already paid, goes out
function settlePaid(out, cents, paid, s, lastDay, share) {
  out.earnedCents = cents; out.paidCents = paid; out.paidSource = s.paidSource || 'typed'; out.payCents = cents - paid;
  if (out.payCents < 0 && out.payCents >= -5) { out.notes.push(`Earned ${money(cents)}; already paid ${money(paid)} (${money(-out.payCents)} over, rounding); nothing more to pay.`); out.payCents = 0; } // a few cents of rounding between pay periods is not an overpayment
  else if (out.payCents < 0) out.checks.push(chk('stop', 'stipend-paid-over', `${out.description}: ${money(paid)} is already paid, more than the ${money(cents)} earned to ${lastDay}.`));
  else if (out.payCents === 0) out.notes.push(`Earned ${money(cents)} (${share}); already paid in full; nothing more to pay.`);
  else out.notes.push(`Earned ${money(cents)} (${share}); already paid ${money(paid)}; balance ${money(out.payCents)} as one lump sum in the pay period holding ${lastDay}.`);
}
export function stipendResult(s, ctx) {
  const { setup, cal, payCalendar, lastDay, contractDays, hoursPerDay, contractStart, contractEnd } = ctx;
  const sched = setup.paySchedule;
  const out = { description: s.description || 'Stipend', kind: s.kind, code: s.code || '', lines: Array.isArray(s.lines) && s.lines.filter((l) => l.code).length > 1 ? s.lines.filter((l) => l.code) : null, amountCents: s.amount != null ? toCents(s.amount) : 0, notes: [], checks: [],
    // a stipend is its own AptaFund job that must not count as a position: FTE 0 and 0.10 hours per day (a school's setup may say otherwise)
    // a stipend's own FTE and hours (from the stipend filler or typed) win over the school's default
    fte: numOr(s.fte, setup.rules?.stipendFte ?? 0), hoursPerDay: numOr(s.jobHours, setup.rules?.stipendHoursPerDay ?? 0.1) };
  if (s.kind === 'hourly') {
    out.informationOnly = true;
    const rate = Number(s.rate) || 0, hpd = Number(s.hoursPerDay) || hoursPerDay || 0;
    const hs = s.start || contractStart, he0 = s.end || contractEnd, he = lastDay && he0 && lastDay < he0 ? lastDay : he0;
    if (rate > 0 && hpd > 0 && hs && he) {
      const days = countWorkDays(cal, hs, he);
      out.estimateCents = toCents(rate * hpd * days);
      out.notes.push(`Hourly at $${rate.toFixed(2)}: paid as hours come in. About ${money(out.estimateCents)} if worked every day (${days} work days x ${hpd} hours). No balance is set up.`);
    } else out.notes.push(`Hourly${rate ? ' at $' + rate.toFixed(2) : ''}: paid as hours come in. No balance is set up.`);
    return out;
  }
  if (!(out.amountCents > 0)) { out.checks.push(chk('stop', 'stipend-amount', `${out.description}: no amount.`)); return out; }
  if (s.kind === 'one-time') {
    const per = s.firstInstall ? (sched.periods || []).find((p) => p.calendars?.includes(payCalendar) && p.payDate === s.firstInstall) : null;
    const thru = per?.thru || s.end || s.firstInstall;
    if (s.firstInstall && !per) out.checks.push(chk('warn', 'stipend-period', `${out.description}: ${s.firstInstall} is not a pay date on the ${payCalendar || 'assigned'} pay calendar; its pay period could not be found.`));
    const r = stipendOneTime({ amount: s.amount, periodThru: thru, lastDay, start: s.start, end: s.end, cal });
    Object.assign(out, { start: s.start || '', end: s.end || '' });
    out.payCents = r.cents;
    // at a final payout a one-time stipend already paid (its Paid YTD, typed or from the report) pays only what is left
    const paid = lastDay ? paidOf(s) : null;
    if (paid != null) {
      out.payDate = periodContaining(sched, payCalendar, lastDay)?.payDate || '';
      out.lumpSumDate = periodContaining(sched, payCalendar, lastDay)?.thru || '';
      settlePaid(out, r.cents, paid, s, lastDay, `${money(r.cents)} one-time`);
      return out;
    }
    out.payDate = r.prorated ? periodContaining(sched, payCalendar, lastDay)?.payDate || '' : s.firstInstall || '';
    out.prorated = !!r.prorated;
    out.notes.push(r.prorated ? `Paid ${money(r.cents)} (${r.worked} of ${r.total} work days) on ${out.payDate}: the last day comes before its pay period.` : `Paid in full (${money(r.cents)}) on ${out.payDate || 'its pay date'}.`);
    return out;
  }
  // continuous
  const cs = s.start || contractStart, ce = s.end || contractEnd;
  if (!cs || !ce) { out.checks.push(chk('stop', 'stipend-dates', `${out.description}: a continuous stipend needs start and end dates.`)); return out; }
  const end = lastDay && lastDay < ce ? lastDay : ce;
  const worked = countWorkDays(cal, cs, end);
  // the stipend form states the total for its dates (not a full-year amount): the full-year equivalent is that total x contract days / work days in its dates
  const windowDays = s.isTotal ? countWorkDays(cal, cs, ce) : 0;
  const annual = s.isTotal && windowDays > 0 ? (s.amount * contractDays) / windowDays : s.amount;
  // a stipend job read from AptaFund's report: its Salary is the total for its dates, over its own Work Days
  const jobDays = Number(s.jobWorkDays) > 0 ? Number(s.jobWorkDays) : null;
  const cents = jobDays ? toCents((s.amount * worked) / jobDays) : contractDays > 0 ? toCents((annual * worked) / contractDays) : 0;
  if (jobDays) {
    const calDays = countWorkDays(cal, cs, ce);
    if (calDays !== jobDays) out.checks.push(chk('warn', 'stipend-job-days', `${out.description}: the report's Work Days are ${jobDays}, but the work calendar counts ${calDays} from ${cs} to ${ce}.`));
  }
  out.annualCents = out.amountCents; out.payCents = cents;
  // for the printout's job table: this stipend's own dates, days and full-year amount
  Object.assign(out, { start: cs, end, workDays: worked, divisor: jobDays || contractDays, fullYear: jobDays ? null : annual, isTotal: !!s.isTotal, jobDays });
  const share = jobDays ? `${money(out.amountCents)} for its ${jobDays} work days, ${worked} of them worked` : s.isTotal ? `${money(out.amountCents)} total for its ${windowDays} work days, ${worked} of them worked` : `${money(out.amountCents)} a year x ${worked} of ${contractDays} work days`;
  if (!(cents > 0)) { out.checks.push(chk('stop', 'stipend-days', `${out.description}: no work days fall in ${cs} to ${end}.`)); return out; }
  const plan = payPlan(sched, payCalendar, cs, end, { through: !!setup.rules?.payThroughSchedule, yearEnd: ctx.yearEnd });
  if (lastDay && lastDay < ce) {
    out.lumpSumDate = periodContaining(sched, payCalendar, lastDay)?.thru || '';
    // a stipend that has been paying since its start: only what is earned and not yet paid goes out (paid so far typed on the stipend or read from the report)
    const paid = paidOf(s);
    if (paid != null) settlePaid(out, cents, paid, s, lastDay, share);
    else out.notes.push(`Paid ${money(cents)} (${share}) as one lump sum in the pay period holding ${lastDay}. If this stipend has already been paying, type what was paid (its Paid YTD) or load the Payment Distribution Summary.`);
  } else if (plan.periods > 0) {
    const inst = installments(cents, plan.periods, plan.balloonPeriods);
    out.plan = plan; out.installments = inst;
    out.notes.push(`${money(cents)} (${share}): ${plan.periods} pay periods, ${money(inst.each)} each${plan.balloonPeriods ? `, balloon ${money(inst.balloonCents)}` : ''}.`);
  } else out.checks.push(chk('stop', 'stipend-plan', `${out.description}: no pay periods on the ${payCalendar || 'assigned'} pay calendar fall in ${cs} to ${end}.`));
  return out;
}

// input: { mode: 'newHire' | 'finalPayout', contract, hoursPerDay, paid: { cents?, dollars?, paidThrough?, source? },
//          dockHours, lastDay, extraSegments: [{ salary, fte, start, end }], daysOverride, stipends: [], fileHourlyRate, isCode }
export function calculate(setup, input) {
  const { mode, contract: c } = input;
  const checks = [];
  const stop = (id, text) => checks.push(chk('stop', id, text));
  const res = { mode, ok: false, checks, inputs: [], contract: c };
  const type = (setup.contractTypes || []).find((t) => t.id === c.contractTypeId);
  const cal = type ? setup.calendars[type.id] : null;
  for (const v of validateSetup(setup).filter((x) => x.level === 'stop')) stop('setup-' + v.id, `Payroll setup: ${v.text}`);
  for (const v of validateContract(c, setup, { isCode: input.isCode })) checks.push(v);
  if (mode === 'finalPayout' && !input.lastDay) stop('last-day', 'Type the last day worked.');
  if (input.paidBlocked) stop('paid-job', input.paidBlocked);
  if (!type || !cal) return finish(res);

  const contractDays = calendarTotal(cal);
  const hoursPerDay = Number(input.hoursPerDay ?? c.hoursPerDay ?? type.hoursPerDay) || null;
  const start = c.start;
  const end = mode === 'finalPayout' ? input.lastDay : c.end;
  const hasOverride = input.daysOverride != null && input.daysOverride !== '';
  if (mode === 'finalPayout' && input.lastDay && start && input.lastDay < start) stop('last-before-start', 'The last day is before the contract start date.');
  if (mode === 'finalPayout' && input.lastDay && c.end && input.lastDay > c.end) checks.push(chk('warn', 'last-after-end', `The last day is after the contract end date (${c.end}); this is not a leave before the contract ends.`));
  checks.push(...calendarChecks(cal, { declaredDays: type.declaredDays, firstDay: type.firstDay, lastDay: type.lastDay }));
  if (start && end) checks.push(...datesChecks(cal, { start, end, firstDay: type.firstDay, lastDay: type.lastDay, warnShort: mode !== 'finalPayout' })); // at a final payout the end is the last day worked, early on purpose; the contract's own end is checked instead
  if (mode === 'finalPayout' && c.end) checks.push(...endShortCheck(cal, { end: c.end, lastDay: type.lastDay }));
  if (!start || !end) return finish(res);

  // segments: the contract's own, then any mid-year change (its own dates, salary and FTE)
  // a contract signed mid-year states a prorated total: the daily rate is that total over the contract's own work days
  // (its first to last day), which is the full-year salary x (days in the contract / the calendar's days)
  let firstSalary = Number(c.salary);
  // A job read from AptaFund's Employee Job With Allocation Details report (final payout): its Salary is the pro-rated salary for the
  // job's own dates with FTE already in it, and Rate = Salary / Work Days. The daily amount is Salary / the job's Work Days, times the
  // work days to the last day on the calendar; FTE is not applied again (it is shown for information only).
  const fromJob = !!c.fromJob;
  const jobDays = fromJob ? Number(c.workDays) : null;
  if (fromJob) {
    if (!(jobDays > 0)) stop('job-workdays', "The job's Work Days from the report are missing.");
    if (c.salaryProrated) stop('job-prorated', "A job read from the report already holds its own salary for its dates; it is not a contract's prorated total.");
    const calDays = c.end ? countWorkDays(cal, start, c.end) : null;
    res.fromJob = { workDays: jobDays, calendarDays: calDays, fte: Number(c.fte) };
    if (jobDays > 0 && calDays != null && calDays !== jobDays)
      checks.push(chk('warn', 'job-days-differ', `The report's Work Days for this job are ${jobDays}, but the ${type.name} work calendar counts ${calDays} work days from ${start} to ${c.end}. The daily amount uses the job's ${jobDays} Work Days, as AptaFund does; if that is wrong, change Work Days on the contract.`));
    if (input.paid?.planCents != null && Number.isFinite(Number(c.salary)) && input.paid.planCents !== toCents(Number(c.salary)))
      checks.push(chk('warn', 'job-plan-differs', `The Payment Distribution Summary's plan for this job is ${money(input.paid.planCents)}, but the report's Salary is ${money(toCents(Number(c.salary)))}. One of the two reports is likely out of date.`));
  }
  const divisor = fromJob ? jobDays || 0 : contractDays;
  if (c.salaryProrated && !fromJob) {
    const win = c.end ? countWorkDays(cal, start, c.end) : 0;
    if (!(win > 0)) stop('salary-prorated-window', 'A prorated contract total needs the contract start and end dates with work days between them.');
    else {
      const calculated = (Number(c.salary) * contractDays) / win;
      // the full-year salary can be typed over the calculated equivalent (a manual override, e.g. the salary schedule's 80,000.00 for 80,000.58)
      const override = Number(c.fullYearOverride) > 0 ? Number(c.fullYearOverride) : null;
      firstSalary = override ?? calculated;
      res.proratedContract = { total: Number(c.salary), windowDays: win, fullYear: calculated, override };
    }
  }
  const segIn = [{ salary: firstSalary, fte: c.fte, start, end }, ...(input.extraSegments || [])].filter((s) => s.salary > 0);
  const segs = segIn.map((s, i) => {
    const counted = countWorkDays(cal, s.start, s.end);
    const workDays = hasOverride && segIn.length === 1 ? Number(input.daysOverride) : counted;
    return { ...s, label: segIn.length > 1 ? `Segment ${i + 1}` : '', contractDays: i === 0 ? divisor : contractDays, workDays, counted };
  });
  if (!segs.length) return finish(res);
  const roundDaily = !!setup.rules?.roundDailyRate;
  const p = prorate(segs.map((s, i) => ({ salary: s.salary, contractDays: s.contractDays, workDays: s.workDays, fte: fromJob && i === 0 ? 1 : s.fte })), { roundDaily });
  res.segments = segs.map((s, i) => ({ ...s, daily: p.parts[i].daily, grossCents: toCents(p.parts[i].gross) }));
  const daily = res.segments[0].daily;
  const hourly = hourlyRate(daily, hoursPerDay);
  const hours = Number(input.dockHours) || 0;
  const dockUsd = Number(input.dockDollars) || 0; // some schools dock a dollar amount, not hours
  const dock = dockPay(hours, hourly) + dockUsd;
  if (hours > 0 && hourly == null) stop('dock-needs-hours', 'Dock pay needs the hours per day.');
  const paidDollars = input.paid?.cents != null ? fromCents(input.paid.cents) : Number(input.paid?.dollars) || 0;
  const b = balance({ proratedCents: p.proratedCents, paidYtd: paidDollars, dock });
  checks.push(...payChecks({ paidOverProrated: b.paidOverProrated, balanceCents: b.balanceCents, daysOverride: hasOverride, paidCents: b.paidCents, proratedCents: p.proratedCents }));
  if (input.paid?.periods?.length && start && end) {
    const diff = compareReportDays(input.paid.periods, (setup.paySchedule.periods || []).filter((q) => q.calendars?.includes(type.payCalendar)), (f, t) => countWorkDays(cal, f, t), { start, end: mode === 'finalPayout' && c.end ? c.end : end }); // the report holds the original job, so compare to the contract's end
    if (diff.length) checks.push(chk('warn', 'report-days', `The Payment Distribution Summary counts different contract days than the calendar in ${diff.length} pay period(s): ${diff.slice(0, 4).map((d) => `${d.period} (paid ${d.payDate}) report ${d.report}, calendar ${d.mine}`).join('; ')}${diff.length > 4 ? '; ...' : ''}. Check the contract start and end dates against AptaFund's job.`));
  }
  if (input.fileHourlyRate != null && hourly != null && Math.abs(input.fileHourlyRate - hourly) > 0.01)
    checks.push(chk('warn', 'rate-differs', `The contract data shows an hourly rate of ${Number(input.fileHourlyRate).toFixed(2)}; salary / contract days / hours gives ${hourly.toFixed(2)}.`));
  if (firstSalary && counted(segs) > 0 && divisor > 0) {
    const simple = (firstSalary / (divisor || contractDays));
    if (Math.abs(simple - daily) > (roundDaily ? 0.005 + 1e-9 : 1e-9)) checks.push(chk('warn', 'rate-formula', 'The daily rate is not salary / contract days.'));
  }
  Object.assign(res, {
    type, cal, contractDays, hoursPerDay, daily, hourly, dockCents: b.dockCents, dockHours: hours, dockDollars: dockUsd, dockNote: [hours > 0 && hourly != null ? `${hours} hours at ${hourly.toFixed(4)}` : '', dockUsd > 0 ? `$${dockUsd.toFixed(2)} typed` : ''].filter(Boolean).join(' + '), paidCents: b.paidCents, paid: input.paid || null,
    proratedCents: b.proratedCents, balanceCents: b.balanceCents, months: monthCounts(cal, start, end),
    workDays: segs.reduce((a, s) => a + s.workDays, 0), start, end,
    firstWorkDay: nextWorkDay(cal, start),
  });
  const sched = setup.paySchedule;
  const lines = (c.lines || []).filter((l) => l.code);
  if (!b.paidOverProrated && b.balanceCents >= 0) {
    if (mode === 'newHire') {
      const plan = payPlan(sched, type.payCalendar, start, end, { through: !!setup.rules?.payThroughSchedule, yearEnd: type.lastDay });
      if (plan.periods < 1) stop('no-periods', `No pay periods on the ${type.payCalendar} calendar fall between ${start} and ${end}.`);
      else {
        const inst = installments(b.balanceCents, plan.periods, plan.balloonPeriods);
        const regular = plan.counted.filter((q) => !(plan.balloonPeriods > 0 && q.payDate === sched.balloonPayDate));
        res.plan = plan;
        res.installments = inst;
        res.distribution = [
          ...regular.map((q, i) => ({ no: q.no, thru: q.thru, payDate: q.payDate, cents: inst.checks[i].cents, kind: 'regular' })),
          ...(plan.balloonPeriods > 0 ? [{ no: null, thru: plan.lumpSumDate, payDate: sched.balloonPayDate, cents: inst.balloonCents, kind: 'balloon', periods: plan.balloonPeriods }] : []),
        ];
        res.aptafund = {
          kind: 'newHire',
          addJob: { startDate: start, endDate: end, workDays: res.workDays, salary: fromCents(p.proratedCents), fte: Number(c.fte), hoursPerDay, accounts: allocate(p.proratedCents, lines) },
          paymentPlan: { name: planName(plan), beginDate: plan.beginDate, numberOfPeriods: plan.periods, lumpSumDate: balloonDateFor(setup, plan, sched), multiplier: plan.multiplier || null },
        };
        if (plan.balloonPeriods > 0 && !plan.lumpSumDate) checks.push(chk('warn', 'no-lump-date', 'No balloon date could be found from the pay schedule; check the setup.'));
      }
    } else {
      // The original contract's plan (summer rows included when the contract ran through the year); the prorated amount is by work days to the last day.
      if (c.start && c.end) res.originalPlan = payPlan(sched, type.payCalendar, c.start, c.end, { through: !!setup.rules?.payThroughSchedule, yearEnd: type.lastDay });
      const fp = finalPayoutPlan(sched, type.payCalendar, input.lastDay, b.balanceCents);
      if (!fp.ok) stop('no-period', fp.error);
      else {
        res.finalPlan = fp;
        res.aptafund = {
          kind: 'finalPayout',
          closeOriginal: { status: 'Closed', endDate: input.lastDay },
          newJob: { startDate: start, endDate: input.lastDay, workDays: res.workDays, salary: fromCents(b.balanceCents), fte: Number(c.fte), hoursPerDay, accounts: allocate(b.balanceCents, lines), plan: 'Lump Sum', comment: 'Final Payout.', lumpSumDate: fp.lumpSumDate },
          terminationDate: input.lastDay,
          payDate: fp.payDate,
        };
      }
    }
  }
  const ctx = { setup, cal, payCalendar: type.payCalendar, contractDays, hoursPerDay, contractStart: start, contractEnd: c.end, yearEnd: type.lastDay, lastDay: mode === 'finalPayout' ? input.lastDay : null };
  res.stipends = (input.stipends || []).map((s) => stipendResult(s, ctx));
  for (const s of res.stipends) checks.push(...s.checks);
  // at a final payout the salary balance and the stipends' balances are keyed into AptaFund as ONE job: the total final payout,
  // one lump sum; each stipend's balance goes on its own account code (the salary lines when it has none), merged by code
  if (mode === 'finalPayout') {
    res.stipendPayCents = res.stipends.reduce((t, s) => t + (s.kind === 'hourly' ? 0 : s.payCents || 0), 0);
    res.totalPayoutCents = (res.balanceCents || 0) + res.stipendPayCents;
    if (res.aptafund?.kind === 'finalPayout' && res.stipendPayCents) {
      const job = res.aptafund.newJob;
      const parts = [...job.accounts];
      for (const s of res.stipends) if (s.kind !== 'hourly' && s.payCents > 0) parts.push(...(s.lines ? allocate(s.payCents, s.lines) : s.code ? [{ code: s.code, cents: s.payCents }] : allocate(s.payCents, lines)));
      job.accounts = mergeAccounts(parts, res.totalPayoutCents);
      job.salary = fromCents(res.totalPayoutCents);
      job.salaryBalance = fromCents(res.balanceCents || 0);
      job.stipendBalance = fromCents(res.stipendPayCents);
      if (res.finalPlan) res.finalPlan = { ...res.finalPlan, amountCents: res.totalPayoutCents };
    }
  }
  const seen = new Set();
  for (const s of input.stipends || []) {
    const k = [s.description, s.kind, s.amount, s.start, s.end, s.code].join('|');
    if (seen.has(k)) checks.push(chk('warn', 'stipend-twice', `${s.description || 'A stipend'} is listed twice with the same amount, dates and account code. Remove one if it is the same stipend.`));
    seen.add(k);
  }
  if (mode === 'newHire' && res.installments) res.combined = combine(res, sched);
  return finish(res);
}

// A mid-year start with stipends: the salary and every stipend job together, for the printout's totals and the expected
// payment by pay date (each job is its own AptaFund payment plan; the employee's check on a pay date is their sum). Hourly
// stipends are paid as hours come in and are left out.
function combine(res, sched) {
  const jobs = (res.stipends || []).filter((x) => x.kind !== 'hourly' && x.payCents > 0);
  const byDate = new Map();
  const add = (payDate, thru, no, field, cents, balloon = false) => {
    if (!payDate || !cents) return;
    const row = byDate.get(payDate) || { payDate, thru: thru || '', no: no ?? null, salaryCents: 0, stipendCents: 0, balloon };
    row.balloon = row.balloon || balloon;
    row[field] += cents;
    if (!row.thru && thru) row.thru = thru;
    if (row.no == null && no != null) row.no = no;
    byDate.set(payDate, row);
  };
  for (const d of res.distribution || []) add(d.payDate, d.thru, d.kind === 'balloon' ? null : d.no, 'salaryCents', d.cents, d.kind === 'balloon');
  for (const x of jobs) {
    if (x.plan && x.installments) {
      const regular = x.plan.counted.filter((q) => !(x.plan.balloonPeriods > 0 && q.payDate === sched.balloonPayDate));
      regular.forEach((q, i) => add(q.payDate, q.thru, q.no, 'stipendCents', x.installments.checks[i]?.cents || 0));
      if (x.plan.balloonPeriods > 0) add(sched.balloonPayDate, x.plan.lumpSumDate, null, 'stipendCents', x.installments.balloonCents, true);
    } else add(x.payDate, '', null, 'stipendCents', x.payCents);
  }
  const stipendCents = jobs.reduce((t, x) => t + x.payCents, 0);
  const salaryCents = res.balanceCents || 0;
  const rows = [...byDate.values()].sort((a, b) => a.payDate.localeCompare(b.payDate)).map((r) => ({ ...r, totalCents: r.salaryCents + r.stipendCents }));
  return { salaryCents, stipendCents, totalCents: salaryCents + stipendCents, rows, stipendJobs: jobs.length };
}
// AptaFund's three payment schedules. A pay calendar has a balloon only when 2 or more of its periods share the balloon pay date (RGS Director has none).
// The date AptaFund wants in "Lump Sum/Balloon Date" when a plan has a balloon. It differs by school, so the school's setup says which:
// 'lastPeriodEnd' (the end of the last regular period; RGS: 5/31), 'balloonPayDate' (the date the balloon is paid), or 'fixed' (a month and
// day typed in the setup, such as 5/31, in the year the last regular period ends).
export function balloonDateFor(setup, plan, sched) {
  if (!(plan?.balloonPeriods > 0)) return null;
  const rule = setup.rules?.balloonDate || 'lastPeriodEnd';
  if (rule === 'balloonPayDate') return sched?.balloonPayDate || null;
  if (rule === 'fixed') {
    const m = String(setup.rules?.balloonFixed || '').match(/^\s*(\d{1,2})[/-](\d{1,2})\s*$/);
    const year = (plan.lumpSumDate || sched?.balloonPayDate || '').slice(0, 4);
    return m && year ? `${year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
  }
  return plan.lumpSumDate || null;
}
export const planName = (plan) => (plan.periods === 1 ? 'Lump Sum' : plan.balloonPeriods > 0 ? 'Evenly Over N Periods - Balloon' : 'Evenly Over N Periods');
const counted = (segs) => segs.reduce((a, s) => a + s.workDays, 0);
function finish(res) {
  res.ok = !res.checks.some((x) => x.level === 'stop');
  res.stops = res.checks.filter((x) => x.level === 'stop');
  res.warnings = res.checks.filter((x) => x.level === 'warn');
  return res;
}
