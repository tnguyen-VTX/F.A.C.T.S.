# Prorated Salary Calculator: a final payout read from the Employee Job With Allocation Details report

Status: **draft, not approved** (started 12/19/2026). No code until "Plan approved."

## The problem

At a final payout the employee's job already exists in AptaFund, with its salary, dates, FTE, hours, account codes and
stipends. Today that has to be typed again, or read from a contract filler or contract PDF. AptaFund's
**Employee Job With Allocation Details** report already holds all of it, one row per account code of each job.

## Decided so far

- **Final payouts only.** A new hire has no AptaFund job and no contract yet: the calculation is what builds the
  contract. New hires keep using the contract filler and the stipend filler (or typed values).
- **The report used:** Employee Job With Allocation Details (not the Employee Jobs Report), run with the **Primary**
  column added (the user's updated report, 12/19/2026; 16 columns). It has the same jobs, plus each account code's
  percentage where the Employee Jobs Report says "Multiple".
- **Paid YTD always comes from the Payment Distribution Summary.** The report's Allocated Amount is never used: it
  is not salary x percentage on many jobs, and what it means is not confirmed.
- **Stipends** are named `Stipend - [Designation]`.
- **Rows to jobs:** rows with the same employee, job name, designation, start date, end date and salary are one job.
  Its rows are its account codes, and their percentages must add up to 100 (99.99 from the report's rounding is
  accepted; the calculator's cent rounding puts the leftover on the largest line). Two stipends with the same
  designation but a different amount or dates are two stipends (this happens; the Employee Jobs Report tells them
  apart by Comment, which this report does not have).
- **Contract type** comes from the pair Job Name + Work Days, like the Master Positions report's Calendar + Contract
  Days pair: the first time a pair is seen the app suggests a contract type and the user confirms it; the match is
  saved in that school's Payroll setup and used from then on. Stipends follow the match of the employee's main job.
- **Work days are read from the report.** The job's Work Days is its contract days (the daily rate's divisor). The
  days worked to the last day are counted on the school's work calendar (Payroll setup). The report's Work Days is
  also checked against the calendar's count for the job's dates.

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

## Open questions

1. Which job is the salary job: the Primary job; when there are two Primary jobs, or the only one is Closed (proposed
   below, waiting for the user).
2. Closed and New jobs: shown, left out, or warned about.
3. Hourly jobs: left out of the final payout, or listed for information.
4. A job that ends early: its salary treated as a prorated total (the calculator's `salaryProrated`).
5. Where the report is dropped: its existing Load reports card (Payroll account codes), which then also offers its
   jobs at a final payout; and whether its employee rows are kept only in the open page unless saved.
6. Checks: the wrong school or year, a name matching two employees, the Payment Distribution Summary job that matches.
7. Tests: made-up rows in the report's layout; Gilbert's real file fixture-gated, structure only.
