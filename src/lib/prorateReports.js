// The Prorated Salary Calculator's Load reports step: which report a dropped file is, which card takes it, and the keys
// for employee reports the user chose to save in this browser. Pure: no DOM, no storage (the screen does the I/O).
import * as XLSX from 'xlsx';
import { parseCSV } from './csv.js';
import { readCalendarWorkbook } from './calendarFile.js';
import { readTemplateWorkbook } from './calendarTemplate.js';
import { readPayScheduleWorkbook } from './paySchedule.js';
import { readPayPeriodsRows } from './payPeriodsReport.js';
import { readPositionRows } from './positionReport.js';
import { readAllocationRows } from './allocationReport.js';
import { readJobAllocationRows } from './jobAllocationReport.js';
import { readPaymentSummary } from './paymentSummary.js';
import { readContractFiller, readStipendFiller } from './contractFiller.js';

// What each kind of file is called on screen.
export const KIND_NAME = {
  calendar: 'work calendar workbook',
  calTemplate: 'filled-in calendar template',
  paySchedule: 'pay schedule workbook',
  payPeriods: 'Payroll Pay Periods Report',
  positions: 'Master Positions report',
  allocation: 'Employee Job With Allocation Details report',
  setupFile: 'payroll setup file',
  contractFiller: 'contract filler',
  stipendFiller: 'stipend filler',
  contract: 'contract PDF',
  summary: 'Payment Distribution Summary',
};

// The cards, in screen order. `employee` cards hold names and pay: kept only in the open page unless the user saves them.
export const CARDS = [
  { id: 'calendars', title: 'Work calendars', kinds: ['calendar', 'calTemplate'], accept: '.xlsx,.xlsm', help: "The school's work calendar workbook (one tab per contract type, days marked by color), or the blank calendar template from Payroll setup, filled in." },
  { id: 'schedule', title: 'Pay schedule', kinds: ['paySchedule', 'payPeriods'], accept: '.xlsx,.xlsm,.xls', help: "The school's pay schedule workbook (a tab per fiscal year, a column per pay calendar), or AptaFund's Payroll Pay Periods Report." },
  { id: 'positions', title: 'Master Positions', kinds: ['positions'], accept: '.xlsx,.xls,.csv', help: "AptaFund's Master Positions report: the positions the school hires, each with its AptaFund calendar and contract days." },
  { id: 'setupFile', title: 'Payroll setup file', kinds: ['setupFile'], accept: '.json,application/json', help: 'A setup file downloaded from Payroll setup earlier (or shared by a colleague). Payroll setup shows what it would replace first.' },
  { id: 'filler', title: 'Contract filler', kinds: ['contractFiller'], accept: '.xlsx,.xlsm', help: "The school's contract filler: one row per employee contract.", employee: true },
  { id: 'stipend', title: 'Stipend filler', kinds: ['stipendFiller'], accept: '.xlsx,.xlsm', help: "The school's stipend filler: one row per stipend.", employee: true },
  { id: 'contracts', title: 'Contracts', kinds: ['contract'], accept: '.pdf,application/pdf', multiple: true, help: 'Executed contract PDFs, one or more at a time (one per employee). Pick an employee\'s contract on the Prorated salary screen.', employee: true },
  { id: 'jobs', title: 'Employee jobs and payroll account codes', kinds: ['allocation'], accept: '.xlsx,.xls', help: "AptaFund's Employee Job With Allocation Details report, run with the Primary column and Job Status starts with Approved. Its account codes and job names go on the school profile; its employee jobs (names and pay) fill in a final payout on Prorated salary.", employee: true },
  { id: 'summary', title: 'Payment Distribution Summary', kinds: ['summary'], accept: '.xlsx,.xlsm', help: "AptaFund's Payment Distribution Summary Report, for Paid YTD at a final payout.", employee: true },
];
export const cardFor = (kind) => CARDS.find((c) => c.kinds.includes(kind)) || null;

const rowsOf = (ws) => (ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) : []);
const isPdf = (name, bytes) => /\.pdf$/i.test(name) || (bytes?.[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46); // %PDF
const looksJson = (name, bytes) => /\.json$/i.test(name) || String.fromCharCode(...(bytes || []).slice(0, 64)).trimStart().startsWith('{');

// Which report a file is: the most specific reader that accepts it, or 'unknown'. Header-based readers that accept almost any
// table with a title or account code column (positions, allocation) are tried last. The school's own filler headers (setup) are used.
export function identifyReport(name, bytes, { profile = null, setup = null } = {}) {
  if (isPdf(name, bytes)) return 'contract';
  if (looksJson(name, bytes)) return 'setupFile';
  if (/\.csv$/i.test(name)) {
    const rows = parseCSV(new TextDecoder().decode(bytes));
    if (readPayPeriodsRows(rows).periods.length) return 'payPeriods';
    if (readPositionRows(rows).positions.length) return 'positions';
    return 'unknown';
  }
  let wb;
  try {
    wb = XLSX.read(bytes, { type: 'array', cellStyles: true, cellDates: true });
  } catch {
    return 'unknown';
  }
  const sheets = wb.SheetNames.map((n) => wb.Sheets[n]);
  const first = rowsOf(sheets[0]);
  if (sheets.some((ws) => readPaymentSummary(ws))) return 'summary';
  if (readPayPeriodsRows(first).periods.length) return 'payPeriods';
  // a filler can carry a tab named like a fiscal year, so fillers are tried before the pay schedule workbook
  const cols = setup?.fillerColumns || {};
  if (sheets.some((ws) => readStipendFiller(ws, { columns: cols.stipend || {} }))) return 'stipendFiller';
  if (sheets.some((ws) => readContractFiller(ws, { columns: cols.contract || {} }))) return 'contractFiller';
  if (readPayScheduleWorkbook(wb).length) return 'paySchedule';
  if (readTemplateWorkbook(wb, {})?.types?.length) return 'calTemplate';
  if (readCalendarWorkbook(wb).length) return 'calendar';
  // known by its columns (Job Status, Account Code, Work Days...), whatever the school: its school and code layout are checked when it loads
  if (readJobAllocationRows(first, null).ok || (profile && readAllocationRows(first, profile).codes.length)) return 'allocation';
  if (readPositionRows(first).positions.length) return 'positions';
  return 'unknown';
}

// A file dropped on a card: { ok } when the card takes it, { wrong, kind, card } when it is another card's report,
// { unknown } when no reader recognizes it (the card's own reader then explains what it expected).
export function checkForCard(cardId, kind) {
  const card = CARDS.find((c) => c.id === cardId);
  if (card?.kinds.includes(kind)) return { ok: true, kind };
  if (kind === 'unknown') return { unknown: true };
  const other = cardFor(kind);
  return { wrong: true, kind, card: other, text: `This looks like ${/^[aeiou]/i.test(KIND_NAME[kind]) ? 'an' : 'a'} ${KIND_NAME[kind]}${other ? `: drop it on ${other.title}` : ''}. Nothing was loaded on ${card?.title || 'this card'}.` };
}

// ---- Employee reports saved in this browser (only when the user ticks "Save this report in this browser") ----------------
// Parsed rows only, never the original file, per school, fiscal year and kind; pruned after RETAIN_DAYS.
export const RETAIN_DAYS = 30;
const DAY = 86400000;
export const EMP_KINDS = ['filler', 'stipend', 'contracts', 'jobs', 'summary'];
export const empKey = (school, fy, kind, at) => `prr:${school}:${fy}:${kind}:${at}`;
export function parseEmpKey(k) {
  const m = String(k).match(/^prr:(.+):(FY\d{4}):(filler|stipend|contracts|jobs|summary):(\d+)$/);
  return m ? { key: k, school: m[1], fy: m[2], kind: m[3], at: +m[4] } : null;
}
// The saved reports of one school and year, newest first.
export const savedFor = (keys, school, fy) => keys.map(parseEmpKey).filter((x) => x && x.school === school && x.fy === fy).sort((a, b) => b.at - a.at);
// What to restore: the newest of each kind, except contracts, where every saved PDF (one per employee) comes back.
export function restoreKeys(keys, school, fy) {
  const out = [];
  const seen = new Set();
  for (const x of savedFor(keys, school, fy)) {
    if (x.kind === 'contracts') out.push(x);
    else if (!seen.has(x.kind)) { seen.add(x.kind); out.push(x); }
  }
  return out;
}
export const expiredEmpKeys = (keys, now = Date.now()) => keys.map(parseEmpKey).filter((x) => x && now - x.at > RETAIN_DAYS * DAY).map((x) => x.key);
