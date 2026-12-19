// A school's payroll account codes, from AptaFund's "Employee Job With Allocation Details" report (.xlsx) or typed.
// Only the codes and a short label (the job name, and the designation of a stipend) are kept. Employee names, pay and dates in the
// report are never read into the list. Pure apart from readAllocationFile.
import * as XLSX from 'xlsx';
import { isAccountCode } from './profile.js';

const norm = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const HEADS = { code: /^account\s*code$/i, job: /^job\s*name$/i, designation: /^designation$/i, status: /^job\s*status$/i, type: /^job\s*type$/i };

// rows: array of arrays. Returns { codes: [{ code, label }], skipped, school, cycle, warnings }.
// A code is skipped when it does not fit the school's account code layout (usually a report for another school).
export function readAllocationRows(rows, profile) {
  const warnings = [];
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  let at = -1, col = {};
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const head = (rows[r] || []).map(text);
    const found = Object.fromEntries(Object.entries(HEADS).map(([k, re]) => [k, head.findIndex((h) => h && re.test(h))]));
    if (found.code >= 0) { at = r; col = found; break; }
  }
  if (at < 0) return { codes: [], skipped: 0, school: '', cycle: '', warnings: ['No "Account Code" column was found in the first 30 rows. This is not an Employee Job With Allocation Details report, or its columns were renamed.'] };
  const first = rows.slice(0, at).map((r) => (r || []).map(text).filter(Boolean).join(' ')).filter(Boolean);
  const school = first[0] || '';
  const cycle = (first.join(' ').match(/Cycle Name\]?:?\s*"?([^";]+)/i) || [])[1] || '';
  const by = new Map();
  let skipped = 0;
  for (const row of rows.slice(at + 1)) {
    const code = text(row?.[col.code]);
    if (!code) continue;
    if (profile && !isAccountCode(profile, code)) { skipped++; continue; }
    const job = col.job >= 0 ? text(row[col.job]) : '';
    const des = col.designation >= 0 ? text(row[col.designation]) : '';
    const label = /^stipend$/i.test(job) && des ? `Stipend: ${des}` : job || des;
    const e = by.get(code) || { code, labels: [] };
    if (label && !e.labels.some((l) => norm(l) === norm(label))) e.labels.push(label);
    by.set(code, e);
  }
  const codes = [...by.values()].map((e) => ({ code: e.code, label: e.labels.slice(0, 3).join('; ') + (e.labels.length > 3 ? '; ...' : '') })).sort((a, b) => a.code.localeCompare(b.code));
  if (!codes.length) warnings.push(skipped ? `None of the ${skipped} account codes in this report fit this school's account code layout. Is it the right school's report?` : 'The report has no account codes under "Account Code".');
  else if (skipped) warnings.push(`${skipped} line(s) with a code that does not fit this school's account code layout were skipped.`);
  return { codes, skipped, school, cycle, warnings };
}

// Typed list: one per line, "code" or "code, label".
export function parseCodeLines(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = line.trim().match(/^(\S+?)(?:\s*[,\t]\s*(.*))?$/);
    if (m && m[1]) out.push({ code: m[1], label: (m[2] || '').trim() });
  }
  return out;
}
export const codeLines = (list) => (list || []).map((c) => (c.label ? `${c.code}, ${c.label}` : c.code)).join('\n');

// Adds `incoming` to `current`: a code already listed keeps its label (or takes the new one if it had none).
export function mergeCodes(current, incoming) {
  const by = new Map((current || []).map((c) => [c.code, c]));
  let added = 0;
  const out = [...(current || [])];
  for (const c of incoming) {
    const have = by.get(c.code);
    if (!have) { out.push({ code: c.code, label: c.label || '' }); by.set(c.code, out[out.length - 1]); added++; }
    else if (!have.label && c.label) have.label = c.label;
  }
  return { codes: out.sort((a, b) => a.code.localeCompare(b.code)), added };
}
// The codes that do not fit the school's layout, for a warning on the Schools screen.
export const badCodes = (list, profile) => (list || []).filter((c) => !isAccountCode(profile, c.code)).map((c) => c.code);

export async function readAllocationFile(file, profile) {
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return readAllocationRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }), profile);
}
