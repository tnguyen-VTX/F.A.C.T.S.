import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createPedParser } from '../src/lib/pedListing.js';
import { readPedExcel } from '../src/lib/pedZip.js';
import { scanInvalid, suggestFixes } from '../src/lib/ucoaFix.js';

const profile = {
  segments: ['fund:5', 'func:4', 'obj:5', 'prog:4', 'loc:6', 'job:4'].map((x) => {
    const [key, len] = x.split(':');
    return { key, len: +len };
  }),
};
const valid = new Set([
  '1000|52112|1010|1711',
  '1000|52112|0000|1613',
  '1000|52112|0000|1612',
  '2100|53217|2000|0000',
  '3300|53217|0000|0000',
]);

describe('Chart Line Listing readers', () => {
  const csv = [
    'ChartOfAccountsName,AccountType,FundCode,FundName,FunctionCode,FunctionName,ObjectCode,ObjectName,ProgramCode,ProgramName,JobClassCode,JobClassName',
    'PED Uniform 2026-2027,Expenditure,11000,Operational,1000,Regular,52112,RHC,1010,Reg,1711,Aide',
    'PED Uniform 2026-2027,Expenditure,11000,Operational,1000,Regular,52112,RHC,0000,None,1613,Teacher',
  ].join('\n');
  it('reads CSV', () => {
    const p = createPedParser(null);
    p.push(csv);
    const r = p.finish();
    expect([...r.kept.get('11000')].sort()).toEqual(['1000|52112|0000|1613', '1000|52112|1010|1711']);
  });
  it('reads Excel with spaced headers and numbers, hidden rows included', async () => {
    const rows = [
      ['Chart Of Accounts Name', 'Account Type', 'Fund Code', 'Function Code', 'Object Code', 'Program Code', 'Job Class Code'],
      ['PED Uniform 2026-2027', 'Expenditure', 11000, 1000, 52112, '0000', 1613],
      ['PED Uniform 2026-2027', 'Expenditure', '11000', '1000', '52112', '1010', '1711'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!rows'] = [{}, { hidden: true }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const r = await readPedExcel(buf, new Set(['11000']));
    expect([...r.kept.get('11000')].sort()).toEqual(['1000|52112|0000|1613', '1000|52112|1010|1711']);
    expect(r.chartName).toBe('PED Uniform 2026-2027');
  });
  it('refuses a workbook without the code columns', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 2]]), 'x');
    await expect(readPedExcel(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), null)).rejects.toThrow(/PED Chart Line Listing/);
  });
});

describe('suggestFixes', () => {
  it('changes the program first, preferring one the school uses', () => {
    const s = suggestFixes('11000-1000-52112-0000-512001-1711', {
      profile,
      valid,
      used: new Map([['1000|52112|1010|1711', 2]]),
    });
    expect(s[0].code).toBe('11000-1000-52112-1010-512001-1711');
    expect(s[0].changes).toEqual({ prog: '1010' });
    expect(s.map((x) => x.code)).toContain('11000-1000-52112-0000-512001-1613');
  });
  it('changes the function only after program and job class', () => {
    const s = suggestFixes('11000-2100-53217-0000-512001-0000', { profile, valid });
    expect(s[0].changes).toEqual({ prog: '2000' });
    expect(s[1].changes).toEqual({ func: '3300' });
  });
  it('offers other objects when no string uses the object', () => {
    const s = suggestFixes('11000-2100-99999-2000-512001-0000', { profile, valid });
    expect(s[0].changes).toEqual({ obj: '53217' });
  });
});

describe('scanInvalid', () => {
  it('lists the strings the check refuses, with their money', () => {
    const ped = (c) => {
      const p = c.split('-');
      return valid.has(`${p[1]}|${p[2]}|${p[3]}|${p[5]}`);
    };
    const r = scanInvalid({
      fund: '11000',
      profile,
      asrFund: {
        lines: [
          { fund: '11000', code: '11000-1000-52112-0000-512001-1711', desc: 'RHC', budget: 100, actual: 40, enc: 0 },
          { fund: '11000', code: '11000-1000-52112-1010-512001-1711', desc: 'RHC', budget: 5, actual: 0, enc: 0 },
          { fund: '11000', code: '11000-0000-41110-0000-512001-0000', desc: 'Rev', budget: 5, actual: 0, enc: 0 },
        ],
      },
      fa: [{ fund: '11000', code: '11000-1000-52112-0000-512001-1711', acctDesc: 'RHC', actual: 40 }],
      ped,
    });
    expect(r.rows.map((x) => x.code)).toEqual(['11000-1000-52112-0000-512001-1711']);
    expect(r.rows[0]).toMatchObject({ budget: 100, faActual: 40 });
    expect(r.used.get('1000|52112|1010|1711')).toBe(1);
  });
});

import { jeFileName } from '../src/lib/je.js';
describe('journal entry file names', () => {
  it('uses ABBR - JE description-fund - date with spaces', () => {
    const je = {
      date: '2026-10-31',
      comment: 'To reclass expenditures within 11000',
      lines: [
        { code: '11000-1000-51100-0000-512001-1711-00000', desc: 'x' },
        { code: '11000-1000-51100-1010-512001-1711-00000', desc: 'x' },
      ],
    };
    expect(jeFileName(je, 'CCC')).toBe('CCC - JE To reclass expenditures-11000 - 2026 10 31.xlsx');
    const x = { ...je, comment: 'To reclass expenditures from 11000 to 24101', lines: [{ code: '11000-1', desc: 'a' }, { code: '24101-1', desc: 'a' }, { code: '11000-0-11011', desc: 'Bank Accounts' }] };
    expect(jeFileName(x, 'GSC')).toBe('GSC - JE To reclass expenditures-11000 to 24101 - 2026 10 31.xlsx');
    expect(jeFileName({ date: '2026-09-30', comment: 'BAR 123 Fund 11000 Transfer', lines: [{ code: '11000-1', desc: 'a' }] }, 'CCC')).toBe('CCC - JE BAR 123 Transfer-11000 - 2026 09 30.xlsx');
  });
});
