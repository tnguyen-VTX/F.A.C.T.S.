// Finding account strings the PED UCOA does not allow, and suggesting valid ones (pure).
// A string is kept as `func|obj|prog|job` (the PED Chart Line Listing has no location). A suggestion changes only the
// function, program or job class; the object, location and any optional code stay as they are.
import { r2 } from './format.js';

const keyOf = (profile, code) => {
  const p = String(code).split('-');
  const at = (k) => profile.segments.findIndex((s) => s.key === k);
  return { parts: p, i: { func: at('func'), obj: at('obj'), prog: at('prog'), job: at('job') } };
};
const num = (s) => parseInt(s, 10) || 0;
const NAME = { func: 'function', obj: 'object', prog: 'program', job: 'job class' };

// Valid replacements for one invalid account code, best first.
//   valid = Set('func|obj|prog|job') for the code's fund; used = Map('func|obj|prog|job' -> lines) of valid strings the
//   school already has in its own data (they rank first, since the school already keys them).
// Ranking: keep the function and object (change only program and job class) before changing the function; fewer
// changed parts first; strings the school already uses first; then the closest program and job class numbers.
// When the fund has no string with this object at all, the nearest allowed objects for the same function, program and job class
// are offered instead (an object is the kind of expense, so that is a real accounting choice: check it).
// Returns [{ code, changes: { func?, obj?, prog?, job? }, why, used }]; empty when nothing is close.
export function suggestFixes(code, { profile, valid, used = new Map() }, max = 6) {
  const { parts, i } = keyOf(profile, code);
  const want = { func: parts[i.func], obj: parts[i.obj], prog: parts[i.prog], job: parts[i.job] };
  const out = [];
  for (const v of valid) {
    const [func, obj, prog, job] = v.split('|');
    if (obj !== want.obj) continue;
    const to = { func, prog, job };
    const changes = {};
    for (const k of ['func', 'prog', 'job']) if (to[k] !== want[k]) changes[k] = to[k];
    const n = Object.keys(changes).length;
    if (!n) continue; // the string itself (it would be valid)
    out.push({
      v,
      changes,
      n,
      funcChanged: !!changes.func,
      used: used.get(v) || 0,
      dist: Math.abs(num(prog) - num(want.prog)) + Math.abs(num(job) - num(want.job)),
    });
  }
  if (!out.length) {
    // No string uses this object in this fund: the nearest objects with the same function, program and job class.
    for (const v of valid) {
      const [func, obj, prog, job] = v.split('|');
      if (func !== want.func || prog !== want.prog || job !== want.job) continue;
      out.push({
        v,
        changes: { obj },
        n: 1,
        funcChanged: false,
        used: used.get(v) || 0,
        dist: Math.abs(num(obj) - num(want.obj)),
      });
    }
  }
  out.sort(
    (a, b) =>
      a.funcChanged - b.funcChanged ||
      a.n - b.n ||
      (b.used > 0) - (a.used > 0) ||
      a.dist - b.dist ||
      b.used - a.used ||
      a.v.localeCompare(b.v),
  );
  return out.slice(0, max).map((c) => {
    const np = [...parts];
    for (const k of ['func', 'obj', 'prog', 'job']) if (c.changes[k]) np[i[k]] = c.changes[k];
    const what = Object.keys(c.changes)
      .map((k) => `${NAME[k]} ${want[k]} to ${c.changes[k]}`)
      .join(' and ');
    return { code: np.join('-'), changes: c.changes, why: `Change ${what}`, used: c.used };
  });
}

// Every expenditure account string of one fund in the school's data that the check says is not allowed.
//   asrFund = a fund of the parsed Account Summary (or null); fa = the Fund Audit rows; ped = (code) => true|false|null;
//   skip = codes never judged (the bank account). Returns { rows, judged, used } where rows are the invalid strings with
//   their budget, actual and encumbrance from the Account Summary and the Fund Audit actual, and used counts the valid
//   `func|obj|prog|job` strings already in the data.
export function scanInvalid({ fund, profile, asrFund, fa = [], ped, skip = null }) {
  const by = new Map();
  const row = (code, desc) => {
    if (!by.has(code))
      by.set(code, { code, desc: desc || '', budget: 0, actual: 0, enc: 0, faActual: 0, faLines: 0, inAsr: false });
    const r = by.get(code);
    if (desc && !r.desc) r.desc = desc;
    return r;
  };
  for (const l of asrFund?.lines || []) {
    if (l.fund !== fund) continue;
    const r = row(l.code, l.desc);
    r.inAsr = true;
    r.budget = r2(r.budget + l.budget);
    r.actual = r2(r.actual + l.actual);
    r.enc = r2(r.enc + l.enc);
  }
  for (const f of fa) {
    if (f.fund !== fund || !f.actual) continue;
    const r = row(f.code, f.acctDesc);
    r.faActual = r2(r.faActual + f.actual);
    r.faLines++;
  }
  const rows = [],
    used = new Map();
  let judged = 0;
  for (const r of by.values()) {
    const { parts, i } = keyOf(profile, r.code);
    if (!String(parts[i.obj] || '').startsWith('5')) continue; // expenditure only: not revenue, bank or balance sheet
    if (skip?.has(r.code)) continue;
    const ok = ped(r.code);
    if (ok === null || ok === undefined) continue;
    judged++;
    if (ok) {
      const k = `${parts[i.func]}|${parts[i.obj]}|${parts[i.prog]}|${parts[i.job]}`;
      used.set(k, (used.get(k) || 0) + 1);
    } else rows.push(r);
  }
  rows.sort((a, b) => a.code.localeCompare(b.code));
  return { rows, judged, used };
}
