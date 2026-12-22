// The two lists a school's account strings are checked against: the school's AptaFund Chart Of Accounts report (per school and
// year) and the PED Chart Line Listing (statewide UCOA, per year). Shared by the Journal Entry Maker and the BAR Builder, so one
// load serves both (they are kept in IndexedDB as `chart:<school>:<fy>` and `ped:<fy>`).
import * as XLSX from 'xlsx';
import { $, esc } from '../lib/format.js';
import { D, FY, PF, profile } from '../state.js';
import { IDB } from '../lib/idb.js';
import { makePedCheck, mergeKept, pedYear } from '../lib/pedListing.js';
import { makePackedPedCheck, packedFundStrings, packedYear } from '../lib/pedChart.js';
import { readPedFile } from '../lib/pedZip.js';
import { checkChartReport, parseChart } from '../lib/chartOfAccounts.js';

export async function readRows(file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
}

const chartKey = () => `chart:${PF.active}:${FY.value}`;
// The school's chart for this year, restored from the browser's storage when it is not in memory.
export async function ensureChart() {
  if (D.chart && D.chart.key === chartKey()) return;
  D.chart = null;
  try {
    const rec = await IDB.get(chartKey());
    if (rec && (rec.v ?? 1) <= 1)
      D.chart = { key: chartKey(), ...rec.chart, codes: new Map(rec.chart.codes) };
  } catch {
    /* no stored chart */
  }
}
// The PED Chart Line Listing for this year (statewide, so not tied to a school), restored from storage.
const pedKey = () => `ped:${FY.value}`;
// The packed PED chart that ships with the app (the PED Uniform 2026-2027 listing): used when no listing has been loaded for
// a fund, and only for the year it is for. Loaded on first use so it stays out of the first paint.
let packed = null;
export async function ensurePed() {
  packed ??= (await import('../data/ped-chart.json')).default;
  if (D.pedData?.key === pedKey()) return;
  D.pedData = null;
  try {
    const rec = await IDB.get(pedKey());
    if (rec && (rec.v ?? 1) <= 1) D.pedData = { key: pedKey(), at: rec.at, funds: rec.funds };
  } catch {
    /* none stored */
  }
}
export const builtinPed = () => (packed && packedYear(packed) === +FY.value ? packed : null);
let pedCache = null;
// (code) => true | false | null. A listing the user loaded wins for the funds it has; the built-in chart covers the rest.
export function pedCheck() {
  const built = builtinPed();
  if (!D.pedData && !built) return null;
  const id = `${D.pedData?.key}|${D.pedData?.at}|${PF.active}|${!!built}`;
  if (pedCache?.id !== id) {
    const segs = profile().segments;
    const loaded = D.pedData ? makePedCheck(new Map(Object.entries(D.pedData.funds)), segs) : () => null;
    const base = built ? makePackedPedCheck(built, segs) : () => null;
    pedCache = { id, fn: (code) => loaded(code) ?? base(code) };
  }
  return pedCache.fn;
}
// The allowed 'func|obj|prog|job' strings for one fund, as a Set: a listing the user loaded wins, else the built-in chart (expenditure
// strings only). null when neither has that fund. Used to suggest valid strings for an invalid one.
export function pedStringsFor(fund) {
  const mine = D.pedData?.funds?.[fund];
  if (mine) return new Set(mine);
  const built = builtinPed();
  return built ? packedFundStrings(built, fund) : null;
}
// What the BAR and journal checks use: { ped: (code) => true|false|null, chart }.
export const coaContext = () => ({ ped: pedCheck(), chart: D.chart });

// Funds worth keeping from the listing: everything this school's data mentions (and any in `extra`).
function wantedFunds(extra = []) {
  const set = new Set((profile().funds || []).map((f) => f.code));
  for (const c of D.chart?.codes.keys() || []) set.add(c.split('-')[0]);
  for (const c of D.asr?.funds.keys() || []) set.add(c);
  for (const r of D.fa || []) set.add(r.fund);
  for (const f of extra) set.add(f);
  set.delete(undefined);
  set.delete('');
  return set;
}

// Read the school's chart report from a file input. Returns the message to show ('' when it loaded).
export async function loadChartFile(t) {
  const f = t.files?.[0];
  if (!f) return '';
  let msg = '';
  try {
    const chart = parseChart(await readRows(f), profile(), FY.value);
    const checks = checkChartReport(chart, { profile: profile(), fiscalYear: FY.value });
    if (checks.some((c) => c.level === 'stop')) msg = checks[0].msg;
    else {
      D.chart = { key: chartKey(), ...chart };
      try {
        await IDB.put(chartKey(), {
          v: 1,
          at: Date.now(),
          chart: { school: chart.school, fiscalYear: chart.fiscalYear, codes: [...chart.codes] },
        });
      } catch {
        /* storage unavailable: keep it for this session */
      }
    }
  } catch (e) {
    msg = `Could not read that file: ${e.message}`;
  }
  t.value = '';
  return msg;
}

// Read the PED listing (a CSV, an Excel file or a zip of CSVs) from a file input, keeping only the funds the school uses (and `extraFunds`).
export async function loadPedFile(t, say, extraFunds = []) {
  const files = [...(t.files || [])];
  if (!files.length) return;
  try {
    const funds = wantedFunds(extraFunds);
    if (!funds.size)
      throw new Error('Load the school’s reports or chart first so FACTS knows which funds to keep.');
    let year = null,
      rows = 0;
    await ensurePed();
    let merged = { ...(D.pedData?.funds || {}) };
    for (const f of files) {
      const results = await readPedFile(f, funds, (n) => say(`Reading ${n}…`));
      for (const r of results) {
        const y = pedYear(r.chartName);
        if (y && year && y !== year) throw new Error('These files are for different fiscal years.');
        year = y || year;
        rows += r.rows;
        merged = mergeKept(merged, r.kept);
      }
    }
    if (year && year !== +FY.value)
      throw new Error(`This listing is for FY${year}, but the selected year is FY${FY.value}.`);
    try {
      await IDB.put(pedKey(), { v: 1, at: Date.now(), funds: merged });
    } catch {
      /* storage unavailable: keep it for this session */
    }
    D.pedData = { key: pedKey(), at: Date.now(), funds: merged };
    say(`Read ${rows.toLocaleString()} rows; kept ${Object.keys(merged).length} fund(s).`);
  } catch (e) {
    say(`Could not read that: ${e.message}`);
  }
  t.value = '';
}

// What the UCOA check is using, in words.
export function pedStatus() {
  const b = builtinPed(),
    d = D.pedData;
  const mine = d ? `<b>PED listing loaded</b> · FY${FY.value} · funds ${esc(Object.keys(d.funds).sort().join(', '))}` : '';
  const built = b ? `<b>Built-in PED UCOA</b> · ${esc(b.coa)} (listing of ${esc(b.built)}), expenditure strings; revenue lines are not checked against it` : '';
  if (mine && built) return `${mine}<br>${built}, for the other funds`;
  return mine || built || `No PED Chart Line Listing is loaded for FY${FY.value} and none is built in: lines are not checked against the UCOA.`;
}
// The "Account checks" panel of the BAR Builder: what is loaded and the two load buttons.
export function coaPanelHTML({ chartMsg = '', pedMsg = '', id = 'bbcoa' } = {}) {
  const c = D.chart;
  return `<div class="coa" id="${id}"><h3>Account checks (UCOA)</h3>
  <p class="muted">Every line is checked against the PED Chart Line Listing, the statewide list of allowable account strings: OBMS rejects a line that is not on it (Invalid COA Line). Lines are also checked against the school's AptaFund Chart Of Accounts report.</p>
  <p class="${D.pedData || builtinPed() ? 'loaded' : 'muted'}">${pedStatus()}</p>
  <label class="btn">Load a newer PED Chart Line Listing (CSV, Excel or zip)…<input type="file" accept=".csv,.xlsx,.xls,.zip" multiple data-in="bbPedFile" hidden></label> <span class="muted" id="${id}ped">${esc(pedMsg)}</span>
  <p class="${c ? 'loaded' : 'muted'}">${c ? `<b>Chart loaded</b> · ${esc(c.school)} · FY${esc(String(c.fiscalYear))} · ${c.codes.size.toLocaleString()} account codes` : 'No chart of accounts loaded for this school and year.'}</p>
  <label class="btn">Load the chart of accounts…<input type="file" accept=".xlsx,.xls" data-in="bbChartFile" hidden></label> ${esc(chartMsg)}</div>`;
}
export const coaPedSay = (id = 'bbcoa') => (m) => {
  const el = $(`#${id}ped`);
  if (el) el.textContent = m;
};
