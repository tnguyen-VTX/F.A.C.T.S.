// @vitest-environment jsdom
// On the site the page already carries its own top bar and title band (body > .portal-bar): the tool draws none of its own.
import { describe, it, expect, beforeAll, vi } from 'vitest';

const $ = (s) => document.querySelector(s);
describe('Journal Entry Maker inside the site shell', () => {
  beforeAll(async () => {
    vi.stubEnv('MODE', 'jem');
    localStorage.clear();
    document.body.innerHTML = '<div class="portal-bar"></div><header class="portal-hero"></header><div id="app"></div>';
    window.scrollTo = () => {};
    await import('../src/main.js');
    await new Promise((r) => setTimeout(r, 100));
  });
  it('adds no second top bar or title band and keeps the plain sidebar title', () => {
    expect(document.querySelectorAll('.portal-bar').length).toBe(1);
    expect(document.querySelectorAll('.portal-hero').length).toBe(1);
    expect($('.app.portal')).toBeNull();
    expect($('.brand .word.plain').textContent).toBe('Journal Entry Maker');
  });
});
