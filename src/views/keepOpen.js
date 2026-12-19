// Screens redraw by replacing #main's HTML, which closes every <details> section the user had opened (or opens one they had
// closed). keepOpen(el, html) redraws and gives each section back the state it had, matched by its summary text with counts
// left out ("Holidays (49)" and "Holidays (50)" are the same section). A section that is new keeps its own default.
const keyOf = (d) => (d.querySelector(':scope > summary')?.textContent || '').replace(/\([^)]*\d[^)]*\)/g, '').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
function states(el) {
  const seen = new Map();
  return [...el.querySelectorAll('details')].map((d) => {
    const k = keyOf(d);
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return [`${k}#${n}`, d];
  });
}
export function keepOpen(el, html) {
  if (!el) return;
  const before = new Map(states(el).map(([k, d]) => [k, d.open]));
  el.innerHTML = html;
  if (!before.size) return;
  for (const [k, d] of states(el)) if (before.has(k)) d.open = before.get(k);
}
