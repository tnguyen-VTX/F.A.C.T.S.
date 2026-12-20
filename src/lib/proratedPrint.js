// The one-page printed result of a prorated salary calculation: what payroll gets as support to enter into AptaFund, and the record
// the business office keeps (as a PDF the user saves). Pure: a result in, a page model and its HTML out. A result with a stop has
// no clean page. Employee data is only in this page; nothing is saved.
import { fromCents } from './prorate.js';
import { handFields } from './contractRecord.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const usDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(0, 4)}` : iso || '');
// Every YYYY-MM-DD date in a piece of text or HTML as M/D/YYYY. A date right after a quote, = or a digit is left alone:
// that is an attribute value (a date box keeps its ISO value) or part of a longer number.
// What is inside a <textarea> is the user's own typed or pasted text and is left as it is.
const isoToUs = (t) => t.replace(/(?<![\d"'=\/-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, (_, y, m, d) => `${Number(m)}/${Number(d)}/${y}`);
export const usDates = (text) => String(text ?? '').split(/(<textarea\b[\s\S]*?<\/textarea>)/i).map((part, i) => (i % 2 ? part : isoToUs(part))).join('');
export const money = (c) => (c == null ? '' : fromCents(c).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const dollars = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

// File name the business office uses: "SCHOOL - Last, First - Prorated Salary - FY27" (or "Final Payout"). A name typed
// "First Middle Last" is turned around to "Last, First Middle"; one typed "Last, First" is kept.
export function printFileName({ abbrev, name, fiscalYear, mode }) {
  const raw = String(name || '').trim().replace(/\s+/g, ' ');
  let person = 'Employee';
  if (raw.includes(',')) person = raw.split(',').map((x) => x.trim()).filter(Boolean).join(', ');
  else if (raw.includes(' ')) { const w = raw.split(' '); person = `${w[w.length - 1]}, ${w.slice(0, -1).join(' ')}`; }
  else if (raw) person = raw;
  const fy = `FY${String(fiscalYear).replace(/\D/g, '').slice(-2)}`;
  return `${abbrev || 'School'} - ${person} - ${mode === 'finalPayout' ? 'Final Payout' : 'Prorated Salary'} - ${fy}`.replace(/[\\/:*?"<>|]/g, '');
}

// ctx: { school, abbrev, fiscalYear ('FY2027'), preparedOn (ISO date), sources: { contract, summary, setupSavedAt } }
// Returns null while the result has a stop: there is no clean page to print.
// A warning marked good on the screen is known by its id and its wording: the same warning with other numbers is a new one
export const checkKey = (c) => `${c.id}|${usDates(c.text)}`; // the screen shows dates as M/D/YYYY, keys too

export function printModel(r, ctx) {
  if (!r || !r.ok || !r.proratedCents) return null;
  const c = r.contract;
  const final = r.mode === 'finalPayout';
  const a = r.aptafund;
  const model = {
    title: final ? 'Final Payout Calculation' : 'Prorated Salary Calculation',
    school: ctx.school, fiscalYear: ctx.fiscalYear, preparedOn: ctx.preparedOn,
    fileName: printFileName({ abbrev: ctx.abbrev, name: c.name, fiscalYear: ctx.fiscalYear, mode: r.mode }),
    employee: c.name, position: c.position || '', contractType: r.type.name, payCalendar: r.type.payCalendar,
    // a job read from AptaFund's report: its own salary over its own Work Days, FTE already in the salary
    fullTimeTitle: r.fromJob ? 'The job in AptaFund' : 'Full-time (annualized)',
    salaryHead: r.fromJob ? 'Job salary' : 'Full-year salary',
    fteNote: r.fromJob ? 'FTE is shown for information: the job salary already has it, so it is not applied again.' : '',
    fullTime: r.fromJob ? [
      ['Job salary (FTE included)', dollars(c.salary)], ["The job's Work Days", r.fromJob.workDays], ['Daily rate (Salary / Work Days)', r.daily.toFixed(4)],
      ['Hours per day', r.hoursPerDay ?? ''], ['Hourly rate', r.hourly == null ? '' : r.hourly.toFixed(4)],
    ] : [
      ...(r.proratedContract ? [["Contract's prorated total (typed)", dollars(r.proratedContract.total)], ['Work days in the contract', r.proratedContract.windowDays]] : []),
      // only the full-year salary used: the one typed over the calculated equivalent, when there is one
      r.proratedContract?.override ? ['Full-year salary (typed by hand)', dollars(r.proratedContract.override)] : [r.proratedContract ? 'Full-year equivalent (full time)' : 'Full-year salary (full time)', dollars(r.proratedContract ? r.proratedContract.fullYear : c.salary)], ['Contract days (calendar)', r.contractDays], ['Daily rate', r.daily.toFixed(4)],
      ['Hours per day', r.hoursPerDay ?? ''], ['Hourly rate', r.hourly == null ? '' : r.hourly.toFixed(4)],
    ],
    actual: r.segments.map((s) => ({
      label: s.label || (final ? 'Start to last day' : 'Contract dates'), start: usDate(s.start), end: usDate(s.end), workDays: s.workDays, typed: s.workDays !== s.counted, fte: s.fte, salary: dollars(s.salary), prorated: money(s.grossCents),
    })),
    months: r.months.map((m) => ({ label: monthLabel(m.month), days: m.days })),
    totalDays: r.workDays,
    balance: [
      ['Pro-rated salary', money(r.proratedCents)],
      [`Paid YTD${r.paid?.source ? ' (' + r.paid.source + ')' : ''}${r.paid?.paidThrough ? ', paid through ' + usDate(r.paid.paidThrough) : ''}`, money(r.paidCents)],
      ...(r.dockCents ? [[`Dock pay (${r.dockNote})`, money(r.dockCents)]] : []),
      ...(r.stipendPayCents
        ? [['Salary balance to be paid', money(r.balanceCents)], ['Stipends balance to be paid', money(r.stipendPayCents)], ['Total final payout (enter in AptaFund)', money(r.totalPayoutCents)]]
        : r.combined?.stipendJobs
          ? [['Salary balance to be paid', money(r.balanceCents)], [`Stipends to be paid (${r.combined.stipendJobs})`, money(r.combined.stipendCents)], ['Total to be paid (salary and stipends)', money(r.combined.totalCents)]]
          : [['Balance to be paid', money(r.balanceCents)]]),
    ],
    payout: [],
    aptafund: [],
    distribution: [],
    // at a final payout each stipend is one line: what it earned to the last day, less what it already paid, is what goes out
    stipendPayout: final ? (r.stipends || []).map((s) => ({ description: s.description, hourly: s.kind === 'hourly', earned: s.kind === 'hourly' ? '' : money(s.earnedCents ?? s.payCents), paid: s.paidCents != null ? money(s.paidCents) : '0.00', payout: s.kind === 'hourly' ? '' : money(s.payCents) })) : [],
    stipendPayoutTotal: final ? money(r.stipendPayCents || 0) : '',
    stipends: (r.stipends || []).map((s) => ({ description: s.description, kind: s.kind, code: s.code, note: usDates(s.notes.join(' ')) + (final ? '' : ` AptaFund job: FTE ${s.fte}, hours per day ${s.hoursPerDay}.`), pay: s.payCents != null ? money(s.payCents) : '' })),
    warnings: r.warnings.filter((w) => !(ctx.good || []).includes(checkKey(w))).map((w) => usDates(w.text)),
    markedGood: r.warnings.filter((w) => (ctx.good || []).includes(checkKey(w))).map((w) => usDates(w.text)),
    sources: [],
    hand: handFields(c).map((x) => (c.salaryProrated && x === 'Full-year salary' ? "Contract's prorated salary" : x)),
  };
  if (r.installments) {
    const p = r.plan, i = r.installments;
    model.payout = [
      ['Pay periods', p.periods], ['Gross pay per check', money(i.each)],
      ...(p.balloonPeriods ? [['Pay calendar', r.type.payCalendar], ['Balloon pay date', usDate(ctx.balloonPayDate || '')], ['Periods paid on balloon', p.balloonPeriods], ['Balloon payment', money(i.balloonCents)]] : [['Pay calendar', r.type.payCalendar]]),
      ['Total checks', p.totalChecks], ['Checks add up to', money(i.totalCents)],
    ];
    model.distribution = r.distribution.map((d) => ({ period: d.kind === 'balloon' ? `Balloon (${d.periods} periods)` : String(d.no ?? ''), thru: usDate(d.thru), payDate: usDate(d.payDate), amount: money(d.cents) }));
    // with stipends: the employee's checks are the salary and the stipends together, by pay date
    const cb = r.combined;
    if (cb?.stipendJobs) {
      const count = new Map();
      for (const x of cb.rows) count.set(x.totalCents, (count.get(x.totalCents) || 0) + 1);
      const usual = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      model.payout.splice(2, 0, ['Gross per check, all jobs (usual)', money(usual)]);
      model.distribution = cb.rows.map((x) => ({ period: x.balloon ? 'Balloon' : x.no != null ? String(x.no) : '', thru: usDate(x.thru), payDate: usDate(x.payDate), salary: money(x.salaryCents), stipends: money(x.stipendCents), amount: money(x.totalCents) }));
      model.combinedDist = true;
    }
  } else if (r.finalPlan) {
    model.payout = [['Paid as', 'One lump sum'], ['Lump sum date (end of the pay period holding the last day)', usDate(r.finalPlan.lumpSumDate)], ['Pay date', usDate(r.finalPlan.payDate)], ['Amount', money(r.totalPayoutCents ?? r.balanceCents)], ...(r.originalPlan ? [['Original contract plan', `${r.originalPlan.periods} pay periods${r.originalPlan.balloonPeriods ? `, ${r.originalPlan.balloonPeriods} of them paid on the balloon date (summer periods included)` : ''}`]] : [])];
  }
  if (!final) model.jobs = jobTable(r);
  const acct = (j) => j.accounts.map((x) => `${x.code}  ${money(x.cents)}`).join('; ');
  if (a?.kind === 'newHire') {
    model.aptafund = [
      ['Add Employee Job', `${usDate(a.addJob.startDate)} to ${usDate(a.addJob.endDate)}, ${a.addJob.workDays} work days, salary ${dollars(a.addJob.salary)}, FTE ${a.addJob.fte}, ${a.addJob.hoursPerDay ?? '?'} hours per day`],
      ['Account codes', acct(a.addJob)], ['Payment Plan', a.paymentPlan.name], ['Pay Period Begin Date', usDate(a.paymentPlan.beginDate)], ['Number of Periods', a.paymentPlan.numberOfPeriods],
      ...(a.paymentPlan.multiplier ? [['Lump Sum/Balloon Date', usDate(a.paymentPlan.lumpSumDate)], ['Balloon Payment Multiplier', a.paymentPlan.multiplier]] : []),
    ];
  } else if (a?.kind === 'finalPayout') {
    model.aptafund = [
      ['Original job', `Close it (Job Status Closed), end date ${usDate(a.closeOriginal.endDate)}`],
      ['New job', `${usDate(a.newJob.startDate)} to ${usDate(a.newJob.endDate)}, ${a.newJob.workDays} work days, salary ${dollars(a.newJob.salary)}${a.newJob.stipendBalance ? ' (total final payout: salary balance ' + dollars(a.newJob.salaryBalance) + ' + stipends balance ' + dollars(a.newJob.stipendBalance) + ')' : ''}`],
      ['Account codes', acct(a.newJob)], ['Payment Plan', a.newJob.plan], ['Comment', a.newJob.comment], ['Lump sum date', usDate(a.newJob.lumpSumDate)], ['Employee termination date', usDate(a.terminationDate)],
    ];
  }
  const s = ctx.sources || {};
  model.sources = [
    ['Contract', s.contract || 'typed'],
    ...(final ? [['Paid YTD', r.paid?.source || 'typed']] : []),
    ['Work calendar and pay schedule', `${ctx.school} payroll setup for ${ctx.fiscalYear}${s.setupSavedAt ? ', saved ' + usDate(String(s.setupSavedAt).slice(0, 10)) : ''}`],
  ];
  return model;
}

// A mid-year start: one column per job (the contract, then each stipend) with what makes up its pay, as the old workbook's
// Contract | Stipend | Stipend columns did. Hourly stipends are paid as hours come in: rate only.
function jobTable(r) {
  const c = r.contract;
  const d4 = (n) => (n == null || !Number.isFinite(n) ? '' : n.toFixed(4));
  const codes = (lines) => (lines || []).filter((l) => l.code).map((l) => `${l.code}${l.percent != null && Number(l.percent) !== 100 ? ` (${l.percent}%)` : ''}`).join('; ');
  const fy = r.proratedContract ? r.proratedContract.override ?? r.proratedContract.fullYear : Number(c.salary);
  const salary = {
    head: 'Contract', type: 'Salary', fullYear: dollars(fy), days: r.contractDays, daily: d4(r.daily),
    start: usDate(r.start), end: usDate(r.end), workDays: r.workDays, fte: r.segments?.[0]?.fte ?? c.fte, pay: money(r.proratedCents),
    periods: r.plan?.periods ?? '', each: r.installments ? money(r.installments.each) : '', code: codes(c.lines), job: r.aptafund?.addJob ? `FTE ${r.aptafund.addJob.fte}, ${r.aptafund.addJob.hoursPerDay ?? '?'} h/day` : '',
  };
  const cols = [salary, ...(r.stipends || []).map((s) => {
    const base = { head: s.description, code: s.lines ? codes(s.lines) : s.code || codes(c.lines), job: `FTE ${s.fte}, ${s.hoursPerDay} h/day`, start: usDate(s.start), end: usDate(s.end) };
    if (s.kind === 'hourly') return { ...base, type: 'Hourly', fullYear: '', pay: s.estimateCents != null ? `about ${money(s.estimateCents)}` : 'as worked', each: 'as worked' };
    if (s.kind === 'one-time') return { ...base, type: 'One-time', fullYear: money(s.amountCents), pay: money(s.payCents), periods: 1, each: money(s.payCents) };
    const daily = s.divisor > 0 ? (s.jobDays ? fromCents(s.amountCents) : s.fullYear) / s.divisor : null;
    return { ...base, type: 'Continuous', fullYear: s.jobDays ? `${money(s.amountCents)} (its dates)` : dollars(s.fullYear), days: s.divisor, daily: d4(daily), workDays: s.workDays, fte: '', pay: money(s.payCents), periods: s.plan?.periods ?? '', each: s.installments ? money(s.installments.each) : '' };
  })];
  if (cols.length < 2) return null;
  const pays = [r.proratedCents, ...(r.stipends || []).map((s) => (s.kind === 'hourly' ? 0 : s.payCents || 0))];
  const fulls = [fy, ...(r.stipends || []).map((s) => (s.kind === 'continuous' && !s.jobDays ? s.fullYear : s.kind === 'one-time' ? fromCents(s.amountCents) : 0))];
  const rows = [
    ['Type', 'type'], ['Full-year amount', 'fullYear', dollars(fulls.reduce((t, x) => t + (Number(x) || 0), 0))], ['Contract days', 'days'], ['Daily rate', 'daily'],
    ['Dates', 'dates'], ['Work days', 'workDays'], ['FTE', 'fte'], ['Pro-rated', 'pay', money(pays.reduce((t, x) => t + x, 0))],
    ['Checks', 'checks'], ['Account code', 'code'], ['AptaFund job', 'job'],
  ];
  for (const x of cols) x.checks = x.periods && x.each ? `${x.periods} x ${x.each}${x.periods > 1 && r.installments && x === salary && r.installments.totalCents !== r.installments.each * x.periods ? ' (last adjusted)' : ''}` : x.each || '';
  for (const x of cols) x.dates = x.start || x.end ? `${x.start} to ${x.end}` : '';
  return { heads: cols.map((x) => x.head), rows: rows.map(([label, k, total]) => ({ label, cells: cols.map((x) => x[k] ?? ''), total: total ?? '' })) };
}

const table = (rows, cls = '') => `<table class="pp-kv ${cls}"><tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${esc(v)}</td></tr>`).join('')}</tbody></table>`;

export function printHTML(m) {
  if (!m) return '';
  const actual = `<table class="pp-t"><thead><tr><th></th><th>Start</th><th>End</th><th class="num">Work days</th><th class="num">FTE</th><th class="num">${esc(m.salaryHead || 'Full-year salary')}</th><th class="num">Pro-rated</th></tr></thead><tbody>${m.actual
    .map((s) => `<tr><td>${esc(s.label)}</td><td>${esc(s.start)}</td><td>${esc(s.end)}</td><td class="num">${s.workDays}${s.typed ? ' *' : ''}</td><td class="num">${s.fte}</td><td class="num">${esc(s.salary)}</td><td class="num">${esc(s.prorated)}</td></tr>`)
    .join('')}</tbody></table>${m.actual.some((s) => s.typed) ? '<p class="pp-note">* Work days typed by hand, not counted from the calendar.</p>' : ''}${m.fteNote ? `<p class="pp-note">${esc(m.fteNote)}</p>` : ''}`;
  const months = `<table class="pp-t pp-months"><thead><tr>${m.months.map((x) => `<th class="num">${esc(x.label)}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody><tr>${m.months.map((x) => `<td class="num">${x.days}</td>`).join('')}<td class="num"><b>${m.totalDays}</b></td></tr></tbody></table>`;
  const half = Math.ceil(m.distribution.length / 2);
  // with stipends each pay date shows the salary, the stipends and the employee's total check
  const distRow = (d) => (m.combinedDist
    ? `<tr><td>${esc(d.period)}</td><td>${esc(d.payDate)}</td><td class="num">${esc(d.salary)}</td><td class="num">${esc(d.stipends)}</td><td class="num"><b>${esc(d.amount)}</b></td></tr>`
    : `<tr><td>${esc(d.period)}</td><td>${esc(d.thru)}</td><td>${esc(d.payDate)}</td><td class="num">${esc(d.amount)}</td></tr>`);
  const distHead = m.combinedDist ? '<th>Period</th><th>Pay date</th><th class="num">Salary</th><th class="num">Stipends</th><th class="num">Total</th>' : '<th>Period</th><th>Thru</th><th>Pay date</th><th class="num">Amount</th>';
  const dist = m.distribution.length
    ? `<h3>Expected Payment Plan Distribution${m.combinedDist ? ' (salary and stipends)' : ''}</h3><div class="pp-cols">${[m.distribution.slice(0, half), m.distribution.slice(half)]
        .map((rows) => `<table class="pp-t"><thead><tr>${distHead}</tr></thead><tbody>${rows.map(distRow).join('')}</tbody></table>`)
        .join('')}</div>`
    : '';
  const jobs = m.jobs
    ? `<h3>Each job</h3><table class="pp-t pp-jobs"><thead><tr><th></th>${m.jobs.heads.map((h) => `<th class="num">${esc(h)}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>${m.jobs.rows
        .map((x) => `<tr><td>${esc(x.label)}</td>${x.cells.map((v) => `<td class="num">${esc(v)}</td>`).join('')}<td class="num"><b>${esc(x.total)}</b></td></tr>`)
        .join('')}</tbody></table>`
    : '';
  const stip = m.stipendPayout.length
    ? `<h3>Stipends and additional pay</h3><table class="pp-t"><thead><tr><th>Stipend</th><th class="num">Earned to the last day</th><th class="num">Paid YTD</th><th class="num">Final payout</th></tr></thead><tbody>${m.stipendPayout
        .map((s) => (s.hourly ? `<tr><td>${esc(s.description)}</td><td colspan="3">Hourly: paid as hours come in</td></tr>` : `<tr><td>${esc(s.description)}</td><td class="num">${esc(s.earned)}</td><td class="num">− ${esc(s.paid)}</td><td class="num">${esc(s.payout)}</td></tr>`))
        .join('')}${m.stipendPayout.filter((s) => !s.hourly).length > 1 ? `<tr><td colspan="3"><b>Stipends balance to be paid</b> (included in the Total final payout above)</td><td class="num"><b>${esc(m.stipendPayoutTotal)}</b></td></tr>` : ''}</tbody></table><p class="pp-small">Salary balance + stipends balance = total final payout, entered in AptaFund as one job.</p>`
    : m.stipends.length ? `<h3>Stipends and additional pay</h3><ul class="pp-list">${m.stipends.map((s) => `<li><b>${esc(s.description)}</b> (${esc(s.kind)}${s.code ? ', ' + esc(s.code) : ''}) ${esc(s.note)}</li>`).join('')}</ul>` : '';
  // warnings stay on the screen only: the printout has no warnings or checks section (12/20/2026)
  return `<div class="pp"><header class="pp-h"><div><div class="pp-school">${esc(m.school)} · ${esc(m.fiscalYear)}</div><h2>${esc(m.title)}</h2></div><div class="pp-who"><b>${esc(m.employee)}</b><br>${esc(m.position)}${m.position ? ' · ' : ''}${esc(m.contractType)} · pay calendar ${esc(m.payCalendar)}<br><span class="pp-small">Prepared ${esc(usDate(m.preparedOn))}</span></div></header>
  <div class="pp-cols"><div><h3>${esc(m.fullTimeTitle || 'Full-time (annualized)')}</h3>${table(m.fullTime, 'pp-lab')}</div><div><h3>Balance</h3>${table(m.balance, 'pp-bal pp-lab')}</div></div>
  ${m.jobs && m.actual.length === 1 && !m.actual[0].typed ? '' : `<h3>Actual (pro-rated)</h3>${actual}`}
  <h3>Work days by month</h3>${months}
  <div class="pp-cols pp-wide"><div><h3>${m.distribution.length ? 'Installments' : 'Payout'}</h3>${table(m.payout, 'pp-lab')}</div><div><h3>Enter in AptaFund</h3>${table(m.aptafund)}</div></div>
  ${dist}${m.jobs ? jobs : stip}
  <footer class="pp-f"><b>Sources:</b> ${m.sources.map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(' · ')}.${m.hand.length ? ` <b>Entered by hand:</b> ${esc(m.hand.join(', '))}.` : ''} Calculated by FACTS; nothing on this page is stored.</footer></div>`;
}
