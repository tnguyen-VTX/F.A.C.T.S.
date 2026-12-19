// Job Name + Work Days -> contract type for jobs read from the Employee Job With Allocation Details report. Made-up data.
import { describe, it, expect } from 'vitest';
import { jobKey, jobPairs, savedJobTypes, setJobType, suggestJobType, typeForJob } from '../src/lib/jobTypes.js';

const setup = (o = {}) => ({
  contractTypes: [{ id: 't203', name: 'Teacher 203', declaredDays: 203 }, { id: 'ea198', name: 'EA 198', declaredDays: 198 }, { id: 'a208', name: 'Admin 208', declaredDays: 208 }, { id: 'a208b', name: 'Counselor 208', declaredDays: 208 }],
  positions: [{ title: 'Teacher', contractTypeId: 't203' }, { title: 'Educational Assistant', contractTypeId: '' }],
  rules: {}, ...o,
});
const job = (jobName, workDays, stipend = false) => ({ jobName, workDays, stipend, employee: 'Doe, Jane' });

describe('contract type from Job Name + Work Days', () => {
  it('lists the main jobs\' pairs once each, without names, stipends left out', () => {
    const pairs = jobPairs({ jobs: [job('Teachers', 203), job('Teachers', 203), job('Educational Assistant', 198), job('Educational Assistant', 203), job('Stipend', 203, true)] });
    expect(pairs).toEqual([
      { key: 'Teachers|203', jobName: 'Teachers', workDays: 203, jobs: 2 },
      { key: 'Educational Assistant|198', jobName: 'Educational Assistant', workDays: 198, jobs: 1 },
      { key: 'Educational Assistant|203', jobName: 'Educational Assistant', workDays: 203, jobs: 1 },
    ]);
    expect(JSON.stringify(pairs)).not.toMatch(/Doe/);
  });

  it('suggests by the school\'s position title first (plural or not), then a type of that name, then the one type with those days', () => {
    expect(suggestJobType(setup(), 'Teachers', 98.5)).toEqual({ id: 't203', how: 'position' }); // a job ending mid-year: its days say nothing
    expect(suggestJobType(setup(), 'Admin 208', 208)).toEqual({ id: 'a208', how: 'name' });
    expect(suggestJobType(setup(), 'Educational Assistant', 198)).toEqual({ id: 'ea198', how: 'days' }); // the position has no type
    expect(suggestJobType(setup(), 'Guidance Counselor', 208)).toBeNull(); // two 208-day types: not guessed
    expect(suggestJobType(setup({ rules: { dayAliases: { 199: 198 } } }), 'Educational Assistant', 199)).toEqual({ id: 'ea198', how: 'days' });
  });

  it('a confirmed pair wins and is kept in the setup; forgetting it goes back to the suggestion', () => {
    let s = setJobType(setup(), jobKey('Educational Assistant', 198), 't203');
    expect(s.rules.jobTypes).toEqual({ 'Educational Assistant|198': 't203' });
    expect(typeForJob(s, job('Educational Assistant', 198))).toEqual({ id: 't203', how: 'confirmed' });
    expect(setup().rules.jobTypes).toBeUndefined(); // the old setup is not changed
    s = setJobType(s, 'Educational Assistant|198', '');
    expect(typeForJob(s, job('Educational Assistant', 198))).toEqual({ id: 'ea198', how: 'days' });
  });

  it('a pair pointing to a removed contract type is not used and is listed to choose again', () => {
    const s = setJobType(setJobType(setup(), 'Guidance Counselor|208', 'gone'), 'Teachers|203', 't203');
    expect(typeForJob(s, job('Guidance Counselor', 208))).toBeNull();
    expect(savedJobTypes(s)).toEqual([
      { key: 'Guidance Counselor|208', jobName: 'Guidance Counselor', workDays: 208, typeId: 'gone', ok: false },
      { key: 'Teachers|203', jobName: 'Teachers', workDays: 203, typeId: 't203', ok: true },
    ]);
  });
});
