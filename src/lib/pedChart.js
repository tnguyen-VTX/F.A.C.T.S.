// The PED Uniform chart of accounts, packed (src/data/ped-chart.json: built from PED's Chart Line Listing Report by the
// Account Code Advisor's tools/pack-chart.js). Expenditure strings only: funds map to a template; a template maps
// function -> object -> "prog,prog:jobSet;prog:jobSet" where jobSet indexes jobSets (default 0 = job class 0000). Pure.

// "1010,2000:5;9000" -> Map(program -> allowed job classes)
function decodeEntry(chart, s) {
  const m = new Map();
  for (const g of s.split(';')) {
    const [ps, id] = g.split(':');
    const jobs = chart.jobSets[id ? +id : 0];
    for (const p of ps.split(',')) m.set(p, jobs);
  }
  return m;
}

// The fiscal year of a packed chart ("PED Uniform 2026-2027" is 2027), or null.
export const packedYear = (chart) => {
  const m = String(chart?.coa || '').match(/(\d{4})\s*-\s*(\d{4})/);
  return m ? +m[2] : null;
};

// (code) => true | false | null, like makePedCheck. null when the string is not an expenditure string (revenue objects start
// with 4, and the packed chart has none), so the caller says it did not check. A fund the chart does not have is false.
export function makePackedPedCheck(chart, segs) {
  const idx = (k) => segs.findIndex((s) => s.key === k);
  const at = { fund: idx('fund'), func: idx('func'), obj: idx('obj'), prog: idx('prog'), job: idx('job') };
  const cache = new Map();
  const entry = (s) => cache.get(s) || (cache.set(s, decodeEntry(chart, s)), cache.get(s));
  return (code) => {
    const p = String(code).split('-');
    const [fund, fn, obj, prog, job] = [p[at.fund], p[at.func], p[at.obj], p[at.prog], p[at.job]];
    if (String(obj).startsWith('4')) return null;
    const t = chart.templates[chart.fundTpl[fund]];
    const e = t?.[fn]?.[obj];
    if (!e) return false;
    const jobs = entry(e).get(prog);
    return !!jobs && jobs.includes(job);
  };
}

// The expenditure strings the packed chart allows for one fund, as a Set of 'func|obj|prog|job'; null when the chart has no
// template for that fund. Used to suggest valid strings for an invalid one.
export function packedFundStrings(chart, fund) {
  const t = chart?.templates?.[chart.fundTpl?.[fund]];
  if (!t) return null;
  const out = new Set();
  for (const [fn, objs] of Object.entries(t))
    for (const [obj, enc] of Object.entries(objs))
      for (const [prog, jobs] of decodeEntry(chart, enc)) for (const job of jobs) out.add(`${fn}|${obj}|${prog}|${job}`);
  return out;
}
