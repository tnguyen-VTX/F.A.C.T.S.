// A BAR (budget adjustment request): its shape and the checks run before it can be downloaded. Pure.
import { isSalaryObject } from './fte.js';
import { splitWith, uploadLocation } from './profile.js';
import { checkAccounts } from './chartOfAccounts.js';

export const BAR_TYPES = {
  T: 'Transfer',
  M: 'Maintenance',
  I: 'Increase',
  IB: 'Initial budget',
  D: 'Decrease',
};
export const isRevenueObject = (obj) => String(obj).startsWith('4');
const r2 = (n) => Math.round(n * 100) / 100;
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

export function newBar(type, fund) {
  return {
    type,
    fund,
    contact: { first: '', middle: '', last: '' },
    flowthrough: { scope: '', from: '', to: '', carryover: '', allocation: '', total: '' },
    justification: '',
    lines: [],
  };
}
// A BAR line from an account code and a signed amount (and an optional FTE change).
export function barLine(profile, code, amount, fte = 0) {
  const s = splitWith(profile, code);
  return s ? { code, ...s, amount, fte } : { code, amount, fte, fund: String(code).split('-')[0] };
}

// An amount as typed or pasted from a report: "($5,033.00)" and "-5033" are negative, "$1,277.00" positive. null if it is not a number.
export function parseAmount(text) {
  let t = String(text ?? '').trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  t = t.replace(/[$,\s]/g, '');
  if (t.startsWith('-')) {
    neg = !neg;
    t = t.slice(1);
  } else if (t.startsWith('+')) t = t.slice(1);
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = parseFloat(t);
  return neg ? -n : n;
}
// Pasted rows: an account code, then (tab or spaces) an optional amount. A code with no amount gets 0.
// Returns the lines that fit the school's account code layout and the rows that do not, with the reason.
export function parsePastedLines(profile, text) {
  const lines = [],
    bad = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const row = raw.trim();
    if (!row) continue;
    const m = row.match(/^(\d[\d-]*)(?:\s+(.*))?$/);
    if (!m) {
      bad.push({ row, why: 'does not start with an account code' });
      continue;
    }
    const code = m[1];
    if (!splitWith(profile, code)) {
      bad.push({ row, why: `the account code does not match the layout of ${profile.name}` });
      continue;
    }
    const amount = m[2] == null || !m[2].trim() ? 0 : parseAmount(m[2]);
    if (amount == null) {
      bad.push({ row, why: `"${m[2].trim()}" is not an amount` });
      continue;
    }
    lines.push({ code, amount });
  }
  return { lines, bad };
}

export function barTotals(bar) {
  const rev = bar.lines.filter((l) => isRevenueObject(l.obj)),
    exp = bar.lines.filter((l) => !isRevenueObject(l.obj));
  return {
    revenue: r2(sum(rev, (l) => l.amount)),
    expenditure: r2(sum(exp, (l) => l.amount)),
    net: r2(sum(bar.lines, (l) => l.amount)),
    fte: Math.round(sum(bar.lines, (l) => l.fte || 0) * 10000) / 10000,
  };
}

const decimals = (n) => (String(n).split('.')[1] || '').length;
const MDY = /^(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])\/\d{4}$/;
export const JUSTIFICATION_MAX = 255;

// Checks for a BAR. level 'stop' = cannot be downloaded; 'warn' = the user is told; 'info' = a note.
// ctx: { profile, asr (the loaded Account Summary, for budget checks), coa ({ ped, chart }: the PED listing check and the school's chart, for the UCOA checks) }.
export function validateBar(bar, { profile, asr, coa } = {}) {
  const out = [];
  const add = (level, msg) => out.push({ level, msg });
  const t = bar.type;
  if (!BAR_TYPES[t]) add('stop', 'Choose a BAR type.');
  if (!/^\d{5}$/.test(String(bar.fund || ''))) add('stop', 'Choose the fund this BAR is for.');
  if (!bar.lines.length) add('stop', 'The BAR has no lines.');
  else if (bar.lines.every((l) => !(Math.abs(l.amount) >= 0.005)))
    add('stop', 'Every line has a zero amount, so the file would have no lines.');

  // Every line: fits the school's account code layout, is in the BAR's fund, has a clean amount.
  const seen = new Set();
  for (const l of bar.lines) {
    if (profile && !splitWith(profile, l.code))
      add('stop', `${l.code} does not match the account code layout of ${profile.name}.`);
    if (l.fund !== bar.fund)
      add('stop', `${l.code} is in fund ${l.fund}, not fund ${bar.fund}. A BAR has one fund.`);
    if (!Number.isFinite(l.amount)) add('stop', `${l.code} has no amount.`);
    else {
      if (decimals(l.amount) > 2) add('stop', `${l.code}: amounts can have at most 2 decimals.`);
      if (r2(l.amount) === 0) add('warn', `${l.code} has a zero amount; it will be left out of the file.`);
    }
    if (seen.has(l.code)) add('warn', `${l.code} appears more than once.`);
    seen.add(l.code);
    if (profile?.locationIds?.length && l.loc != null) {
      const up = uploadLocation(profile, l.loc);
      if (up && !profile.locationIds.includes(up))
        add(
          'warn',
          `${l.code}: location ${up} is not one of this school's PED location IDs (${profile.locationIds.join(', ')}).`,
        );
    }
    if (profile && l.loc != null && !uploadLocation(profile, l.loc))
      add(
        'stop',
        `${l.code}: the school's location rule does not give a 3-digit upload location for "${l.loc}".`,
      );
  }

  // Account strings: OBMS rejects a line that is not in the PED UCOA (Invalid COA Line) or not in the school's chart.
  if (coa && bar.lines.length) {
    const codes = bar.lines.filter((l) => r2(l.amount) !== 0 && (!profile || splitWith(profile, l.code))).map((l) => l.code);
    const r = checkAccounts(codes, { chart: coa.chart || null, ped: coa.ped || null });
    if (r.stops.length)
      add(
        'stop',
        `Not in the PED UCOA, so OBMS would reject ${r.stops.length === 1 ? 'this line' : `these ${r.stops.length} lines`} as an Invalid COA Line: ${r.stops.join(', ')}. Change the function, object, program or job class.`,
      );
    for (const a of r.adds) add('warn', `${a.code} ${a.why}, so OBMS may reject it.`);
    for (const n of r.notes) add('info', n);
  }

  // Balance, by type.
  const tot = barTotals(bar);
  const hasRev = bar.lines.some((l) => isRevenueObject(l.obj));
  if (t === 'T' || t === 'M') {
    if (hasRev) add('stop', `${BAR_TYPES[t]} BARs move expenditure budget only; remove the revenue lines.`);
    if (Math.abs(tot.net) > 0.005)
      add('stop', `The BAR does not balance: lines net to ${tot.net.toFixed(2)}, not 0.00.`);
  }
  // OBMS refuses a Transfer between two functions of the same series ("Same Func Xfer"; 2500 to 2100) but
  // accepts the same move as a Maintenance BAR. Seen on 2000-series functions only: a stop there, a warning
  // for other series until the rule is confirmed.
  if (t === 'T' || t === 'M') {
    const nets = new Map();
    for (const l of bar.lines) {
      if (isRevenueObject(l.obj) || !l.func || !Number.isFinite(l.amount)) continue;
      nets.set(l.func, (nets.get(l.func) || 0) + l.amount);
    }
    const give = [...nets].filter(([, v]) => Math.round(v) < 0).map(([f]) => f);
    const get = [...nets].filter(([, v]) => Math.round(v) > 0).map(([f]) => f);
    if (t === 'T') {
      const pairs = give.flatMap((g) => get.filter((r) => r[0] === g[0]).map((r) => [g, r]));
      if (pairs.length) {
        const text =
          pairs
            .slice(0, 3)
            .map(([g, r]) => `${g} to ${r}`)
            .join(', ') + (pairs.length > 3 ? ', ...' : '');
        const msg = `OBMS rejects a Transfer between functions of the same series ("Same Func Xfer"): ${text}. Make it a Maintenance BAR, or move from a function in another series.`;
        add(pairs.some(([g]) => g[0] === '2') ? 'stop' : 'warn', msg);
      }
    } else {
      const pairs = give.flatMap((g) => get.filter((r) => r[0] !== g[0]).map((r) => `${g} to ${r}`));
      if (pairs.length)
        add(
          'warn',
          `This Maintenance BAR moves money between function series (${pairs.slice(0, 3).join(', ')}). OBMS accepted Maintenance within one series; across series is untested. Use a Transfer for these.`,
        );
    }
  }
  if (t === 'I' || t === 'IB' || t === 'D') {
    if (!hasRev) add('stop', `${BAR_TYPES[t]} BARs need the revenue line for the award.`);
    if (Math.abs(r2(tot.revenue - tot.expenditure)) > 0.005)
      add(
        'stop',
        `Revenue (${tot.revenue.toFixed(2)}) must equal expenditure (${tot.expenditure.toFixed(2)}).`,
      );
    // The award (typed by the user) caps what the expenditure lines may add up to.
    const award = Math.abs(Number(String(bar.award ?? '').replace(/[$,\s]/g, '')));
    if (String(bar.award ?? '').trim() !== '' && Number.isFinite(award)) {
      const spent = Math.abs(tot.expenditure),
        left = r2(award - spent);
      if (left < -0.005)
        add('stop', `Expenditure lines (${spent.toFixed(2)}) are more than the award (${award.toFixed(2)}).`);
      else if (left > 0.005)
        add(
          'warn',
          `${spent.toFixed(2)} of the ${award.toFixed(2)} award is assigned; ${left.toFixed(2)} is left.`,
        );
      if (hasRev && Math.abs(Math.abs(tot.revenue) - award) > 0.005)
        add(
          'warn',
          `The revenue lines (${Math.abs(tot.revenue).toFixed(2)}) differ from the award (${award.toFixed(2)}).`,
        );
    } else if (String(bar.award ?? '').trim() !== '')
      add('stop', 'The award amount is not a number. Type digits only, like 12000.');
    const wrongSign = bar.lines.some((l) => (t === 'D' ? l.amount > 0 : l.amount < 0));
    if (wrongSign)
      add(
        'warn',
        t === 'D'
          ? 'A Decrease BAR should have negative amounts.'
          : `${BAR_TYPES[t]} BARs should have positive amounts.`,
      );
    for (const l of bar.lines.filter((x) => isRevenueObject(x.obj)))
      if (l.func !== '0000' || l.prog !== '0000' || l.job !== '0000')
        add('warn', `${l.code}: revenue lines normally use function 0000, program 0000 and job class 0000.`);
  }

  // Never take a line or a function below zero (Transfer, Maintenance, Decrease).
  if (asr && (t === 'T' || t === 'M' || t === 'D')) {
    const lineIndex = new Map();
    const f = asr.funds.get(bar.fund);
    if (f) for (const l of f.lines) lineIndex.set(l.code, l);
    const byFunc = new Map();
    // A code listed twice is checked on its net change, so two small takes cannot hide a large one.
    const byCode = new Map();
    for (const l of bar.lines) {
      if (isRevenueObject(l.obj)) continue;
      byCode.set(l.code, (byCode.get(l.code) || 0) + (Number.isFinite(l.amount) ? l.amount : 0));
    }
    for (const [code, net] of byCode) {
      if (!(net < 0)) continue;
      const base = lineIndex.get(code);
      if (!base) {
        add('warn', `${code} is not in the loaded Account Summary, so its budget could not be checked.`);
        continue;
      }
      if (r2(base.avail + net) < 0)
        add(
          'stop',
          `${code}: taking ${(-net).toFixed(2)} leaves it ${r2(base.avail + net).toFixed(2)} available (over budget).`,
        );
    }
    for (const l of bar.lines) byFunc.set(l.func, (byFunc.get(l.func) || 0) + l.amount);
    const fns = f?.funcs?.length ? f.funcs : [];
    for (const [fn, delta] of byFunc) {
      if (!(delta < 0)) continue;
      const base = fns.find((x) => x.code === fn);
      if (base && r2(base.tot.avail + delta) < 0)
        add(
          'stop',
          `Function ${fn} would end ${r2(base.tot.avail + delta).toFixed(2)} available (over budget).`,
        );
    }
  }

  // Flowthrough funds carry extra header fields; other funds must not.
  const ft = (profile?.funds || []).find((x) => x.code === bar.fund)?.flowthrough;
  const fl = bar.flowthrough || {};
  const money = ['carryover', 'allocation', 'total'];
  const filled = [fl.scope, fl.from, fl.to, ...money.map((k) => fl[k])].some((v) => String(v ?? '') !== '');
  if (ft) {
    if (!['Y', 'N'].includes(fl.scope))
      add('stop', 'Flowthrough fund: say whether the change scope is Y or N.');
    for (const k of ['from', 'to'])
      if (!MDY.test(fl[k] || ''))
        add('stop', `Flowthrough fund: the budget ${k === 'from' ? 'from' : 'to'} date must be mm/dd/yyyy.`);
    for (const k of money) {
      const v = Number(String(fl[k] ?? '').replace(/[$,]/g, ''));
      if (fl[k] === '' || fl[k] == null || !Number.isFinite(v))
        add('stop', `Flowthrough fund: enter the ${k} amount.`);
      else if (v < 0) add('stop', `Flowthrough fund: the ${k} amount cannot be negative.`);
    }
    const n = (k) => Number(String(fl[k] ?? '').replace(/[$,]/g, '')) || 0;
    if (Math.abs(r2(n('carryover') + n('allocation') - n('total'))) > 0.005)
      add(
        'warn',
        'Flowthrough fund: carryover plus current-year allocation does not equal the total approved budget.',
      );
  } else if (filled)
    add(
      'warn',
      'The flowthrough fields are filled in, but this fund is not marked flowthrough; they will be left out of the file.',
    );

  // OBMS rejected salary (51100) lines with no FTE on a first real upload ("Missing projected FTE").
  // A warning, not a stop: it did not flag every 51100 line, so not every line needs one.
  const noFte = bar.lines.filter(
    (l) =>
      !isRevenueObject(l.obj) &&
      isSalaryObject(l.obj, profile?.fteObjects) &&
      Number.isFinite(l.amount) &&
      Math.round(l.amount) !== 0 &&
      !(Math.abs(Number(l.fte)) > 0),
  );
  if (noFte.length)
    add(
      'warn',
      `${noFte.length} salary line${noFte.length === 1 ? ' has' : 's have'} no FTE (${noFte
        .slice(0, 4)
        .map((l) => l.code)
        .join(
          ', ',
        )}${noFte.length > 4 ? `, and ${noFte.length - 4} more` : ''}). OBMS has rejected salary lines with no FTE ("Missing projected FTE"). Type the position's current FTE in the line's Line FTE box (the FTE adj is then worked out from the amount's share of the line's budget), or enter the FTE adj yourself.`,
    );

  // Header fields.
  if (profile && !String(profile.districtCode || '').trim())
    add('stop', 'The school profile needs its district/parent code (it goes in the BAR file).');
  const j = bar.justification || '';
  if (!j.trim()) add('warn', 'No justification.');
  if (j.length > JUSTIFICATION_MAX)
    add('warn', `The justification is ${j.length} characters; the limit is ${JUSTIFICATION_MAX}.`);
  for (const [ch, name] of [
    ['"', 'a double quote'],
    ['|', 'a pipe'],
    [',', 'a comma'],
  ])
    if (j.includes(ch))
      add(
        'stop',
        `The justification contains ${name}, which breaks the BAR file. Edit the justification to remove it.`,
      );
  for (const [k, label] of [
    ['first', 'first'],
    ['last', 'last'],
  ])
    if (!String(bar.contact?.[k] || '').trim()) add('warn', `The contact ${label} name is blank. Enter the ${label} name of the person OBMS should contact.`);
  for (const [k, label] of [
    ['first', 'first'],
    ['middle', 'middle'],
    ['last', 'last'],
  ]) {
    const v = bar.contact?.[k] || '';
    if (v.length > 20) add('warn', `The contact ${label} name is longer than 20 characters.`);
    if (/[",|]/.test(v))
      add('stop', `The contact ${label} name contains a comma, quote or pipe, which breaks the BAR file.`);
    else if (v && !/^[A-Za-z .'-]+$/.test(v))
      add('warn', `The contact ${label} name should be letters only.`);
  }
  return out;
}
export const canDownload = (checks) => !checks.some((c) => c.level === 'stop');
