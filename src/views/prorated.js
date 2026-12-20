// Prorated Salary screen: a new hire's prorated contract amount, or a final payout. The school's payroll setup (Payroll setup screen)
// holds calendars and pay schedule; the contract is uploaded (filler row, text PDF) or typed; Paid YTD comes from the Payment
// Distribution Summary. Nothing typed or read here is saved anywhere: leave the screen and it is gone (the printed page is the record).
import * as XLSX from 'xlsx';
import { $, esc } from '../lib/format.js';
import { fileState } from './fileState.js';
import { FY, PF, UI, storage } from '../state.js';
import { loadSetup } from '../lib/payrollSetupStore.js';
import { positionHours, positionType, validateSetup } from '../lib/payrollSetup.js';
import { FIELD_LABEL, contractIsUsable, fromFiller, fromPdf, handFields, newContract, setField, validateContract } from '../lib/contractRecord.js';
import { calculate } from '../lib/proratedCalc.js';
import { readContractFiller, readStipendFiller } from '../lib/contractFiller.js';
import { readContractLines, sameName } from '../lib/contractPdf.js';
import { READ_OPTS as SUM_OPTS, matchStipendJobs, readPaymentSummaryWorkbook } from '../lib/paymentSummary.js';
import { fromCents } from '../lib/prorate.js';
import { abbrevOf } from '../lib/profile.js';
import { checkKey, printFileName, printHTML, printModel, usDates } from '../lib/proratedPrint.js';
import { keepOpen } from './keepOpen.js';
import { contractFromJob, employeeJobs, employeeNames, loadQuestion, readJobAllocationFile, stipendFromJob } from '../lib/jobAllocationReport.js';
import { jobKey, setJobType, typeForJob } from '../lib/jobTypes.js';
import { saveSetup } from '../lib/payrollSetupStore.js';

const fyKey = () => `FY${FY.value}`;
const SRC = { hand: 'typed', filler: 'from the filler', pdf: 'from the PDF', setup: 'from the school\'s positions', job: 'from the jobs report' };
const money = (c) => (c == null ? '' : fromCents(c).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const dollars = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const mark = { stop: '⛔', warn: '⚠️', ok: '✓' };

export function pr() {
  const key = `${PF.active}/${fyKey()}`;
  if (!UI.pr || UI.pr.key !== key) {
    UI.pr = { key, setup: loadSetup(storage, PF.active, fyKey()), mode: 'newHire', contract: newContract(), hours: '', dock: '', dockUsd: '', lastDay: '', paidTyped: '', days: '', extra: [], stipends: [],
      filler: null, fillerPick: '', fillerMsg: '', pdf: null, pdfs: [], pdfPick: '', pdfMsg: '', summary: null, sumPick: '', sumMsg: '', stipRows: null, stipMsg: '', jobs: null, jobPick: '', jobChoice: '', jobMsg: '', jobTypeSel: '', jobAsk: null, jobUsed: null, good: [], files: {} };
  }
  return UI.pr;
}
// The school's payroll account codes (Schools screen), offered while typing an account code
const codeList = () => {
  const list = PF.profiles[PF.active]?.accountCodes || [];
  return `<datalist id="prCodes">${list.map((c) => `<option value="${esc(c.code)}">${esc(c.label || '')}</option>`).join('')}</datalist>`;
};
const badge = (c, k) => (c.source?.[k] ? `<span class="muted hint">${SRC[c.source[k]] || c.source[k]}</span>` : '');
const fld = (label, inner, hint = '') => `<label class="fld"><span>${label}</span>${inner}${hint ? `<span class="muted hint">${hint}</span>` : ''}</label>`;

function paidOf(p) {
  if (p.mode !== 'finalPayout') return p.paidTyped === '' ? null : { dollars: Number(p.paidTyped), source: 'typed' };
  const job = selectedJob(p);
  if (job) return { cents: job.paidYtdCents, planCents: job.salaryCents, paidThrough: job.paidThrough, periods: job.periods, source: `Payment Distribution Summary${p.files?.summary ? ' ' + p.files.summary : ''}${p.summary?.createdOn ? ', run ' + p.summary.createdOn : ''}, ${job.job || 'job'} ${job.ordinal ?? ''}`.trim() };
  return p.paidTyped === '' ? null : { dollars: Number(p.paidTyped), source: 'typed' };
}
const jobChoices = (p) => (p.summary ? p.summary.jobs.filter((j) => sameName(j.employee, p.contract.name)) : []);
function selectedJob(p) {
  const ch = jobChoices(p);
  if (ch.length === 1) return ch[0];
  // a contract from the jobs report: the summary job whose plan is the report's Salary, when exactly one is
  if (p.contract.fromJob && p.sumPick === '' && p.contract.salary != null) {
    const hit = ch.filter((j) => j.salaryCents === Math.round(Number(p.contract.salary) * 100) && !/stipend/i.test(`${j.job} ${j.type}`));
    if (hit.length === 1) return hit[0];
  }
  return ch.find((j) => String(j.ordinal) === String(p.sumPick)) || null;
}

// The employee's stipend jobs in the Payment Distribution Summary (final payout only), and which one goes with each stipend.
const reportStipJobs = (p) => (p.summary && p.mode === 'finalPayout' ? p.summary.jobs.filter((j) => sameName(j.employee, p.contract.name) && /stipend/i.test(`${j.job} ${j.type}`)) : []);
const stipJobsFor = (p, list) => matchStipendJobs(list.map((s) => ({ ...s, amount: s.amount === '' ? null : Number(s.amount) })), reportStipJobs(p));

function compute(p) {
  if (!p.setup) return null;
  const stip = p.stipends.filter((s) => s.kind);
  const jobs = stipJobsFor(p, stip);
  return calculate(p.setup, {
    mode: p.mode, contract: p.mode === 'finalPayout' ? p.contract : { ...p.contract, fromJob: false }, hoursPerDay: p.hours === '' ? null : Number(p.hours), dockHours: Number(p.dock) || 0, dockDollars: Number(p.dockUsd) || 0, lastDay: p.lastDay,
    paid: paidOf(p), paidBlocked: p.mode === 'finalPayout' && jobChoices(p).length > 1 && !selectedJob(p) ? 'Choose the job in the Payment Distribution Summary: this employee has more than one.' : '', extraSegments: p.extra.filter((s) => s.salary && s.start && s.end).map((s) => ({ salary: Number(s.salary), fte: Number(s.fte) || 1, start: s.start, end: s.end })),
    daysOverride: p.days === '' ? null : Number(p.days), stipends: stip.map((s, i) => ({ ...s, amount: s.amount === '' ? null : Number(s.amount), rate: s.rate === '' ? null : Number(s.rate), ...(p.mode === 'finalPayout' && (s.paid === '' || s.paid == null) && jobs[i] ? { paid: jobs[i].paidYtdCents / 100, paidSource: `Payment Distribution Summary, job ${jobs[i].ordinal}` } : {}) })),
  });
}

const todayIso = () => new Date().toISOString().slice(0, 10);
function printCtx(p) {
  const prof = PF.profiles[PF.active] || {};
  const f = p.files || {};
  const contractSrc = [p.contract.source && Object.values(p.contract.source).includes('filler') && `filler${f.filler ? ' (' + f.filler + ')' : ''}`, Object.values(p.contract.source || {}).includes('pdf') && `PDF${f.pdf ? ' (' + f.pdf + ')' : ''}`, Object.values(p.contract.source || {}).includes('job') && `Employee Job With Allocation Details report${f.jobs ? ' (' + f.jobs + ')' : ''}`, Object.values(p.contract.source || {}).includes('hand') && 'typed'].filter(Boolean).join(', ');
  return { school: prof.name || PF.active, abbrev: abbrevOf(prof), fiscalYear: fyKey(), preparedOn: todayIso(), balloonPayDate: p.setup?.paySchedule?.balloonPayDate || '', sources: { contract: contractSrc || 'typed', setupSavedAt: p.setup?.savedAt }, good: p.good || [] };
}
function resultHTML(p) {
  const r = compute(p);
  if (!r) return '';
  // a warning the user has looked at can be marked good: it leaves the list (warnings are never printed); a stop never can.
  // The mark holds the warning's wording, so a warning whose numbers change comes back.
  const good = new Set(p.good || []);
  const isGood = (c) => c.level === 'warn' && good.has(checkKey(c));
  const list = r.checks.filter((c) => c.level !== 'ok' && !isGood(c));
  const marked = r.checks.filter(isGood);
  const okBtn = (c) => (c.level === 'warn' ? ` <button class="btn small" data-act="prCheckOk" data-key="${esc(checkKey(c))}">Mark as good</button>` : '');
  const checks = (list.length ? `<ul class="plain">${list.map((c) => `<li>${mark[c.level]} ${esc(c.text)}${okBtn(c)}</li>`).join('')}</ul>` : `<p class="muted">✓ No stops or warnings${marked.length ? ' left' : ''}.</p>`)
    + (marked.length ? `<details class="good-checks"><summary>✓ ${marked.length} warning${marked.length > 1 ? 's' : ''} marked good</summary><ul class="plain">${marked.map((c) => `<li class="muted">✓ ${esc(c.text)} <button class="btn small" data-act="prCheckUndo" data-key="${esc(checkKey(c))}">Undo</button></li>`).join('')}</ul><p class="muted">Marked good only in this page. Warnings are not printed.</p></details>` : '');
  const head = `<section class="panel"><h2>Checks</h2>${r.ok ? '' : '<div class="warn"><b>Not clean.</b> Fix the stops below. No values to enter are given while there is a stop.</div>'}${checks}</section>`;
  if (!r.proratedCents && !r.segments) return head;
  const kv = (rows) => `<table class="t"><tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table>`;
  const seg = r.segments
    ? `<h3>The calculation</h3>${r.fromJob ? `<p class="muted">From the employee's job in AptaFund: daily amount = job salary / the job's ${r.fromJob.workDays} Work Days, times the work days to the last day. FTE (${r.fromJob.fte}) is already in the job salary, so it is not applied again.</p>` : ''}${r.proratedContract ? `<p class="muted">The salary typed, ${dollars(r.proratedContract.total)}, is the contract's prorated total for its ${r.proratedContract.windowDays} work days (${esc(r.contract.start)} to ${esc(r.contract.end)}). ${r.proratedContract.override ? '' : `The daily rate is that total divided by ${r.proratedContract.windowDays};`} the full-year equivalent on the ${r.contractDays}-day calendar is ${dollars(r.proratedContract.fullYear)}.${r.proratedContract.override ? ` The full-year salary used is ${dollars(r.proratedContract.override)}, typed by hand (manual override), so the pro-rated salary is ${dollars(r.proratedContract.override)} x the work days / ${r.contractDays}.` : ''}</p>` : ''}<div class="scroll"><table class="t"><thead><tr><th></th><th>${r.fromJob ? 'Job salary' : 'Full-year salary'}</th><th>${r.fromJob ? "The job's Work Days" : 'Contract days'}</th><th>Daily rate</th><th>Work days</th><th>FTE</th><th>Pro-rated</th></tr></thead><tbody>${r.segments
        .map((s) => `<tr><td>${esc(s.label || '')} ${esc(s.start)} to ${esc(s.end)}</td><td class="num">${dollars(s.salary)}</td><td class="num">${s.contractDays}</td><td class="num">${s.daily.toFixed(4)}</td><td class="num">${s.workDays}${s.workDays !== s.counted ? ' (typed)' : ''}</td><td class="num">${s.fte}</td><td class="num">${money(s.grossCents)}</td></tr>`)
        .join('')}</tbody></table></div>
    ${kv([
      ['Pro-rated salary', money(r.proratedCents)],
      ['Paid YTD' + (r.paid?.source ? ` (${esc(r.paid.source)})` : ''), money(r.paidCents)],
      ...(r.dockCents ? [[`Dock pay (${r.dockNote})`, money(r.dockCents)]] : []),
      ...(r.stipendPayCents
        ? [['Salary balance to be paid', money(r.balanceCents)], ['Stipends balance to be paid', money(r.stipendPayCents)], ['<b>Total final payout</b> (enter in AptaFund)', `<b>${money(r.totalPayoutCents)}</b>`]]
        : [['<b>Balance to be paid</b>', `<b>${money(r.balanceCents)}</b>`]]),
    ])}`
    : '';
  const months = r.months?.length ? `<h3>Work days by month</h3><p>${r.months.map((m) => `${esc(m.month)}: <b>${m.days}</b>`).join(' · ')} · Total <b>${r.workDays}</b></p>` : '';
  const inst = r.installments
    ? `<h3>Installments</h3>${kv([
        ['Pay periods', r.plan.periods], ['Each installment', money(r.installments.each)],
        ...(r.plan.balloonPeriods ? [[`Balloon (${r.plan.balloonPeriods} periods paid on ${esc(setupBalloon(p))})`, money(r.installments.balloonCents)]] : []),
        ['Total checks', r.plan.totalChecks], ['Adds up to', money(r.installments.totalCents)],
      ])}<details><summary>Expected Payment Plan Distribution (${r.distribution.length} rows)</summary><table class="t"><thead><tr><th>Period</th><th>Thru</th><th>Pay date</th><th>Amount</th></tr></thead><tbody>${r.distribution
        .map((d) => `<tr><td>${d.kind === 'balloon' ? `Balloon (${d.periods} periods)` : d.no ?? ''}</td><td>${esc(d.thru || '')}</td><td>${esc(d.payDate)}</td><td class="num">${money(d.cents)}</td></tr>`)
        .join('')}</tbody></table></details>`
    : '';
  const a = r.aptafund;
  const acct = (j) => j.accounts.map((x) => `${esc(x.code)} ${money(x.cents)}`).join('<br>');
  const apta = a
    ? a.kind === 'newHire'
      ? `<h3>Enter in AptaFund: mid-year start</h3>${kv([
          ['Add Employee Job: begin / end date', `${esc(a.addJob.startDate)} / ${esc(a.addJob.endDate)}`], ['Work days', a.addJob.workDays], ['Salary', dollars(a.addJob.salary)], ['FTE', a.addJob.fte], ['Hours per day', a.addJob.hoursPerDay ?? ''], ['Account codes', acct(a.addJob)],
          ['Payment plan', esc(a.paymentPlan.name)], ['Pay Period Begin Date', esc(a.paymentPlan.beginDate || '')], ['Number of Periods', a.paymentPlan.numberOfPeriods],
          ...(a.paymentPlan.multiplier ? [['Lump Sum/Balloon Date', esc(a.paymentPlan.lumpSumDate || '')], ['Balloon Payment Multiplier', a.paymentPlan.multiplier]] : []),
        ])}`
      : `<h3>Enter in AptaFund: final payout</h3><p class="muted">Close the original job (end date ${esc(a.closeOriginal.endDate)}), then add one new job for ${a.newJob.stipendBalance ? 'the total final payout (salary balance + stipends balance)' : 'the balance only'}.</p>${kv([
          ['New job: begin / end date', `${esc(a.newJob.startDate)} / ${esc(a.newJob.endDate)}`], ['Work days', a.newJob.workDays], [a.newJob.stipendBalance ? 'Salary (the total final payout)' : 'Salary (the balance)', dollars(a.newJob.salary)], ['Account codes', acct(a.newJob)],
          ['Payment plan', esc(a.newJob.plan)], ['Comment', esc(a.newJob.comment)], ['Lump sum date', esc(a.newJob.lumpSumDate)], ['Pay date', esc(a.payDate)], ['Employee termination date', esc(a.terminationDate)],
        ])}`
    : '';
  const stip = r.stipends?.length
    ? `<h3>Stipends and additional pay</h3><ul class="plain">${r.stipends.map((s) => `<li><b>${esc(s.description)}</b> (${esc(s.kind)}${s.code ? ', ' + esc(s.code) : ''}): ${esc(s.notes.join(' '))} ${r.mode === 'finalPayout' ? '' : `<span class="muted">AptaFund job: FTE ${s.fte}, hours per day ${s.hoursPerDay}</span>`}</li>`).join('')}</ul>`
    : '';
  const hand = handFields(p.contract).map((x) => (p.contract.salaryProrated && x === 'Full-year salary' ? "Contract's prorated salary" : x));
  const how = hand.length ? `<p class="muted">Entered by hand: ${esc(hand.join(', '))}.</p>` : '';
  const model = printModel(r, printCtx(p));
  const printBar = `<div class="toolbar"><button class="btn" data-act="prPrint"${model ? '' : ' disabled'}>Print or save as PDF</button> <span class="muted">${model ? 'One page for payroll. Save it as the record: ' + esc(model.fileName) : 'There is no clean page to print while there is a stop.'}</span></div>`;
  return head + `<section class="panel"><h2>Result</h2>${how}${seg}${months}${inst}${apta}${stip}${printBar}</section>`;
}
const setupBalloon = (p) => p.setup?.paySchedule?.balloonPayDate || '';

// The full-year salary worked out from a contract's prorated total (rounded to cents), with a box to type the salary to use
// instead (a manual override, e.g. the salary schedule's 80,000.00 where the total works out to 80,000.58). The button shows only
// while the box holds an amount other than the one in use.
const fyCents = (n) => (n == null || !Number.isFinite(Number(n)) ? '' : (Math.round(Number(n) * 100) / 100).toFixed(2));
function fyState(p) {
  const r = compute(p);
  const calc = r?.proratedContract ? fyCents(r.proratedContract.fullYear) : '';
  const over = Number(p.contract.fullYearOverride) > 0 ? fyCents(p.contract.fullYearOverride) : '';
  const inUse = over || calc;
  const typed = p.fyDraft != null ? p.fyDraft : inUse;
  const differs = typed !== '' && Number(typed) > 0 && fyCents(typed) !== inUse;
  return { r, calc, over, inUse, typed, differs };
}
const fyNote = (st) => (st.calc
  ? `Calculated from the prorated total: ${Number(st.calc).toLocaleString('en-US', { minimumFractionDigits: 2 })} (${st.r.proratedContract.total.toLocaleString('en-US', { minimumFractionDigits: 2 })} x ${st.r.contractDays} contract days / ${st.r.proratedContract.windowDays} work days in the contract).${st.over ? ` In use: ${Number(st.over).toLocaleString('en-US', { minimumFractionDigits: 2 })}, typed by hand.` : ' Type the full-year salary to use instead, if it differs.'}`
  : 'Fill in the contract type and dates to work out the full-year salary.');
function fyHTML(p) {
  const st = fyState(p);
  return `<label>Full-year salary${st.over ? ' <span class="file-state ok">Manual override in use</span>' : ''}<input type="number" step="0.01" min="0" id="prFyIn" data-in="prFy" value="${esc(st.typed)}"></label>
  <button class="btn" data-act="prFyUse" id="prFyUse"${st.differs ? '' : ' hidden'}>Use this full-year salary</button>${st.over ? ' <button class="btn sec" data-act="prFyClear">Back to the calculated amount</button>' : ''}
  <p class="muted small" id="prFyNote">${esc(fyNote(st))}</p>`;
}

function contractForm(p) {
  const c = p.contract;
  const types = p.setup.contractTypes;
  const lines = [0, 1, 2].map((i) => c.lines[i] || { code: '', percent: '' });
  const job = c.fromJob && p.mode === 'finalPayout';
  // FTE and Hours per day share the left cell, so Hours fills the space beside a tall full-year salary box
  const hoursFld = fld('Hours per day', `<input type="number" step="0.25" min="0" data-in="prHours" value="${esc(p.hours === '' ? (c.hoursPerDay ?? '') : p.hours)}">`, 'Needed for the hourly rate and dock pay.');
  return `<h3>${job ? "Contract (the employee's job in AptaFund)" : 'Contract'}</h3>
  <div class="grid2">
  ${fld('Employee name' + ' ' + badge(c, 'name'), `<input type="text" data-in="prC" data-k="name" value="${esc(c.name)}" placeholder="Last, First">`)}
  ${fld('Position' + ' ' + badge(c, 'position'), `<input type="text" list="prPositions" data-in="prC" data-k="position" data-struct="1" value="${esc(c.position)}"><datalist id="prPositions">${[...(p.setup.positions || []), ...((PF.profiles[PF.active]?.positions) || []).filter((x) => x.active !== false)].filter((x, i, a) => a.findIndex((y) => y.title === x.title) === i).map((x) => `<option value="${esc(x.title)}">`).join('')}</datalist>`, (p.setup.positions || []).length ? 'Choose from this school\'s positions to fill in the contract type.' : 'This school has no positions listed on Payroll setup yet.')}
  ${fld('Contract type ' + badge(c, 'contractTypeId'), `<select data-in="prC" data-k="contractTypeId" data-struct="1"><option value="">Choose…</option>${types.map((t) => `<option value="${esc(t.id)}"${c.contractTypeId === t.id ? ' selected' : ''}>${esc(t.name)}${t.declaredDays ? ' (' + t.declaredDays + ' days)' : ''}</option>`).join('')}</select>`, c.typeSuggestion ? `Suggested from the ${c.typeSuggestion === 'days' ? 'contract days' : 'name'}; check it.` : 'Sets the work calendar and the pay calendar.')}
  ${job
    ? `${fld('Job salary ' + badge(c, 'salary'), `<input type="number" step="0.01" min="0" data-in="prC" data-k="salary" value="${c.salary ?? ''}">`, "AptaFund's salary for this job's dates, with the FTE already in it.")}
  ${fld('Work Days ' + badge(c, 'workDays'), `<input type="number" step="0.5" min="0" data-in="prC" data-k="workDays" value="${c.workDays ?? ''}">`, 'The job\'s Work Days in AptaFund. Daily amount = Job salary / Work Days.')}
  ${fld('FTE ' + badge(c, 'fte'), `<input type="number" step="0.001" min="0" max="1" data-in="prC" data-k="fte" value="${c.fte ?? ''}">`, job ? 'Shown for information: the job salary already has it.' : '')}`
    : `${fld('Full-year, full-time salary ' + badge(c, 'salary'), `<input type="number" step="0.01" min="0" data-in="prC" data-k="salary" value="${c.salary ?? ''}">`, 'The daily rate always uses the full-year salary. FTE is applied afterward.')}
  <div class="stack">${fld('FTE ' + badge(c, 'fte'), `<input type="number" step="0.001" min="0" max="1" data-in="prC" data-k="fte" value="${c.fte ?? ''}">`)}${hoursFld}</div>
  <div class="sal-prorated"><label class="chk"><input type="checkbox" data-in="prC" data-k="salaryProrated" data-struct="1"${c.salaryProrated ? ' checked' : ''}> The salary above is the contract's prorated total (a mid-year start), not a full-year salary</label>
  ${c.salaryProrated ? `<div class="fy-override" id="prFy">${fyHTML(p)}</div>` : ''}</div>`}
  ${job ? hoursFld : ''}
  ${fld('Start date ' + badge(c, 'start'), `<input type="date" data-in="prC" data-k="start" value="${esc(c.start)}">`)}
  ${fld(p.mode === 'finalPayout' ? 'Contract end date ' + badge(c, 'end') : 'End date ' + badge(c, 'end'), `<input type="date" data-in="prC" data-k="end" value="${esc(c.end)}">`, p.mode === 'newHire' ? 'Usually the contract type\'s last day.' : '')}
  </div>
  <h4>Account codes <span class="muted">(percent of the salary)</span></h4>${lines.map((l, i) => `<div class="filters"><label>Code<input type="text" size="42" data-in="prLine" data-i="${i}" data-k="code" list="prCodes" value="${esc(l.code)}"></label><label>%<input type="number" step="0.01" min="0" max="100" style="width:6em" data-in="prLine" data-i="${i}" data-k="percent" value="${l.percent ?? ''}"></label></div>`).join('')}${codeList()}`;
}

// At a final payout: the employee's job and stipends from AptaFund's Employee Job With Allocation Details report
// (plan: plans/final-payout-from-allocation-report.md). Loaded here or on Load reports; kept only in this page unless saved there.
const jobsOf = (p) => (p.jobs && p.jobPick ? employeeJobs(p.jobs, p.jobPick) : null);
const pickedJob = (p) => { const e = jobsOf(p); return e ? e.salaryJob || e.choices[Number(p.jobChoice)] || null : null; };
const typeName = (p, id) => p.setup.contractTypes.find((t) => t.id === id)?.name || id;
function jobsHTML(p) {
  if (p.mode !== 'finalPayout') return '';
  const e = jobsOf(p);
  const job = pickedJob(p);
  const names = p.jobs ? employeeNames(p.jobs) : [];
  const dateRange = (j) => `${j.start} to ${j.end}`;
  let detail = '';
  if (e) {
    const pick = !e.salaryJob && e.choices.length > 1 ? `<div class="filters"><label>Which job<select data-in="prJobChoice"><option value="">Choose…</option>${e.choices.map((j, i) => `<option value="${i}"${String(i) === p.jobChoice ? ' selected' : ''}>${esc(j.title)} (${esc(j.type)}, ${esc(dateRange(j))}, ${dollars(j.salary)})</option>`).join('')}</select></label></div>` : '';
    const stops = e.checks.filter((c) => c.level === 'stop' && c.id !== 'job-pick');
    const fresh = e.stipends.filter((j) => !listed(p, stipendFromJob(j)));
    detail = `${pick}${stops.length ? `<ul class="plain">${stops.map((c) => `<li>${mark.stop} ${esc(c.text)}</li>`).join('')}</ul>` : ''}
    ${job ? `<p><b>${esc(job.title)}</b>: ${esc(dateRange(job))}, ${job.workDays} Work Days, salary ${dollars(job.salary)}, FTE ${job.fte ?? ''}, ${job.hoursPerDay ?? ''} hours per day; ${job.lines.map((l) => `${esc(l.code)} ${l.percent}%`).join(', ')}.</p>
    <div class="toolbar"><button class="btn" data-act="prUseJob">Use this job for the contract</button></div>` : ''}
    ${e.stipends.length ? `<p>${e.stipends.length} stipend job(s): ${e.stipends.map((j) => `${esc(j.title)} (${dollars(j.salary)})`).join(', ')}.</p>${fresh.length ? `<div class="toolbar"><button class="btn" data-act="prJobStips">Add ${fresh.length === e.stipends.length ? `these ${fresh.length}` : `the remaining ${fresh.length}`} stipend${fresh.length === 1 ? '' : 's'}</button></div>` : '<p class="muted">All added below.</p>'}` : ''}`;
  }
  // the contract type of a job contract: the Job Name + Work Days match, confirmed once for the school
  let match = '';
  if (p.contract.fromJob && p.jobUsed) {
    const j = p.jobUsed;
    const t = typeForJob(p.setup, j);
    const sel = p.jobTypeSel || p.contract.contractTypeId || t?.id || '';
    match = t?.how === 'confirmed'
      ? `<p class="muted">Contract type ${esc(typeName(p, t.id))}: the school's match for ${esc(j.jobName)} with ${j.workDays} Work Days (change it on Payroll setup).</p>`
      : `<div class="filters"><label>Contract type for ${esc(j.jobName)} with ${j.workDays} Work Days<select data-in="prJobType"><option value="">Choose…</option>${p.setup.contractTypes.map((x) => `<option value="${esc(x.id)}"${sel === x.id ? ' selected' : ''}>${esc(x.name)}${x.declaredDays ? ' (' + x.declaredDays + ' days)' : ''}</option>`).join('')}</select></label><button class="btn" data-act="prJobTypeOk"${sel ? '' : ' disabled'}>Confirm this match</button></div><p class="muted">${t ? `Suggested from ${t.how === 'position' ? "the school's position of that title" : t.how === 'name' ? 'a contract type of that name' : 'the contract type with those days'}. ` : ''}Confirmed once, it is saved in this school's Payroll setup and used for every ${esc(j.jobName)} job with ${j.workDays} Work Days.</p>`;
  }
  return `<div class="toolbar"><label class="btn">Employee Job With Allocation Details report (.xlsx)…<input type="file" accept=".xlsx,.xls" data-in="prJobsFile" hidden></label> ${fileState(p.jobs ? p.files.jobs || 'the jobs report' : '')} <span class="muted">Run with the Primary column and Job Status starts with Approved. Fills in the employee's job and stipends. Paid YTD still comes from the Payment Distribution Summary.</span></div>
  ${p.jobAsk ? `<div class="warn">${esc(p.jobAsk.text)}</div><div class="toolbar"><button class="btn" data-act="prJobsAccept">Load anyway</button><button class="btn" data-act="prJobsDiscard">Choose another file</button></div>` : ''}
  ${p.jobMsg ? `<p class="muted">${esc(p.jobMsg)}</p>` : ''}
  ${names.length ? `<div class="filters"><label>Employee in the jobs report<select data-in="prJobsPick"><option value="">Choose…</option>${names.map((n) => `<option${n === p.jobPick ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label></div>` : ''}
  ${detail}${match}`;
}

// Where the contract comes from: one source fills it, never both. At a final payout the jobs report is the better one.
export function contractFrom(c) {
  if (c.fromJob) return 'job';
  const v = Object.values(c.source || {});
  if (v.includes('filler')) return 'filler';
  if (v.includes('pdf')) return 'pdf';
  return v.includes('hand') ? 'hand' : '';
}
const FROM = { job: "AptaFund's jobs report", filler: 'the contract filler', pdf: 'the signed contract PDF', hand: 'what was typed' };
function sourcesHTML(p) {
  if (p.mode !== 'finalPayout') return `<h3>Fill in the contract</h3>${uploadsHTML(p)}`;
  const from = contractFrom(p.contract);
  const other = from === 'filler' || from === 'pdf';
  const now = from ? `<p><b>The contract below is filled from ${FROM[from]}.</b></p>` : '<p class="muted">Nothing filled in yet. Use one source, or type the contract below.</p>';
  const better = other && p.jobs ? `<div class="warn caution">The jobs report is loaded. For a final payout it is the better source: use it (Use this job for the contract) unless this employee is not in it.</div>` : '';
  const inUse = (k) => (from === k || (k === 'contract' && other) ? ' <span class="src-tag use">In use</span>' : '');
  return `<h3>Fill in the contract from one source</h3>
  <p class="muted">Use the jobs report <b>or</b> the contract filler / signed PDF, not both: using one replaces what the other filled in.</p>${now}${better}
  <div class="src-card${from === 'job' ? ' on' : ''}"><div class="src-head"><b>1. AptaFund's jobs report</b> <span class="src-tag rec">Recommended for a final payout</span>${inUse('job')}</div>
  <p class="muted">It is the job AptaFund pays on: its salary, Work Days, dates and account codes are the ones the payment plan and Paid YTD were figured on, so the balance ties to AptaFund. Its stipend jobs come with it.</p>${jobsHTML(p)}</div>
  <div class="src-or">or</div>
  <div class="src-card${other ? ' on' : ''}"><div class="src-head"><b>2. Contract filler or signed contract PDF</b>${inUse('contract')}</div>
  <p class="muted">The contract as written. Use it when the employee is not in the jobs report. Its full-year salary is divided by the calendar's contract days, not by the job's Work Days, so the daily rate can differ from AptaFund's job.</p>${uploadsHTML(p)}</div>`;
}

function uploadsHTML(p) {
  const fl = p.filler;
  const filler = `<div class="toolbar"><label class="btn">Contract filler (.xlsx)…<input type="file" accept=".xlsx,.xlsm" data-in="prFillerFile" hidden></label> ${fileState(p.filler ? p.files.filler || 'the contract filler' : '')}
    <label class="btn">Executed contract (PDF)…<input type="file" accept=".pdf,application/pdf" multiple data-in="prPdfFile" hidden></label> ${fileState(p.pdfs.length ? p.pdfs.map((x) => x.name).filter(Boolean).join(', ') || `${p.pdfs.length} PDF(s)` : '')} <span class="muted">Optional. Read in this browser; nothing is uploaded or saved. Or type the contract below.</span></div>
    ${p.fillerMsg ? `<p class="muted">${esc(p.fillerMsg)}</p>` : ''}
    ${fl ? `<div class="filters"><label>Employee in the filler<select data-in="prFillerPick"><option value="">Choose…</option>${fl.employees.map((e, i) => `<option value="${i}"${String(i) === p.fillerPick ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label><button class="btn" data-act="prUseFiller"${p.fillerPick === '' ? ' disabled' : ''}>Use this row</button></div>${fl.warnings.length ? `<p class="muted">${esc(fl.warnings.slice(0, 3).join(' '))}</p>` : ''}` : ''}
    ${p.pdfs.length > 1 ? `<div class="filters"><label>Contract PDF<select data-in="prPdfPick"><option value="">Choose…</option>${p.pdfs.map((x, i) => `<option value="${i}"${String(i) === p.pdfPick ? ' selected' : ''}>${esc(pdfLabel(x))}</option>`).join('')}</select></label><span class="muted">${p.pdfs.length} contract PDFs read. Choose this employee's.</span></div>` : ''}
    ${p.pdfMsg ? `<p class="${/no text|scan|not a layout|could not be read/i.test(p.pdfMsg) ? 'warn' : 'muted'}">${esc(p.pdfMsg)}</p>` : ''}
    ${p.pdf && p.pdf.kind !== 'scanned' && p.pdf.kind !== 'unknown' ? `<table class="t"><thead><tr><th>Value</th><th>Read as</th><th>From this line of the PDF</th></tr></thead><tbody>${Object.entries(p.pdf.fields).filter(([, f]) => !Array.isArray(f.value)).map(([k, f]) => `<tr><td>${esc(k)}</td><td>${esc(String(f.value))}</td><td class="muted">${esc(f.source)}</td></tr>`).join('')}${(p.pdf.fields.lines?.value || []).map((l) => `<tr><td>account code</td><td>${esc(l.code)}${l.percent != null ? ` (${esc(String(l.percent))}%)` : ''}</td><td class="muted">${esc(p.pdf.fields.lines.source)}</td></tr>`).join('')}</tbody></table><div class="toolbar"><button class="btn" data-act="prUsePdf">Use these values</button> <span class="muted">${p.pdf.signed && (!p.pdf.signed.employee || !p.pdf.signed.director) ? 'Not fully signed. ' : ''}${p.pdf.kind === 'agreement' ? `The contract states ${p.pdf.fields.salary ? esc(String(p.pdf.fields.salary.value)) : 'its salary'} for ${p.pdf.fields.workDays ? esc(String(p.pdf.fields.workDays.value)) + ' working days' : 'its working days'}. If those are the whole contract year, that is the full-year salary; type it, with the FTE (this contract does not state one).` : p.pdf.kind === 'licensed' ? (p.pdf.fields.salaryIsProrated?.value ? "The contract states its prorated salary (without the stipends); it fills the salary with \"the contract's prorated total\" ticked." : 'The contract states the base salary, without the stipends; it fills the full-year salary. The stipends are on the Additional Services forms below.') : p.pdf.kind === 'administrator' ? 'The contract states the salary for its school year; it fills the full-year salary. It states no FTE and no account code: type them.' : 'The PDF states the prorated salary, not the full-year one; type the full-year salary.'}</span></div>${pdfStipsHTML(p)}` : ''}`;
  return filler;
}

function payHTML(p) {
  // a mid-year start almost never has pay already made or dock pay: the boxes wait, closed, for the rare case (open when one is filled)
  if (p.mode === 'newHire') {
    const used = [p.paidTyped, p.dock, p.dockUsd].some((v) => v !== '' && v != null);
    return `<details class="paid-dock"${used ? ' open' : ''}><summary>Already paid on this contract, or dock pay? <span class="muted">Rare for a mid-year start; leave closed for a new hire.</span></summary><div class="grid2">${fld('Paid YTD on this contract', `<input type="number" step="0.01" min="0" data-in="prPaid" value="${esc(p.paidTyped)}">`, 'Only when pay already made counts against this contract, such as a move to a new contract partway through the year. It comes off the prorated amount.')}${fld('Dock hours', `<input type="number" step="0.25" min="0" data-in="prDock" value="${esc(p.dock)}">`, 'Unpaid hours before the first check: hours x the hourly rate come off the prorated amount.')}${fld('Dock pay in dollars', `<input type="number" step="0.01" min="0" data-in="prDockUsd" value="${esc(p.dockUsd)}">`, 'For a school that docks a dollar amount; added to any dock hours.')}</div></details>`;
  }
  const ch = jobChoices(p);
  const job = selectedJob(p);
  const sum = `<div class="toolbar"><label class="btn">Payment Distribution Summary (.xlsx)…<input type="file" accept=".xlsx,.xlsm" data-in="prSumFile" hidden></label> ${fileState(p.summary ? p.files.summary || 'the Payment Distribution Summary' : '')} <span class="muted">Paid YTD is the sum of Actuals for this employee's job.</span></div>
    ${p.sumMsg ? `<p class="muted">${esc(p.sumMsg)}</p>` : ''}
    ${p.summary ? (ch.length ? `${ch.length > 1 ? `<div class="filters"><label>Which job<select data-in="prSumPick"><option value="">Choose…</option>${ch.map((j) => `<option value="${esc(j.ordinal)}"${String(j.ordinal) === p.sumPick ? ' selected' : ''}>${esc(j.job)} (job ${esc(j.ordinal)}, ${esc(j.type)})</option>`).join('')}</select></label></div>` : ''}${job ? `<p><b>${esc(job.employee)}</b>, ${esc(job.job)}: paid YTD <b>${money(job.paidYtdCents)}</b> through ${esc(job.paidThrough || 'no pay yet')}; plan total ${money(job.salaryCents)}; remaining ${money(job.remainingCents)}.</p>${p.summary.warnings.filter((w) => w.includes(job.employee)).map((w) => `<p class="warn">${esc(w)}</p>`).join('')}` : '<p class="warn">More than one job matches this employee. Choose the job.</p>'}` : `<p class="warn">No job in this report matches "${esc(p.contract.name || 'the employee')}" (first and last name). Check the spelling, or type Paid YTD below.</p>`) : ''}`;
  return `<h3>Paid YTD, last day and dock</h3>${sum}<div class="grid2">${fld('Last day worked', `<input type="date" data-in="prLast" value="${esc(p.lastDay)}">`)}${fld('Dock hours', `<input type="number" step="0.25" min="0" data-in="prDock" value="${esc(p.dock)}">`)}${fld('Dock pay in dollars', `<input type="number" step="0.01" min="0" data-in="prDockUsd" value="${esc(p.dockUsd)}">`, 'Added to any dock hours.')}${!job ? fld('Paid YTD (typed, if no report)', `<input type="number" step="0.01" min="0" data-in="prPaid" value="${esc(p.paidTyped)}">`, 'Marked "typed" on the result.') : ''}</div>`;
}

// What the Paid YTD box of a final-payout stipend says: the matched report job, or how to fill it
const paidHolder = (j) => (j ? money(j.paidYtdCents).replace(/,/g, '') : '0.00');
const paidNote = (p, j) =>
  `${j ? `Paid YTD comes from the Payment Distribution Summary: ${j.job} job ${j.ordinal} (plan ${money(j.salaryCents)}), paid ${money(j.paidYtdCents)} through ${j.paidThrough || 'no pay yet'}. Leave the box blank to use it; type a number only to change it.` : `What this stipend has already paid this year. ${p.summary ? 'No stipend job in the Payment Distribution Summary has this amount as its plan; type' : 'Load the Payment Distribution Summary to fill it, or type'} the paid YTD. Blank means nothing has been paid.`} The final payout is what was earned to the last day minus this.`;

// A stipend filler row as a stipend card, and whether the same stipend (description, amount, start, account code) is already listed
const fillerStipend = (s) => ({ description: s.description, kind: s.kind, amount: s.amount ?? '', rate: s.rate ?? '', start: s.start || '', end: s.end || '', firstInstall: s.firstInstall || '', code: s.code || '', paid: '', fte: s.fte ?? '', jobHours: s.jobHours ?? '' });
const sameStipend = (a, x) => a.description === x.description && Number(a.amount) === Number(x.amount ?? '') && (a.start || '') === (x.start || '') && (a.code || '') === (x.code || '');
const listed = (p, x) => p.stipends.some((a) => sameStipend(a, x));

function stipHTML(p) {
  const inp = (i, k, v, extra = '') => `data-in="prStip" data-i="${i}" data-k="${k}" value="${esc(v ?? '')}"${extra}`;
  const jobs = stipJobsFor(p, p.stipends);
  const rows = p.stipends
    .map((s, i) => `<div class="stipend-card"><div class="filters">
    <label>Description<input type="text" ${inp(i, 'description', s.description)} size="26"></label>
    <label>Kind<select data-in="prStip" data-i="${i}" data-k="kind" data-struct="1"><option value="">Choose…</option>${['one-time', 'continuous', 'hourly'].map((k) => `<option${s.kind === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
    <label>${s.kind === 'hourly' ? 'Hourly rate' : 'Amount'}<input type="number" step="0.01" style="width:8em" ${inp(i, s.kind === 'hourly' ? 'rate' : 'amount', s.kind === 'hourly' ? s.rate : s.amount)}></label>
    <label class="chk"><input type="checkbox" data-in="prStip" data-i="${i}" data-k="isTotal"${s.isTotal ? ' checked' : ''}> The amount is the total for these dates (not a full-year amount)</label></div>
    <div class="filters">
    <label>Start<input type="date" ${inp(i, 'start', s.start)}></label><label>End<input type="date" ${inp(i, 'end', s.end)}></label>
    <label>Pay date<input type="date" ${inp(i, 'firstInstall', s.firstInstall)}></label>
    <label>Account code<input type="text" list="prCodes" ${inp(i, 'code', s.code)} size="34"></label></div>
    <div class="filters">
    ${p.mode === 'finalPayout' && (s.kind === 'continuous' || s.kind === 'one-time') ? `<label>Paid YTD on this stipend<input type="number" step="0.01" min="0" style="width:8em" id="prStipPaid-${i}" ${inp(i, 'paid', s.paid, ` placeholder="${paidHolder(jobs[i])}"`)}></label>` : ''}
    <label>Job FTE<input type="number" step="0.01" min="0" style="width:6em" ${inp(i, 'fte', s.fte, ` placeholder="${esc(p.setup?.rules?.stipendFte ?? 0)}"`)}></label>
    <label>Job hours/day<input type="number" step="0.01" min="0" style="width:6em" ${inp(i, 'jobHours', s.jobHours, ` placeholder="${esc(p.setup?.rules?.stipendHoursPerDay ?? 0.1)}"`)}></label>
    <button class="btn" data-act="prStipDel" data-i="${i}">Remove</button></div>
    ${p.mode === 'finalPayout' && s.kind === 'continuous' ? `<p class="muted small" id="prStipNote-${i}">${esc(paidNote(p, jobs[i]))}</p>` : ''}</div>`)
    .join('');
  const stipJobs = reportStipJobs(p);
  const left = stipJobs.filter((j) => !jobs.includes(j));
  const jobHint = stipJobs.length ? `<p class="muted">The Payment Distribution Summary has ${stipJobs.length} stipend job(s) for this employee; each stipend below takes the job whose plan is its amount.${left.length ? ` Not matched to a stipend: ${left.map((j) => `job ${esc(j.ordinal)} (plan ${money(j.salaryCents)}, paid ${money(j.paidYtdCents)})`).join('; ')}.` : ''}</p>` : '';
  const matched = (p.stipRows || []).filter((s) => sameName(s.name, p.contract.name));
  return `<h3>Stipends and additional pay</h3><p class="muted">One-time: a lump sum, paid in full in the pay period of its pay date. Continuous: like an annual contract; type the full-year amount and it is prorated by work days (start and end default to the contract's) and paid over the pay periods. Hourly: like an hourly contract; type the rate for an estimate, paid as hours come in.</p>
  ${jobHint}
  ${rows}
  <div class="toolbar"><button class="btn" data-act="prStipAdd">Add a stipend</button> <label class="btn">Stipend filler (.xlsx)…<input type="file" accept=".xlsx,.xlsm" data-in="prStipFile" hidden></label> ${fileState(p.stipRows ? p.files.stip || 'the stipend filler' : '')} ${p.stipMsg ? `<span class="muted">${esc(p.stipMsg)}</span>` : ''}</div>
  ${matched.length ? `<p class="muted">The stipend filler has ${matched.length} stipend(s) for ${esc(p.contract.name || 'this employee')}.</p><ul class="plain">${matched.map((s) => `<li>${esc(s.description)} (${esc(s.kind || s.schedule)}, ${dollars(s.amount)}) ${listed(p, fillerStipend(s)) ? '<span class="muted">added</span>' : `<button class="btn" data-act="prStipFrom" data-i="${p.stipRows.indexOf(s)}">Add</button>`}</li>`).join('')}</ul>${matched.some((s) => !listed(p, fillerStipend(s))) ? `<div class="toolbar"><button class="btn primary" data-act="prStipFromAll">${((n) => (n === 1 ? 'Add the remaining stipend' : `Add all ${n} stipends`))(matched.filter((s) => !listed(p, fillerStipend(s))).length)} from the filler</button></div>` : ''}` : ''}`;
}

// Stipend agreements read from the same PDF as the contract: shown with their source lines, added as stipend cards on request.
function pdfStipsHTML(p) {
  const st = p.pdf?.stipends || [];
  if (!st.length) return '';
  return `<h3>Stipends in this PDF (${st.length})</h3><div class="scroll"><table class="t"><thead><tr><th>Stipend</th><th class="num">Amount</th><th>From</th><th>Through</th><th class="num">Installments</th><th>First installment</th><th>Account code</th></tr></thead><tbody>${st
    .map((x) => `<tr title="${esc(x.source)}"><td>${esc(x.description)}</td><td class="num">${x.amount == null ? '' : esc(x.amount.toFixed(2))}</td><td>${esc(x.start)}</td><td>${esc(x.end)}</td><td class="num">${x.installments ?? ''}</td><td>${esc(x.firstInstall)}</td><td>${esc(x.code)}</td></tr>`)
    .join('')}</tbody></table></div><div class="toolbar"><button class="btn" data-act="prPdfStips">Add these ${st.length} stipends</button> <span class="muted">Each is added for its dates, as the type checked on its form (continuous when the form has none). Check the type of each one and tick "The amount is the total for these dates" where the agreement states a total for a part of the year.</span></div>`;
}

export function viewProrated() {
  // the Load reports step runs this screen's file handlers too: then this screen is not on view and draws nothing
  if (UI.view && UI.view !== 'prorated') return;
  const p = pr();
  // the setup is edited on Payroll setup and saved there; read it again so a change shows here
  p.setup = loadSetup(storage, PF.active, fyKey()) || p.setup;
  const school = PF.profiles[PF.active]?.name || PF.active;
  const main = $('#main');
  const blocked = !p.setup ? 'This school has no payroll setup for ' + fyKey() + ' yet.' : validateSetup(p.setup).some((c) => c.level === 'stop') ? 'This school\'s payroll setup is not ready: ' + validateSetup(p.setup).filter((c) => c.level === 'stop').slice(0, 3).map((c) => c.text).join('; ') + '.' : '';
  if (blocked) {
    main.innerHTML = `<header class="ph"><h1>Prorated salary</h1><p class="sub">${esc(school)} · ${esc(fyKey())}</p></header><div class="warn">${esc(blocked)} Set it up on the <button class="linkbtn" data-act="nav" data-v="payroll">Payroll setup</button> screen first.</div>`;
    return;
  }
  keepOpen(main, usDates(`<header class="ph"><h1>Prorated salary</h1><p class="sub">${esc(school)} · ${esc(fyKey())}. The prorated contract amount for a job that starts mid-year (a new hire, rehire or new job), or the balance for a final payout. Nothing here is saved: the printed page is the record. Calendars and the pay schedule come from this school's payroll setup.</p></header>
  <section class="panel"><fieldset class="mode-pick"><legend>What are you calculating?</legend>
  <label><input type="radio" name="prmode" data-in="prMode" value="newHire"${p.mode === 'newHire' ? ' checked' : ''}><span><b>Mid-year start</b><small>A new hire, a rehire or a new job that starts after the contract year has begun: prorate the contract.</small></span></label>
  <label><input type="radio" name="prmode" data-in="prMode" value="finalPayout"${p.mode === 'finalPayout' ? ' checked' : ''}><span><b>Final payout</b><small>Leaving before the contract ends: the balance still owed.</small></span></label></fieldset>
  ${sourcesHTML(p)}<div id="prform">${contractForm(p)}</div>${p.mode === 'newHire' ? '' : ''}${payHTML(p)}${p.mode === 'newHire' ? extraHTML(p) : ''}${stipHTML(p)}
  <label class="fld"><span>Contract days typed by hand (exception)</span><input type="number" min="0" data-in="prDays" value="${esc(p.days)}" style="width:6em"><span class="muted hint">Leave empty: the days are counted from the calendar. A typed number is marked on the result.</span></label></section>
  <div id="prresult">${resultHTML(p)}</div><div id="prprint">${printSection(p)}</div>`));
}
function extraHTML(p) {
  return `<h3>A change during the year <span class="muted">(optional)</span></h3><p class="muted">If the FTE or salary changes, add a second segment with its own dates. The contract above covers the first.</p>${p.extra
    .map((s, i) => `<div class="filters"><label>Salary<input type="number" step="0.01" data-in="prExtra" data-i="${i}" data-k="salary" value="${esc(s.salary)}" style="width:8em"></label><label>FTE<input type="number" step="0.001" max="1" data-in="prExtra" data-i="${i}" data-k="fte" value="${esc(s.fte)}" style="width:6em"></label><label>From<input type="date" data-in="prExtra" data-i="${i}" data-k="start" value="${esc(s.start)}"></label><label>To<input type="date" data-in="prExtra" data-i="${i}" data-k="end" value="${esc(s.end)}"></label><button class="btn" data-act="prExtraDel" data-i="${i}">Remove</button></div>`)
    .join('')}<div class="toolbar"><button class="btn" data-act="prExtraAdd">Add a segment</button></div>`;
}
function printSection(p) {
  const r = compute(p);
  return printHTML(printModel(r, printCtx(p)));
}
const redraw = () => viewProrated();
const live = () => {
  const el = $('#prresult');
  if (el) keepOpen(el, usDates(resultHTML(pr())));
  const pp = $('#prprint');
  if (pp) pp.innerHTML = printSection(pr());
  // the full-year box follows the prorated total and dates; while it is being typed in, only its note and button change
  const fy = $('#prFy');
  if (fy) {
    const st = fyState(pr());
    if (pr().fyDraft == null) fy.innerHTML = fyHTML(pr());
    else { const n = $('#prFyNote'); if (n) n.textContent = fyNote(st); const b = $('#prFyUse'); if (b) b.hidden = !st.differs; }
  }
  // a stipend's amount picks its report job: keep each Paid YTD box and its note in step without redrawing the boxes
  const p = pr();
  const jobs = stipJobsFor(p, p.stipends);
  p.stipends.forEach((s, i) => {
    const box = $(`#prStipPaid-${i}`);
    if (box) box.placeholder = paidHolder(jobs[i]);
    const note = $(`#prStipNote-${i}`);
    if (note) note.textContent = usDates(paidNote(p, jobs[i]));
  });
};
const buf = async (t) => new Uint8Array(await t.files[0].arrayBuffer());

export const PR_ACT = {
  prFyUse: () => {
    const p = pr();
    const st = fyState(p);
    if (!st.differs) return;
    // the calculated amount typed back in is no override
    p.contract = { ...p.contract, fullYearOverride: fyCents(st.typed) === st.calc ? null : Number(fyCents(st.typed)) };
    p.fyDraft = null;
    redraw();
  },
  prFyClear: () => {
    const p = pr();
    p.contract = { ...p.contract, fullYearOverride: null };
    p.fyDraft = null;
    redraw();
  },
  prCheckOk: (t) => {
    const p = pr();
    if (!p.good.includes(t.dataset.key)) p.good = [...p.good, t.dataset.key];
    redraw();
  },
  prCheckUndo: (t) => {
    const p = pr();
    p.good = p.good.filter((k) => k !== t.dataset.key);
    redraw();
  },
  prPrint: () => {
    const p = pr();
    const r = compute(p);
    const model = printModel(r, printCtx(p));
    if (!model) return;
    // the file name the browser offers when saving as PDF comes from the page title
    const old = document.title;
    document.title = printFileName({ abbrev: printCtx(p).abbrev, name: p.contract.name, fiscalYear: fyKey(), mode: p.mode });
    document.body.classList.add('printing-pr');
    const done = () => {
      document.body.classList.remove('printing-pr');
      document.title = old;
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  },
  prUseFiller: () => {
    const p = pr();
    const e = p.filler?.employees[Number(p.fillerPick)];
    if (!e) return;
    p.contract = fromFiller(e, p.setup);
    p.fyDraft = null;
    p.jobUsed = null;
    p.good = [];
    if (e.hoursPerDay != null) p.hours = String(e.hoursPerDay);
    p.fillerMsg = `Filled from ${e.name}'s row. Check each value.`;
    redraw();
  },
  prUsePdf: () => {
    const p = pr();
    if (!p.pdf?.fields) return;
    const pc = fromPdf(p.pdf);
    // a contract filled from the jobs report is replaced, not mixed with the PDF's values
    let c = p.contract.fromJob ? newContract() : p.contract;
    if (p.contract.fromJob) p.jobUsed = null;
    for (const k of ['name', 'position', 'start', 'end', 'workDays', 'hoursPerDay', 'installments', 'firstInstall', 'lines', 'fte', 'salary']) if (pc.source[k]) c = setField(c, k, pc[k], 'pdf');
    // a layout that states the salary itself (Cesar Chavez, Gordon Bernell) fills it, ticked when it is the prorated total
    if (pc.source.salary) c = { ...c, salaryProrated: !!pc.salaryProrated };
    if (pc.statedSalary) c = { ...c, statedSalary: pc.statedSalary };
    p.contract = { ...c, fullYearOverride: null };
    p.fyDraft = null;
    p.good = [];
    const todo = ['choose the contract type', ...(pc.source.salary ? [] : ['type the full-year salary']), ...(pc.source.fte ? [] : ['check the FTE'])];
    p.pdfMsg = `Values filled from the PDF. Now ${todo.length > 1 ? `${todo.slice(0, -1).join(', ')} and ${todo[todo.length - 1]}` : todo[0]}.`;
    redraw();
  },
  prPdfStips: () => {
    const p = pr();
    const st = p.pdf?.stipends || [];
    const fresh = st.filter((x) => !listed(p, x));
    for (const x of fresh) p.stipends.push({ description: x.description, kind: x.kind || 'continuous', amount: x.amount ?? '', rate: '', start: x.start || '', end: x.end || '', firstInstall: x.firstInstall || '', code: x.code || '', paid: '', fte: '', jobHours: '' });
    p.pdfMsg = `${fresh.length} stipend(s) added from the PDF${st.length > fresh.length ? `; ${st.length - fresh.length} already listed, not added again` : ''}. Check each one below.`;
    redraw();
  },
  prUseJob: () => {
    const p = pr();
    const job = pickedJob(p);
    if (!job) return;
    p.contract = contractFromJob(job, (j) => typeForJob(p.setup, j));
    p.good = [];
    p.jobUsed = job;
    p.jobTypeSel = '';
    if (job.hoursPerDay != null) { p.hours = String(job.hoursPerDay); p.hoursFrom = 'job'; }
    p.sumPick = '';
    p.jobMsg = `Filled from ${job.employee}'s ${job.title} job in the report. Type the last day worked${p.contract.contractTypeId && p.contract.jobTypeHow === 'confirmed' ? '' : ' and confirm the contract type'}.`;
    redraw();
  },
  prJobTypeOk: () => {
    const p = pr();
    const j = p.jobUsed;
    const id = p.jobTypeSel || p.contract.contractTypeId;
    if (!j || !id) return;
    p.setup = setJobType(p.setup, jobKey(j.jobName, j.workDays), id);
    saveSetup(storage, p.setup);
    if (UI.pay?.key === p.key) UI.pay.setup = p.setup; // Payroll setup shows the same setup
    p.contract = { ...setField(p.contract, 'contractTypeId', id, 'job'), jobTypeHow: 'confirmed' };
    p.jobTypeSel = '';
    redraw();
  },
  prJobStips: () => {
    const p = pr();
    const e = jobsOf(p);
    if (!e) return;
    const fresh = e.stipends.map(stipendFromJob).filter((x) => !listed(p, x));
    p.stipends.push(...fresh);
    p.jobMsg = `${fresh.length} stipend(s) added from the jobs report. Paid YTD on each comes from the Payment Distribution Summary.`;
    redraw();
  },
  prJobsAccept: () => {
    const p = pr();
    if (p.jobAsk) { useJobs(p, p.jobAsk.report, p.jobAsk.name); p.jobAsk = null; }
    redraw();
  },
  prJobsDiscard: () => {
    const p = pr();
    p.jobMsg = p.jobAsk ? `${p.jobAsk.name} was not loaded.` : '';
    p.jobAsk = null;
    redraw();
  },
  prStipAdd: () => {
    pr().stipends.push({ description: '', kind: '', amount: '', rate: '', start: '', end: '', firstInstall: '', code: '', paid: '', fte: '', jobHours: '' });
    redraw();
  },
  prStipDel: (t) => {
    pr().stipends.splice(+t.dataset.i, 1);
    redraw();
  },
  prStipFrom: (t) => {
    const p = pr();
    const s = p.stipRows[+t.dataset.i];
    if (!s || listed(p, fillerStipend(s))) return;
    p.stipends.push(fillerStipend(s));
    redraw();
  },
  // every filler stipend for this employee that is not listed yet
  prStipFromAll: () => {
    const p = pr();
    const fresh = (p.stipRows || []).filter((s) => sameName(s.name, p.contract.name)).map(fillerStipend).filter((x) => !listed(p, x));
    p.stipends.push(...fresh);
    p.stipMsg = `${fresh.length} stipend(s) added from the filler. Check each one below.`;
    redraw();
  },
  prExtraAdd: () => {
    pr().extra.push({ salary: pr().contract.salary ?? '', fte: '', start: '', end: '' });
    redraw();
  },
  prExtraDel: (t) => {
    pr().extra.splice(+t.dataset.i, 1);
    redraw();
  },
};

// A contract PDF's text read into values (contractPdf.js). Exported for the Load reports step.
export async function readPdfFile(file) {
  const { pdfToLines } = await import('../lib/pdfText.js');
  let workerSrc;
  // every single-file build runs the worker on the page: its CSP allows no worker file or blob
  if (import.meta.env.MODE.endsWith('-single')) globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  else workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  return readContractLines(await pdfToLines(new Uint8Array(await file.arrayBuffer()), { workerSrc }));
}
const pdfLabel = (x) => `${x.read.fields?.name?.value || x.name}${x.read.kind === 'scanned' ? ' (a scan)' : x.read.kind === 'unknown' ? ' (layout not known)' : ''}`;

function useJobs(p, report, name) {
  p.jobs = report;
  p.files.jobs = name;
  p.jobPick = '';
  p.jobChoice = '';
  const who = employeeNames(report).length;
  p.jobMsg = `${report.jobs.length} Approved job(s) for ${who} employee(s) read from ${name}. ${(report.notes || []).join(' ')}`.trim();
}

export const PR_IN = {
  prJobsFile: async (t) => {
    const p = pr();
    const f = t.files?.[0];
    t.value = '';
    if (!f) return;
    try {
      const r = await readJobAllocationFile(f, PF.profiles[PF.active]);
      if (!r.ok) p.jobMsg = r.error;
      else {
        const ask = loadQuestion(r, PF.profiles[PF.active], fyKey());
        if (ask) p.jobAsk = { report: r, name: f.name, text: `${f.name}: ${ask} Load it anyway?` };
        else useJobs(p, r, f.name);
      }
    } catch (e) {
      p.jobMsg = `${f.name} could not be read: ${e.message || e}`;
    }
    redraw();
  },
  prJobsPick: (t) => { const p = pr(); p.jobPick = t.value; p.jobChoice = ''; redraw(); },
  prJobChoice: (t) => { pr().jobChoice = t.value; redraw(); },
  prJobType: (t) => { pr().jobTypeSel = t.value; redraw(); },
  prMode: (t) => {
    pr().mode = t.value;
    redraw();
  },
  prFy: (t) => {
    const p = pr();
    p.fyDraft = t.value;
    const b = $('#prFyUse');
    if (b) b.hidden = !fyState(p).differs;
  },
  prC: (t) => {
    const p = pr();
    const k = t.dataset.k;
    const v = k === 'salaryProrated' ? t.checked : k === 'salary' || k === 'fte' || k === 'workDays' ? (t.value === '' ? null : Number(t.value)) : t.value;
    p.contract = setField(p.contract, k, v, 'hand');
    // a new prorated total, dates or calendar make a new calculated full-year salary: a typed override no longer applies
    if (['salary', 'start', 'end', 'contractTypeId', 'salaryProrated'].includes(k) && (p.contract.fullYearOverride != null || p.fyDraft != null)) {
      p.contract = { ...p.contract, fullYearOverride: null };
      p.fyDraft = null;
    }
    if (k === 'position') {
      // a position's own hours per day, unless the hours were typed by hand
      const h = positionHours(p.setup, v);
      if (h != null && (p.hours === '' || p.hoursFrom === 'position')) { p.hours = String(h); p.hoursFrom = 'position'; }
      else if (h == null && p.hoursFrom === 'position') { p.hours = ''; p.hoursFrom = ''; }
      // a position the school lists names its contract type (work calendar, pay calendar, hours), unless the type was picked by hand
      const id = positionType(p.setup, v);
      if (id && p.contract.source?.contractTypeId !== 'hand') {
        p.contract = { ...setField(p.contract, 'contractTypeId', id, 'setup'), typeSuggestion: null };
        const type = p.setup.contractTypes.find((x) => x.id === id);
        if (type && !p.contract.end) p.contract = setField(p.contract, 'end', type.lastDay, 'hand');
      }
    }
    if (k === 'contractTypeId') {
      p.contract = { ...p.contract, typeSuggestion: null };
      const type = p.setup.contractTypes.find((x) => x.id === v);
      if (type && !p.contract.end) p.contract = setField(p.contract, 'end', type.lastDay, 'hand');
      if (type?.hoursPerDay && p.hours === '') p.hours = '';
    }
    if (t.dataset.struct) redraw();
    else live();
  },
  prLine: (t) => {
    const p = pr();
    const lines = [0, 1, 2].map((i) => p.contract.lines[i] || { code: '', percent: '' });
    lines[+t.dataset.i] = { ...lines[+t.dataset.i], [t.dataset.k]: t.dataset.k === 'percent' ? (t.value === '' ? '' : Number(t.value)) : t.value.trim() };
    p.contract = setField(p.contract, 'lines', lines.filter((l) => l.code || l.percent !== ''), 'hand');
    live();
  },
  prHours: (t) => { pr().hours = t.value; pr().hoursFrom = 'hand'; live(); },
  prPaid: (t) => { pr().paidTyped = t.value; live(); },
  prDock: (t) => { pr().dock = t.value; live(); },
  prDockUsd: (t) => { pr().dockUsd = t.value; live(); },
  prLast: (t) => { pr().lastDay = t.value; live(); },
  prDays: (t) => { pr().days = t.value; live(); },
  prSumPick: (t) => { pr().sumPick = t.value; redraw(); },
  prFillerPick: (t) => { pr().fillerPick = t.value; redraw(); },
  prStip: (t) => {
    const s = pr().stipends[+t.dataset.i];
    if (!s) return;
    s[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.struct) redraw();
    else live();
  },
  prExtra: (t) => {
    const s = pr().extra[+t.dataset.i];
    if (!s) return;
    s[t.dataset.k] = t.value;
    live();
  },
  prFillerFile: async (t) => {
    const p = pr();
    if (!t.files?.[0]) return;
    try {
      const wb = XLSX.read(await buf(t), { cellDates: true });
      const cols = p.setup?.fillerColumns?.contract || {};
      let r = null;
      for (const n of wb.SheetNames) { r = readContractFiller(wb.Sheets[n], { columns: cols }); if (r) break; }
      p.filler = r;
      p.files.filler = t.files[0].name;
      p.fillerPick = '';
      p.fillerMsg = r ? `${r.employees.length} employee row(s) read.` : 'This file does not match this school\'s contract filler headers. Map the headers on the Payroll setup screen, or type the contract.';
    } catch (e) {
      p.filler = null;
      p.fillerMsg = 'That file could not be read as a workbook.';
    }
    redraw();
  },
  // one or more executed contract PDFs (one per employee): each is read and listed; the last one read is shown
  prPdfFile: async (t) => {
    const p = pr();
    const files = [...(t.files || [])];
    if (!files.length) return;
    const bad = [];
    for (const f of files) {
      try {
        const read = await readPdfFile(f);
        p.pdfs = [...p.pdfs.filter((x) => x.name !== f.name), { name: f.name, read }];
      } catch (e) {
        bad.push(f.name);
      }
    }
    p.files.pdf = files.map((f) => f.name).join(', ');
    const last = p.pdfs.findIndex((x) => x.name === files.filter((f) => !bad.includes(f.name)).slice(-1)[0]?.name);
    p.pdfPick = last >= 0 ? String(last) : p.pdfPick;
    p.pdf = last >= 0 ? p.pdfs[last].read : p.pdf;
    p.pdfMsg = [bad.length ? `${bad.length === files.length && files.length === 1 ? 'That PDF' : bad.join(', ')} could not be read. Type the contract values in.` : '', last >= 0 ? p.pdf.warnings.join(' ') : ''].filter(Boolean).join(' ');
    if (last < 0 && !bad.length) p.pdf = null;
    redraw();
  },
  prPdfPick: (t) => {
    const p = pr();
    const x = p.pdfs[+t.value];
    p.pdfPick = t.value;
    p.pdf = x ? x.read : null;
    p.pdfMsg = x ? x.read.warnings.join(' ') : '';
    redraw();
  },
  prSumFile: async (t) => {
    const p = pr();
    if (!t.files?.[0]) return;
    try {
      p.summary = readPaymentSummaryWorkbook(await buf(t));
      p.files.summary = t.files[0].name;
      p.sumPick = '';
      p.sumMsg = p.summary ? `${p.summary.jobs.length} job(s) in the report (${p.summary.cycle}).` : 'This does not look like a Payment Distribution Summary Report. Nothing was loaded.';
    } catch (e) {
      p.summary = null;
      p.sumMsg = 'That file could not be read as a workbook.';
    }
    redraw();
  },
  prStipFile: async (t) => {
    const p = pr();
    if (!t.files?.[0]) return;
    try {
      const wb = XLSX.read(await buf(t), { cellDates: true });
      const cols = p.setup?.fillerColumns?.stipend || {};
      let r = null;
      for (const n of wb.SheetNames) { r = readStipendFiller(wb.Sheets[n], { columns: cols }); if (r) break; }
      p.stipRows = r ? r.stipends : null;
      p.files.stip = r ? t.files[0].name : '';
      p.stipMsg = r ? `${r.stipends.length} stipend row(s) read; those for ${p.contract.name || 'this employee'} are listed below.` : 'This file does not match this school\'s stipend filler headers.';
    } catch (e) {
      p.stipRows = null;
      p.stipMsg = 'That file could not be read as a workbook.';
    }
    redraw();
  },
};
