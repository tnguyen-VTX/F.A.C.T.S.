// School profile: everything that varies by school lives here, never in code.
// Pure functions (no DOM, no storage) so they run in Node tests.

// Standard segment keys, in the order a UCOA account code lists them. A profile
// may add trailing extra segments (for example Cesar Chavez's unused 5-digit tail).
export const SEGMENT_KEYS = ['fund', 'func', 'obj', 'prog', 'loc', 'job'];
export const SEGMENT_LABELS = {
  fund: 'Fund',
  func: 'Function',
  obj: 'Object',
  prog: 'Program',
  loc: 'Location',
  job: 'Job class',
};
// OBMS BAR upload (spec v2.1.4, Table 27b): Entity Location Code is 3 digits.
export const UPLOAD_LOCATION_LEN = 3;

const seg = (key, len) => ({ key, len, label: SEGMENT_LABELS[key] || key });

export function newProfile(over = {}) {
  return {
    id: '',
    name: '',
    entityName: '',
    reportNames: [], // other spellings of the school name that its reports print
    districtCode: '',
    abbrev: '', // the school's abbreviation (RGS, GSC, CCC): starts upload and printout file names
    locationIds: [], // PED Location IDs (3 digits) this school uses; a BAR line elsewhere gets a warning
    accountingSystem: 'aptafund',
    segments: [seg('fund', 5), seg('func', 4), seg('obj', 5), seg('prog', 4), seg('loc', 6), seg('job', 4)],
    // How the 3-digit upload location is taken from the account code's location segment.
    // type 'lastN' keeps the last n digits; 'full' uses the segment as is (must already be 3 digits).
    locationRule: { type: 'lastN', n: UPLOAD_LOCATION_LEN, confirmed: false },
    funds: [], // { code, name, flowthrough, reimbursable }
    donorPriority: [], // function codes, first = take from first
    // The cash account a reclass between funds goes through: a pattern with {fund} (empty = built from the layout:
    // the fund, function 0000, object 11011, zeros elsewhere) and optional full codes for particular funds.
    bankAccount: { pattern: '', byFund: {} },
    awardRevenue: {}, // fund code -> revenue object (4xxxx) used on the revenue line when a BAR is built from an award letter
    // Benefits that move with a salary line in a transfer: salary object -> [{ obj, pct }] (pct as a fraction, 0.1815 = 18.15%).
    // Empty = salary lines move alone. Rates are the school's, e.g. from its position budget workbook.
    salaryBenefits: {},
    fteObjects: ['511'], // object prefixes whose BAR lines carry an FTE change (salaries)
    defaultCushion: { type: 'amount', value: 0 },
    accountCodes: [], // { code, label }: payroll account codes the school uses (AptaFund Employee Job With Allocation Details report or typed); offered as suggestions in the Prorated salary calculator
    positions: [], // { title, code }: the positions the school hires (AptaFund Master Position report or typed); the payroll setup maps each to a contract type
    contacts: [], // { name, title }: typed by the user, never committed
    ...over,
  };
}

// Built-in starting point for Gilbert L. Sena (the v0.1 workbook). The upload
// location rule is a guess until it is checked against an accepted upload.
export function gilbertPreset() {
  return newProfile({
    id: 'gilbert-l-sena',
    name: 'Gilbert L. Sena Charter High School',
    entityName: 'Gilbert L Sena Charter Hs',
    reportNames: ['Gilbert L. Sena High School'], // how Gilbert's own AptaFund reports print the name
    abbrev: 'GSC',
    districtCode: '001',
    locationIds: ['707'],
    // From the school's FY2027 position budget (tabs A and B): ERA, RHC, FICA and Medicare as a share of salary.
    salaryBenefits: {
      51100: [{ obj: '52111', pct: 0.1815 }, { obj: '52112', pct: 0.02 }, { obj: '52210', pct: 0.062 }, { obj: '52220', pct: 0.0145 }],
      51300: [{ obj: '52111', pct: 0.1815 }, { obj: '52112', pct: 0.02 }, { obj: '52210', pct: 0.062 }, { obj: '52220', pct: 0.0145 }],
    },
  });
}

const stdKeys = new Set(SEGMENT_KEYS);

export function validateProfile(p) {
  const errs = [];
  if (!String(p.name || '').trim()) errs.push('Give the school a name.');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(p.id || '')))
    errs.push('The profile id must be lowercase letters, digits and dashes.');
  if (p.districtCode !== '' && !/^\d{1,3}$/.test(String(p.districtCode)))
    errs.push('The district/parent code is 1 to 3 digits.');
  if ((p.locationIds || []).some((x) => !/^\d{3}$/.test(String(x))))
    errs.push('PED location IDs are 3 digits each.');
  if (p.abbrev && !/^[A-Za-z0-9-]{1,12}$/.test(String(p.abbrev)))
    errs.push('The school abbreviation is letters, digits and dashes, up to 12 characters.');
  const ba = p.bankAccount || {};
  if (ba.pattern && !String(ba.pattern).includes('{fund}'))
    errs.push('The bank account pattern must contain {fund}, which is replaced by the fund code.');
  const re = (p.segments || []).length ? codePattern(p) : null;
  if (ba.pattern && re && !re.test(String(ba.pattern).replace('{fund}', '0'.repeat(5))))
    errs.push("The bank account pattern does not fit this school's account code layout.");
  for (const [f, c] of Object.entries(ba.byFund || {}))
    if (re && !re.test(String(c)))
      errs.push(`The bank account for fund ${f} does not fit the account code layout.`);
  const segs = p.segments || [];
  if (!segs.length) errs.push('Add the account code segments.');
  const keys = segs.map((s) => s.key);
  for (const k of SEGMENT_KEYS)
    if (!keys.includes(k)) errs.push(`The account code needs a ${SEGMENT_LABELS[k].toLowerCase()} segment.`);
  if (new Set(keys).size !== keys.length) errs.push('Each segment may appear only once.');
  const std = keys.filter((k) => stdKeys.has(k));
  if (std.join() !== SEGMENT_KEYS.filter((k) => keys.includes(k)).join())
    errs.push('Segments must be in the order fund, function, object, program, location, job class.');
  for (const s of segs)
    if (!Number.isInteger(s.len) || s.len < 1 || s.len > 12)
      errs.push(`The ${s.label || s.key} segment length must be 1 to 12.`);
  const r = p.locationRule || {};
  if (r.type === 'lastN') {
    if (!Number.isInteger(r.n) || r.n < 1 || r.n > UPLOAD_LOCATION_LEN)
      errs.push(`The location rule keeps 1 to ${UPLOAD_LOCATION_LEN} digits.`);
  } else if (r.type !== 'full') errs.push('Choose a location rule.');
  const locLen = segs.find((s) => s.key === 'loc')?.len;
  if (r.type === 'full' && locLen && locLen !== UPLOAD_LOCATION_LEN)
    errs.push(`With "use the segment as is", the location segment must be ${UPLOAD_LOCATION_LEN} digits.`);
  if (r.type === 'lastN' && locLen && r.n > locLen)
    errs.push('The location rule keeps more digits than the segment has.');
  const codes = (p.funds || []).map((f) => f.code);
  if (codes.some((c) => !/^\d{5}$/.test(String(c)))) errs.push('Fund codes are 5 digits.');
  if (new Set(codes).size !== codes.length) errs.push('A fund is listed twice.');
  for (const [f, o] of Object.entries(p.awardRevenue || {}))
    if (!/^4\d{4}$/.test(String(o))) errs.push(`The revenue object for fund ${f} is 5 digits starting with 4.`);
  for (const [sal, list] of Object.entries(p.salaryBenefits || {})) {
    if (!/^\d{5}$/.test(sal)) errs.push(`The salary object ${sal} must be 5 digits.`);
    for (const b of list || [])
      if (!/^\d{5}$/.test(String(b.obj)) || !(b.pct > 0 && b.pct < 1))
        errs.push(`Benefit for ${sal}: "${b.obj}" needs a 5-digit object and a percent above 0 and below 100.`);
    if ((list || []).reduce((x, b) => x + (b.pct || 0), 0) >= 1) errs.push(`The benefits for ${sal} add up to 100% or more.`);
  }
  {
    const bad = (p.accountCodes || []).filter((c) => !isAccountCode(p, c.code)).map((c) => c.code);
    if (bad.length) errs.push(`Payroll account code${bad.length === 1 ? '' : 's'} not in this school's account code layout: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? `, and ${bad.length - 3} more` : ''}.`);
  }
  if ((p.fteObjects || []).some((x) => !/^\d{1,5}$/.test(String(x))))
    errs.push('FTE objects are digits, like 511.');
  if ((p.donorPriority || []).some((c) => !/^\d{4}$/.test(String(c))))
    errs.push('Donor priority lists 4-digit function codes.');
  return errs;
}

export function codePattern(p) {
  return new RegExp('^' + p.segments.map((s) => `\\d{${s.len}}`).join('-') + '$');
}
export function isAccountCode(p, code) {
  return codePattern(p).test(String(code).trim());
}
// Split an account code by the profile's segments. Returns null if it doesn't fit.
// Standard segments come back under their keys; extra segments under `extra`.
export function splitWith(p, code) {
  const c = String(code).trim();
  if (!isAccountCode(p, c)) return null;
  const parts = c.split('-');
  const out = { extra: [] };
  p.segments.forEach((s, i) => {
    if (stdKeys.has(s.key)) out[s.key] = parts[i];
    else out.extra.push(parts[i]);
  });
  return out;
}
// Position-based split with no length check, for sources (cash receipts) that were never
// validated against the code pattern. Missing segments come back as ''.
export function looseSplit(p, code) {
  const parts = String(code).split('-');
  const out = { extra: [] };
  p.segments.forEach((s, i) => {
    if (stdKeys.has(s.key)) out[s.key] = parts[i] || '';
    else out.extra.push(parts[i] || '');
  });
  return out;
}
// Funds are edited as text, one per line: "24101, Title I Part A, F" (F marks flowthrough, R reimbursable).
export function parseFundLines(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [code = '', name = '', flags = ''] = l.split(',').map((x) => x.trim());
      return {
        code,
        name,
        flowthrough: /f/i.test(flags),
        reimbursable: /r/i.test(flags),
      };
    });
}
export function fundLines(funds) {
  return (funds || [])
    .map((f) =>
      [f.code, f.name, (f.flowthrough ? 'F' : '') + (f.reimbursable ? 'R' : '')]
        .join(', ')
        .replace(/,\s*$/, ''),
    )
    .join('\n');
}
// "51100: 52111 18.15, 52112 2" per line (percent of salary) <-> { 51100: [{ obj, pct }] }. Bad pieces are kept as obj '' so the
// validation can say what is wrong.
export function parseBenefitLines(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s*[:=]\s*(.*)$/);
    if (!m) continue;
    out[m[1]] = m[2]
      .split(',')
      .map((x) => x.trim().split(/\s+/))
      .filter((x) => x[0])
      .map(([obj, pct]) => ({ obj, pct: Math.round(parseFloat(pct) * 1e4) / 1e6 }));
  }
  return out;
}
export function benefitLines(map) {
  return Object.entries(map || {})
    .map(([sal, list]) => `${sal}: ${list.map((b) => `${b.obj} ${Math.round(b.pct * 1e6) / 1e4}`).join(', ')}`)
    .join('\n');
}
export const parseList = (text) =>
  String(text || '')
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
// The 3-digit Entity Location Code for the OBMS upload, or '' if it can't be derived.
export function uploadLocation(p, locSegment) {
  const s = String(locSegment || '');
  const r = p.locationRule || {};
  const v = r.type === 'lastN' ? s.slice(-r.n) : s;
  return v.length === UPLOAD_LOCATION_LEN && /^\d+$/.test(v) ? v : '';
}

// Short school name used in upload file names: the typed one, else the initials of the school's name.
export function abbrevOf(p) {
  const typed = String(p.abbrev || '').trim();
  if (typed) return typed;
  const initials = String(p.name || '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .join('')
    .slice(0, 8);
  return initials || 'SCHOOL';
}
