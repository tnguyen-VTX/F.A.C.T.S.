// A school's funds from its AptaFund Account Summary Report (.xlsx). Only fund codes and names are read (from the
// "Subtotal of Element: [Fund] 24101 - Title I" rows); no amounts are kept. Flowthrough and reimbursable are not in the
// report, so a fund already on the profile keeps its flags. Pure apart from readFundsFile.
import * as XLSX from 'xlsx';
import { parseASR } from './parse.js';

// Returns { funds: [{ code, name }], school, warnings }.
export function readFundsRows(rows, profile) {
  const asr = parseASR(rows, profile);
  const warnings = [];
  if (!asr.funds.size)
    warnings.push('No funds were found. This is not an Account Summary Report, or its account codes do not fit this school\'s account code layout (is it the right school\'s report?).');
  const funds = [...asr.funds.values()]
    .map((f) => ({ code: f.code, name: f.name || '' }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return { funds, school: asr.school, warnings };
}

// Adds the report's funds to the profile's: new ones are added; a listed fund keeps its flags and its name (a blank name is filled in).
export function mergeFunds(current = [], found = []) {
  const out = current.map((f) => ({ ...f }));
  let added = 0;
  for (const f of found) {
    const have = out.find((x) => x.code === f.code);
    if (!have) {
      out.push({ code: f.code, name: f.name, flowthrough: false, reimbursable: false });
      added++;
    } else if (!have.name && f.name) have.name = f.name;
  }
  out.sort((a, b) => a.code.localeCompare(b.code));
  return { funds: out, added };
}

export async function readFundsFile(file, profile) {
  const buf = file.arrayBuffer ? await file.arrayBuffer() : await new Response(file).arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const ws = wb.Sheets['Account Summary Report'] || wb.Sheets[wb.SheetNames[0]];
  return readFundsRows(XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true }), profile);
}
