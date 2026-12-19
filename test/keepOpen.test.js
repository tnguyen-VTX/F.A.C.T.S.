// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { keepOpen } from '../src/views/keepOpen.js';

const page = (n) => `<details><summary>Holidays (${n}): which ones close the school</summary>x</details><details open><summary>Add a holiday</summary>y</details><details><summary>Paste a list</summary>z</details>`;
describe('keepOpen', () => {
  it('a redraw keeps each section as the user left it, matched by its summary without counts', () => {
    const el = document.createElement('div');
    keepOpen(el, page(49));
    const d = () => [...el.querySelectorAll('details')].map((x) => x.open);
    expect(d()).toEqual([false, true, false]); // first draw: the page's own defaults
    el.querySelectorAll('details')[0].open = true;
    el.querySelectorAll('details')[1].open = false;
    keepOpen(el, page(50)); // a holiday was added: the count in the summary changed
    expect(d()).toEqual([true, false, false]);
  });
  it('a section that is new keeps its own default', () => {
    const el = document.createElement('div');
    keepOpen(el, '<details><summary>A</summary></details>');
    el.querySelector('details').open = true;
    keepOpen(el, '<details><summary>A</summary></details><details open><summary>B</summary></details>');
    expect([...el.querySelectorAll('details')].map((x) => x.open)).toEqual([true, true]);
  });
});
