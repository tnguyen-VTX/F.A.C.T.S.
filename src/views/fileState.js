// A tag beside a report button: whether a file was given, and which one.
import { esc } from '../lib/format.js';

// name: the file's name when one was loaded on this page; inUse: what the saved setup already holds (shown when no file was loaded now)
export function fileState(name, inUse = '') {
  if (name) return `<span class="file-state ok">✓ Loaded: ${esc(name)}</span>`;
  if (inUse) return `<span class="file-state ok">✓ ${esc(inUse)}</span>`;
  return '<span class="file-state none">Not loaded</span>';
}
