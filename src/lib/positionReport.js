// A school's list of positions: from AptaFund's Master Position report (.xlsx or .csv) or typed. Pure apart from readPositionFile.
// The report's exact columns are not assumed: the header row is found by name (Position / Title / Description, and an optional code).
import * as XLSX from 'xlsx';
import { parseCSV } from './csv.js';

const norm = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export const normTitle = norm;

const TITLE = [/^name$/i, /position.*(title|name|desc)/i, /^(job\s*)?title$/i, /^position$/i, /^(title|description)$/i];
const CODE = [/^prefix$/i, /position.*(code|number|id)/i, /^(code|id|number|#)$/i];
const COLS = {
  status: /^status$/i, type: /^type$/i, fte: /^fte$/i, hoursPerDay: /^hours?\s*(per\s*day)?$|^hours per day$/i,
  begin: /^begin\s*date$/i, end: /^end\s*date$/i, contractDays: /^contract\s*days$/i, calendar: /^calendar$/i,
};
const dateOf = (v) => (typeof v === 'number' && v > 30000 && v < 80000 ? new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10) : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
const num = (v) => { const n = Number(v); return v === null || v === '' || v === undefined || isNaN(n) ? null : n; };

// rows: array of arrays. Returns { positions: [{ title, code, active, type, fte, hoursPerDay, contractDays, calendar, begin, end }], warnings: [] }.
// AptaFund's Master Positions report: Status, Name, Type (Salary/Hourly), FTE, Hours Per Day, Begin/End Date, Contract Days, Calendar, Prefix ...
// Only title and code are needed; the rest is read when present. A header row has several short cells (a report title line is skipped).
export function readPositionRows(rows) {
  const warnings = [];
  const isText = (v) => typeof v === 'string' && v.trim() !== '';
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const head = (rows[r] || []).map((v) => (isText(v) && v.trim().length <= 40 ? v.trim() : ''));
    if (head.filter(Boolean).length < 2 && head.some(Boolean)) {
      // a one-column list is allowed only when its single header is exactly a title word
      if (!head.some((h) => TITLE.some((re) => re.test(h)))) continue;
    }
    if (!head.some(Boolean)) continue;
    let t = -1;
    for (const re of TITLE) { t = head.findIndex((h) => h && re.test(h)); if (t >= 0) break; }
    if (t < 0) continue;
    let c = -1;
    for (const re of CODE) { c = head.findIndex((h, i) => i !== t && h && re.test(h)); if (c >= 0) break; }
    const col = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, head.findIndex((h) => h && re.test(h))]));
    const get = (row, k) => (col[k] >= 0 ? row?.[col[k]] : undefined);
    const seen = new Map();
    for (const row of rows.slice(r + 1)) {
      const title = String(row?.[t] ?? '').trim();
      if (!title || /^total/i.test(title)) continue;
      const key = norm(title);
      if (seen.has(key)) continue;
      const status = String(get(row, 'status') ?? '').trim();
      seen.set(key, {
        title, code: c >= 0 ? String(row?.[c] ?? '').trim() : '',
        active: col.status < 0 ? true : /^active\b/i.test(status),
        type: String(get(row, 'type') ?? '').trim(), fte: num(get(row, 'fte')), hoursPerDay: num(get(row, 'hoursPerDay')),
        contractDays: num(get(row, 'contractDays')), calendar: String(get(row, 'calendar') ?? '').trim(),
        begin: dateOf(get(row, 'begin')), end: dateOf(get(row, 'end')),
      });
    }
    if (!seen.size) { warnings.push(`The "${head[t]}" column has no positions under it.`); return { positions: [], warnings }; }
    return { positions: [...seen.values()], warnings };
  }
  warnings.push('No Name, Position or Title column was found in the first 30 rows. Type the positions in instead, or tell me the column name this report uses.');
  return { positions: [], warnings };
}

// Typed list: one per line, "Title" or "Code, Title" (a code is a first part with no spaces that contains a digit).
export function parsePositionLines(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const parts = line.split(/\t|,/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) continue;
    if (parts.length >= 2 && /^\S*\d\S*$/.test(parts[0])) out.push({ code: parts[0], title: parts.slice(1).join(', ') });
    else out.push({ code: '', title: parts.join(', ') });
  }
  return out;
}
// After the typed list changes: keep what the report said (contract days, hours...) for titles still on the list.
export function keepDetails(old, parsed) {
  const by = new Map((old || []).map((p) => [norm(p.title), p]));
  return parsed.map((p) => ({ ...(by.get(norm(p.title)) || {}), ...p, code: p.code || by.get(norm(p.title))?.code || '' }));
}
// Titles only: the report's prefix (code) is kept on the position but not shown. A typed "code, title" line is still read.
export const positionLines = (list) => (list || []).map((p) => p.title).join('\n');

// Adds `incoming` to `current`, keeping what is there (a title already listed is not repeated).
export function mergePositions(current, incoming) {
  const have = new Set((current || []).map((p) => norm(p.title)));
  const add = [];
  for (const p of incoming) if (p.title && !have.has(norm(p.title))) { have.add(norm(p.title)); add.push({ ...p, code: p.code || '' }); }
  return { positions: [...(current || []), ...add], added: add.length };
}

export async function readPositionFile(file) {
  const name = String(file.name || '');
  let rows;
  if (/\.csv$/i.test(name)) rows = parseCSV(await (file.text ? file.text() : new Response(file).text()));
  else {
    const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  }
  return readPositionRows(rows);
}
