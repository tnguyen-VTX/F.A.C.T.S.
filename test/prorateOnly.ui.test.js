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
  it('offers its steps in order and opens on Load reports', () => {
    expect([...document.querySelectorAll('.nav button')].map((b) => b.dataset.v)).toEqual(['prload', 'payroll', 'prorated', 'schools', 'help', 'about']);
    expect($('#main h1').textContent).toBe('Load reports');
    expect($('#drop')).toBeNull();
    expect(document.querySelectorAll('.drop[data-card]').length).toBe(9);
  });
  it('skips to Payroll setup with nothing loaded', () => {
    [...document.querySelectorAll('[data-act="nav"][data-v="payroll"]')].find((b) => /Set up by hand/.test(b.textContent)).click();
    expect($('#main h1').textContent).toBe('Payroll setup');
  });
  it('has its own help page', () => {
    document.querySelector('[data-v="help"]').click();
    expect($('#main h1').textContent).toContain('Prorated Salary Calculator');
  });
  it('has its own About page: what it keeps, never the BAR Builder backup or Account Summary limits', () => {
    document.querySelector('[data-v="about"]').click();
    const t = $('#main').textContent;
    expect(t).toMatch(/payroll setup/);
    expect(t).toMatch(/Employee Job With Allocation Details/);
    expect(t).toMatch(/printed or saved PDF is the record/);
    expect(t).not.toMatch(/BAR Builder|Account Summary/);
  });
});
