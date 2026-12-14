import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import { readCalendarWorkbook, READ_OPTS } from '../src/lib/calendarFile.js';

const F = 'fixtures/ccc-prorated-salary-colors.xlsm';
describe.skipIf(!fs.existsSync(F))('theme-colored fills (CCC gray outside-contract days)', () => {
  it('reads a tinted theme gray as its own color', () => {
    const reads = readCalendarWorkbook(XLSX.read(fs.readFileSync(F), READ_OPTS));
    for (const r of reads) expect(r.read.colors.some((c) => c.rgb === 'D9D9D9' && c.count > 0)).toBe(true);
  });
});
