// The PED Chart Line Listing (allowable UCOA strings), read as a stream and kept only for the funds asked for (pure).
// Columns: ChartOfAccountsName, AccountType, FundCode, FundName, FunctionCode, FunctionName, ObjectCode, ObjectName,
// ProgramCode, ProgramName, JobClassCode, JobClassName. One row per allowed fund/function/object/program/job class;
// there is no location. A string is kept as `func|obj|prog|job`.

// Split one CSV line into fields (quotes and doubled quotes; no line breaks inside a field).
export function splitLine(line) {
  const out = [];
  let cur = '',
    q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') ((cur += '"'), i++);
        else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') (out.push(cur), (cur = ''));
    else cur += c;
  }
  out.push(cur);
  return out;
}

// Header names match with spaces, underscores and case ignored, so the CSV's "FundCode" and the Excel file's "Fund Code" both work.
const norm = (h) => String(h ?? '').replace(/^\uFEFF/, '').replace(/[\s_]/g, '').toLowerCase();
// A code cell from CSV (text) or Excel (a number where the cell is formatted as one): text, padded with zeros to its length.
const codeCell = (v, len) => {
  const s = String(v ?? '').trim();
  return /^\d+$/.test(s) && s.length < len ? s.padStart(len, '0') : s;
};

// A parser fed text in pieces of any size (CSV), or fed rows already split into cells (Excel, via row()).
// funds = Set of fund codes to keep (null keeps every fund).
export function createPedParser(funds) {
  const kept = new Map(); // fund -> Set('func|obj|prog|job')
  let tail = '',
    col = null,
    rows = 0,
    chartName = '';
  const seen = new Set();
  // One row of cells. The first row with the code columns is the header; rows before it are skipped (a title line, say).
  const row = (f) => {
    if (!col) {
      const h = f.map(norm);
      const at = (n) => h.indexOf(n);
      const c = {
        fund: at('fundcode'),
        func: at('functioncode'),
        obj: at('objectcode'),
        prog: at('programcode'),
        job: at('jobclasscode'),
      };
      if (Object.values(c).some((i) => i < 0)) return false;
      col = { ...c, name: Math.max(0, at('chartofaccountsname')) };
      return true;
    }
    if (f.every((v) => String(v ?? '').trim() === '')) return true;
    rows++;
    if (!chartName) chartName = String(f[col.name] ?? '');
    const fund = codeCell(f[col.fund], 5);
    seen.add(fund);
    if (funds && !funds.has(fund)) return true;
    if (!kept.has(fund)) kept.set(fund, new Set());
    kept
      .get(fund)
      .add(
        `${codeCell(f[col.func], 4)}|${codeCell(f[col.obj], 5)}|${codeCell(f[col.prog], 4)}|${codeCell(f[col.job], 4)}`,
      );
    return true;
  };
  const NOT_PED = 'This does not look like a PED Chart Line Listing: the code columns were not found.';
  const handle = (line) => {
    if (!line.trim()) return;
    if (!row(splitLine(line.replace(/^\uFEFF/, ''))) && rows === 0 && !col) throw new Error(NOT_PED);
  };
  return {
    push(text) {
      const parts = (tail + text).split(/\r?\n/);
      tail = parts.pop();
      for (const l of parts) handle(l);
    },
    // Excel rows (arrays of cells). Rows above the header are skipped; throws if no header is found.
    rows(list) {
      for (const f of list) row(f);
      if (!col) throw new Error(NOT_PED);
    },
    finish() {
      if (tail) handle(tail);
      tail = '';
      return { kept, rows, funds: [...seen], chartName };
    },
  };
}

// (code) => true | false | null. map = Map(fund -> Set or array of 'func|obj|prog|job'). null when that fund's listing
// is not loaded, so the caller can say it did not check. Location is ignored. code = 'fund-func-obj-prog-loc-job'
// in the profile's order; segs gives the positions.
export function makePedCheck(map, segs) {
  const idx = (k) => segs.findIndex((s) => s.key === k);
  const at = { fund: idx('fund'), func: idx('func'), obj: idx('obj'), prog: idx('prog'), job: idx('job') };
  const sets = new Map([...map].map(([f, v]) => [f, v instanceof Set ? v : new Set(v)]));
  return (code) => {
    const p = String(code).split('-');
    const s = sets.get(p[at.fund]);
    if (!s) return null;
    return s.has(`${p[at.func]}|${p[at.obj]}|${p[at.prog]}|${p[at.job]}`);
  };
}

// Decode a stream of bytes as text into the parser, chunk by chunk.
export function feedBytes(parser, decoder) {
  return (chunk, final) => parser.push(decoder.decode(chunk, { stream: !final }));
}

// The fiscal year a listing is for, from its chart name ("PED Uniform 2026-2027" is 2027); null if it cannot be read.
export function pedYear(chartName) {
  const m = String(chartName || '').match(/(\d{4})\s*-\s*(\d{4})/);
  return m ? +m[2] : null;
}

// Add one parsed result's funds to a stored map (fund -> array of strings), replacing a fund that is read again.
export function mergeKept(stored, kept) {
  const out = { ...(stored || {}) };
  for (const [fund, set] of kept) out[fund] = [...set];
  return out;
}
