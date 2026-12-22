import { describe, expect, it } from 'vitest';
import { mergeFunds, readFundsRows } from '../src/lib/fundsReport.js';

const H = ['Account Code', 'Description', 'Actual (Date Range)', 'Budget (YTD)', 'Actual (YTD)', 'Encumbrance (YTD)', 'Available (YTD)'];
const rows = [
  ['Some School'],
  ['Account Summary Report'],
  ['Cycle: FY26-27; Begin Date: 07/01/2026; End Date: 06/30/2027'],
  H,
  ['11000-1000-51100-0000-001707-1411', 'Salary', 1, 10, 1, 0, 9],
  ['Subtotal of Element: [Function] 1000 - Instruction', '', 1, 10, 1, 0, 9],
  ['Subtotal of Element: [Fund] 11000 - Operational', '', 1, 10, 1, 0, 9],
  ['24101-1000-51100-0000-001707-1411', 'Salary', 1, 10, 1, 0, 9],
  ['Subtotal of Element: [Function] 1000 - Instruction', '', 1, 10, 1, 0, 9],
  ['Subtotal of Element: [Fund] 24101 - Title I', '', 1, 10, 1, 0, 9],
  ['Subtotal of Element: Grand Total', '', 2, 20, 2, 0, 18],
];
describe('funds from an Account Summary Report', () => {
  it('reads fund codes and names and keeps listed flags', () => {
    const r = readFundsRows(rows);
    expect(r.funds).toEqual([{ code: '11000', name: 'Operational' }, { code: '24101', name: 'Title I' }]);
    const m = mergeFunds([{ code: '24101', name: '', flowthrough: true, reimbursable: false }], r.funds);
    expect(m.added).toBe(1);
    expect(m.funds.find((f) => f.code === '24101')).toMatchObject({ name: 'Title I', flowthrough: true });
  });
  it('warns when it is not an Account Summary', () => {
    expect(readFundsRows([['x']]).warnings[0]).toMatch(/No funds/);
  });
});
