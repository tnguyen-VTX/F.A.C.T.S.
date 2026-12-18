// A school's list of positions: from AptaFund's Master Position report (.xlsx or .csv) or typed. Pure apart from readPositionFile.
// The report's exact columns are not assumed: the header row is found by name (Position / Title / Description, and an optional code).
import * as XLSX from 'xlsx';
import { parseCSV } from './csv.js';

const norm = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export const normTitle = norm;

const TITLE = [/position.*(title|name|desc)/i, /^(job\s*)?title$/i, /^position$/i, /^(position|job)\s*$/i, /(title|description|name)/i];
const CODE = [/position.*(code|number|id)/i, /^(code|id|number|#)$/i];

// rows: array of arrays. Returns { positions: [{ title, code }], warnings: [] }.
export function readPositionRows(rows) {
  const warnings = [];
  const isText = (v) => typeof v === 'string' && v.trim() !== '';
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const head = (rows[r] || []).map((v) => (isText(v) ? v.trim() : ''));
    let t = -1;
    for (const re of TITLE) { t = head.findIndex((h) => h && re.test(h)); if (t >= 0) break; }
    if (t < 0) continue;
    let c = -1;
    for (const re of CODE) { c = head.findIndex((h, i) => i !== t && h && re.test(h)); if (c >= 0) break; }
    const seen = new Map();
    for (const row of rows.slice(r + 1)) {
      const title = String(row?.[t] ?? '').trim();
      if (!title || /^total/i.test(title)) continue;
      const key = norm(title);
      if (!seen.has(key)) seen.set(key, { title, code: c >= 0 ? String(row?.[c] ?? '').trim() : '' });
    }
    if (!seen.size) { warnings.push(`The "${head[t]}" column has no positions under it.`); return { positions: [], warnings }; }
    return { positions: [...seen.values()], warnings };
  }
  warnings.push('No Position, Title or Description column was found in the first 30 rows. Type the positions in instead, or tell me the column name this report uses.');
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
export const positionLines = (list) => (list || []).map((p) => (p.code ? `${p.code}, ${p.title}` : p.title)).join('\n');

// Adds `incoming` to `current`, keeping what is there (a title already listed is not repeated).
export function mergePositions(current, incoming) {
  const have = new Set((current || []).map((p) => norm(p.title)));
  const add = [];
  for (const p of incoming) if (p.title && !have.has(norm(p.title))) { have.add(norm(p.title)); add.push({ title: p.title, code: p.code || '' }); }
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
