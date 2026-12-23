// Journal Entry Maker: reclass actuals (Type Actual) and journal entries for approved BARs (Type Budget).
// Output is what the debits and credits would be, in AptaFund's layout. Rules: context/journal-entries.md.
import * as XLSX from 'xlsx';
import { $, esc, fmtD, fmtM, missingMsg, num, r2 } from '../lib/format.js';
import { D, FY, S, UI, profile, saveStore } from '../state.js';
import { bankCode, barJE, checkJE, jeFileName, jeTotals } from '../lib/je.js';
import { builtinPed, ensureChart, ensurePed, loadChartFile, loadPedFile, pedCheck, pedStatus, pedStringsFor, readRows } from './coaChecks.js';
import { scanInvalid, suggestFixes } from '../lib/ucoaFix.js';
import { abbrevOf, splitWith } from '../lib/profile.js';
import {
  DIMS,
  FILTER_KEYS,
  buildReclassJEs,
  chargeFilter,
  chargeKey,
  hasFilter,
  matchingCharges,
  summarize,
  vendorNames,
} from '../lib/reclass.js';
import { checkAccounts, chartDesc } from '../lib/chartOfAccounts.js';
import { checkBarReport, parseBarReport } from '../lib/barReport.js';
import { JE_STATUSES, addJEStatus, isJEFrozen, reclassedMap, removeJE, saveJE } from '../lib/jeLog.js';

const TABS = [
  ['reclass', 'Reclass actuals'],
  ['fix', 'Fix invalid UCOA codes'],
  ['bar', 'Entry for an approved BAR'],
  ['saved', 'Saved entries'],
];
const SEG_KEYS = ['fund', 'func', 'obj', 'prog', 'loc', 'job'];
const SEG_LABEL = {
  fund: 'Fund',
  func: 'Function',
  obj: 'Object',
  prog: 'Program',
  loc: 'Location',
  job: 'Job class',
};

export function jem() {
  UI.jem ??= {
    tab: 'reclass',
    q: '',
    filter: {},
    changes: {},
    amounts: {},
    made: null,
    bar: null,
    group: { first: 'code', second: 'date', sort: 'key' },
    open: null,
    msg: '',
    fix: { fund: '', pick: {}, barCodes: [] },
  };
  return UI.jem;
}
const jes = () => (S().jes ??= []);
const descOf = (code) =>
  chartDesc(D.chart, code) ||
  D.fa.find((r) => r.code === code)?.acctDesc ||
  D.asr?.funds.get(code.split('-')[0])?.lines.find((l) => l.code === code)?.desc ||
  '';

function acctChecks(list) {
  const p = profile();
  const bank = new Set([...new Set(list.map((c) => c.split('-')[0]))].map((f) => bankCode(p, f)));
  const r = checkAccounts(list, { chart: D.chart, ped: pedCheck(), skip: bank });
  let h = '';
  if (r.adds.length)
    h += `<div class="warn"><b>Add these account strings in AptaFund first:</b><ul>${r.adds
      .map((a) => `<li><span class="code">${esc(a.code)}</span> ${esc(a.why)}</li>`)
      .join('')}</ul></div>`;
  if (r.stops.length)
    h += `<div class="warn"><b>PED does not allow:</b> ${r.stops.map((c) => esc(c)).join(', ')}</div>`;
  if (r.notes.length) h += r.notes.map((n) => `<p class="muted">${esc(n)}</p>`).join('');
  return h;
}

function jeTable(je) {
  const t = jeTotals(je);
  return `<div class="scroll"><table class="t"><thead><tr><th>Seq</th><th>Account code</th><th>Description</th><th>Comment</th><th class="r">Debit</th><th class="r">Credit</th></tr></thead><tbody>${je.lines
    .map(
      (l) =>
        `<tr><td class="num">${l.seq}</td><td><span class="code">${esc(l.code)}</span></td><td>${esc(l.desc)}</td><td>${esc(l.comment)}</td><td class="r num">${l.debit ? fmtM(l.debit) : ''}</td><td class="r num">${l.credit ? fmtM(l.credit) : ''}</td></tr>`,
    )
    .join(
      '',
    )}</tbody><tfoot><tr><th colspan="4">Total</th><td class="r num"><b>${fmtM(t.debit)}</b></td><td class="r num"><b>${fmtM(t.credit)}</b></td></tr></tfoot></table></div>`;
}
const checksHTML = (checks) =>
  checks.length
    ? `<ul class="checks">${checks.map((c) => `<li class="chk-${c.level}"><b>${c.level === 'stop' ? 'Stop' : 'Check'}:</b> ${esc(c.msg)}</li>`).join('')}</ul>`
    : '';
const head = (je) =>
  `<p><b>Type</b> ${esc(je.type)} · <b>Transaction date</b> ${esc(fmtD(je.date))} · <b>Comment</b> ${esc(je.comment)}</p>`;

function entryBlock(je, i, scope) {
  const checks = checkJE(je);
  const stop = checks.some((c) => c.level === 'stop');
  return `<section class="panel"><h3>${esc(je.comment)}</h3>${head(je)}${checksHTML(checks)}${jeTable(je)}
  ${acctChecks(je.lines.map((l) => l.code))}
  <div class="toolbar"><button class="btn primary" data-act="jemSave" data-scope="${scope}" data-i="${i}"${stop ? ' disabled' : ''}>Save entry</button>
  <button class="btn" data-act="jemCopy" data-scope="${scope}" data-i="${i}">Copy lines</button>
  <button class="btn" data-act="jemXlsx" data-scope="${scope}" data-i="${i}">Download Excel</button></div></section>`;
}

// ---- Screen ----
export function viewJEM() {
  const main = $('#main'),
    j = jem();
  if (!D.fa.length && !D.asr) {
    main.innerHTML =
      `<header class="ph"><h1>Journal Entry Maker</h1></header>` +
      missingMsg('Account Summary and Fund Audit');
    return;
  }
  main.innerHTML = `<header class="ph"><h1>Journal Entry Maker</h1><p class="sub">The debits and credits for a reclass of actuals or an approved BAR, in AptaFund's layout, for ${esc(profile().name)} FY${FY.value}. Nothing is sent anywhere: key the entry into AptaFund yourself.</p></header>
  <div id="jemchart"></div>
  <div class="tabs" role="tablist">${TABS.map(([k, n]) => `<button class="btn${j.tab === k ? ' primary' : ''}" role="tab" data-act="jemTab" data-tab="${k}">${n}</button>`).join(' ')}</div>
  <div id="jembody"></div>`;
  Promise.all([ensureChart(), ensurePed()]).then(() => {
    chartPanel();
    body();
  });
  chartPanel();
  body();
}
function chartPanel() {
  const el = $('#jemchart');
  if (!el) return;
  const c = D.chart;
  el.innerHTML = `<section class="panel"><h2>Account checks</h2>
  <p class="muted">Every account code in an entry is checked against the school's AptaFund Chart Of Accounts report, so you know which strings to add in AptaFund first. Codes are also checked against the PED Chart Line Listing (bank accounts are not in it, so they are checked against the school's chart only).</p>
  <p class="${c ? 'loaded' : 'muted'}">${c ? `<b>Chart loaded</b> · ${esc(c.school)} · FY${esc(String(c.fiscalYear))} · ${c.codes.size.toLocaleString()} account codes` : 'No chart loaded for this school and year.'}</p>
  <label class="btn">Load the chart of accounts…<input type="file" accept=".xlsx,.xls" data-in="jemChartFile" hidden></label> ${esc(jem().msg)}
  <p class="${D.pedData || builtinPed() ? 'loaded' : 'muted'}">${pedStatus()}</p>
  <label class="btn">Load a newer PED Chart Line Listing (CSV, Excel or zip)…<input type="file" accept=".csv,.xlsx,.xls,.zip" multiple data-in="jemPedFile" hidden></label> <span class="muted" id="jempedmsg">${esc(jem().pedMsg || '')}</span></section>`;
}
function body() {
  const el = $('#jembody'),
    j = jem();
  if (!el) return;
  if (j.tab === 'reclass') el.innerHTML = reclassHTML();
  else if (j.tab === 'fix') el.innerHTML = fixHTML();
  else if (j.tab === 'bar') el.innerHTML = barHTML();
  else el.innerHTML = savedHTML();
}

// ---- Reclass ----
function reclassHTML() {
  const j = jem(),
    p = profile();
  if (!D.fa.length) return missingMsg('Fund Audit Report');
  const boxes = p.segments
    .filter((x) => FILTER_KEYS.includes(x.key))
    .map(
      (x) =>
        `<label>${SEG_LABEL[x.key]}<input type="text" size="${x.len + 1}" maxlength="${x.len}" inputmode="numeric" data-in="jemFilter" data-k="${x.key}" value="${esc(j.filter[x.key] || '')}" placeholder="any"></label>`,
    )
    .join('');
  const names = vendorNames(D.fa).slice(0, 500);
  return `<section class="panel"><h2>Choose the expenditures</h2><p class="muted">Fill in any parts of the account code to find expenditures. A box left empty means any, and a short value matches everything that starts with it (53 finds 53414). You can also pick a name or vendor, or search the detail text.</p>
  <div class="filters">${boxes}<label>Name / vendor<select data-in="jemFilter" data-k="name"><option value="">Any</option>${names.map((v) => `<option value="${esc(v.name)}"${j.filter.name === v.name ? ' selected' : ''}>${esc(v.name)} (${fmtM(v.total)})</option>`).join('')}</select></label>
  <label>Detail or description<input type="search" data-in="jemFilter" data-k="text" value="${esc(j.filter.text || '')}" placeholder="optional"></label></div></section>
  <div id="jemsummary">${summaryHTML()}</div><div id="jemcharges">${chargesHTML()}</div><div id="jemout">${madeHTML()}</div>`;
}
const filterText = (f) =>
  [
    ...FILTER_KEYS.filter((k) => f[k]).map((k) => `${SEG_LABEL[k].toLowerCase()} ${f[k]}`),
    f.text ? `"${f.text}"` : '',
  ]
    .filter(Boolean)
    .join(', ');
// ---- Summary of actuals ----
const opt = (list, cur, none) =>
  (none ? `<option value="">${none}</option>` : '') +
  list.map(([k, n]) => `<option value="${k}"${cur === k ? ' selected' : ''}>${n}</option>`).join('');
function summaryHTML() {
  const j = jem();
  if (!hasFilter(j.filter)) return '';
  const g = j.group;
  return `<section class="panel"><h2>Sum of actuals</h2><p class="muted">The total of the expenditures above, grouped the way you choose.</p>
  <div class="filters"><label>Group by<select data-in="jemGroup" data-k="first">${opt(DIMS, g.first)}</select></label>
  <label>Then by<select data-in="jemGroup" data-k="second">${opt(DIMS, g.second, 'None')}</select></label>
  <label>Sort by<select data-in="jemGroup" data-k="sort">${opt(
    [
      ['key', 'Name or number'],
      ['high', 'Largest amount first'],
      ['low', 'Smallest amount first'],
    ],
    g.sort,
  )}</select></label></div>
  <div id="jemsumtable">${sumTable()}</div></section>`;
}
function sumTable() {
  const j = jem(),
    g = j.group;
  const rows = chargeFilter(D.fa, j.filter);
  if (!rows.length) return '<p class="muted">No expenditures match.</p>';
  const sm = summarize(rows, {
    first: g.first,
    second: g.second === g.first ? '' : g.second,
    sort: g.sort,
    names: { func: D.asr?.funcNames || {}, fund: D.fundNames || {} },
  });
  return `<div class="scroll"><table class="t"><thead><tr><th>${esc(DIMS.find(([k]) => k === g.first)?.[1] || '')}</th><th class="r">Lines</th><th class="r">Sum of actuals</th></tr></thead><tbody>${sm.groups
    .map(
      (x) =>
        `<tr><td><b>${esc(x.label)}</b></td><td class="r num">${x.count}</td><td class="r num"><b>${fmtM(x.total)}</b></td></tr>${x.children
          .map(
            (c) =>
              `<tr><td class="muted" style="padding-left:1.5em">${esc(c.label)}</td><td class="r num muted">${c.count}</td><td class="r num">${fmtM(c.total)}</td></tr>`,
          )
          .join('')}`,
    )
    .join(
      '',
    )}</tbody><tfoot><tr><th>Total</th><td class="r num">${sm.count}</td><td class="r num"><b>${fmtM(sm.total)}</b></td></tr></tfoot></table></div>`;
}
function chargesHTML() {
  const j = jem(),
    p = profile();
  if (!hasFilter(j.filter))
    return '<section class="panel"><p class="muted">Fill in at least one box above to list expenditures.</p></section>';
  const found = matchingCharges(D.fa, j.filter, reclassedMap(jes()));
  const groups = found.groups;
  if (!groups.length) return '<section class="panel"><p class="muted">No expenditures match.</p></section>';
  return `<section class="panel"><h2>${esc(filterText(j.filter))}</h2>${found.more ? `<div class="warn">${found.codes} account codes match; only the first ${groups.length} are shown. Narrow the filter to see the rest.</div>` : ''}<p class="muted">For each account code, type only the parts that change; the rest stay the same. Then type how much of each expenditure to move. Entries are dated the last day of the expenditure's month.</p>
  ${groups
    .map((g) => {
      const parts = g.code.split('-');
      const ch = j.changes[g.code] || {};
      return `<div class="grp"><h3><span class="code">${esc(g.code)}</span> ${esc(g.desc)} <span class="muted">${fmtM(g.total)}</span></h3>
      <div class="filters">${p.segments
        .map((s, i) =>
          SEG_KEYS.includes(s.key)
            ? `<label>${SEG_LABEL[s.key]}<input type="text" size="${s.len + 1}" maxlength="${s.len}" inputmode="numeric" data-in="jemChg" data-code="${esc(g.code)}" data-k="${s.key}" value="${esc(ch[s.key] || '')}" placeholder="${esc(parts[i])}"></label>`
            : '',
        )
        .join('')}</div>
      <div class="scroll"><table class="t"><thead><tr><th>Date</th><th class="r">Actual</th><th class="r">Already reclassed</th><th class="r">Left</th><th class="r">Move</th><th></th></tr></thead><tbody>${g.charges
        .map(
          (c) =>
            `<tr><td>${esc(fmtD(c.date))}</td><td class="r num">${fmtM(c.actual)}</td><td class="r num">${fmtM(c.reclassed)}</td><td class="r num">${fmtM(c.remaining)}</td>
            <td class="r"><input type="number" step="0.01" min="0" class="amt" data-in="jemAmt" data-code="${esc(g.code)}" data-date="${esc(c.date)}" value="${esc(j.amounts[chargeKey(g.code, c.date)] ?? '')}" aria-label="Amount to move from ${esc(g.code)} on ${esc(fmtD(c.date))}"></td>
            <td><button class="linkbtn" data-act="jemAll" data-code="${esc(g.code)}" data-date="${esc(c.date)}" data-left="${c.remaining}">All that is left</button></td></tr>`,
        )
        .join('')}</tbody></table></div></div>`;
    })
    .join('')}
  <div class="toolbar"><button class="btn primary" data-act="jemMake">Make the entries</button></div></section>`;
}
function madeHTML() {
  const m = jem().made;
  if (!m) return '';
  return (
    (m.errors.length
      ? `<div class="warn"><ul>${m.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`
      : '') +
    (m.jes.length ? `<h2>Entries</h2>` : '') +
    m.jes.map((je, i) => entryBlock(je, i, 'made')).join('')
  );
}

// ---- Fix invalid UCOA codes (one fund at a time) ----
const fixState = () => (jem().fix ??= { fund: '', pick: {}, barCodes: [] });
const fixFunds = () =>
  [...new Set([...(D.asr?.funds.keys() || []), ...D.fa.map((r) => r.fund)])].filter(Boolean).sort();
const fixFund = () => fixState().fund || fixFunds()[0] || '';
// The invalid strings of the chosen fund with their suggested replacements, or { why } when it cannot be checked.
function fixScan() {
  const fund = fixFund(),
    ped = pedCheck(),
    valid = fund ? pedStringsFor(fund) : null;
  if (!fund) return { why: 'There are no funds loaded yet.' };
  if (!ped)
    return { why: 'No PED UCOA is available. Load the Chart Line Listing for this fund (CSV, Excel or zip) in the box above.' };
  if (!valid)
    return {
      why: `The PED UCOA has no strings for fund ${fund}. Load the Chart Line Listing Report for fund ${fund} (OBMS exports one fund at a time) in the box above.`,
    };
  const p = profile();
  const r = scanInvalid({
    fund,
    profile: p,
    asrFund: D.asr?.funds.get(fund),
    fa: D.fa,
    ped,
    skip: new Set([bankCode(p, fund)]),
  });
  const reclassed = reclassedMap(jes());
  r.rows.forEach((row) => {
    row.sugg = suggestFixes(row.code, { profile: p, valid, used: r.used });
    row.left = r2(
      matchingCharges(D.fa, charFilterOf(row.code), reclassed, { maxCodes: 100000 })
        .groups.filter((g) => g.code === row.code)
        .flatMap((g) => g.charges)
        .reduce((a, c) => a + c.remaining, 0),
    );
  });
  return r;
}
// A filter that finds exactly one account code in the Fund Audit.
function charFilterOf(code) {
  const parts = code.split('-'),
    f = {};
  profile().segments.forEach((sg, i) => {
    if (FILTER_KEYS.includes(sg.key)) f[sg.key] = parts[i];
  });
  return f;
}
function fixHTML() {
  const fx = fixState(),
    fund = fixFund();
  const funds = fixFunds();
  let h = `<section class="panel"><h2>Fix invalid UCOA codes</h2><p class="muted">Finds the account codes in one fund that the PED UCOA does not allow, suggests allowed codes, and makes the reclass entries. OBMS exports a Chart Line Listing Report one fund at a time, so this works one fund at a time too: pick a fund, and load that fund's listing in the box above if you have a newer one (the built-in chart is used otherwise).</p>
  <div class="filters"><label>Fund<select data-in="jemFixFund">${funds.map((f) => `<option value="${esc(f)}"${f === fund ? ' selected' : ''}>${esc(f)}${D.fundNames?.[f] ? ' ' + esc(D.fundNames[f]) : ''}</option>`).join('')}</select></label></div></section>`;
  const r = fixScan();
  if (r.why) return h + `<section class="panel"><p class="muted">${esc(r.why)}</p></section>`;
  if (!r.rows.length)
    return (
      h +
      `<section class="panel"><p>No invalid account codes found in fund ${esc(fund)}: ${r.judged} expenditure codes checked.</p></section>`
    );
  const bar = new Set(fx.barCodes || []);
  h += `<section class="panel"><h3>${r.rows.length} invalid account code${r.rows.length === 1 ? '' : 's'} in fund ${esc(fund)}</h3><p class="muted">${r.judged} expenditure codes checked. For each, pick the allowed code to move the actuals to. The suggestions keep the object and location, and change the program or job class first, then the function. A string the school already uses ranks first. Check each against the expense; only you know the right one.</p>
  <div class="scroll"><table class="t"><thead><tr><th>Account code</th><th class="r">Budget</th><th class="r">Actuals left to reclass</th><th style="width:48%">Move to</th></tr></thead><tbody>${r.rows
    .map((row) => {
      const cur = fx.pick[row.code] ?? (row.left > 0 ? row.sugg[0]?.code || '' : '');
      const known = row.sugg.find((x) => x.code === cur);
      const opts = row.sugg
        .map(
          (x) =>
            `<option value="${esc(x.code)}"${cur === x.code ? ' selected' : ''}>${esc(x.code)}${x.used ? ' (already used)' : ''}</option>`,
        )
        .join('');
      return `<tr><td><span class="code">${esc(row.code)}</span> ${esc(row.desc)}${bar.has(row.code) ? ' <span class="tag">on your BAR</span>' : ''}</td>
      <td class="r num">${fmtM(row.budget)}</td><td class="r num">${fmtM(row.left)}</td>
      <td class="fixmove">${
        row.left > 0
          ? `<select data-in="jemFixPick" data-code="${esc(row.code)}"><option value="">Do not fix</option>${opts}<option value="__own"${cur && !known ? ' selected' : ''}>My own code (type it below)</option></select>
          <input type="text" class="code" data-in="jemFixOwn" data-code="${esc(row.code)}" value="${esc(cur === '__own' ? '' : cur)}" placeholder="or type a full account code" spellcheck="false" aria-label="Account code to move ${esc(row.code)} to">
          <div class="muted" data-why="${esc(row.code)}">${esc(known ? known.why : cur ? 'Your own code. It is checked against the PED UCOA when the entry is made.' : row.sugg.length ? '' : 'No close match. Type the code to use.')}</div>`
          : '<span class="muted">No actuals to reclass. The budget on this line moves with a BAR.</span>'
      }</td></tr>`;
    })
    .join('')}</tbody></table></div>
  <div class="toolbar"><button class="btn primary" data-act="jemFixMake">Make the entries for the codes picked</button></div></section>
  <div id="jemout">${madeHTML()}</div>`;
  return h;
}
// The line under a row's Move to boxes: why the pick was suggested, or that it is the user's own.
function fixWhy(code) {
  const el = document.querySelector(`[data-why="${code}"]`);
  if (!el) return;
  const cur = fixState().pick[code];
  const row = fixScan().rows?.find((x) => x.code === code);
  const sg = row?.sugg.find((x) => x.code === cur);
  el.textContent = sg ? sg.why : cur && cur !== '__own' ? 'Your own code. It is checked against the PED UCOA when the entry is made.' : '';
}
// Called by the BAR Builder: open this tab on that fund, marking the codes on the BAR.
export function openFix(fund, codes) {
  const j = jem();
  j.tab = 'fix';
  j.made = null;
  j.msg = '';
  j.fix = { fund, pick: {}, barCodes: codes || [] };
}

// ---- Approved BAR ----
function barHTML() {
  const j = jem(),
    b = j.bar;
  let h = `<section class="panel"><h2>Approved BAR</h2><p class="muted">Load PED's Budget Adjustment Request Report for an approved BAR, as an Excel file. Decreases become credits and increases debits; the entry is dated with the last PED approval date.</p>
  <label class="btn">Load the approved BAR (Excel)…<input type="file" accept=".xlsx,.xls" data-in="jemBarFile" hidden></label> <span class="muted">${esc(j.msg)}</span></section>`;
  if (b) {
    h += `<section class="panel"><h3>BAR ${esc(b.rep.docId)}</h3><p>${esc(b.rep.entity)} · FY ${esc(b.rep.fiscalYearText)} · ${esc(b.rep.typeName || b.rep.typeCode)} · ${b.rep.lines.length} lines</p>${checksHTML(b.checks)}
    ${b.je ? `<label class="fld"><span>Transaction date (PED approval date)</span><input type="date" data-in="jemBarDate" value="${esc(b.date)}"></label></section><div id="jembar">${entryBlock(b.je, 0, 'bar')}</div>` : '</section>'}`;
  }
  return h;
}
function makeBarJE() {
  const b = jem().bar;
  if (!b) return;
  if (b.checks.some((c) => c.level === 'stop')) {
    b.je = null;
    return;
  }
  b.je = barJE({
    docId: b.rep.docId,
    fund: b.rep.lines[0]?.code.split('-')[0] || '',
    typeName: b.rep.typeName,
    date: b.date,
    lines: b.rep.lines.map((l) => ({
      code: l.code,
      amount: l.amount,
      desc: chartDesc(D.chart, l.code) || l.desc,
    })),
  });
}

// ---- Saved ----
function savedHTML() {
  const list = jes().slice().reverse();
  if (!list.length)
    return '<section class="panel"><p class="muted">No saved entries yet. Make an entry and choose Save entry.</p></section>';
  const j = jem();
  return `<section class="panel"><h2>Saved entries</h2>${list
    .map((e) => {
      const t = jeTotals(e.je);
      return `<div class="grp"><h3>${esc(e.je.comment)} <span class="muted">${esc(e.kind === 'bar' ? 'BAR' : 'Reclass')} · ${esc(fmtD(e.je.date))} · ${fmtM(t.debit)}</span></h3>
      <p><b>${esc(e.status)}</b>${e.number ? ` · AptaFund ${esc(e.number)}` : ''} · ${e.log.map((l) => `${esc(l.status)} ${esc(l.date)}`).join(', ')}</p>
      <div class="filters"><label>New status<select data-st="status" data-id="${esc(e.id)}">${JE_STATUSES.map((s) => `<option>${s}</option>`).join('')}</select></label>
      <label>Date<input type="date" data-st="date" data-id="${esc(e.id)}"></label>
      <label>AptaFund number<input type="text" size="10" data-st="number" data-id="${esc(e.id)}" value="${esc(e.number)}"></label>
      <button class="btn" data-act="jemStatus" data-id="${esc(e.id)}">Add status</button>
      <button class="btn" data-act="jemView" data-id="${esc(e.id)}">${j.open === e.id ? 'Hide lines' : 'Show lines'}</button>
      <button class="btn" data-act="jemXlsx" data-scope="saved" data-id="${esc(e.id)}">Download Excel</button>
      <button class="btn" data-act="jemDelete" data-id="${esc(e.id)}"${isJEFrozen(e) ? ' disabled' : ''}>Delete</button></div>
      ${j.open === e.id ? jeTable(e.je) : ''}</div>`;
    })
    .join('')}</section>`;
}

// ---- Output helpers ----
const pick = (scope, t) => {
  const j = jem();
  if (scope === 'made') return j.made?.jes[+t.dataset.i];
  if (scope === 'bar') return j.bar?.je;
  return jes().find((e) => e.id === t.dataset.id)?.je;
};
function lineText(je) {
  return je.lines
    .map((l) => [l.seq, l.code, l.desc, l.comment, l.debit.toFixed(2), l.credit.toFixed(2)].join('\t'))
    .join('\n');
}
function workbookFor(je) {
  const t = jeTotals(je);
  const rows = [
    [profile().name || ''],
    ['Type', je.type],
    ['Transaction date', je.date],
    ['Comment', je.comment],
    [],
    ['Sequence', 'Account Code', 'Description', 'Comment', 'Debit', 'Credit'],
    ...je.lines.map((l) => [l.seq, l.code, l.desc, l.comment, l.debit, l.credit]),
    ['', '', '', 'Total', t.debit, t.credit],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Journal Entry');
  return wb;
}
const fileName = (je) => jeFileName(je, abbrevOf(profile()));
function download(je) {
  const bytes = XLSX.write(workbookFor(je), { type: 'array', bookType: 'xlsx' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  a.download = fileName(je);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- Events (merged into ACT and IN in main.js) ----
export const JEM_ACT = {
  jemTab: (t) => {
    jem().tab = t.dataset.tab;
    jem().msg = '';
    viewJEM();
  },
  jemAll: (t) => {
    jem().amounts[chargeKey(t.dataset.code, t.dataset.date)] = String(r2(num(t.dataset.left)));
    const el = document.querySelector(
      `input[data-in="jemAmt"][data-code="${t.dataset.code}"][data-date="${t.dataset.date}"]`,
    );
    if (el) el.value = jem().amounts[chargeKey(t.dataset.code, t.dataset.date)];
  },
  jemFixMake: () => {
    const j = jem(),
      r = fixScan();
    if (r.why) return;
    const pick = fixState().pick,
      reclassed = reclassedMap(jes());
    const remaining = {},
      choices = [],
      errs = [];
    for (const row of r.rows) {
      const cur = pick[row.code] ?? (row.left > 0 ? row.sugg[0]?.code || '' : '');
      let sg = row.sugg.find((x) => x.code === cur);
      if (!sg && cur && cur !== '__own') {
        const parts = row.code.split('-'),
          to = cur.split('-'),
          changes = {};
        if (to.length !== parts.length || !splitWith(profile(), cur)) {
          errs.push(`${row.code}: ${cur} does not fit this school's account code layout.`);
          continue;
        }
        profile().segments.forEach((sgm, i) => {
          if (to[i] !== parts[i]) changes[sgm.key] = to[i];
        });
        sg = { code: cur, changes };
      }
      if (!sg) continue;
      for (const g of matchingCharges(D.fa, charFilterOf(row.code), reclassed, { maxCodes: 100000 }).groups)
        if (g.code === row.code)
          for (const c of g.charges) {
            remaining[chargeKey(g.code, c.date)] = c.remaining;
            if (c.remaining > 0) choices.push({ code: g.code, date: c.date, amount: c.remaining, change: sg.changes });
          }
    }
    j.made = buildReclassJEs(choices, { profile: profile(), desc: descOf, remaining });
    j.made.errors.unshift(...errs);
    if (!choices.length && !errs.length) j.made.errors.push('Pick a replacement for at least one code.');
    viewJEMBody();
  },
  jemMake: () => {
    const j = jem();
    const groups = matchingCharges(D.fa, j.filter, reclassedMap(jes()), { maxCodes: 100000 }).groups;
    const remaining = {},
      choices = [];
    for (const g of groups)
      for (const c of g.charges) {
        remaining[chargeKey(g.code, c.date)] = c.remaining;
        const amt = num(j.amounts[chargeKey(g.code, c.date)]);
        if (amt > 0)
          choices.push({ code: g.code, date: c.date, amount: amt, change: j.changes[g.code] || {} });
      }
    j.made = buildReclassJEs(choices, { profile: profile(), desc: descOf, remaining });
    if (!choices.length) j.made.errors.push('Type an amount to move on at least one expenditure.');
    const el = $('#jemout');
    if (el) el.innerHTML = madeHTML();
  },
  jemSave: (t) => {
    const je = pick(t.dataset.scope, t);
    if (!je || checkJE(je).some((c) => c.level === 'stop')) return;
    const j = jem();
    const src =
      t.dataset.scope === 'bar'
        ? { kind: 'bar', je, docId: j.bar.rep.docId }
        : {
            kind: 'reclass',
            je,
            vendor: j.tab === 'fix' ? `Fix invalid UCOA codes, fund ${fixFund()}` : filterText(j.filter),
            moves: je.moves || [],
          };
    const r = saveJE(jes(), src);
    j.msg = r.error || 'Saved.';
    if (!r.error) {
      S().jes = r.list;
      saveStore();
    }
    viewJEM();
  },
  jemCopy: async (t) => {
    const je = pick(t.dataset.scope, t);
    if (!je) return;
    try {
      await navigator.clipboard.writeText(lineText(je));
      t.textContent = 'Copied';
    } catch {
      t.textContent = 'Copy failed';
    }
  },
  jemXlsx: (t) => {
    const je = pick(t.dataset.scope, t);
    if (je) download(je);
  },
  jemStatus: (t) => {
    const id = t.dataset.id,
      q = (k) => document.querySelector(`[data-st="${k}"][data-id="${id}"]`)?.value || '';
    const e = jes().find((x) => x.id === id);
    if (!e) return;
    const upd = addJEStatus(e, q('status') || 'Prepared', q('date'), '', q('number'));
    S().jes = jes().map((x) => (x.id === id ? upd : x));
    saveStore();
    body();
  },
  jemView: (t) => {
    jem().open = jem().open === t.dataset.id ? null : t.dataset.id;
    body();
  },
  jemDelete: (t) => {
    const r = removeJE(jes(), t.dataset.id);
    if (r.error) jem().msg = r.error;
    else {
      S().jes = r.list;
      saveStore();
    }
    body();
  },
};
const viewJEMBody = () => body();
export const JEM_IN = {
  jemFixFund: (t) => {
    const j = jem();
    j.fix = { fund: t.value, pick: {}, barCodes: [] };
    j.made = null;
    body();
  },
  jemFixPick: (t) => {
    const j = jem(),
      code = t.dataset.code;
    const own = document.querySelector(`input[data-in="jemFixOwn"][data-code="${code}"]`);
    if (t.value === '__own') {
      fixState().pick[code] = own?.value.trim() || '__own';
      own?.focus();
    } else {
      fixState().pick[code] = t.value;
      if (own) own.value = t.value;
    }
    fixWhy(code);
    j.made = null;
    const out = $('#jemout');
    if (out) out.innerHTML = '';
  },
  jemFixOwn: (t) => {
    const code = t.dataset.code,
      v = t.value.trim();
    fixState().pick[code] = v;
    const sel = document.querySelector(`select[data-in="jemFixPick"][data-code="${code}"]`);
    if (sel) sel.value = [...sel.options].some((o) => o.value === v && v) ? v : v ? '__own' : '';
    fixWhy(code);
    jem().made = null;
    const out = $('#jemout');
    if (out) out.innerHTML = '';
  },
  jemFilter: (t) => {
    const j = jem();
    j.filter[t.dataset.k] = t.value.trim();
    j.made = null;
    const sm = $('#jemsummary');
    if (sm) sm.innerHTML = summaryHTML();
    const el = $('#jemcharges');
    if (el) el.innerHTML = chargesHTML();
    const out = $('#jemout');
    if (out) out.innerHTML = '';
  },
  jemGroup: (t) => {
    jem().group[t.dataset.k] = t.value;
    const el = $('#jemsumtable');
    if (el) el.innerHTML = sumTable();
  },
  jemChg: (t) => {
    const j = jem();
    (j.changes[t.dataset.code] ??= {})[t.dataset.k] = t.value.trim();
  },
  jemAmt: (t) => {
    jem().amounts[chargeKey(t.dataset.code, t.dataset.date)] = t.value;
  },
  jemChartFile: async (t) => {
    jem().msg = await loadChartFile(t);
    chartPanel();
    body();
  },
  jemPedFile: async (t) => {
    const j = jem();
    await loadPedFile(t, (m) => {
      j.pedMsg = m;
      const el = $('#jempedmsg');
      if (el) el.textContent = m;
    });
    chartPanel();
    body();
  },
  jemBarFile: async (t) => {
    const f = t.files?.[0];
    if (!f) return;
    const j = jem();
    try {
      const rep = parseBarReport(await readRows(f), profile());
      const checks = checkBarReport(rep, { profile: profile(), fiscalYear: FY.value });
      j.bar = { rep, checks, date: rep.approvalDate, je: null };
      makeBarJE();
      j.msg = '';
    } catch (e) {
      j.msg = `Could not read that file: ${e.message}`;
      j.bar = null;
    }
    t.value = '';
    body();
  },
  jemBarDate: (t) => {
    const b = jem().bar;
    if (!b) return;
    b.date = t.value;
    makeBarJE();
    const el = $('#jembar');
    if (el && b.je) el.innerHTML = entryBlock(b.je, 0, 'bar');
  },
};
