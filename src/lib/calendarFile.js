// Reads a Vertex42-style school year calendar workbook (one tab per contract type) into day lists.
// Day kinds are cell fill colors in these files, so the reader (1) reports the colors it found, (2) proposes what each means
// from the sheet's own legend, (3) lets the user confirm, and (4) checks the result against the typed monthly counts on the
// sheet ("July Instructional Days / Non-Instructional Days"). Nothing is accepted on color alone. Pure: no DOM, no storage.
import * as XLSX from 'xlsx';

export const READ_OPTS = { cellStyles: true, cellDates: true }; // options for XLSX.read

const LEGEND_NAMES = [
  { match: /school closed|holiday/i, kind: 'closed' },
  { match: /professional development/i, kind: 'non-instructional' },
  { match: /graduation/i, kind: 'graduation' }, // meaning to be confirmed by the user
  { match: /administrative contract/i, kind: 'admin' },
];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const isoOf = (d) => d.toISOString().slice(0, 10);
const rgbOf = (cell) => {
  const s = cell && cell.s;
  if (!s || s.patternType !== 'solid') return null;
  const rgb = s.fgColor && s.fgColor.rgb;
  return rgb ? String(rgb).toUpperCase().slice(-6) : null;
};
const dist = (a, b) => {
  const n = (h, i) => parseInt(h.slice(i, i + 2), 16);
  return Math.hypot(n(a, 0) - n(b, 0), n(a, 2) - n(b, 2), n(a, 4) - n(b, 4));
};

// Returns null when the sheet is not a calendar (no weekday header row).
export function readCalendarSheet(ws) {
  if (!ws || !ws['!ref']) return null;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const cellAt = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
  const headerRows = new Set();
  for (let r = range.s.r; r <= range.e.r; r++)
    for (let c = range.s.c; c <= range.e.c; c++) if (String(cellAt(r, c)?.v ?? '').trim() === 'Su') headerRows.add(r);
  if (!headerRows.size) return null;
  const titleRows = new Set([...headerRows].map((r) => r - 1)); // the month title cells are dates too

  const days = [];
  const legend = [];
  const typedRaw = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = cellAt(r, c);
      if (!cell) continue;
      if (cell.t === 'd' && cell.v instanceof Date && !titleRows.has(r)) {
        const dow = cell.v.getUTCDay();
        days.push({ date: isoOf(cell.v), weekend: dow === 0 || dow === 6, rgb: rgbOf(cell) });
      } else if (cell.t === 's') {
        const text = String(cell.v).trim();
        const hit = LEGEND_NAMES.find((l) => l.match.test(text) && text.length < 40);
        if (hit && c > 0) legend.push({ name: text, kind: hit.kind, rgb: rgbOf(cellAt(r, c - 1)) }); // swatch is the cell to the left
        const m = text.match(/^(\w+)\s+Instructional Days$/i);
        if (m && MONTHS.includes(m[1].toLowerCase())) {
          const num = (rr) => {
            for (let cc = c + 1; cc <= Math.min(range.e.c, c + 10); cc++) {
              const x = cellAt(rr, cc);
              if (x && x.t === 'n') return x.v;
            }
            return null;
          };
          typedRaw.push({ month: m[1].toLowerCase(), instructional: num(r), nonInstructional: num(r + 1) });
        }
      }
    }
  }
  const monthNo = (name) => MONTHS.indexOf(name) + 1;
  const typed = {};
  for (const t of typedRaw) {
    const hit = days.find((d) => Number(d.date.slice(5, 7)) === monthNo(t.month));
    if (hit) typed[hit.date.slice(0, 7)] = { instructional: t.instructional, nonInstructional: t.nonInstructional };
  }
  const colorCount = {};
  for (const d of days) if (!d.weekend && d.rgb) colorCount[d.rgb] = (colorCount[d.rgb] || 0) + 1;
  return {
    days: days.sort((a, b) => (a.date < b.date ? -1 : 1)),
    legend: legend.filter((l) => l.rgb),
    colors: Object.entries(colorCount).map(([rgb, count]) => ({ rgb, count })),
    typed,
  };
}

// Proposes what each fill color means: an exact legend match is trusted for a closed day; anything else is only a suggestion
// (the day colors in these files are often close to, but not the same as, their legend swatches). A color is 'unknown' when no legend
// swatch is near, or when two swatches are nearly as near as each other, and the user always confirms before it is used.
export function suggestMapping(read, tolerance = 100, margin = 40) {
  const map = {};
  for (const c of read.colors) {
    const ranked = read.legend.map((l) => ({ d: dist(c.rgb, l.rgb), kind: l.kind, name: l.name })).sort((a, b) => a.d - b.d);
    const best = ranked[0];
    const ambiguous = ranked.length > 1 && ranked[1].d - best.d < margin && ranked[1].kind !== best.kind;
    const exact = best && best.d === 0;
    const sure = best && best.d <= tolerance && (exact || !ambiguous) && best.kind !== 'graduation';
    map[c.rgb] = {
      kind: sure ? best.kind : 'unknown',
      name: best ? best.name : '',
      confirmed: false,
      suggestion: best ? best.kind : null,
      candidates: ranked.slice(0, 2).map((r) => r.name),
    };
  }
  return map;
}

// Turns the read result into a calendar: weekends are dropped, an uncolored weekday is an instructional day, and a colored one
// follows the confirmed mapping (rgb -> kind). Returns { calendar, problems } and never guesses an unknown color.
export function buildCalendar(read, mapping) {
  const problems = [];
  const days = [];
  for (const d of read.days) {
    if (d.weekend) continue;
    if (!d.rgb) {
      days.push({ date: d.date, kind: 'instructional' });
      continue;
    }
    const m = mapping[d.rgb];
    const kind = m && m.kind;
    if (!kind || kind === 'unknown' || kind === 'graduation') {
      problems.push({ id: 'unmapped-color', rgb: d.rgb, date: d.date, text: `${d.date}: color #${d.rgb} has no confirmed meaning` });
      continue;
    }
    days.push({ date: d.date, kind });
  }
  return { calendar: { days }, problems };
}

// Per month, compares the counts from the colors with the typed counts on the sheet. A mismatch means the sheet disagrees with itself.
export function monthCheck(calendar, typed) {
  const got = {};
  for (const d of calendar.days) {
    const m = d.date.slice(0, 7);
    got[m] = got[m] || { instructional: 0, nonInstructional: 0 };
    if (d.kind === 'instructional') got[m].instructional++;
    else if (d.kind === 'non-instructional') got[m].nonInstructional++;
  }
  const out = [];
  for (const [m, t] of Object.entries(typed)) {
    const g = got[m] || { instructional: 0, nonInstructional: 0 };
    if (t.instructional != null && g.instructional !== t.instructional) out.push({ month: m, kind: 'instructional', got: g.instructional, typed: t.instructional });
    if (t.nonInstructional != null && g.nonInstructional !== t.nonInstructional) out.push({ month: m, kind: 'non-instructional', got: g.nonInstructional, typed: t.nonInstructional });
  }
  return out;
}

// All calendar tabs of a workbook: [{ sheet, read }]
export function readCalendarWorkbook(wb) {
  return wb.SheetNames.map((name) => ({ sheet: name, read: readCalendarSheet(wb.Sheets[name]) })).filter((x) => x.read);
}
