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

import { colorMapFor, applyCalendarTab, setContractType } from '../src/lib/payrollSetupBuild.js';
import { newPayrollSetup } from '../src/lib/payrollSetup.js';
describe.skipIf(!fs.existsSync(F))('administrative days per contract type (CCC)', () => {
  it('198-day leaves the two admin days out, 218-day keeps them; the box flips it', () => {
    const reads = readCalendarWorkbook(XLSX.read(fs.readFileSync(F), READ_OPTS));
    const cm = colorMapFor(reads);
    for (const k of Object.keys(cm)) cm[k] = { ...cm[k], confirmed: true };
    cm.D9D9D9 = { ...cm.D9D9D9, kind: 'closed', name: 'Outside contract' };
    let setup = newPayrollSetup('ccc', 'FY2027');
    for (const r of reads) setup = applyCalendarTab(setup, r, cm).setup;
    const t = (id) => setup.contractTypes.find((c) => c.id === id);
    const total = (id) => setup.calendars[id].days.filter((d) => ['instructional', 'non-instructional', 'admin'].includes(d.kind)).length;
    expect(total('198-day')).toBe(198);
    expect(t('198-day').adminDays).toBe(false);
    expect(total('218-day')).toBe(218);
    expect(t('218-day').adminDays).toBe(true);
    setup = setContractType(setup, '198-day', { adminDays: true });
    expect(total('198-day')).toBe(200);
    setup = setContractType(setup, '198-day', { adminDays: false });
    expect(total('198-day')).toBe(198);
  });
});
