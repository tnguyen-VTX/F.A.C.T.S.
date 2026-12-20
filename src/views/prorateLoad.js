// Prorated Salary Calculator, step 1: Load reports. One card per report. Each file is recognized first (lib/prorateReports.js);
// a file on the wrong card is named and nothing loads. A recognized file goes through the same handler as the button on
// Payroll setup, Prorated salary or Schools, so the two routes cannot disagree; the confirmations stay on those screens.
// Employee reports (fillers, contract PDFs, the employee jobs report, Payment Distribution Summary) are held only in the open page unless the user
// ticks "Save this report in this browser" (parsed rows only, per school and year, pruned after 30 days).
import { $, esc } from '../lib/format.js';
import { FY, PF, UI, storage } from '../state.js';
import { IDB } from '../lib/idb.js';
import { saveProfile } from '../lib/profileStore.js';
import { fiscalYearOf, schoolMatches } from '../lib/reportCheck.js';
import { mergeCodes, readAllocationFile } from '../lib/allocationReport.js';
import { readJobAllocationFile } from '../lib/jobAllocationReport.js';
import { mergePositions, readPositionFile } from '../lib/positionReport.js';
import { readPayPeriodsFile } from '../lib/payPeriodsReport.js';
import { CARDS, EMP_KINDS, checkForCard, empKey, expiredEmpKeys, identifyReport, parseEmpKey, restoreKeys } from '../lib/prorateReports.js';
import { PAY_IN, pay } from './payroll.js';
import { PR_IN, pr } from './prorated.js';
import { usDates } from '../lib/proratedPrint.js';

const fyKey = () => `FY${FY.value}`;
const hasIDB = () => typeof indexedDB !== 'undefined';

// The screen's own state, per school and year: each card's last message, pending confirmations, the save boxes.
export function prl() {
  const key = `${PF.active}/${fyKey()}`;
  if (!UI.prl || UI.prl.key !== key) UI.prl = { key, cards: {}, pending: null, save: {}, saved: [], restored: false };
  return UI.prl;
}
const redraw = () => {
  if (UI.view === 'prload') viewProLoad();
};
const profileNow = () => PF.profiles[PF.active];
const fake = (file) => ({ files: [file], value: '' });
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// ---- What each card holds now (read from the Payroll setup, profile and Prorated salary state) -----------------------------
function holds(id) {
  const s = pay().setup;
  const p = pr();
  const prof = profileNow() || {};
  switch (id) {
    case 'calendars': {
      const withDays = (s.contractTypes || []).filter((t) => s.calendars?.[t.id]?.days?.length);
      if (pay().reads.length && Object.values(s.colorMap).some((m) => m.kind === 'unknown' || !m.confirmed)) return { text: `${plural(pay().reads.length, 'calendar tab')} read; confirm the colors on Payroll setup`, todo: true };
      return withDays.length ? { text: `${plural(withDays.length, 'contract type')} with a work calendar: ${withDays.map((t) => t.name).join(', ')}` } : null;
    }
    case 'schedule': {
      if (pay().sched.length || pay().rep?.periods?.length) return { text: 'read; check the pay calendars and choose "Use this pay schedule" on Payroll setup', todo: true };
      const n = s.paySchedule?.periods?.length || 0;
      const cals = new Set((s.paySchedule?.periods || []).flatMap((x) => x.calendars || []));
      return n ? { text: `${plural(n, 'pay period')}, ${plural(cals.size, 'pay calendar')}` } : null;
    }
    case 'positions': {
      const n = (prof.positions || []).length;
      return n ? { text: `${plural(n, 'position')} on the school profile${(s.positions || []).length ? `; ${plural(s.positions.length, 'position')} in Payroll setup` : ''}` } : null;
    }
    case 'jobs': {
      const n = (prof.accountCodes || []).length;
      const j = p.jobs;
      if (!n && !j) return null;
      const who = j ? new Set(j.jobs.map((x) => x.employee)).size : 0;
      return { text: [n ? `${plural(n, 'account code')} on the school profile` : '', j ? `${plural(j.jobs.length, 'Approved job')} for ${plural(who, 'employee')}${p.files.jobs ? ` from ${p.files.jobs}` : ''}` : ''].filter(Boolean).join('; ') };
    }
    case 'setupFile':
      return pay().plan ? { text: 'read; Payroll setup shows what it would replace. Confirm it there', todo: true } : null;
    case 'filler':
      return p.filler ? { text: `${plural(p.filler.employees.length, 'employee row')}${p.files.filler ? ` from ${p.files.filler}` : ''}` } : null;
    case 'stipend':
      return p.stipRows ? { text: `${plural(p.stipRows.length, 'stipend row')}${p.files.stip ? ` from ${p.files.stip}` : ''}` } : null;
    case 'contracts':
      return p.pdfs.length ? { text: `${plural(p.pdfs.length, 'contract PDF')}: ${p.pdfs.map((x) => x.read.fields?.name?.value || x.name).join(', ')}` } : null;
    case 'summary':
      return p.summary ? { text: `${plural(p.summary.jobs.length, 'job')}${p.summary.cycle ? ` (${p.summary.cycle})` : ''}${p.files.summary ? ` from ${p.files.summary}` : ''}` } : null;
    default:
      return null;
  }
}
const savedOf = (id) => prl().saved.filter((x) => x.kind === id);

// ---- Screen ------------------------------------------------------------------------------------------------------------------
function cardHTML(c) {
  const st = prl().cards[c.id];
  const h = holds(c.id);
  const pend = prl().pending?.card === c.id ? prl().pending : null;
  const saved = savedOf(c.id);
  const box = c.employee
    ? `<label class="chk prlsave"><input type="checkbox" data-in="prlSave" data-card="${c.id}"${prl().save[c.id] || saved.length ? ' checked' : ''}${hasIDB() ? '' : ' disabled'}> Save this report in this browser</label>
  <p class="muted small">This report has employee names and pay. Unless the box is ticked it is kept only until this page closes. A saved report is kept for ${30} days, and anyone using this computer and browser can see it.</p>
  ${saved.length ? `<p class="muted small">Saved ${esc(new Date(Math.max(...saved.map((x) => x.at))).toLocaleString())}. <button class="btn" data-act="prlRemove" data-card="${c.id}">Remove</button></p>` : ''}`
    : '';
  return `<section class="panel slot" id="prl-${c.id}"><h2>${esc(c.title)}</h2><p class="muted">${esc(c.help)}</p>
  <label class="drop" data-card="${c.id}"><input type="file" accept="${c.accept}"${c.multiple ? ' multiple' : ''} data-in="prlFile" data-card="${c.id}"><strong>${h ? 'Drop a newer file here, or choose one' : `Drop the ${c.multiple ? 'files' : 'file'} here, or choose ${c.multiple ? 'them' : 'it'}`}</strong><span class="muted">Read inside this browser; nothing is uploaded.</span></label>
  <div class="slotbody">${pend ? `<div class="warn">${esc(pend.text)}</div><div class="toolbar"><button class="btn" data-act="prlAccept">Load anyway</button><button class="btn" data-act="prlDiscard">Choose another file</button></div>` : ''}
  ${st ? `<p class="${st.level === 'err' ? 'status err' : st.level === 'warn' ? 'warn caution' : 'status'}">${esc(st.text)}</p>` : ''}
  ${h ? `<p class="loaded"><b>${h.todo ? 'Read' : 'Loaded'}</b> · ${esc(h.text)}</p>` : ''}${box}</div></section>`;
}
function loadedListHTML() {
  const rows = CARDS.map((c) => {
    const h = holds(c.id);
    const where = ['calendars', 'schedule', 'setupFile'].includes(c.id) ? 'set it up by hand on Payroll setup' : c.id === 'positions' ? 'type them on Payroll setup or Schools' : 'type the values on Prorated salary';
    const keep = c.employee && h ? (savedOf(c.id).length ? ', saved in this browser' : ', not saved') : '';
    return `<li>${h ? (h.todo ? '⚠️ ' : '✓ ') : ''}<b>${esc(c.title)}:</b> ${h ? esc(h.text + keep) : `not loaded, ${where}`}</li>`;
  });
  return `<section class="panel"><h2>What's loaded</h2><ul class="plain">${rows.join('')}</ul>
  <div class="toolbar"><button class="btn primary" data-act="nav" data-v="payroll">Go on to Payroll setup</button>${prl().saved.length ? '<button class="btn" data-act="prlRemoveAll">Remove all saved employee reports for this school</button>' : ''}</div></section>`;
}

export function viewProLoad() {
  const main = $('#main');
  if (!main) return;
  const st = prl();
  if (!st.restored) prlRestore().then(redraw);
  const y = FY.value;
  const years = [y - 1, y, y + 1].filter((v, i, a) => a.indexOf(v) === i).sort();
  const setupCards = CARDS.filter((c) => !c.employee);
  const empCards = CARDS.filter((c) => c.employee);
  main.innerHTML = usDates(`<header class="ph"><h1>Load reports</h1><p class="sub">Drop the school's reports for one school and one fiscal year, one on each card. Each file is checked before it is used. Every report is optional: what is not loaded is set up by hand.</p></header>
  <div class="filters"><label>School<select data-in="school">${Object.values(PF.profiles)
    .map((s) => `<option value="${esc(s.id)}"${s.id === PF.active ? ' selected' : ''}>${esc(s.name)}</option>`)
    .join('')}</select></label>
  <label>Fiscal year<select data-in="fy">${years.map((v) => `<option value="${v}"${v === y ? ' selected' : ''}>FY${v} (7/1/${v - 1} to 6/30/${v})</option>`).join('')}</select></label></div>
  <div class="manual-setup"><div><b>Manual setup: no reports to provide</b><small>Skip the reports and enter the work calendars, pay schedule and positions yourself on Payroll setup. You can still load a report later.</small></div><button class="btn primary" data-act="nav" data-v="payroll">Set up by hand</button></div>
  <h2 class="prlhead">School setup reports</h2><p class="muted">No employee information. They go into this school's Payroll setup and profile, which are saved in this browser.</p>
  <div class="grid2">${setupCards.map(cardHTML).join('')}</div>
  <h2 class="prlhead">Employee reports</h2><p class="muted">Names and pay. They go to the Prorated salary screen and are kept only while this page is open, unless you save them.</p>
  <div class="grid2">${empCards.map(cardHTML).join('')}</div>
  ${loadedListHTML()}`);
}

// ---- Loading a file onto a card ---------------------------------------------------------------------------------------------
const setMsg = (id, text, level = 'ok') => (prl().cards[id] = { text, level });

// Where the file says its school or year, a mismatch asks first. Returns the question, or ''.
async function whoCheck(kind, file) {
  const prof = profileNow();
  let r = null;
  try {
    if (kind === 'payPeriods') r = await readPayPeriodsFile(file);
    else if (kind === 'allocation') r = await readAllocationFile(file, prof);
  } catch {
    return '';
  }
  if (!r) return '';
  const bits = [];
  if (r.school && schoolMatches(prof, r.school) === false) bits.push(`is for "${r.school}", not ${prof.name}`);
  const fy = fiscalYearOf(r.cycle);
  if (fy && fy !== FY.value) bits.push(`is for FY${fy}, not ${fyKey()}`);
  return bits.length ? `${file.name} ${bits.join(' and ')}. Load it anyway?` : '';
}

async function useFile(cardId, kind, files) {
  const file = files[0];
  const P = pay();
  const R = pr();
  switch (kind) {
    case 'calendar':
      await PAY_IN.payCalFile(fake(file));
      return setMsg(cardId, P.calMsg + (P.reads.length ? ' Payroll setup lists the colors.' : ''), P.reads.length ? 'ok' : 'err');
    case 'calTemplate':
      await PAY_IN.payTplFile(fake(file));
      return setMsg(cardId, P.tplMsg, /no calendar tabs|could not/i.test(P.tplMsg) ? 'err' : 'ok');
    case 'paySchedule':
    case 'payPeriods':
      await PAY_IN.payRepFile(fake(file));
      if (P.sched.length) return setMsg(cardId, P.schedMsg.replace(/below/, 'on Payroll setup'));
      return setMsg(cardId, (P.rep?.msg || '') + (P.rep?.periods?.length ? ' Name the pay calendars and pick the balloon pay date on Payroll setup.' : ''), P.rep?.periods?.length ? 'ok' : 'err');
    case 'setupFile':
      await PAY_IN.payImportFile(fake(file));
      return setMsg(cardId, P.plan ? `Read ${file.name}. Payroll setup shows what it would replace; confirm it there.` : P.msg, P.plan ? 'ok' : 'err');
    case 'positions': {
      const prof = profileNow();
      try {
        const r = await readPositionFile(file);
        if (!r.positions.length) return setMsg(cardId, r.warnings.join(' ') || `No positions were read from ${file.name}.`, 'err');
        const m = mergePositions(prof.positions || [], r.positions);
        const s = saveProfile(storage, PF, { ...prof, positions: m.positions });
        if (!s.ok) return setMsg(cardId, s.errors.join(' '), 'err');
        return setMsg(cardId, `Read ${plural(r.positions.length, 'position')} from ${file.name} (${r.positions.filter((x) => x.active).length} active); ${m.added} new, saved on the school profile. Match each AptaFund calendar to a contract type on Payroll setup.`);
      } catch (e) {
        return setMsg(cardId, `No positions could be read from ${file.name}: ${e.message || e}`, 'err');
      }
    }
    case 'allocation': {
      // two things from one report: the account codes go on the school profile (codes and job labels only), and the employee
      // jobs stay in this page for a final payout (saved in this browser only when the box is ticked)
      const prof = profileNow();
      const said = [];
      let ok = false;
      try {
        const r = await readAllocationFile(file, prof);
        if (r.codes.length) {
          const m = mergeCodes(prof.accountCodes || [], r.codes);
          const s = saveProfile(storage, PF, { ...prof, accountCodes: m.codes });
          if (!s.ok) return setMsg(cardId, s.errors.join(' '), 'err');
          said.push(`Read ${plural(r.codes.length, 'account code')}; ${m.added} new, saved on the school profile.`, ...r.warnings);
          ok = true;
        } else said.push(r.warnings.join(' ') || 'No account codes were read.');
      } catch (e) {
        said.push(`No account codes could be read: ${e.message || e}.`);
      }
      try {
        const j = await readJobAllocationFile(file, profileNow());
        if (j.ok) {
          R.jobs = j;
          R.files.jobs = file.name;
          const who = new Set(j.jobs.map((x) => x.employee)).size;
          said.push(`${plural(j.jobs.length, 'Approved job')} for ${plural(who, 'employee')}, for a final payout on Prorated salary.`, ...j.notes);
          ok = true;
        } else said.push(j.error);
      } catch (e) {
        said.push(`No employee jobs could be read: ${e.message || e}.`);
      }
      setMsg(cardId, `${file.name}: ${said.filter(Boolean).join(' ')}`, ok ? (R.jobs && (R.jobs.left?.notApproved || !R.jobs.approvedFilter) ? 'warn' : 'ok') : 'err');
      break;
    }
    case 'contractFiller':
      await PR_IN.prFillerFile(fake(file));
      setMsg(cardId, R.fillerMsg, R.filler ? 'ok' : 'err');
      break;
    case 'stipendFiller':
      await PR_IN.prStipFile(fake(file));
      R.files.stip = file.name;
      setMsg(cardId, R.stipRows ? `${plural(R.stipRows.length, 'stipend row')} read. Pick the employee on Prorated salary to see theirs.` : R.stipMsg, R.stipRows ? 'ok' : 'err');
      break;
    case 'contract': {
      await PR_IN.prPdfFile({ files });
      const each = files.map((f) => {
        const x = R.pdfs.find((y) => y.name === f.name);
        if (!x) return `${f.name}: could not be read; type its values on Prorated salary`;
        const who = x.read.fields?.name?.value;
        if (x.read.kind === 'scanned') return `${f.name}: a scan with no text; type its values on Prorated salary`;
        if (x.read.kind === 'unknown' || !who) return `${f.name}: not a contract layout this page knows; type its values on Prorated salary`;
        return `${f.name}: ${who}`;
      });
      setMsg(cardId, `${plural(files.length, 'PDF')} read. ${each.join('. ')}.`, each.some((e) => /type its values/.test(e)) ? 'warn' : 'ok');
      break;
    }
    case 'summary':
      await PR_IN.prSumFile(fake(file));
      setMsg(cardId, R.sumMsg, R.summary ? 'ok' : 'err');
      break;
    default:
      return setMsg(cardId, `${file.name} was not loaded.`, 'err');
  }
  const card = CARDS.find((c) => c.id === cardId);
  if (card?.employee && prl().save[cardId]) await saveCard(cardId);
}

// A drop or a file choice on a card. Exported for main.js's drop handler.
export async function prlDrop(cardId, files) {
  const st = prl();
  const card = CARDS.find((c) => c.id === cardId);
  if (!card || !files?.length) return;
  st.pending = null;
  const list = card.multiple ? files : files.slice(0, 1);
  // each file is recognized first; for Contracts, every file must be a contract PDF
  const kinds = [];
  for (const f of list) {
    let kind = 'unknown';
    try {
      kind = identifyReport(f.name, new Uint8Array(await f.arrayBuffer()), { profile: profileNow(), setup: pay().setup });
    } catch {
      kind = 'unknown';
    }
    const ck = checkForCard(cardId, kind);
    if (ck.wrong) {
      setMsg(cardId, `${f.name}: ${ck.text}`, 'err');
      return redraw();
    }
    // not recognized: the card's own reader tries it and says what it expected
    kinds.push(ck.ok ? kind : card.kinds[0]);
  }
  const ask = await whoCheck(kinds[0], list[0]);
  if (ask) {
    st.pending = { card: cardId, kind: kinds[0], files: list, text: ask };
    delete st.cards[cardId];
    return redraw();
  }
  await useFile(cardId, kinds[0], list);
  redraw();
}

// ---- Saved employee reports (IndexedDB) -------------------------------------------------------------------------------------
const recordOf = (id) => {
  const p = pr();
  if (id === 'filler') return p.filler ? [{ name: p.files.filler || '', data: p.filler }] : [];
  if (id === 'stipend') return p.stipRows ? [{ name: p.files.stip || '', data: p.stipRows }] : [];
  if (id === 'summary') return p.summary ? [{ name: p.files.summary || '', data: p.summary }] : [];
  if (id === 'jobs') return p.jobs ? [{ name: p.files.jobs || '', data: p.jobs }] : [];
  if (id === 'contracts') return p.pdfs.map((x) => ({ name: x.name, data: x.read }));
  return [];
};
async function listSaved() {
  if (!hasIDB()) return [];
  const keys = await IDB.keys();
  return keys.map(parseEmpKey).filter((x) => x && x.school === PF.active && x.fy === fyKey());
}
async function dropSaved(id) {
  for (const x of await listSaved()) if (x.kind === id) await IDB.del(x.key);
}
async function saveCard(id) {
  if (!hasIDB()) return;
  try {
    await dropSaved(id);
    const at = Date.now();
    const recs = recordOf(id);
    for (let i = 0; i < recs.length; i++) await IDB.put(empKey(PF.active, fyKey(), id, at + i), { ...recs[i], kind: id, at: at + i });
    prl().saved = await listSaved();
  } catch (e) {
    setMsg(id, 'This browser could not save the report. It is still loaded until the page closes.', 'warn');
  }
}
// Bring back this school's and year's saved employee reports (newest of each kind, every saved contract PDF), after pruning
// those older than 30 days. Called when the screen first draws for a school and year; harmless without IndexedDB.
export async function prlRestore() {
  const st = prl();
  st.restored = true;
  if (!hasIDB()) return;
  try {
    const all = await IDB.keys();
    for (const k of expiredEmpKeys(all)) await IDB.del(k);
    const keys = (await IDB.keys()).filter((k) => parseEmpKey(k));
    const p = pr();
    for (const x of restoreKeys(keys, PF.active, fyKey())) {
      const rec = await IDB.get(x.key);
      if (!rec?.data) continue;
      if (x.kind === 'filler' && !p.filler) { p.filler = rec.data; p.files.filler = rec.name; }
      else if (x.kind === 'stipend' && !p.stipRows) { p.stipRows = rec.data; p.files.stip = rec.name; }
      else if (x.kind === 'summary' && !p.summary) { p.summary = rec.data; p.files.summary = rec.name; }
      else if (x.kind === 'jobs' && !p.jobs) { p.jobs = rec.data; p.files.jobs = rec.name; }
      else if (x.kind === 'contracts' && !p.pdfs.some((y) => y.name === rec.name)) p.pdfs = [...p.pdfs, { name: rec.name, read: rec.data }];
    }
    st.saved = await listSaved();
    for (const id of EMP_KINDS) if (st.saved.some((x) => x.kind === id)) st.save[id] = true;
  } catch (e) {
    /* no browser storage: nothing to restore */
  }
}

export const PRL_ACT = {
  prlAccept: async () => {
    const st = prl();
    const pd = st.pending;
    if (!pd) return;
    st.pending = null;
    await useFile(pd.card, pd.kind, pd.files);
    redraw();
  },
  prlDiscard: () => {
    const st = prl();
    if (st.pending) setMsg(st.pending.card, `${st.pending.files.map((f) => f.name).join(', ')} was not loaded.`, 'warn');
    st.pending = null;
    redraw();
  },
  prlRemove: async (t) => {
    const id = t.dataset.card;
    await dropSaved(id);
    prl().save[id] = false;
    prl().saved = await listSaved();
    setMsg(id, 'The saved copy was removed from this browser. The report stays loaded until the page closes.');
    redraw();
  },
  prlRemoveAll: async () => {
    if (hasIDB()) {
      for (const k of await IDB.keys()) {
        const x = parseEmpKey(k);
        if (x && x.school === PF.active) await IDB.del(k);
      }
    }
    const st = prl();
    st.save = {};
    st.saved = [];
    for (const id of EMP_KINDS) if (holds(id)) setMsg(id, 'The saved copy was removed from this browser. The report stays loaded until the page closes.');
    redraw();
  },
};
export const PRL_IN = {
  prlFile: async (t) => {
    const files = [...(t.files || [])];
    t.value = '';
    await prlDrop(t.dataset.card, files);
  },
  prlSave: async (t) => {
    const id = t.dataset.card;
    prl().save[id] = t.checked;
    if (t.checked) {
      if (recordOf(id).length) {
        await saveCard(id);
        setMsg(id, 'Saved in this browser for 30 days.');
      } else setMsg(id, 'It will be saved in this browser when it is loaded.');
    } else {
      await dropSaved(id);
      prl().saved = await listSaved();
      setMsg(id, 'Not saved: the report stays only until this page closes.');
    }
    redraw();
  },
};

