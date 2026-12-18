// Feedback note for the suite pages, sent as a draft in the user's own mail app (nothing is posted from the page).
export const FEEDBACK_TO = 'tim.nguyen@vertexeducation.com';
export const FEEDBACK_KINDS = {
  suggestion: 'Suggestion or request',
  error: 'Something looks wrong',
  question: 'Question',
};
const MAX_URL = 1900; // longer mailto: links are cut off by some mail apps

// -> { url } or { error }
export function feedbackMailto({ tool, kind, details, name, email }) {
  const text = String(details || '').trim();
  if (!text) return { error: 'Write a few words about what should change or what looks wrong.' };
  const label = FEEDBACK_KINDS[kind] || FEEDBACK_KINDS.suggestion;
  const who = [String(name || '').trim(), String(email || '').trim()].filter(Boolean).join(' · ');
  const body = `${text}\r\n\r\n--\r\nTool: ${tool}\r\nType: ${label}${who ? `\r\nFrom: ${who}` : ''}`;
  const url = `mailto:${FEEDBACK_TO}?subject=${encodeURIComponent(`${tool}: ${label}`)}&body=${encodeURIComponent(body)}`;
  if (url.length > MAX_URL) return { error: 'That note is too long for an email draft. Shorten it a little.' };
  return { url };
}
