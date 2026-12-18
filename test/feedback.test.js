import { describe, it, expect } from 'vitest';
import { feedbackMailto, FEEDBACK_TO } from '../src/lib/feedback.js';

describe('feedbackMailto', () => {
  it('builds a draft to the contact with the tool and kind', () => {
    const r = feedbackMailto({ tool: 'BAR Builder', kind: 'error', details: 'Total is off', name: 'Pat', email: '' });
    const u = new URL(r.url);
    expect(u.protocol).toBe('mailto:');
    expect(decodeURIComponent(u.pathname)).toBe(FEEDBACK_TO);
    expect(u.searchParams.get('subject')).toBe('BAR Builder: Something looks wrong');
    expect(u.searchParams.get('body')).toContain('Total is off');
    expect(u.searchParams.get('body')).toContain('From: Pat');
  });
  it('asks for details and refuses a note that is too long', () => {
    expect(feedbackMailto({ tool: 'x', kind: 'error', details: '  ' }).error).toBeTruthy();
    expect(feedbackMailto({ tool: 'x', kind: 'error', details: 'a'.repeat(3000) }).error).toMatch(/too long/);
  });
});
