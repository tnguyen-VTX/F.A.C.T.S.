// @vitest-environment jsdom
// The Prorated Salary Calculator-only build: opens with no reports loaded, no FACTS band.
import { describe, it, expect, beforeAll, vi } from 'vitest';

const $ = (s) => document.querySelector(s);
describe('Prorated Salary Calculator-only mode', () => {
  beforeAll(async () => {
    vi.stubEnv('MODE', 'prorate');
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    window.scrollTo = () => {};
    await import('../src/main.js');
    await new Promise((r) => setTimeout(r, 100));
  });
  it('is named for the tool and shows no FACTS band', () => {
    expect($('.brand .band')).toBeNull();
    expect($('.portal-hero h1').textContent).toBe('Prorated Salary Calculator');
    expect(document.title).toBe('Prorated Salary Calculator');
  });
  it('offers its five screens and opens on the calculator without reports', () => {
    expect([...document.querySelectorAll('.nav button')].map((b) => b.dataset.v)).toEqual(['schools', 'prorated', 'payroll', 'help', 'about']);
    expect($('#main h1').textContent).toBe('Prorated salary');
    expect($('#drop')).toBeNull();
  });
  it('has its own help page', () => {
    document.querySelector('[data-v="help"]').click();
    expect($('#main h1').textContent).toContain('Prorated Salary Calculator');
  });
});
