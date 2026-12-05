# Prorated Salary Calculator

**Status: DRAFT, not approved.** Do not build until the user says "Plan approved."
Context notes behind this plan: `context/workflow-prorated-salary.md` (decisions, in the order they were made).

## 1. The problem

Prorating a salary for a new hire or a final payout is done in a per-employee workbook tab (RGS Prorated Salary Calculation, FY27).
The work is hand-set and easy to get wrong: calendar day counts live in colored Vertex42 calendars, the day count was once typed over
by hand (120 instead of 119, a $127.32 error), daily rates and per-check amounts are never rounded, the printed balloon was one cent
off what AptaFund shows, and every school needs its own copy of the calendars and pay schedule. The result is printed and given to
payroll, who key it into AptaFund (Add Employee Job, Approve, Payment Plan or Lump Sum).

## 2. Who it is for

Vertex business-office employees (several people), working for many charter schools. First school: Rio Gallinas School for Ecology
and the Arts (RGS). Then Cesar Chavez Community School, then Gilbert L. Sena Charter High School. Payroll staff receive the printed result.

## 3. The solution (what it does)

A tool that, for a school and fiscal year chosen by the user:

1. **New hire / rehire / mid-year start.** No contract exists yet; the tool produces the prorated contract amount.
   Inputs typed by the user: contract type (calendar), full-year full-time salary, FTE, hours per day, start date, end date
   (pre-filled with the contract type's last day, editable), optional stipends. A mid-year FTE or salary change is two segments
   (each with its own dates, salary, FTE) on one result.
2. **Final payout.** The employee leaves before the contract ends. Inputs: contract data (the school's contract filler spreadsheet row, an
   executed contract PDF with readable text, or typed values), the Payment Distribution Summary Report (Paid YTD), the last day worked, dock hours.
3. Shows a **result page** (printed or saved as PDF by the user; the PDF is the record): inputs with their sources, day counts by month, the
   calculation, the installment schedule, the **values to key into each AptaFund screen**, the distribution AptaFund should show afterward,
   and a checks list (stop / warn / OK).
4. Stipends and additional pay are included (rules in section 6).

Out of scope for the first version: saving calculations or any employee data; OCR of scanned contracts; ERB job category; the
Additional Services Authorization forms themselves; a shared server database of schools.

## 4. What varies by school (goes in the school's payroll setup, never in code)

Stored with the school profile, per fiscal year, as a **school setup file** that can be exported and imported (no employee data in it).

- **Contract types:** name, declared contract length (for example 190, 205, 225, 240), first day, last day, which pay calendar it uses
  (RGS: 190-day to 9-month, 205-day to 11-month, 225-day to 12-month, 240-day to Director), default hours per day, and the employee group name used in AptaFund.
- **Work calendar for each contract type:** a date list (date, day kind: instructional / non-instructional / closed, description). Weekends are not work days.
  The school's separate breaks-and-holidays calendar is a cross-check, not the source.
- **Pay schedule:** per period: number, From, Thru, benefit month, pay date, and which pay calendars are paid in it; the summer installment rows
  per pay calendar (paid on the balloon pay date); the holiday list used to set pay dates.
- **Anything else a school does differently** (pay frequency, no balloon, other contract names) is added as setup, not code.
- A school with no payroll setup stops with "no payroll setup for this school". It never uses another school's calendar.
- The file carries a school id, fiscal year and a format version so a Vertex-wide database of schools can replace the file later. People share the file through SharePoint.

## 5. The data

| Input | Where it comes from | Notes |
|---|---|---|
| Calendars, pay schedule | School setup file or upload of date lists / pay schedule Excel | Checked on upload; user confirms before saving. Messy older RGS pay-schedule tabs (text dates, extra rows) must be tolerated and shown back for confirmation |
| Contract data (final payout) | Contract filler spreadsheet (one row per employee) or executed contract PDF | Each school's column names mapped in its setup. Text PDFs read in the browser with each value shown beside its source line (`pdfText.js` approach). Scanned PDFs are not guessed at: the user types the values, marked "entered by hand" |
| Paid YTD | Payment Distribution Summary Report (Excel): one block per employee and job, rows per pay period | Paid YTD = sum of Actuals; checked against salary minus Remaining; "paid through" date shown |
| New hire values | Typed by the user | |
| Dock pay | Dock hours typed by the user | Hourly rate x hours |

**Privacy:** employee names, salaries and payroll data are used in the page only and are never saved (no localStorage, IndexedDB or backup). Real files stay out of the
repository (`*.xlsx`, `*.csv`, `*.pdf` are already git-ignored). Test fixtures use the trusted examples only when present.

## 6. The rules (fixed rules, no AI)

- **Work days** for a range = days on the assigned calendar with a work-day kind, start through end date, both counted. The calendar count wins; a typed override
  is allowed only as a visible, marked exception. A start date on a non-work day counts from the next work day, is stated on the page, and is marked.
- **Daily rate** = full-year full-time salary / the calendar's full contract days (always full-time; FTE is applied afterward).
  **Hourly rate** = daily rate / hours per day.
- **Pro-rated salary** = daily rate x work days x FTE (per segment, then summed). Daily rate is carried unrounded; the pro-rated salary and balance are rounded to cents once.
- **Balance to be paid** = pro-rated salary - Paid YTD - dock pay. **Stop:** Paid YTD greater than the pro-rated salary (compared in whole cents): flag for research; do not calculate around it.
- **Pay periods** (new hire, installment plan) = every period for the employee's pay calendar whose Thru >= start and From <= end, plus that calendar's summer installment rows.
  **Periods paid on the balloon** = the counted periods whose pay date is the balloon pay date. **Total checks** = periods - balloon periods + 1 (if any balloon).
- **Installments:** each = round(balance / periods, 2); the leftover cents go on the LAST installment (the balloon check), so the schedule adds up exactly to the balance.
  Test case: 17 periods, $891.22 each, balloon (5 periods) $4,456.09.
- **AptaFund new hire values:** Pay Period Begin Date = From of the first counted period; Number of Periods; Lump Sum/Balloon Date = Thru date of the last regular period (not the pay date); Balloon Payment Multiplier = periods paid on balloon.
- **Final payout:** the original job is closed and a NEW job holds only the balance. Values: begin date (original begin date), end date (last day), work days, Salary = balance, plan = Lump Sum, comment "Final Payout.",
  lump sum date = the Thru date of the period containing the last day (the whole balance is paid in that period), plus the employee's termination date. The Payment Distribution Summary is the backup for what was paid on the closed job.
- **Stipends:** One-time (lump sum) = paid in full in its pay period; if the last day falls before that period it is prorated and paid on the pay date of the period the last day is in. Continuous = same logic as the contract over the stipend's own dates. Hourly = paid as hours come in: information only, no balance.
- **Checks shown on every result:**
  - calendar total equals the declared contract length; every date classified; closures on weekdays; agreement with the school's breaks-and-holidays calendar (when loaded)
  - start and end inside the contract type's first and last day; start before end; dates from two sources shown side by side when they differ
  - contract days listed by month; override marked; for a final payout, tie to the payroll report's own contract days per period
  - employee and job matched exactly (ask when unsure); Paid YTD tie (Actuals vs salary minus Remaining); Paid YTD over pro-rated salary stops
  - daily rate formula shown and compared with the rate in the contract data and with salary / work days (the rate AptaFund derives)
  - assigned pay calendar compared with the employee group when the contract data gives it
  - negative balance (overpayment) stops; wrong or missing school / fiscal year setup stops

## 7. Accuracy: how we prove it

Tests (Vitest; data tests skip when the real files are absent):

1. RGS calendars from date lists reproduce the printed month counts and totals: 190-day 0/21/21/21/16/14/19/19/17/22/20/0 = 190; 205-day 5/21/21/21/16/14/19/20/17/22/20/9 = 205; 225-day 15/21/21/21/16/14/19/20/17/22/20/19 = 225; 240-day 19/21/21/21/17/20/20/20/19/22/20/20 = 240 (to be verified against the Template tab before locking).
2. The six trusted visible tabs of the workbook: two final payouts, a new hire, a rehire, a two-segment prorated case, the newest prorated new hire. Expected values come from their cached results; the newest case uses 119 days and 15,150.73, not the old typed 120.
3. The penny case: the unit test uses balance 15,150.73 (17 periods, 13 checks, $891.22 x 12 + balloon $4,456.09 = 15,150.73) as a rounding example; the corrected newest case is 16,346.84 (17 periods, $961.58 each, balloon $4,807.88).
4. Pay period counting against the FY27 pay schedule (17 periods for 11/16/2026 to 5/28/2027 on the 9-month calendar; 5 on the balloon).
5. Final payout lump sum lands in the period containing the last day (10/26/2026 in the 10/16-10/31 period); original-job / new-job values.
6. Payment Distribution Summary reader on the layout sample (blocks, multiple jobs, Paid YTD tie).
7. Stop and warn checks, one test each; "no payroll setup" and school separation; no employee data written to any storage.
8. A real test: one new hire and one final payout keyed into AptaFund, compared with the Payment Plan Distribution the tool predicted.

Where numbers do not tie, the result page says so and does not produce a clean printout.

## 8. Fixed rules vs. AI

Every calculation and check is a fixed rule. Reading a spreadsheet or the text of a PDF is also rule-based, and every value read is shown with its source for the user to confirm. No AI makes or suggests a financial decision.

## 9. Risks and how they are handled

| Risk | Handling |
|---|---|
| Wrong school or fiscal year | Setup is keyed by school and year; the result page names both; missing setup stops |
| Calendar wrong or incomplete | Declared-length check, month table beside the school's totals, cross-check against the breaks calendar |
| Wrong contract dates or day count | Source comparison, listed days, marked overrides |
| Wrong employee/job or stale Paid YTD | Exact match or ask; Actuals vs Remaining tie; paid-through date; Paid YTD over salary stops |
| Wrong daily rate | Formula and three-way comparison shown |
| Scanned or unreadable contract | Not guessed; typed entry marked as such |
| Employee data exposure | Nothing stored; fixtures git-ignored |
| Two people with different school setup versions | Versioned setup file with school id, year and a date; import shows a comparison |
| Printed number differs from AptaFund | Expected distribution on the page; rounding matches AptaFund (leftover cents on the last check) |

## 10. Build steps (smallest first; run tests after each)

1. Pure rules library `src/lib/prorate.js`: daily rate, work-day counting from a calendar, pro-rating, installments with leftover cents, balloon, final payout lump sum, stipend rules, checks. Tests against the six tabs and the penny case.
2. School payroll setup model in the profile (`src/lib/payrollSetup.js`): contract types, calendars (date lists), pay schedule, mapping, versioned setup file import/export, validation checks. Tests.
3. Readers: work calendar and pay schedule date-list/Excel readers (`src/lib/calendarFile.js`, `src/lib/paySchedule.js`); Payment Distribution Summary reader (`src/lib/paymentSummary.js`); contract filler reader and text-PDF reader reusing `pdfText.js`. Tests with layout samples.
4. Schools screen: payroll setup section (upload, review, confirm, export/import).
5. Prorated Salary screen (`src/views/prorated.js`): scenario pick, inputs, live results, checks, AptaFund value panels, expected distribution.
6. Result page and print/PDF layout (one page, school and employee on it, sources, marked overrides).
7. Suite page build `npm run build:prorate` / `dev:prorate` (`src/mode.js` mode `prorate`) sharing the browser storage and school profiles with the other suite pages; screen added to the full app.
8. RGS full setup from the real files; run the real AptaFund check (section 7, item 8).
9. Cesar Chavez, then Gilbert setup (needs their calendars and pay schedules); fix any place the design assumed RGS.
10. Update `CLAUDE.md`, `context/` and add the build checklist.

## 11. Rollout

RGS first (calendars, pay schedule, trusted examples, AptaFund screens all in hand). Each school after RGS means adding a setup, not changing code. Each new fiscal year: new calendar date lists and pay schedule (the FY23 to FY27 RGS tabs show how the layout drifts, so the readers must tolerate it). First month: run each calculation alongside the workbook and compare.

## 12. How to explain it

"Prorated contract amounts and final payouts used to come from a workbook with hand-set days. Now they come from the school's approved calendar, with a fixed and checked formula, and payroll gets one page that matches the AptaFund screens. Nothing about an employee is stored. It stops when something does not tie, such as an employee already paid more than they earned." Impact: fewer day-count and rounding errors, one method across schools, faster setup for each new school.

## 13. Open items to settle during the build

- Exact pay-calendar and balloon rules for a school that pays differently from RGS (needs Cesar Chavez and Gilbert setups).
- Where a typed override of work days is allowed and how it prints.
- Whether a negative balance (overpayment) should ever offer a repayment note on the page.
- Verify the calendar month counts in item 1 of section 7 against the Template tab.
- Whether the contract filler's FTE and multi-account-code columns need more than the first account code.
- ERB job category and saved calculations: later.

## Context files

`context/workflow-prorated-salary.md` (this feature). Existing: `context/schools/*.md` (school profiles; payroll setup to be added per school), `context/business-rules.md`.
