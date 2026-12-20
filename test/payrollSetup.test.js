import { describe, it, expect } from 'vitest';
import { newPayrollSetup, validateSetup, setupIsUsable, exportSetup, parseSetupFile, compareSetups, setupKey, SETUP_VERSION } from '../src/lib/payrollSetup.js';

function days(from, to, closed = []) {
  const out = [];
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) {
    const dow = new Date(t).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const date = new Date(t).toISOString().slice(0, 10);
    out.push({ date, kind: closed.includes(date) ? 'closed' : 'instructional' });
  }
  return { days: out };
}
function goodSetup() {
  const s = newPayrollSetup('made-up-school', 'FY2027');
  const cal = days('2026-08-03', '2026-08-14'); // 10 work days
  s.contractTypes = [{ id: '10-day', name: '10-day', declaredDays: 10, firstDay: '2026-08-03', lastDay: '2026-08-14', payCalendar: 'Short', hoursPerDay: 7.5, employeeGroup: 'Short' }];
  s.calendars = { '10-day': cal };
  s.closures = [{ date: '2026-09-07', note: 'Labor Day' }];
  s.paySchedule = {
    balloonPayDate: '2026-08-25',
    holidays: [],
    periods: [
      { no: 1, from: '2026-08-01', thru: '2026-08-15', payDate: '2026-08-25', calendars: ['Short'] },
      { no: 2, from: '2026-08-16', thru: '2026-08-31', payDate: '2026-09-10', calendars: ['Short'] },
    ],
  };
  return s;
}

describe('payroll setup checks', () => {
  it('a complete setup is usable', () => {
    const v = validateSetup(goodSetup());
    expect(v.filter((c) => c.level === 'stop')).toEqual([]);
    expect(v.some((c) => c.id === 'calendar-total' && c.level === 'ok')).toBe(true);
    expect(setupIsUsable(goodSetup())).toBe(true);
  });
  it('stops with no contract types or no pay schedule', () => {
    const s = newPayrollSetup('x', 'FY2027');
    const ids = validateSetup(s).map((c) => c.id);
    expect(ids).toContain('no-contract-types');
    expect(ids).toContain('no-pay-schedule');
  });
  it('stops when a contract type has no calendar', () => {
    const s = goodSetup();
    s.calendars = {};
    expect(validateSetup(s).map((c) => c.id)).toContain('no-calendar');
  });
  it('stops when the calendar total is not the declared contract length', () => {
    const s = goodSetup();
    s.contractTypes[0].declaredDays = 11;
    const c = validateSetup(s).find((x) => x.id === 'calendar-total');
    expect(c.level).toBe('stop');
  });
  it('stops on a pay calendar the schedule does not have', () => {
    const s = goodSetup();
    s.contractTypes[0].payCalendar = 'Nope';
    expect(validateSetup(s).map((c) => c.id)).toContain('unknown-pay-calendar');
  });
  it('stops on overlapping periods and bad dates', () => {
    const s = goodSetup();
    s.paySchedule.periods[1].from = '2026-08-10';
    expect(validateSetup(s).map((c) => c.id)).toContain('period-overlap');
    const t = goodSetup();
    t.paySchedule.periods[0].thru = '2026-07-01';
    expect(validateSetup(t).map((c) => c.id)).toContain('period-dates');
    const u = goodSetup();
    u.calendars['10-day'].days[0].date = 'not a date';
    expect(validateSetup(u).map((c) => c.id)).toContain('bad-calendar-row');
  });
  it('warns when a closure on the list is a work day in a calendar', () => {
    const s = goodSetup();
    s.closures.push({ date: '2026-08-05', note: 'Closed' });
    expect(validateSetup(s).find((c) => c.id === 'closure-is-work-day').level).toBe('warn');
  });
  it('a summer installment row (no from/thru) is allowed with a pay date', () => {
    const s = goodSetup();
    s.paySchedule.periods.push({ no: null, from: '', thru: '', payDate: '2026-08-25', calendars: ['Short'] });
    expect(validateSetup(s).filter((c) => c.level === 'stop')).toEqual([]);
  });
});

describe('export and import', () => {
  it('round-trips and carries no employee fields', () => {
    const text = exportSetup(goodSetup(), new Date('2026-12-05T00:00:00Z'));
    const r = parseSetupFile(text, { schoolId: 'made-up-school', fiscalYear: 'FY2027' });
    expect(r.ok).toBe(true);
    expect(r.setup.savedAt).toBe('2026-12-05T00:00:00.000Z');
    expect(r.setup.contractTypes[0].id).toBe('10-day');
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['calendars', 'closures', 'colorMap', 'contractTypes', 'fillerColumns', 'fiscalYear', 'format', 'paySchedule', 'positions', 'rules', 'savedAt', 'schoolId', 'version']);
  });
  it('refuses another school, another year, a newer version, and junk', () => {
    const text = exportSetup(goodSetup());
    expect(parseSetupFile(text, { schoolId: 'other' }).ok).toBe(false);
    expect(parseSetupFile(text, { fiscalYear: 'FY2028' }).ok).toBe(false);
    const newer = JSON.stringify({ ...JSON.parse(text), version: SETUP_VERSION + 1 });
    expect(parseSetupFile(newer).error).toMatch(/newer/);
    expect(parseSetupFile('{nope').ok).toBe(false);
    expect(parseSetupFile('{"format":"other"}').ok).toBe(false);
  });
  it('compare says what an import would change', () => {
    const a = goodSetup();
    const b = goodSetup();
    expect(compareSetups(a, b)).toEqual(['No differences']);
    b.calendars['10-day'].days.pop();
    b.contractTypes.push({ id: 'new', name: 'New', declaredDays: 1 });
    b.calendars.new = { days: [{ date: '2026-08-03', kind: 'instructional' }] };
    b.paySchedule.balloonPayDate = '2026-09-01';
    const d = compareSetups(a, b);
    expect(d).toContain('Added contract type New');
    expect(d).toContain('Calendar 10-day: 10 to 9 work days');
    expect(d).toContain('Pay schedule changed');
    expect(compareSetups(null, b)[0]).toMatch(/New setup/);
  });
  it('keys by school and year', () => {
    expect(setupKey('rgs', 'FY2027')).toBe('rgs/FY2027');
  });
});

describe('pay rule date check (made up)', () => {
  it('names the off-rule pay date on the check, so the screen can add it as an exception', async () => {
    const { payRuleChecks } = await import('../src/lib/payrollSetup.js');
    const ps = { periods: [{ no: 1, from: '2026-12-01', payDate: '2026-12-10' }, { no: 2, from: '2026-12-08', payDate: '2026-12-18' }], holidays: [], rule: { payDays: [10, 25] } };
    const c = payRuleChecks(ps);
    expect(c.map((x) => [x.id, x.date])).toEqual([['pay-rule-date', '2026-12-18']]);
    expect(c[0].text).toMatch(/Exception pay dates under Pay schedule/);
    expect(payRuleChecks({ ...ps, rule: { ...ps.rule, exceptions: [{ date: '2026-12-18', note: '' }] } })).toEqual([]);
  });
});
