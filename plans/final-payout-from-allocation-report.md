# Prorated Salary Calculator: a final payout read from the Employee Job With Allocation Details report

Status: **approved 12/19/2026; built 12/20/2026** (steps 1-7). RGS checked 12/20/2026 on the real report and summary; open: the penny check against AptaFund, once that final payout is keyed.

## The problem

At a final payout the employee's job already exists in AptaFund, with its salary, dates, FTE, hours, account codes and
stipends. Today that has to be typed again, or read from a contract filler or contract PDF. AptaFund's
**Employee Job With Allocation Details** report already holds all of it, one row per account code of each job.

## Who it is for

The business manager (and anyone in the business office) doing a final payout at any of the schools: RGS, Gilbert,
Cesar Chavez and the next ones. One report pulled from AptaFund replaces looking up and typing the contract and each
stipend.

## The solution in one paragraph

On a final payout, the user drops the school's Employee Job With Allocation Details report (Primary column, Approved
jobs only) and the Payment Distribution Summary, picks the employee and types the last day. The employee's Primary job
fills the contract; the stipends are added with one button; hourly jobs are left out. Earned to the last day is the
job's daily amount (Salary / Work Days) x work days worked, Paid YTD comes from the Payment Distribution Summary, and the
result is the one AptaFund final payout job for the total, as today.

## What varies by school (none of it in code)

The report's school name and cycle (checked), the school's account code layout (profile), the Job Name + Work Days to
contract type matches (each school's Payroll setup), the work calendars and pay schedule (Payroll setup), and the
stipend defaults (setup rules). Each school's saved report rows are kept under its own key; a report for another school
asks before loading.

## Fixed rules, not AI

Everything here is fixed rules: grouping rows into jobs, picking the Primary job, the daily amount, counting days on the
calendar, cents rounded once. No AI is used. The user confirms each new contract type match and picks when the report
is ambiguous.

## Risks and how they are handled

- A report run without Primary or the Approved filter: a missing column loads nothing; non-Approved rows are left out
  with a note.
- The wrong school or year: asks before loading.
- FTE counted twice: the daily amount comes from AptaFund's own Salary and Work Days, and a 0.5 FTE test proves it.
- A calendar that disagrees with the job's Work Days: a warning with both counts, before any number is trusted.
- Out-of-date reports: the Payment Distribution Summary's plan vs the report's Salary is compared and warned.
- Employee data in the browser: held only in the open page unless saved; saved rows pruned after 30 days.

## Decided so far

- **Final payouts only.** A new hire has no AptaFund job and no contract yet: the calculation is what builds the
  contract. New hires keep using the contract filler and the stipend filler (or typed values).
- **The report used:** Employee Job With Allocation Details (not the Employee Jobs Report), run with the **Primary**
  column added and the filter **Job Status starts with Approved** (the user's updated report, 12/19/2026; 16 columns;
  its parameter line reads `[Cycle Name]: "FY2027", [Job Status]: Starts With Approved`). It has the same jobs, plus each account code's
  percentage where the Employee Jobs Report says "Multiple".
- **Paid YTD always comes from the Payment Distribution Summary.** The report's Allocated Amount is never used: it
  is not salary x percentage on many jobs, and what it means is not confirmed.
- **Stipends** are named `Stipend - [Designation]`.
- **Rows to jobs:** rows with the same employee, job name, designation, start date, end date and salary are one job.
  Its rows are its account codes, and their percentages must add up to 100 (99.99 from the report's rounding is
  accepted; the calculator's cent rounding puts the leftover on the largest line). Two stipends with the same
  designation but a different amount or dates are two stipends (this happens; the Employee Jobs Report tells them
  apart by Comment, which this report does not have).
- **The salary job is the employee's Primary job.** With only Approved jobs in the report, every employee has exactly
  one (20 of 20 in Gilbert's file). If a file has none or two for the employee, the user picks from a list (job name,
  type, dates). A row whose Job Status is not Approved is left out, and the screen says the report should be run with
  the Approved filter; a parameter line without that filter gets the same note.
- **Hourly jobs are left out** (Job Type Hourly, main job or stipend): not listed, not in the total final payout.
- **Earned to the last day = Rate x work days worked; FTE is not applied again.** AptaFund's Salary for a job is the
  pro-rated salary for the job's dates with FTE already in it (Rate x Work Days = Salary), so the daily amount is
  Salary / Work Days, times the work days from the job's start to the last day on the work calendar, rounded once to
  the cent. Balance = earned - Paid YTD (Payment Distribution Summary) - dock. A job that started or ends mid-year
  needs nothing special. The printout says the salary came from the report, shows "Daily rate (Salary / Work Days)",
  and shows FTE for information only. Before the build is called done, one real past final payout is checked against
  AptaFund to the penny.
- **Where it goes in:** the Load reports card that takes this report today (Payroll account codes) does two things.
  The account codes go into the school profile as today (codes and job labels only). The employee jobs are held only
  in the open page, like the other employee reports, unless "Save this report in this browser" is ticked (parsed rows
  in IndexedDB per school and year, 30 days, Remove); the card says the report has names and pay. Prorated salary
  gets its own button for the report too. At a final payout a picker "Employee in the jobs report" fills the contract
  (salary and work days, dates, FTE, hours per day, account codes with percentages, contract type from its match) and
  offers "Add these N stipends" for the employee's stipends. Each field's source reads "from the jobs report", and the
  printout footer lists the report.
- **Contract type** comes from the pair Job Name + Work Days, like the Master Positions report's Calendar + Contract
  Days pair: the first time a pair is seen the app suggests a contract type and the user confirms it; the match is
  saved in that school's Payroll setup and used from then on. Stipends follow the match of the employee's main job.
- **Work days are read from the report.** The job's Work Days is its contract days (the daily rate's divisor). The
  days worked to the last day are counted on the school's work calendar (Payroll setup). The report's Work Days is
  also checked against the calendar's count for the job's dates.

## Checks (agreed 12/19/2026)

On load: another school's report or another fiscal year asks before loading; a report run without the Approved filter
gets a note and non-Approved rows are left out; a missing column (Primary, Salary, Work Days, Percentage (%), Account
Code) loads nothing and names the column.

On picking an employee: account percentages of a job not adding to 100 (99.99 accepted) is a stop; a code outside the
school's account code layout is a stop; no Primary job or two, or a name matching two employees, gives a picker; a Job
Name + Work Days pair not yet matched asks once; the work calendar's count for the job's dates differing from the
report's Work Days is a warning showing both; a last day before the job's start or after its end follows today's
checks.

Paid YTD: the Payment Distribution Summary salary job by name and stipend jobs by amount (today's matching); a summary
salary job whose plan differs from the report's Salary is a warning (one of the two reports is likely out of date).

## Seen in Gilbert's FY2027 report (structure only)

- Header row: Job Status, Display Name, Job Name, Designation, FTE, Hours Per Day, Allocated Amount, Percentage (%),
  Account Code, Rate, Salary, Start Date, End Date, Job Type, Work Days, Primary. Rate x Work Days = Salary on every
  salary job. Every row of one job has the same Primary value.
- Primary: Yes on one main job per employee for 21 of 22 employees; stipends are No. One employee has two Primary
  Yes jobs: an Approved salary job and a Closed salary job from an earlier position. One employee's only Primary job
  is Closed (with a New hourly job beside it).
- Job Status: Approved, Closed, New. Job Type: Salary, Hourly.
- One Job Name can have more than one day count (Educational Assistant: two counts), and stipends carry the day count
  and dates of the employee's main job.
- 3 of 22 employees have more than one non-stipend job: a salary job with an hourly one, a closed salary job with a
  new hourly one, and a current salary job with a closed one from an earlier position.
- A job can end early (a Teachers job with about half the days, ending in December): its salary is the job's total
  for its dates, not a full-year salary.

## How we prove it

1. Made-up tests in the report's layout (made-up people): a split account code, two stipends with the same designation,
   a 0.5 FTE job (FTE not applied twice), an hourly job left out, another school or year, percentages not adding to 100,
   no Primary job and two Primary jobs.
2. Gilbert's real report in `fixtures/` (git-ignored), fixture-gated, structure only: one Primary job per employee, every
   job's percentages add up to 100, Rate x Work Days = Salary.
3. **One real RGS final payout to the penny** (decided 12/19/2026): the user pulls RGS's report (Primary column, with
   the departed employee's job included, since it is now Closed), the Payment Distribution Summary, and AptaFund's final
   payout amount for that employee, all into `fixtures/`. A fixture-gated test reads that one employee's job (with an
   option that keeps Closed rows, used only by the test) and must match AptaFund's amount exactly. The build is not
   called done until it does. Nothing from those files is written into the repo.

## Build steps, smallest first

1. `lib/jobAllocationReport.js` (pure): read the report into jobs (rows grouped, percentages, Primary, status and
   type filters, school and cycle from the header lines) with its checks; tests with made-up rows.
2. The contract type match: Job Name + Work Days pairs, suggested and saved in the school's Payroll setup (beside
   `rules.positionCalendars`); tests.
3. The calculation for a contract read from a job: daily = Salary / Work Days, earned = daily x work days to the last
   day, FTE shown only; the calendar vs Work Days warning and the summary plan warning; tests incl. the 0.5 FTE case.
4. Load reports: the Payroll account codes card also keeps the jobs (page only unless saved, Remove, 30 days); tests.
5. Prorated salary: the "Employee in the jobs report" picker at a final payout, the contract filled with "from the jobs
   report" sources, "Add these N stipends", the printout's daily rate line and footer; UI tests.
6. Gilbert's report fixture-gated structure test; the RGS penny check once the user has put the files in `fixtures/`.
7. Docs (CLAUDE.md, How to use, the workflow notes, the checklist), the single file rebuilt and copied.

## How to explain it

To a director or an auditor: "When someone leaves, we no longer retype their contract. We pull AptaFund's own job
report, the calculator takes the job exactly as AptaFund holds it, counts the days worked on the school's calendar,
subtracts what AptaFund shows as paid, and prints one page with every source listed. The same steps work at every
school, and it was checked to the penny on a real payout."
