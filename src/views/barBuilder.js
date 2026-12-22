import { barFileName, makeBarFile } from '../lib/barCsv.js';
import { fillTemplate, narrativeStale, suggestTemplate, templatesFor } from '../lib/narrativeTemplates.js';
import {
  STATUSES,
  addStatus,
  checkBackup,
  exportBackup,
  isFrozen,
  isLocked,
  newId,
  validEntry,
  planRestore,
  saveBar,
} from '../lib/barLog.js';
import { pageScreens } from '../mode.js';
import { coaContext, coaPanelHTML, coaPedSay, ensureChart, ensurePed, loadChartFile, loadPedFile } from './coaChecks.js';
import { newProfile, SEGMENT_KEYS, SEGMENT_LABELS } from '../lib/profile.js';
import { saveProfile } from '../lib/profileStore.js';
import {
  BAR_TYPES,
  JUSTIFICATION_MAX,
  barLine,
  barTotals,
  canDownload,
  isRevenueObject,
  newBar,
  validateBar,
} from '../lib/bar.js';
import { buildCombined, buildTransfer, findDeficits } from '../lib/barLogic.js';
import { isSalaryObject, suggestFte } from '../lib/fte.js';
import { $, esc, fmtM, missingMsg, num, r2 } from '../lib/format.js';
import { suggestJustification } from '../lib/justify.js';
import { awardPanelHTML } from './awardPanel.js';
import { parseBarCsv } from '../lib/barImport.js';
import { D, FY, PF, REP, S, STORE, UI, fundLabel, profile, saveStore, storage } from '../state.js';

const TYPES = ['T', 'M', 'I', 'IB', 'D'];
const LEVEL = { stop: 'Stop', warn: 'Check', info: 'Note' };

// Working state for this screen. Funds picked and settings are remembered per school and fiscal year.
export function bb() {
  if (!UI.bb) {
    const saved = S().bb || {};
    UI.bb = {
      funds: new Set(saved.funds || []),
      type: saved.type || 'T',
      mode: saved.mode || 'rank',
      cushion: saved.cushion || 0,
      lineFte: { ...(saved.lineFte || {}) },
      draft: S().bbDraft || null,
      note: '',
      add: { parts: [], amount: '', paste: '' },
      startFund: '',
    };
  }
  return UI.bb;
}
// What a salary line's FTE adj is worked from, in the loaded Account Summary: its budget, or when it has none
// (an over-budget line may have spending and no budget) its actuals + encumbrances.
const lineBase = (code) => {
  const f = D.asr?.funds.get(String(code).split('-')[0]);
  const x = f?.lines.find((y) => y.code === code);
  if (!x) return { salary: null, basis: null };
  if (x.budget > 0) return { salary: x.budget, basis: 'budget' };
  const spent = (x.actual || 0) + (x.enc || 0);
  return spent > 0 ? { salary: spent, basis: 'spent' } : { salary: null, basis: null };
};
export const fteNote = (l) => {
  const assume = l.fteAssumed && !l.lineFte ? ' (taken as 1.0 FTE: type the Line FTE if it is different)' : '';
  return l.fteBasis === 'budget'
    ? `Share of the line budget${assume}`
    : l.fteBasis === 'spent'
      ? `No budget: share of actuals + encumbrances${assume}`
      : l.fteManual || l.lineFte === undefined
        ? ''
        : 'No budget or spending on this line: type the FTE adj';
};
// FTE adj of salary lines = amount moved / the line's budget x the line's current FTE (typed on the line).
// A Line FTE typed once is remembered for that account (per school and year) and fills later BARs.
export function refreshFte(bar) {
  const known = bb().lineFte;
  bar.lines = bar.lines.map((l) => (!l.lineFte && known[l.code] ? { ...l, lineFte: known[l.code] } : l));
  bar.lines = suggestFte(
    bar.lines,
    (code, l) => ({ ...lineBase(code), fte: l.lineFte }),
    profile().fteObjects,
  );
}
export const keep = () => {
  const b = bb();
  b.dirty = true;
  S().bb = { funds: [...b.funds], type: b.type, mode: b.mode, cushion: b.cushion, lineFte: b.lineFte };
  S().bbDraft = b.draft;
  saveStore();
};
const ctx = () => ({ profile: profile(), asr: D.asr, fiscalYear: FY.value, coa: coaContext() });
const descOf = (code) => {
  for (const f of D.asr?.funds.values() || []) for (const l of f.lines) if (l.code === code) return l.desc;
  return '';
};
export const bbFile = () => makeBarFile(bb().draft, ctx());

export function viewBarBuilder() {
  const main = $('#main');
  // Without an Account Summary only Initial Budget and Increase BARs can be started (nothing to tie them to).
  const hasAsr = !!D.asr;
  const funds = hasAsr
    ? [...D.asr.funds.values()].filter((f) => f.lines.length).sort((a, b) => a.code.localeCompare(b.code))
    : profile().funds.map((f) => ({ code: f.code, lines: [] }));
  if (hasAsr && !funds.length) {
    main.innerHTML =
      `<header class="ph"><h1>BAR Builder</h1></header>` + missingMsg('Account Summary Report');
    return;
  }
  const b = bb();
  main.innerHTML = `<header class="ph"><h1>BAR Builder</h1><p class="sub">Find what is over budget, build the BAR, check it, and download the OBMS upload file. Pick the funds to work in; each BAR is for one fund.</p></header>
  <section class="panel"><h2>Funds</h2><div class="fundpick">${funds
    .map(
      (f) =>
        `<label class="chk"><input type="checkbox" data-in="bbFund" data-code="${esc(f.code)}"${b.funds.has(f.code) ? ' checked' : ''}> ${esc(fundLabel(f.code))}</label>`,
    )
    .join(
      '',
    )}</div><p class="muted">${b.funds.size ? `${b.funds.size} selected.` : 'None picked: all funds are shown.'}</p></section>
  <section class="panel"><h2>Start a BAR</h2><div class="filters">
  <label>BAR type<select data-in="bbType">${TYPES.map((t) => `<option value="${t}"${b.type === t ? ' selected' : ''}>${esc(BAR_TYPES[t])} (${t})</option>`).join('')}</select></label>
  <label>Fund<input type="text" list="bbfundlist" data-in="bbStartFund" value="${esc(b.startFund || '')}" maxlength="5" inputmode="numeric" placeholder="5-digit code" autocomplete="off" size="14"></label>
  <datalist id="bbfundlist">${funds.map((f) => `<option value="${esc(f.code)}">${esc(fundLabel(f.code))}</option>`).join('')}</datalist>
  <button class="btn" data-act="bbStart">Start an empty ${esc(BAR_TYPES[b.type])} BAR</button>
  <label class="btn" title="Load an OBMS BAR upload file (.csv) to change it and build it again">Open a BAR file (.csv)…<input type="file" accept=".csv,text/csv" data-in="bbImportCsv" hidden></label></div>${
    TYPE_HELP[b.type] ? `<p class="muted">${esc(TYPE_HELP[b.type])}</p>` : ''
  }<p class="warn" id="bbstartmsg" role="alert" hidden></p></section>
  <div id="bbaward">${awardPanelHTML()}</div><div id="bbdef"></div><div id="bbdraft"></div><div id="bbsaved"></div><div id="bbbackup"></div>`;
  bbDeficits();
  bbDraft();
  bbSaved();
  bbBackup();
}

// Combined-BAR buttons: a transfer combines every over-budget function of a fund; a maintenance BAR only those of one series (first digit).
function combinedGroups(list, kind) {
  const groups = new Map();
  for (const d of list) {
    const series = kind === 'M' ? d.func[0] : '';
    const key = `${d.fund}|${series}`;
    if (!groups.has(key)) groups.set(key, { fund: d.fund, series, funcs: [] });
    groups.get(key).funcs.push(d.func);
  }
  return [...groups.values()].filter((g) => g.funcs.length > 1);
}

export function bbDeficits() {
  const el = $('#bbdef');
  if (!el) return;
  if (!D.asr) {
    el.innerHTML =
      '<section class="panel"><h2>Over budget</h2><p class="muted">Load the Account Summary on Load reports to see over-budget functions and build transfers. Initial Budget and Increase BARs do not need it.</p></section>';
    return;
  }
  const b = bb(),
    list = findDeficits(D.asr, [...b.funds]),
    kind = b.type === 'M' ? 'M' : 'T'; // the combined button follows the BAR type picked under Start a BAR
  el.innerHTML = `<section class="panel"><h2>Over budget</h2><p class="muted">Functions whose Available is below zero. A transfer adds the deficit plus a cushion and takes it from functions in other series (the first digit of the function) of the same fund. OBMS rejects a Transfer within one series; a maintenance BAR takes it from other functions of the same series instead.</p>
  <div class="filters"><label>Cushion ($)<input type="number" min="0" step="1" data-in="bbCushion" value="${b.cushion || 0}"></label>
  <label>Take from<select data-in="bbMode"><option value="rank"${b.mode === 'rank' ? ' selected' : ''}>Functions in my order first</option><option value="spread"${b.mode === 'spread' ? ' selected' : ''}>Spread across all with room</option></select></label></div>
  ${
    list.length
      ? `<div class="scroll"><table class="t"><thead><tr><th>Fund</th><th>Function</th><th class="r">Available</th><th class="r">Deficit</th><th></th></tr></thead><tbody>${list
          .map((d) => {
            const inBar = transferHas(d.fund, d.func);
            const addable = transferOpen(d.fund) && !inBar;
            return `<tr><td>${esc(fundLabel(d.fund))}</td><td>${esc(d.func)} ${esc(d.funcName)}</td><td class="r"><span class="num neg">${fmtM(d.avail)}</span></td><td class="r num">${fmtM(d.deficit)}</td><td class="r"><button class="btn" data-act="bbBuild" data-fund="${esc(d.fund)}" data-func="${esc(d.func)}" title="Start a new transfer BAR for this function alone (replaces the BAR you are working on)">Build a transfer</button> ${
              addable
                ? `<button class="btn primary" data-act="bbAddTransfer" data-fund="${esc(d.fund)}" data-func="${esc(d.func)}" title="Add this function to the transfer BAR you are working on for this fund">Add to this transfer</button> `
                : inBar
                  ? '<span class="muted">In this transfer</span> '
                  : ''
            }<button class="btn" data-act="bbBuild" data-kind="M" data-fund="${esc(d.fund)}" data-func="${esc(d.func)}">Build a maintenance BAR</button></td></tr>`;
          })
          .join('')}</tbody></table></div>
  ${combinedGroups(list, kind)
    .map(
      (g) =>
        `<div class="toolbar"><button class="btn" data-act="bbBuildAll" data-kind="${kind}" data-fund="${esc(g.fund)}"${g.series ? ` data-series="${esc(g.series)}"` : ''} title="${kind === 'M' ? 'One maintenance BAR that covers the over-budget functions of this series in the fund (donors come from the same series). A maintenance BAR only combines functions that start with the same digit.' : 'One transfer BAR for the fund that covers every over-budget function in it (donors come from other series)'}. Change the BAR type under Start a BAR to switch between transfer and maintenance.">Build one ${kind === 'M' ? 'maintenance' : 'transfer'} BAR for all ${g.funcs.length} ${g.series ? `${esc(g.series)}xxx ` : ''}functions in ${esc(fundLabel(g.fund))}</button></div>`,
    )
    .join('')}`
      : '<p>Nothing is over budget in the funds shown.</p>'
  }</section>`;
}

// Build a balanced transfer for one deficit function and make it the working BAR.
const replaceOk = () => {
  const b = bb();
  return (
    !b.draft ||
    !b.dirty ||
    !b.draft.lines.length ||
    confirm('Replace the BAR you are working on? Unsaved changes will be lost.')
  );
};

// Is the working BAR a transfer for this fund (so another function can be added to it), and does it already cover this function?
const transferOpen = (fund) => bb().draft?.type === 'T' && bb().draft.fund === fund;
const transferHas = (fund, func) => transferOpen(fund) && bb().draft.lines.some((l) => l.func === func && l.amount > 0);
const stepOpts = (kind = 'T') => ({
  cushion: num(bb().cushion),
  mode: bb().mode,
  priority: profile().donorPriority || [],
  benefits: profile().salaryBenefits || {},
  kind,
});
const shortNote = (short) =>
  short
    ? `The functions in series that do not receive in this BAR can cover everything except $${short.toLocaleString()}: that part is short. Add lines, lower the cushion, or the BAR will not balance.`
    : '';
// Put the combined lines on the working BAR: lines it already has keep their FTE boxes, new ones are made from their codes.
function setTransferLines(bar, lines) {
  const have = new Map(bar.lines.map((l) => [l.code, l]));
  const wording = { funcNames: D.asr?.funcNames, fundNames: D.fundNames };
  const untouched = !bar.justification || bar.justification === suggestJustification(bar, wording);
  bar.lines = lines.map((l) =>
    have.has(l.code) ? { ...have.get(l.code), amount: l.amount } : barLine(profile(), l.code, l.amount),
  );
  refreshFte(bar);
  if (untouched) bar.justification = suggestJustification(bar, wording);
}
// One transfer BAR for every over-budget function of a fund.
export function bbBuildAll(fund, kind = 'T', series = '') {
  const b = bb();
  const funcs = findDeficits(D.asr, [fund])
    .filter((d) => !series || d.func[0] === series)
    .sort((x, y) => y.deficit - x.deficit)
    .map((d) => d.func);
  if (!funcs.length || !replaceOk()) return;
  const r = buildCombined(D.asr, fund, funcs, [], stepOpts(kind));
  const bar = newBar(kind, fund);
  setTransferLines(bar, r.lines);
  b.draft = bar;
  b.narrMsg = '';
  b.note = `One ${kind === 'M' ? 'maintenance BAR' : 'transfer'} for ${r.added.length} functions (${r.added.join(', ')}). ${shortNote(r.shortfall)}`.trim();
  keep();
}
// Add one more over-budget function to the transfer BAR being worked on (same fund).
export function bbAddTransfer(fund, func) {
  const b = bb();
  if (!transferOpen(fund) || transferHas(fund, func)) return;
  const donorSeries = new Set(b.draft.lines.filter((l) => l.amount < 0).map((l) => l.func[0]));
  if (donorSeries.has(func[0])) {
    // A donor already in this BAR is in the new function's series: OBMS would reject the BAR. Plan every receiving function again.
    const want = new Set([...b.draft.lines.filter((l) => l.amount > 0).map((l) => l.func), func]);
    const funcs = findDeficits(D.asr, [fund])
      .filter((d) => want.has(d.func))
      .sort((x, y) => y.deficit - x.deficit)
      .map((d) => d.func);
    const r = buildCombined(D.asr, fund, funcs, [], stepOpts());
    setTransferLines(b.draft, r.lines);
    b.note = `Added function ${func}. A donor already in this transfer was in its series (OBMS rejects that), so all ${r.added.length} functions were planned again. ${shortNote(r.shortfall)}`.trim();
    keep();
    return;
  }
  const r = buildCombined(D.asr, fund, [func], b.draft.lines, stepOpts());
  if (!r.added.length) return;
  setTransferLines(b.draft, r.lines);
  b.note = `Added function ${func} to this transfer. ${shortNote(r.shortfall)}`.trim();
  keep();
}
export function bbBuildTransfer(fund, func, kind = 'T') {
  const b = bb(),
    d = findDeficits(D.asr, [fund]).find((x) => x.func === func);
  if (!d || !replaceOk()) return;
  const t = buildTransfer(D.asr, d, {
    cushion: num(b.cushion),
    mode: b.mode,
    priority: profile().donorPriority || [],
    benefits: profile().salaryBenefits || {},
    kind,
  });
  const bar = newBar(kind, fund);
  bar.lines = t.lines.map((l) => barLine(profile(), l.code, l.amount));
  refreshFte(bar);
  bar.justification = suggestJustification(bar, { funcNames: D.asr?.funcNames, fundNames: D.fundNames });
  b.draft = bar;
  b.note = t.shortfall
    ? `${kind === 'M' ? 'The other functions of the same series' : 'The functions of other series'} in this fund can cover only $${(t.amount - t.shortfall).toLocaleString()} of the $${t.amount.toLocaleString()} needed; $${t.shortfall.toLocaleString()} is short. Add lines, lower the amount, or reduce the cushion, or the BAR will not balance.`
    : '';
  keep();
}
// Open an OBMS BAR upload file as the working draft. Errors are shown under Start a BAR; warnings go on the draft.
export function bbImportRead(text, fileName = '') {
  const b = bb();
  const r = parseBarCsv(text, profile(), FY.value);
  const msg = $('#bbstartmsg');
  if (r.errors.length) {
    if (msg) {
      msg.textContent = `Could not open ${fileName || 'the file'}: ${r.errors.slice(0, 4).join(' ')}${r.errors.length > 4 ? ` (and ${r.errors.length - 4} more)` : ''}`;
      msg.hidden = false;
    }
    return false;
  }
  if (!replaceOk()) return false;
  if (msg) {
    msg.textContent = '';
    msg.hidden = true;
  }
  b.draft = r.bar;
  b.type = r.bar.type;
  b.startFund = r.bar.fund;
  b.narrMsg = '';
  refreshFte(r.bar);
  b.note = `Opened ${fileName || 'the file'}: ${r.bar.lines.length} lines. Change what you need, then download a new file.${r.warnings.length ? ' ' + r.warnings.join(' ') : ''}`;
  keep();
  return true;
}
// Change the working BAR's type (for example an opened Initial Budget file to an Increase). The wording follows the type:
// a justification that was only the suggested one is replaced by the new type's suggestion; one the user edited is kept.
export function bbChangeType(type) {
  const b = bb(),
    bar = b.draft;
  if (!bar || !BAR_TYPES[type] || type === bar.type) return;
  const wording = { funcNames: D.asr?.funcNames, fundNames: D.fundNames };
  const untouched = !bar.justification || bar.justification === suggestJustification(bar, wording);
  bar.type = type;
  bar.narrTpl = '';
  b.narrMsg = '';
  if (untouched) bar.justification = suggestJustification(bar, wording);
  else {
    // The standard sentence for Initial Budget or Increase (even with a fund name added) is switched to the new type's wording.
    const m = bar.justification.match(/^(?:Initial budget|Increase) of (\$[\d.]+ in .*?) to budget (?:the award|additional award funds) received\.$/);
    if (m && (type === 'IB' || type === 'I'))
      bar.justification = `${type === 'IB' ? 'Initial budget' : 'Increase'} of ${m[1]} to budget ${type === 'IB' ? 'the award' : 'additional award funds'} received.`;
  }
  keep();
}
export function bbStartEmpty() {
  const b = bb();
  const msg = $('#bbstartmsg');
  const fund = String(b.startFund || '').trim();
  if (msg) {
    msg.textContent = /^\d{5}$/.test(fund) ? '' : 'Type or choose the 5-digit fund code first.';
    msg.hidden = !msg.textContent;
  }
  if (!/^\d{5}$/.test(fund) || !replaceOk()) return;
  b.startFund = fund;
  b.draft = newBar(b.type, b.startFund);
  b.note = '';
  b.narrMsg = '';
  keep();
}

function lineRow(l, i, asrLine) {
  const salary = isSalaryObject(l.obj, profile().fteObjects) && !isRevenueObject(l.obj);
  return `<tr class="${l.amount < 0 ? 'give' : ''}"><td><span class="code">${esc(l.code)}</span><br><span class="muted">${esc(descOf(l.code))}</span></td>
  <td>${isRevenueObject(l.obj) ? 'REV' : 'EXP'}</td><td class="num">${esc(l.func)}</td><td class="num">${esc(l.obj)}</td><td class="r"><input type="number" step="1" class="amt" data-in="bbAmt" data-i="${i}" value="${l.amount}" aria-label="Amount for ${esc(l.code)}"></td>
  <td class="r">${salary ? `<input type="number" step="0.01" min="0" class="lfte" data-in="bbLineFte" data-i="${i}" value="${l.lineFte || ''}" placeholder="FTE" title="This position's current FTE; the FTE adj is filled from the amount's share of the line's budget (or its actuals + encumbrances when it has no budget)" aria-label="Current FTE for ${esc(l.code)}"><div class="muted fnote" data-i="${i}">${esc(fteNote(l))}</div>` : '<span class="muted">N/A</span>'}</td>
  <td class="r">${salary ? `<input type="number" step="0.0001" class="fte${Math.abs(l.fte) > 0 ? '' : ' bad'}" title="${Math.abs(l.fte) > 0 ? '' : 'A salary line needs its FTE: OBMS rejects one with none (Missing projected FTE).'}" data-in="bbFte" data-i="${i}" value="${l.fte || 0}" aria-label="FTE for ${esc(l.code)}">` : '<span class="muted">N/A</span>'}</td>
  <td class="r"><button class="linkbtn" data-act="bbDel" data-i="${i}" aria-label="Remove ${esc(l.code)}">Remove</button></td></tr>`;
}
// A required field left blank is outlined in red (the class is toggled live as the user types).
const blankMark = (v) => (String(v ?? '').trim() ? '' : 'class="bad" title="Required"');
const fieldIn = (label, path, val, extra = '') =>
  `<label class="fld"><span>${label}</span><input type="text" data-in="bbField" data-k="${path}" value="${esc(val ?? '')}" ${extra}></label>`;

// One box per section of the account code (the school's segments: fund, function, object, program, location, job class, then any
// optional tail). Add line keeps what was typed so the next line can reuse sections.
const segLabel = (sg) => (SEGMENT_KEYS.includes(sg.key) ? sg.label || SEGMENT_LABELS[sg.key] : 'Optional code');
function addLineHTML(b) {
  // the lines of the newest add that are still on the BAR
  const undoable = [...(b.addUndo || [])].reverse().map((g) => g.filter((l) => b.draft?.lines.includes(l)).length).find((n) => n) || 0;
  const redoable = (b.addRedo || []).at(-1)?.length || 0;
  const segs = profile().segments || [];
  return `<div class="addline"><h3>Add a line</h3>
  <div class="filters">${segs
    .map(
      (sg, i) =>
        `<label>${esc(segLabel(sg))}<input type="text" inputmode="numeric" class="seg" size="${sg.len + 1}" maxlength="${sg.len}" data-in="bbAddSeg" data-i="${i}" value="${esc(b.add.parts[i] || '')}" placeholder="${'0'.repeat(sg.len)}"></label>`,
    )
    .join('')}
  <label>Amount<input type="number" step="1" data-in="bbAddAmt" value="${esc(b.add.amount)}"></label><button class="btn" data-act="bbAddLine">Add line</button></div>
  <label class="fld"><span>Or paste several lines: an account code, then the amount, one per line (copied from a spreadsheet or report; negatives in parentheses are fine)</span>
  <textarea rows="4" data-in="bbPaste" placeholder="24154-1000-51300-1010-512001-1411&#9;($5,033.00)">${esc(b.add.paste || '')}</textarea></label>
  <div class="toolbar"><button class="btn" data-act="bbAddPasted">Add pasted lines</button>${
    undoable
      ? ` <button class="btn" data-act="bbUndoAdd" title="Remove the lines added by the last Add line or Add pasted lines">Undo last add (${undoable} line${undoable === 1 ? '' : 's'})</button>`
      : ''
  }${
    redoable
      ? ` <button class="btn" data-act="bbRedoAdd" title="Put back the lines the last Undo took off">Redo (${redoable} line${redoable === 1 ? '' : 's'})</button>`
      : ''
  }</div></div>`;
}

export function bbDraft() {
  const el = $('#bbdraft');
  if (!el) return;
  const b = bb(),
    bar = b.draft,
    p = profile();
  if (!bar) {
    el.innerHTML = '';
    return;
  }
  const flow = (p.funds || []).find((f) => f.code === bar.fund)?.flowthrough;
  el.innerHTML = `<section class="panel obms"><div class="toolbar"><h2 style="margin:0">${esc(BAR_TYPES[bar.type])} BAR · ${esc(p.name)} · fund ${esc(bar.fund)} · FY${FY.value}</h2><span><button class="btn primary" data-act="bbSave">Save BAR</button> <button class="btn" data-act="bbDiscard">Discard this BAR</button></span></div>
  ${b.note ? `<div class="warn notice">${esc(b.note)}</div>` : ''}
  <div class="grid2"><div>
  <dl class="kv"><dt>Document ID</dt><dd><input type="text" data-in="bbField" data-k="docId" value="${esc(bar.docId || '')}" placeholder="Assigned by OBMS after upload"></dd>
  <dt>Fiscal year</dt><dd>${FY.value - 1}-${FY.value}</dd><dt>BAR type</dt><dd><select data-in="bbDraftType" aria-label="BAR type of this BAR" title="Change the type, for example from Initial Budget to Increase">${TYPES.map((t) => `<option value="${t}"${bar.type === t ? ' selected' : ''}>${esc(BAR_TYPES[t])} (${t})</option>`).join('')}</select>${flow ? ' (flowthrough fund)' : ''}</dd>
  <dt>Fund</dt><dd>${esc(fundLabel(bar.fund))}</dd><dt>Entity</dt><dd>${esc(p.entityName || p.name)}</dd><dt>District code</dt><dd>${esc(p.districtCode || '—')}</dd></dl></div>
  <div>${fieldIn('Contact first name', 'contact.first', bar.contact.first, blankMark(bar.contact.first))}${fieldIn('Contact middle name', 'contact.middle', bar.contact.middle)}${fieldIn('Contact last name', 'contact.last', bar.contact.last, blankMark(bar.contact.last))}</div></div>
  ${
    flow
      ? `<h3>Flowthrough fund</h3><div class="grid2"><div>${fieldIn('Change scope (Y or N)', 'flowthrough.scope', bar.flowthrough.scope, 'size="3" maxlength="1"')}${fieldIn('Budget from (mm/dd/yyyy)', 'flowthrough.from', bar.flowthrough.from)}${fieldIn('Budget to (mm/dd/yyyy)', 'flowthrough.to', bar.flowthrough.to)}</div><div>${fieldIn('Approved carryover', 'flowthrough.carryover', bar.flowthrough.carryover)}${fieldIn('Current-year allocation', 'flowthrough.allocation', bar.flowthrough.allocation)}${fieldIn('Total approved budget', 'flowthrough.total', bar.flowthrough.total)}</div></div>`
      : ''
  }
  ${['I', 'IB', 'D'].includes(bar.type) ? fieldIn(bar.type === 'D' ? 'Amount of the decrease (optional cap)' : 'Award amount (optional cap)', 'award', bar.award, 'inputmode="decimal" size="14"') : ''}
  <label class="fld"><span>Justification <span id="bbcount" class="muted"></span></span><textarea rows="3" data-in="bbField" data-k="justification" ${blankMark(bar.justification)}>${esc(bar.justification)}</textarea></label>
  <div class="toolbar"><button class="btn" data-act="bbSuggest">Suggest wording</button> <span class="muted" id="bbsuggestmsg"></span></div>
  ${narrativePanel(bar)}
  <div class="scroll"><table class="t"><thead><tr><th>Account</th><th>Type</th><th>Func</th><th>Object</th><th class="r">Adj amount</th><th class="r">Line FTE</th><th class="r">FTE adj</th><th></th></tr></thead><tbody>${
    bar.lines.map((l, i) => lineRow(l, i)).join('') ||
    '<tr><td colspan="8" class="empty">No lines yet. Add one below.</td></tr>'
  }</tbody><tfoot id="bbfoot"></tfoot></table></div>
  ${addLineHTML(b)}
  <label class="fld"><span>File name for the OBMS upload (leave empty for the suggested name)</span><input type="text" size="48" data-in="bbField" data-k="fileName" value="${esc(bar.fileName || '')}" placeholder="${esc(barFileName(p, bar, FY.value))}"></label>
  <div id="bbcoawrap">${coaPanelHTML({ chartMsg: b.coaChartMsg, pedMsg: b.coaPedMsg })}</div>
  <div id="bbsum"></div></section>`;
  Promise.all([ensureChart(), ensurePed()]).then(() => {
    const w = $('#bbcoawrap');
    if (w && bb().draft === bar) {
      w.innerHTML = coaPanelHTML({ chartMsg: b.coaChartMsg, pedMsg: b.coaPedMsg });
      bbSummary();
    }
  });
  const saved = entryOf(bar.savedId);
  if (saved && isFrozen(saved)) {
    el.querySelectorAll('input, textarea, select').forEach((x) => (x.disabled = true));
    el.querySelectorAll(
      '[data-act="bbDel"], [data-act="bbSuggest"], [data-act="bbAddLine"], [data-act="bbAddPasted"], [data-act="bbUndoAdd"], [data-act="bbRedoAdd"], [data-act="bbSave"], [data-act="bbNarrFill"]',
    ).forEach((x) => (x.disabled = true));
  }
  bbSummary();
}

// Loading the UCOA lists (shared with the Journal Entry Maker): the checks run again once they are in.
export async function bbCoaChart(t) {
  bb().coaChartMsg = await loadChartFile(t);
  bbDraft();
}
export async function bbCoaPed(t) {
  const b = bb();
  await loadPedFile(
    t,
    (m) => {
      b.coaPedMsg = m;
      coaPedSay()(m);
    },
    b.draft ? [b.draft.fund] : [],
  );
  bbDraft();
}

// Totals, checks and the download button: redrawn on every edit, without touching the inputs.
export function bbSummary() {
  const ns = $('#bbnarrstale');
  if (ns && bb().draft) ns.hidden = !narrativeStale(bb().draft, narrativeCtx());
  const b = bb(),
    bar = b.draft,
    el = $('#bbsum');
  if (!el || !bar) return;
  const t = barTotals(bar),
    checks = validateBar(bar, ctx()),
    ok = canDownload(checks) && bar.lines.length > 0;
  const foot = $('#bbfoot');
  if (foot)
    foot.innerHTML = `<tr><th colspan="4">Totals</th><td class="r"><b>${fmtM(t.net)}</b></td><td class="r num">${t.fte.toFixed(4)}</td><td></td></tr>
    <tr><td colspan="4" class="muted">Revenue ${fmtM(t.revenue)} · Expenditure ${fmtM(t.expenditure)}</td><td colspan="3"></td></tr>`;
  const fn = $('input[data-k="fileName"]');
  if (fn) fn.placeholder = barFileName(profile(), bar, FY.value);
  const cnt = $('#bbcount');
  if (cnt) cnt.textContent = `${bar.justification.length} of ${JUSTIFICATION_MAX}`;
  const file = ok ? makeBarFile(bar, ctx()) : null;
  el.innerHTML = `<h3>Checks</h3>${
    checks.length
      ? `<ul class="checks">${checks.map((c) => `<li class="chk-${c.level}"><b>${LEVEL[c.level]}:</b> ${esc(c.msg)}</li>`).join('')}</ul>`
      : '<p class="muted">No problems found.</p>'
  }
  <div class="toolbar"><button class="btn primary" data-act="bbDownload"${ok ? '' : ' disabled'}>Download the OBMS upload file</button><button class="btn" data-act="bbCopy"${ok ? '' : ' disabled'}>Copy the file text</button>
  <span class="muted">${ok ? esc(file.name) : 'The download stays off while any item above is marked Stop.'}</span></div>${
    badCodes(bar).length && pageScreens().has('jem')
      ? `<div class="toolbar"><button class="btn" data-act="bbToJem">Fix the invalid codes in the Journal Entry Maker</button><span class="muted">Reclass what was already spent at these codes to allowed ones.</span></div>`
      : ''
  }`;
}
// The BAR's lines the PED UCOA does not allow.
export function badCodes(bar) {
  const ped = coaContext().ped;
  if (!ped || !bar) return [];
  return [...new Set(bar.lines.filter((l) => r2(l.amount) !== 0 && ped(l.code) === false).map((l) => l.code))];
}

// ---- Saved BARs and their status log ----
// Local calendar date (New Mexico), not the UTC date.
const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => ymd(new Date());
const locked = () => isLocked(FY.value, today()) && !bb().unlock;
const basisNow = () => ({
  asrFile: REP.asr?.name || D.fileName || '',
  asOf: D.asOf || '',
  begin: D.begin || '',
});

export function bbSave() {
  const b = bb();
  if (!b.draft) return;
  if (locked()) {
    b.note = `FY${FY.value} is locked (more than 4 months after the year ended). Unlock it to save.`;
    return bbDraft();
  }
  const r = saveBar(S().bars || [], b.draft, basisNow());
  if (r.error) {
    b.note = r.error;
    return bbDraft();
  }
  S().bars = r.list;
  b.draft.savedId = r.entry.id;
  b.note = '';
  keep();
  b.dirty = false;
  bbDraft();
  bbSaved();
}
export function bbOpen(id) {
  const b = bb(),
    e = (S().bars || []).find((x) => x.id === id);
  if (!e) return;
  if (!replaceOk()) return;
  b.draft = JSON.parse(JSON.stringify(e.bar));
  b.note = isFrozen(e) ? `This BAR is ${e.status}: its lines are frozen. Make a new BAR to change them.` : '';
  keep();
  b.dirty = false;
  bbDraft();
}
const entryOf = (id) => (S().bars || []).find((x) => x.id === id);
export function bbRemove(id) {
  const e = entryOf(id);
  if (e && isFrozen(e)) {
    bb().note = `A BAR that is ${e.status} cannot be deleted. Add the status Cancelled first if it was sent by mistake.`;
    return bbDraft();
  }
  if (locked()) {
    bb().note = `FY${FY.value} is locked. Unlock it to delete a BAR.`;
    return bbDraft();
  }
  if (!confirm('Delete this saved BAR and its status log?')) return;
  S().bars = (S().bars || []).filter((x) => x.id !== id);
  const b = bb();
  if (b.draft?.savedId === id) delete b.draft.savedId;
  keep();
  bbSaved();
}
export function bbAddStatus(id) {
  if (locked()) {
    bb().note = `FY${FY.value} is locked. Unlock it to change a BAR's status.`;
    return bbDraft();
  }
  const q = (k) => $(`[data-st="${k}"][data-id="${id}"]`)?.value || '';
  const bars = S().bars || [];
  const i = bars.findIndex((x) => x.id === id);
  if (i < 0 || !q('status')) return;
  bars[i] = addStatus(bars[i], q('status'), q('date') || today(), q('note'));
  S().bars = bars;
  keep();
  bbSaved();
}
export function bbUnlock() {
  bb().unlock = true;
  bbSaved();
}

export function bbSaved() {
  const el = $('#bbsaved');
  if (!el) return;
  const bars = [...(S().bars || [])].sort(
    (a, b) => a.bar.fund.localeCompare(b.bar.fund) || a.createdAt - b.createdAt,
  );
  const lock = isLocked(FY.value, today());
  el.innerHTML = `<section class="panel"><h2>Saved BARs · ${esc(profile().name)} · FY${FY.value}</h2>${
    bb().note && !bb().draft ? `<div class="warn notice">${esc(bb().note)}</div>` : ''
  }${
    lock
      ? `<p class="warn">FY${FY.value} ended more than 4 months ago. ${bb().unlock ? 'Unlocked for this session.' : '<button class="btn" data-act="bbUnlock">Unlock to edit</button>'}</p>`
      : ''
  }${
    bars.length
      ? bars
          .map((e) => {
            const t = barTotals(e.bar);
            return `<div class="saved"><div class="toolbar"><b>${esc(BAR_TYPES[e.bar.type])} · fund ${esc(e.bar.fund)}</b>
        <span>${e.bar.docId ? `Doc ${esc(e.bar.docId)} · ` : ''}${e.bar.lines.length} lines · ${fmtM(t.net)} · <b>${esc(e.status)}</b>${isFrozen(e) ? ' (frozen)' : ''}</span>
        <span><button class="btn" data-act="bbOpen" data-id="${esc(e.id)}">Open</button> <button class="btn" data-act="bbRemove" data-id="${esc(e.id)}">Delete</button></span></div>
        ${e.basis?.asrFile ? `<p class="muted">Built from ${esc(e.basis.asrFile)}${e.basis.asOf ? `, created ${esc(e.basis.asOf)}` : ''}</p>` : ''}
        <table class="t"><thead><tr><th>Status</th><th>Date</th><th>Note</th></tr></thead><tbody>${e.log.map((l) => `<tr><td>${esc(l.status)}</td><td>${esc(l.date)}</td><td>${esc(l.note)}</td></tr>`).join('')}</tbody></table>
        <div class="filters"><label>New status<select data-st="status" data-id="${esc(e.id)}">${STATUSES.map((s) => `<option>${s}</option>`).join('')}</select></label>
        <label>Date<input type="date" data-st="date" data-id="${esc(e.id)}" value="${today()}"></label>
        <label>Note<input type="text" data-st="note" data-id="${esc(e.id)}"></label>
        <button class="btn" data-act="bbAddStatus" data-id="${esc(e.id)}">Add to log</button></div></div>`;
          })
          .join('')
      : '<p class="muted">Nothing saved yet. Build a BAR and choose Save BAR.</p>'
  }</section>`;
}

// ---- Backup: export, and restore with a per-BAR comparison ----
export const backupFile = () => {
  const data = exportBackup({ profiles: Object.values(PF.profiles), store: STORE });
  return { name: `facts-backup-${today()}.json`, text: JSON.stringify(data, null, 2) };
};

// Read a backup file's text and work out what restoring it would change. Nothing is applied yet.
export function bbRestoreRead(text) {
  const b = bb();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    data = null;
  }
  const err = checkBackup(data);
  if (err) {
    b.restore = { error: err };
    return bbBackup();
  }
  const plans = Object.entries(data.schools).map(([key, v]) => ({
    key,
    data: v,
    plan: planRestore(STORE[key]?.bars || [], (v?.bars || []).filter(validEntry)),
  }));
  const newSchools = (data.profiles || []).filter((p) => p.id && !PF.profiles[p.id]);
  b.restore = { plans, newSchools };
  bbBackup();
}

export function bbRestoreApply() {
  const b = bb(),
    r = b.restore;
  if (!r?.plans) return;
  for (const p of r.newSchools) saveProfile(storage, PF, newProfile(p));
  for (const { key, data, plan } of r.plans) {
    const st = (STORE[key] ??= {});
    st.je ??= [];
    st.bar ??= {};
    st.bars ??= [];
    st.bars.push(...plan.added);
    // Saved journal entries: ones not here yet are added; one with the same id is left as it is (never replaced silently).
    st.jes ??= [];
    for (const e of data.jes || []) if (!st.jes.some((x) => x.id === e.id)) st.jes.push(e);
    for (const c of plan.conflicts) {
      const pick = document.querySelector(`input[name="rs-${key}-${c.id}"]:checked`)?.value || 'keep';
      const frozen = isFrozen(c.current);
      if (pick === 'backup' && !frozen) st.bars = st.bars.map((e) => (e.id === c.id ? c.incoming : e));
      else if (pick === 'both' || (pick === 'backup' && frozen)) {
        const id = newId(Date.now());
        st.bars.push({ ...c.incoming, id, bar: { ...c.incoming.bar, savedId: id } });
      }
    }
    if (data.bbDraft && !st.bbDraft) st.bbDraft = data.bbDraft;
    if (data.bb && !st.bb) st.bb = data.bb;
  }
  saveStore();
  UI.bb = null;
  b.restore = null;
  viewBarBuilder();
}

const logText = (e) => e.log.map((l) => `${esc(l.status)} ${esc(l.date)}`).join(', ');
const when = (n) => (n ? ymd(new Date(n)) : '—');

export function bbBackup() {
  const el = $('#bbbackup');
  if (!el) return;
  const r = bb().restore;
  let panel = '';
  if (r?.error) panel = `<div class="warn">${esc(r.error)}</div>`;
  else if (r) {
    const n = (k) => r.plans.reduce((s, p) => s + p.plan[k].length, 0);
    panel = `<h3>Restore from backup</h3><p>${n('added')} new BAR(s) will be added, ${n('same')} already here, ${n('conflicts')} differ.${
      r.newSchools.length ? ` ${r.newSchools.length} school profile(s) will be added.` : ''
    } Nothing is replaced unless you choose it.</p>${r.plans
      .flatMap((p) =>
        p.plan.conflicts.map(
          (
            c,
          ) => `<div class="saved"><b>${esc(p.key)} · ${esc(BAR_TYPES[c.current.bar.type])} · fund ${esc(c.current.bar.fund)}</b>
      <table class="t"><thead><tr><th></th><th>Last changed</th><th>Status</th><th>Lines</th><th>Log</th></tr></thead><tbody>
      <tr><td>This browser</td><td>${when(c.current.updatedAt)}</td><td>${esc(c.current.status)}</td><td>${c.current.bar.lines.length}</td><td>${logText(c.current)}</td></tr>
      <tr><td>Backup</td><td>${when(c.incoming.updatedAt)}</td><td>${esc(c.incoming.status)}</td><td>${c.incoming.bar.lines.length}</td><td>${logText(c.incoming)}</td></tr></tbody></table>
      ${[
        ['keep', 'Keep this browser’s'],
        ['backup', 'Use the backup’s'],
        ['both', 'Keep both'],
      ]
        .map(
          ([v, t], i) =>
            `<label class="chk"><input type="radio" name="rs-${esc(p.key)}-${esc(c.id)}" value="${v}"${i === 0 ? ' checked' : ''}> ${t}</label>`,
        )
        .join(' ')}</div>`,
        ),
      )
      .join(
        '',
      )}<div class="toolbar"><button class="btn primary" data-act="bbRestoreApply">Restore</button> <button class="btn" data-act="bbRestoreCancel">Cancel</button></div>`;
  }
  el.innerHTML = `<section class="panel"><h2>Backup</h2><p class="muted">The backup file holds school profiles, saved BARs with their status logs, drafts and settings. It never holds reports, position data or keys. Restoring on a new browser means loading the reports again.</p>
  <div class="toolbar"><button class="btn" data-act="bbBackupDownload">Download a backup</button>
  <label class="btn">Restore from a backup…<input type="file" accept=".json,application/json" data-in="bbRestoreFile" hidden></label></div>${panel}</section>`;
}

const TYPE_HELP = {
  IB: 'Initial Budget: a new award in a fund that has no budget yet for this year.',
  I: 'Increase: more award money added to a budget that already exists.',
};
// ---- Longer narrative: templates ----
function narrativePanel(bar) {
  const list = templatesFor(bar.type),
    b = bb();
  if (!list.length)
    return `<section class="ai"><h3>Longer narrative</h3><p class="muted">No template for this BAR type yet. Write it below if you need one. It is not part of the upload file.</p>
  <label class="fld"><span>Narrative</span><textarea rows="6" data-in="bbField" data-k="narrative">${esc(bar.narrative || '')}</textarea></label></section>`;
  const sel = chosenTemplate(bar, list);
  const ctx = narrativeCtx();
  const stale = `<p class="warn" id="bbnarrstale" role="alert"${narrativeStale(bar, ctx) ? '' : ' hidden'}>The narrative may be out of date: the BAR's lines changed since it was filled. Fill it again, or check the amounts in the text.</p>`;
  return `<section class="ai"><h3>Longer narrative</h3>
  <p class="muted">Pick a template and fill it from this BAR, then edit it. It is for your records and the PED explanation; it is not part of the upload file.</p>
  <div class="filters"><label>Template<select data-in="bbNarrTpl">${list.map((t) => `<option value="${esc(t.id)}"${t.id === sel ? ' selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
  <button class="btn" data-act="bbNarrFill">Fill from this BAR</button> <span class="muted" id="bbnarrmsg">${esc(b.narrMsg || '')}</span></div>
  ${stale}
  <label class="fld"><span>Narrative</span><textarea rows="7" data-in="bbField" data-k="narrative">${esc(bar.narrative || '')}</textarea></label>
  <div class="toolbar"><button class="btn" data-act="bbNarrCopy">Copy narrative</button></div></section>`;
}
// The user's pick for this BAR, else the one FACTS suggests for a Transfer, else the first.
const chosenTemplate = (bar, list) =>
  list.find((t) => t.id === bar.narrTpl)?.id ||
  list.find((t) => t.id === suggestTemplate(bar, D.asr))?.id ||
  list[0].id;
const narrativeCtx = () => ({
  school: profile().name,
  funcNames: D.asr?.funcNames,
  fundNames: D.fundNames,
});
export function bbNarrFill() {
  const b = bb(),
    bar = b.draft;
  if (!bar) return;
  const list = templatesFor(bar.type),
    id = list.length ? chosenTemplate(bar, list) : null;
  const r = fillTemplate(id, bar, narrativeCtx());
  if (r.error) {
    b.narrMsg = r.error;
    return bbDraft();
  }
  if (bar.narrative && bar.narrative !== r.text && !confirm('Replace the narrative you have written?'))
    return;
  bar.narrative = r.text;
  bar.narrativeFill = { id, text: r.text };
  b.narrMsg = 'Filled from this BAR. Check the wording and edit it.';
  keep();
  bbDraft();
}
