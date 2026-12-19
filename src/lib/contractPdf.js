// Reads an executed contract PDF's text lines (from pdfText.js) into values, each with the line it came from, so the
// screen can show every value beside its source. Two layouts are known: the "Certified Employee Contract" and the
// "Additional Services Authorization Form" (stipends). A PDF with no text is a scan: nothing is guessed, the user types it.
// Pure: no DOM, no PDF library here.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
// "September 28, 2026" or "9/1/2026" to ISO
export function dateText(s) {
  let m = String(s ?? '').match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m) {
    const i = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3)) && x.startsWith(m[1].toLowerCase().slice(0, Math.max(3, Math.min(m[1].length, x.length)))));
    if (i >= 0) return `${m[3]}-${pad(i + 1)}-${pad(m[2])}`;
  }
  m = String(s ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${pad(m[1])}-${pad(m[2])}` : null;
}
const money = (s) => { const n = Number(String(s ?? '').replace(/[$,\s]/g, '')); return String(s ?? '').trim() === '' || isNaN(n) ? null : n; };
const CODE = /\b\d{5}-\d{4}-\d{5}-\d{4}-\d{6}-\d{4}(?:-\d{5})?\b/;

// "Woods, Adam" and "Adam Woods" and "Adam G Woods" name the same person: compare first and last name only, ignoring
// order, case, accents-free punctuation and middle names. Returns true only when both match; anything less is for the user to decide.
export function nameParts(name) {
  const s = String(name ?? '').trim();
  if (!s) return null;
  let first, last;
  if (s.includes(',')) { const [l, f = ''] = s.split(','); last = l; first = f.trim().split(/\s+/)[0]; }
  else { const t = s.split(/\s+/); first = t[0]; last = t.slice(1).join(' ').replace(/\s+[A-Z]\.?$/, '').split(/\s+/).slice(-1)[0] || ''; }
  const n = (x) => String(x ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return n(first) && n(last) ? { first: n(first), last: n(last) } : null;
}
export function sameName(a, b) {
  const x = nameParts(a), y = nameParts(b);
  return !!x && !!y && x.first === y.first && x.last === y.last;
}

export function readContractLines(lines) {
  const warnings = [];
  const text = (lines || []).join('\n');
  if ((lines || []).length < 5 || !/[A-Za-z]{4,}/.test(text)) {
    return { kind: 'scanned', fields: {}, warnings: ['This PDF has no text in it (a scan). Nothing was read from it; type the values in and they will be marked "entered by hand".'] };
  }
  const found = (value, source) => ({ value, source });
  const find = (re) => { for (let i = 0; i < lines.length; i++) { const m = lines[i].match(re); if (m) return { m, i, line: lines[i] }; } return null; };

  if (/Additional Services Authorization/i.test(text)) return readServices(lines, warnings, found, find);
  if (/Employee Contract/i.test(text) && /installments?/i.test(text)) return readCertified(lines, warnings, found, find);
  return { kind: 'unknown', fields: {}, warnings: ['This PDF has text but is not a layout I know (Certified Employee Contract or Additional Services Authorization Form). Type the values in.'] };
}

// An e-signed PDF (Adobe Sign and the like) ends with an audit trail: "Document e-signed by NAME (email)" and a Signature Date.
// The signer whose name is the employee's is the employee; any other signer is the director. No school's wording is assumed.
function auditSignatures(lines, employeeName) {
  const out = [];
  lines.forEach((l, i) => {
    const m = l.match(/Document e-signed by\s+(.+?)\s*\(/i);
    if (!m) return;
    const name = m[1].trim();
    const d = lines.slice(i + 1, i + 4).map((x) => x.match(/Signature Date:\s*(\d{4}-\d{2}-\d{2})/)).find(Boolean);
    out.push({ role: employeeName && sameName(name, employeeName) ? 'Employee' : 'Director', name, date: d ? d[1] : '', source: l });
  });
  return out;
}

function signatures(lines, employeeName) {
  const out = [];
  for (const l of lines) {
    const m = l.match(/(Employee|Director|Instructor|Teacher|Administrator)\b[^()]*?:?\s*([A-Z][\w'’ .-]+?)\s*\(([A-Z][a-z]{2} \d{1,2}, \d{4})/);
    if (m) out.push({ role: m[1], name: m[2].trim(), date: dateText(m[3]), source: l });
  }
  for (const a of auditSignatures(lines, employeeName)) if (!out.some((o) => o.role === a.role)) out.push(a);
  return out;
}

function readServices(lines, warnings, found, find) {
  const fields = {};
  const emp = find(/^Employee Name:\s*(.+)$/i);
  if (emp) fields.name = found(emp.m[1].trim(), emp.line); else warnings.push('No "Employee Name:" line.');
  // checked box: ☒ Name Payment
  const boxes = [...lines.join('\n').matchAll(/☒\s*([A-Za-z-]+(?: [A-Za-z]+)?)\s*(?:Payment|Pay)?/g)].map((m) => m[1].trim());
  const kinds = boxes.map((b) => (/one/i.test(b) ? 'one-time' : /continu/i.test(b) ? 'continuous' : /hour/i.test(b) ? 'hourly' : null)).filter(Boolean);
  if (kinds.length === 1) fields.kind = found(kinds[0], lines.find((l) => l.includes('☒')));
  else warnings.push(kinds.length ? 'More than one payment type is checked; choose it.' : 'No payment type is checked (One-Time, Continuous or Hourly); choose it.');
  const row = find(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+(.*)$/);
  if (row) {
    fields.start = found(dateText(row.m[1]), row.line);
    fields.end = found(dateText(row.m[2]), row.line);
    const t = row.m[3].replace(/\$\s+/g, '$').split(/\s+/).filter(Boolean);
    const val = (x) => (x == null || /^n\/?a$/i.test(x) ? null : money(x));
    if (t.length === 3) {
      fields.hourlyRate = found(val(t[0]), row.line); fields.hoursPerDay = found(val(t[1]), row.line); fields.amount = found(val(t[2]), row.line);
    } else warnings.push(`The pay row has ${t.length} values after the dates (expected 3: rate, hours/day, total); type them in.`);
  } else warnings.push('No row with a start date and an end date.');
  const di = lines.findIndex((l) => /^Description\b/i.test(l));
  if (di >= 0 && lines[di + 1] && !/^Business Office/i.test(lines[di + 1])) fields.description = found(lines[di + 1].trim(), lines[di + 1]);
  const code = find(CODE);
  if (code) fields.code = found(code.m[0], code.line); else warnings.push('No account code (the business office part may be blank).');
  const sigs = signatures(lines, fields.name?.value);
  const signed = { employee: sigs.some((s) => /Employee/.test(s.role)), director: sigs.some((s) => /Director/.test(s.role)) };
  if (!signed.employee || !signed.director) warnings.push(`Not fully signed (${!signed.employee ? 'employee' : ''}${!signed.employee && !signed.director ? ' and ' : ''}${!signed.director ? 'director' : ''} missing).`);
  return { kind: 'services', fields, signatures: sigs, signed, warnings };
}

function readCertified(lines, warnings, found, find) {
  const fields = {};
  const joined = lines.join(' ');
  const school = lines[0];
  const year = find(/School Year\s+(\d{4}-\d{4})/i);
  if (year) fields.schoolYear = found(year.m[1], year.line);
  const emp = joined.match(/\)\s+of New Mexico and\s+(.+?)\s+herein called/i) || joined.match(/New Mexico and\s+(.+?)\s+herein called/i);
  if (emp) fields.name = found(emp[1].trim(), lines.find((l) => l.includes(emp[1].trim().slice(0, 8))) || emp[1]);
  else warnings.push('Could not find the employee name ("... and NAME herein called").');
  const span = joined.match(/beginning\s+([A-Za-z]+ \d{1,2}, \d{4})\s+and ending on\s+([A-Za-z]+ \d{1,2}, \d{4})/i);
  if (span) {
    const src = lines.find((l) => /beginning/i.test(l)) || span[0];
    fields.start = found(dateText(span[1]), src);
    fields.end = found(dateText(span[2]), lines.find((l) => /ending on/i.test(l)) || src);
  } else warnings.push('Could not find the contract start and end dates.');
  const sal = joined.match(/(prorated\s+)?salary\s+shall be\s+\$\s*([\d,]+(?:\.\d\d)?)/i);
  if (sal) {
    fields.salary = found(money(sal[2]), lines.find((l) => /salary\s+shall be|shall be \$/i.test(l)) || sal[0]);
    fields.salaryIsProrated = found(!!sal[1], fields.salary.source);
  } else warnings.push('Could not find the salary amount.');
  const lineRows = [];
  for (const [i, l] of lines.entries()) {
    const m = l.match(/^(.*?)\s*(\d+(?:\.\d+)?)\s+(\d{5}-\d{4}-\d{5}-\d{4}-\d{6}-\d{4}(?:-\d{5})?)\s+([\d.]+)%\s+\$\s*([\d,]+(?:\.\d\d)?)$/);
    // a long job title wraps around the row ("Dean of" / row / "Students"): take the short lines above and below it
    const wrap = (x) => (x && x.length <= 25 && !/[\d:$]/.test(x) ? x.trim() : '');
    if (m) lineRows.push({ title: m[1].trim() || [wrap(lines[i - 1]), wrap(lines[i + 1])].filter(Boolean).join(' '), fte: Number(m[2]), code: m[3], percent: Number(m[4]), amount: money(m[5]), source: l });
  }
  if (lineRows.length) {
    fields.lines = found(lineRows, lineRows.map((r) => r.source).join('\n'));
    const total = lineRows.reduce((s, r) => s + r.amount, 0);
    if (fields.salary && Math.abs(total - fields.salary.value) > 0.015) warnings.push(`The account lines add up to ${total.toFixed(2)}, the contract salary is ${fields.salary.value.toFixed(2)}.`);
  } else warnings.push('Could not read the job title / FTE / account code table.');
  const inst = joined.match(/paid to the employee in\s+(\d+)\s+installments?/i);
  if (inst) fields.installments = found(Number(inst[1]), lines.find((l) => /installments/i.test(l)) || inst[0]);
  const first = joined.match(/first\s+installment shall be due and payable on\s+([A-Za-z]+ \d{1,2}, \d{4})/i);
  if (first) fields.firstInstall = found(dateText(first[1]), lines.find((l) => /first/i.test(l) && /installment/i.test(l)) || first[0]);
  const days = joined.match(/total of\s+(\d+)\s+working days/i);
  if (days) fields.workDays = found(Number(days[1]), lines.find((l) => /working days/i.test(l)) || days[0]);
  const sigs = signatures(lines, fields.name?.value);
  // an unsigned line has the label and a blank "Date:"; a signed one carries the e-signature stamp
  const signed = { director: sigs.some((s) => /Director/.test(s.role)), employee: sigs.some((s) => /Instructor|Teacher|Employee|Administrator/.test(s.role)) };
  if (!signed.director || !signed.employee) warnings.push(`Not fully signed (${!signed.employee ? 'employee' : ''}${!signed.employee && !signed.director ? ' and ' : ''}${!signed.director ? 'director' : ''} not signed). The figures are still readable.`);
  return { kind: 'certified', school, fields, signatures: sigs, signed, warnings };
}
