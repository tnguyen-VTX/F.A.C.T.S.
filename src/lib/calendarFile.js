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
// Excel's tint: lighten (tint > 0) or darken (tint < 0) a color through its lightness.
function tinted(hex, tint) {
  const n = (i) => parseInt(hex.slice(i, i + 2), 16) / 255;
  const [r, g, b] = [n(0), n(2), n(4)];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let l = (mx + mn) / 2, h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const out = s === 0 ? [l, l, l] : [f(p, q, h + 1 / 3), f(p, q, h), f(p, q, h - 1 / 3)];
  return out.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
// The fill color of a cell as RRGGBB. A theme color with no plain value (a gray from the theme, with a tint) is worked out from the
// workbook's theme, so a gray "outside the contract" day is a color of its own and not "no color".
const rgbOf = (cell, theme) => {
  const s = cell && cell.s;
  if (!s || s.patternType !== 'solid') return null;
  const fg = s.fgColor;
  if (fg && fg.rgb) return String(fg.rgb).toUpperCase().slice(-6);
  const base = fg && fg.theme != null && theme ? theme[fg.theme] : null;
  if (base) return fg.tint ? tinted(base, fg.tint) : base;
  return null;
};
const dist = (a, b) => {
  const n = (h, i) => parseInt(h.slice(i, i + 2), 16);
  return Math.hypot(n(a, 0) - n(b, 0), n(a, 2) - n(b, 2), n(a, 4) - n(b, 4));
};

// Returns null when the sheet is not a calendar (no weekday header row).
export function readCalendarSheet(ws, theme) {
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
        days.push({ date: isoOf(cell.v), weekend: dow === 0 || dow === 6, rgb: rgbOf(cell, theme) });
      } else if (cell.t === 's') {
        const text = String(cell.v).trim();
        const hit = LEGEND_NAMES.find((l) => l.match.test(text) && text.length < 40);
        if (hit && c > 0) legend.push({ name: text, kind: hit.kind, rgb: rgbOf(cellAt(r, c - 1), theme) }); // swatch is the cell to the left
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

// Month by month against the typed counts, for the screen: each month's day counts from the colors, the sheet's typed counts, and
// whether they agree. 'match' = both headings agree; 'total' = the headings differ but the month's work days equal the typed total
// (a sheet that types every work day under one heading, as Gilbert's Director and Admin tabs do); 'differ' = the total disagrees too.
// Administrative contract days count toward the total only when the contract type counts them (adminCounted).
export function monthRows(calendar, typed, adminCounted = true) {
  const got = {};
  for (const d of calendar.days) {
    const m = d.date.slice(0, 7);
    const g = (got[m] = got[m] || { instructional: 0, nonInstructional: 0, admin: 0 });
    if (d.kind === 'instructional') g.instructional++;
    else if (d.kind === 'non-instructional') g.nonInstructional++;
    else if (d.kind === 'admin' || d.adminOnly) g.admin++;
  }
  return Object.keys(typed).sort().map((month) => {
    const t = typed[month];
    const g = got[month] || { instructional: 0, nonInstructional: 0, admin: 0 };
    const same = (a, b) => b == null || a === b;
    const work = g.instructional + g.nonInstructional + (adminCounted ? g.admin : 0);
    const typedTotal = (t.instructional || 0) + (t.nonInstructional || 0);
    const status = same(g.instructional, t.instructional) && same(g.nonInstructional, t.nonInstructional) ? 'match' : work === typedTotal ? 'total' : 'differ';
    return { month, ...g, typedInstructional: t.instructional, typedNonInstructional: t.nonInstructional, work, typedTotal, status };
  });
}

// All calendar tabs of a workbook: [{ sheet, read }]
export function readCalendarWorkbook(wb) {
  const clr = wb.Themes?.themeElements?.clrScheme;
  const theme = Array.isArray(clr) ? clr.map((c) => (c && c.rgb ? String(c.rgb).toUpperCase().slice(-6) : null)) : null;
  return wb.SheetNames.map((name) => ({ sheet: name, read: readCalendarSheet(wb.Sheets[name], theme) })).filter((x) => x.read);
}
