// The Employee Job With Allocation Details report as employee jobs for a final payout. Made-up people and amounts only.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { employeeJobs, employeeNames, isoOf, jobTitle, loadQuestion, readJobAllocationRows, stipendFromJob } from '../src/lib/jobAllocationReport.js';
import { gilbertPreset } from '../src/lib/profile.js';

const P = gilbertPreset();
const HEAD = ['Job Status', 'Display Name', 'Job Name', 'Designation', 'FTE', 'Hours Per Day', 'Allocated Amount', 'Percentage (%)', 'Account Code', 'Rate', 'Salary', 'Start Date', 'End Date', 'Job Type', 'Work Days', 'Primary'];
const A = '11000-1000-51100-1010-001707-1411', B = '24101-1000-51100-2000-001707-1411', S = '11000-1000-51300-1010-001707-1411';
// Excel serial for an ISO date (the report's dates arrive as serials with raw: true)
const ser = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000 + 25569;
// one report row: [status, name, job, designation, fte, hours, allocated, percent, code, rate, salary, start, end, type, days, primary]
const row = (o) => {
  const r = { status: 'Approved', name: 'Doe, Jane', job: 'Teachers', des: null, fte: 1, hours: 7.5, alloc: 999999, pct: 100, code: A, salary: 40600, start: '2026-07-24', end: '2027-06-11', type: 'Salary', days: 203, primary: 'Yes', ...o };
  return [r.status, r.name, r.job, r.des, r.fte, r.hours, r.alloc, r.pct, r.code, r.salary / r.days, r.salary, ser(r.start), ser(r.end), r.type, r.days, r.primary];
};
const report = (rows, param = '[Cycle Name]: "FY2027", [Job Status]: Starts With Approved; Created On: 12/19/2026 7:56:29 AM') =>
  [['Gilbert L. Sena High School'], ['Employee Job With Allocation Details Report'], [param], [], HEAD, ...rows];
const stip = (o) => row({ job: 'Stipend', fte: 0, hours: 0.1, salary: 1000, primary: 'No', code: S, ...o });

describe('Employee Job With Allocation Details report: jobs', () => {
  it('reads the school, cycle and filter, and groups rows into jobs with their account codes', () => {
    const r = readJobAllocationRows(report([row({ pct: 83.33, code: A }), row({ pct: 16.66, code: B }), stip({ des: 'Club Sponsor' })]), P);
    expect(r.ok).toBe(true);
    expect([r.school, r.cycle, r.approvedFilter]).toEqual(['Gilbert L. Sena High School', 'FY2027', true]);
    expect(r.jobs).toHaveLength(2);
    const t = r.jobs.find((j) => !j.stipend);
    expect(t.lines).toEqual([{ code: A, percent: 83.33 }, { code: B, percent: 16.66 }]);
    expect(t.percentTotal).toBe(99.99); // the report's rounding: accepted
    expect(t.checks).toEqual([]);
    expect([t.start, t.end, t.workDays, t.salaryCents, t.fte, t.hoursPerDay, t.primary]).toEqual(['2026-07-24', '2027-06-11', 203, 4060000, 1, 7.5, true]);
    expect(t).not.toHaveProperty('allocated'); // Allocated Amount is never read
  });

  it('names a stipend Stipend - [Designation]; the same designation with another amount is a second stipend', () => {
    const r = readJobAllocationRows(report([row({}), stip({ des: 'CSI Team' }), stip({ des: 'CSI Team', salary: 1500 }), stip({ des: 'Coach', pct: 50 }), stip({ des: 'Coach', pct: 50, code: A })]), P);
    const e = employeeJobs(r, 'Doe, Jane');
    expect(e.stipends.map((s) => s.title)).toEqual(['Stipend - CSI Team', 'Stipend - CSI Team', 'Stipend - Coach']);
    expect(e.stipends.map((s) => s.salaryCents)).toEqual([100000, 150000, 100000]);
    expect(e.stipends[2].lines).toHaveLength(2); // one stipend split over two codes
    expect(jobTitle({ stipend: true, designation: '' })).toBe('Stipend');
  });

  it('leaves out hourly jobs and jobs that are not Approved, and says so', () => {
    const r = readJobAllocationRows(report([row({}), row({ job: 'Off Contract Work Hours', type: 'Hourly', primary: 'No', salary: 30, days: 1 }), row({ name: 'Roe, Sam', status: 'Closed' })], '[Cycle Name]: "FY2027"; Created On: 12/19/2026'), P);
    expect(r.jobs).toHaveLength(1);
    expect(r.left).toEqual({ notApproved: 1, hourly: 1 });
    expect(r.notes.join(' ')).toMatch(/not Approved .* left out\. Run the report with the filter Job Status starts with Approved/);
    expect(r.notes.join(' ')).toMatch(/1 hourly job\(s\) were left out/);
    expect(employeeNames(r)).toEqual(['Doe, Jane']);
    // keepAll (tests only) keeps the Closed job of someone who has left
    expect(readJobAllocationRows(report([row({ status: 'Closed' })]), P, { keepAll: true }).jobs).toHaveLength(1);
  });

  it('notes a report run without the Approved filter even when every job is Approved', () => {
    const r = readJobAllocationRows(report([row({})], '[Cycle Name]: "FY2027"; Created On: 12/19/2026'), P);
    expect(r.approvedFilter).toBe(false);
    expect(r.notes.join(' ')).toMatch(/not run with the filter Job Status starts with Approved/);
  });

  it('sees the filter when AptaFund writes it as [JobStatus] (no space)', () => {
    const r = readJobAllocationRows(report([row({})], '[Cycle Name]: "FY26-27", [JobStatus]: Starts With Approved; Created On: 12/20/2026 1:10:10 AM'), P);
    expect(r.approvedFilter).toBe(true);
    expect(r.notes.join(' ')).not.toMatch(/not run with the filter/);
  });

  it('a missing column loads nothing and names it', () => {
    const head = HEAD.filter((h) => h !== 'Primary');
    const r = readJobAllocationRows([['Gilbert L. Sena High School'], [], head, row({}).slice(0, 15)], P);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/missing this column: Primary/);
    expect(readJobAllocationRows([['Something else'], ['a', 'b']], P).error).toMatch(/not an Employee Job With Allocation Details report/);
  });

  it('stops on percentages that do not add up to 100 and on a code outside the layout', () => {
    const r = readJobAllocationRows(report([row({ pct: 60 }), row({ pct: 30, code: B })]), P);
    expect(r.jobs[0].checks.map((c) => [c.level, c.id])).toEqual([['stop', 'job-percent']]);
    const bad = readJobAllocationRows(report([row({ code: '11000-1000-51100' })]), P);
    expect(bad.jobs[0].checks.some((c) => c.id === 'job-code-layout' && c.level === 'stop')).toBe(true);
  });

  it('the salary job is the Primary job; none or two Primary jobs ask the user to pick', () => {
    const one = readJobAllocationRows(report([row({}), row({ job: 'Director', primary: 'No', salary: 70200, days: 234 })]), P);
    expect(employeeJobs(one, 'Doe, Jane').salaryJob.jobName).toBe('Teachers');
    const two = readJobAllocationRows(report([row({}), row({ job: 'Director', salary: 70200, days: 234 })]), P);
    const e2 = employeeJobs(two, 'Doe, Jane');
    expect(e2.salaryJob).toBeNull();
    expect(e2.choices.map((j) => j.jobName)).toEqual(['Teachers', 'Director']);
    expect(e2.checks[0]).toMatchObject({ level: 'stop', id: 'job-pick' });
    const none = readJobAllocationRows(report([row({ primary: 'No' }), row({ job: 'Director', primary: 'No', salary: 70200, days: 234 })]), P);
    expect(employeeJobs(none, 'Doe, Jane').checks[0].text).toMatch(/no Primary job: pick/);
    // only one main job, not marked Primary: it is used
    expect(employeeJobs(readJobAllocationRows(report([row({ primary: 'No' })]), P), 'Doe, Jane').salaryJob).not.toBeNull();
  });

  it('finds the employee by first and last name, and asks when two employees match', () => {
    const r = readJobAllocationRows(report([row({}), row({ name: 'Doe, Jane M' }), row({ name: 'Roe, Sam' })]), P);
    expect(employeeJobs(r, 'Sam Roe').names).toEqual(['Roe, Sam']);
    expect(employeeJobs(r, 'Jane Doe').checks[0].id).toBe('job-two-names');
    expect(employeeJobs(r, 'Doe, Jane').names).toEqual(['Doe, Jane']); // picked from the list: exact
    expect(employeeJobs(r, 'Lee, Kim').checks[0].id).toBe('job-no-employee');
  });

  it('a stipend with no Work Days (a short summer stipend) is a one-time payment, not a stop; a salary job with none still stops', () => {
    const r = readJobAllocationRows(report([row({}), stip({ des: 'Summer Clerical Work', days: 0, start: '2026-07-01', end: '2026-07-24' })]), P);
    expect(r.jobs.flatMap((j) => j.checks.map((c) => c.id))).toEqual([]);
    const s = stipendFromJob(r.jobs.find((j) => j.stipend));
    expect(s).toMatchObject({ description: 'Stipend - Summer Clerical Work', kind: 'one-time', amount: 1000, jobWorkDays: '' });
    expect(stipendFromJob(readJobAllocationRows(report([stip({ des: 'Club', days: 190 })]), P).jobs[0])).toMatchObject({ kind: 'continuous', jobWorkDays: 190 });
    expect(readJobAllocationRows(report([row({ days: 0, salary: 0 })]), P).jobs[0].checks.map((c) => c.id)).toContain('job-days');
  });

  it('a 0.5 FTE job keeps the Salary AptaFund holds (FTE already in it)', () => {
    const r = readJobAllocationRows(report([row({ fte: 0.5, salary: 20300 })]), P);
    const j = employeeJobs(r, 'Doe, Jane').salaryJob;
    expect([j.fte, j.salaryCents, j.workDays]).toEqual([0.5, 2030000, 203]);
    expect(j.rate * j.workDays).toBeCloseTo(20300, 6);
  });

  it('asks before loading another school\'s or another year\'s report', () => {
    const r = readJobAllocationRows(report([row({})]), P);
    expect(loadQuestion(r, P, 'FY2027')).toBeNull();
    expect(loadQuestion(r, P, 'FY2028')).toMatch(/for FY2027, not FY2028/);
    const other = readJobAllocationRows([['Another Charter School'], ...report([row({})]).slice(1)], P);
    expect(loadQuestion(other, P, 'FY2027')).toMatch(/This report is for Another Charter School/);
  });

  it('reads dates from serials, Dates and text', () => {
    expect([isoOf(ser('2026-07-24')), isoOf(new Date(Date.UTC(2026, 6, 24))), isoOf('7/24/2026'), isoOf(null)]).toEqual(['2026-07-24', '2026-07-24', '2026-07-24', '']);
  });
});

// Gilbert's real report (git-ignored): structure only, nothing about anyone is printed or kept.
const GSC = 'fixtures/gsc-employee-job-allocation-fy27.xlsx';
describe.skipIf(!fs.existsSync(GSC))('Gilbert Employee Job With Allocation Details report (fixture)', () => {
  it('has one Primary job per employee, percentages adding to 100 and Rate x Work Days = Salary', () => {
    const wb = XLSX.read(fs.readFileSync(GSC));
    const r = readJobAllocationRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }), P);
    expect(r.ok).toBe(true);
    expect(r.approvedFilter).toBe(true);
    expect(r.jobs.every((j) => j.checks.every((c) => c.level !== 'stop'))).toBe(true);
    expect(r.jobs.some((j) => j.lines.length > 1)).toBe(true);
    for (const n of employeeNames(r)) {
      const e = employeeJobs(r, n);
      expect(e.salaryJob, 'a Primary job').not.toBeNull();
    }
  });
});
