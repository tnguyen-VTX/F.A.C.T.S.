# Workflow: Prorated Salary Calculator (planning notes, draft)

Replaces the per-employee tabs of the RGS "Prorated Salary Calculation" workbook (FY27). Updated as the plan firms up.
Use made-up names and round numbers only; no real employee data in this file.

## Scenarios
- **New hire / mid-year start** (most common): pro-rated pay = daily rate x contract days from start date to end of contract; balance spread over remaining pay periods (or a balloon payment).
- **Final payout** (nearly as common): employee leaves before the contract ends; pro-rated pay = daily rate x contract days from contract start through last day worked, compared with Paid YTD and dock pay.
- Workbook tab names also show rehire, EA to long-term sub, and prorated; to confirm.

## Workbook calculation (from the RGS workbook)
- Daily rate = ROUND(full-year salary / contract days, 2); hourly = daily rate / hours per day.
- Pro-rated salary = daily rate x contract days worked (x FTE on some tabs).
- Balance to be paid = pro-rated salary - Paid YTD - dock pay (dock = hours x hourly rate).
- Balance split across remaining pay periods; balloon payment on the school's balloon pay date.

## Rules
- **Paid YTD comes from the Payment Distribution Summary Report.**
- **Paid YTD must never exceed pro-rated salary. If it does, flag it for research** (do not calculate around it). Compare in whole cents.

## School setup (decided so far)
- Each school defines its OWN named contract types and lengths (e.g. director/administrator longest, then admin staff, then teachers). Names and day counts are not fixed in code.
- Each contract type is a full work calendar of its own; an employee is assigned exactly one.
- Calendar days are tagged instructional / non-instructional (teachers have both).
- Source of truth for non-work days: a date list (date, description) of closures, holidays, breaks, non-instructional days. The school's separate calendar (breaks and holidays) is a cross-check.
- Pay schedule per school and year: period number, from, thru, benefit month, pay date, and which pay calendars (director, 12-month, 11-month, 9-month) are paid in each period; plus summer/balloon payroll dates and a holiday list used to move pay dates.
- Both calendars and pay schedules can be uploaded (RGS files are Excel; calendar day types are fill colors in a Vertex42 template, so a plain date list is preferred).

## Inputs (decided so far)
- Employee data: the school's **contract filler spreadsheet** (one row per employee: name, position, salary, hours/day, FTE, calendar, work days, start/end, first/last installment, # installments, account codes, job class) OR an **executed contract PDF**. PDFs are a mix of e-signed (text) and scanned (image). Text PDFs are read in the browser with each value shown beside its source; scans are NOT guessed at (user types the values, marked "entered by hand"). OCR is a possible later addition.
- **Payment Distribution Summary Report** (Excel): one block per employee/job (ordinal job ID, payment plan e.g. "Evenly Over N Periods - Balloon", type, category) with one row per pay period: pay date, payable days, contract days, expenditure (scheduled), actuals (paid), remaining. Paid YTD = sum of Actuals (cross-check: salary - Remaining). Its payable/contract days per period can be tied to the school calendar.
- Anything missing is typed in by hand.

## Scope change
- **Stipends and additional compensation are IN scope** (decided later in planning). Stipend sheet fields: description, rate, quantity, start/end, payout schedule (One-time, Continuous, Hourly), installment dates, own account code. Proration rules for each payout schedule: still to decide.

## Stipend rules (decided)
- **One-time (a.k.a. Lump Sum):** paid in full in one specific pay period. No proration.
- **Continuous:** follows the same payout as the contract (same daily-rate / proration / installment logic as base salary, over the stipend's own dates).
- **Hourly:** paid as hours come in. No proration and no balance owed; shown for information only.
- Still open: a one-time stipend whose pay period falls after the employee's last day (paid or not?).

## Known-right examples (decided)
- Hidden tabs in the RGS prorated workbook are obsolete; ignore them.
- Trusted examples = the six visible employee tabs: two final payouts, a new hire, a rehire, a two-segment prorated case (FTE change mid-year), and the most recent prorated new hire. Real files stay out of the repo (git-ignored); tests use them when present.
- Visible tabs do not round daily rate, pro-rated salary or per-installment amount. Rule for final cents: still to decide.
- Open: the newest prorated tab types 120 contract days by hand where its calendar count gives 119; which is right, and the inclusive-day rule, to be settled.
- Lump sum whose pay period is after the last day: prorated and paid on the pay date of the period containing the last day.
- Installments: every pay calendar totals 24; shorter calendars pay their summer installments together on the balloon date.

## Calculation rules (decided)
- Contract days come from the school's calendar for the assigned contract type (start through end date, closed days skipped). The calendar count wins; a hand-typed override is allowed only as a visible, marked exception. (The newest prorated tab typed 120 where the calendar said 119; 119 is correct.)
- Rounding: daily rate unrounded through the calculation; pro-rated salary and balance rounded to cents once at the end; each installment rounded to cents with leftover pennies on the LAST installment (the balloon check) so installments add up exactly to the balance. Verified against a sample payroll report: 19 regular installments + balloon = full salary to the penny, remainder on the balloon.

## Output and pay-period rules (from the updated workbook and its PDF)
- Output today: a printed one-page copy of the worksheet, given to payroll as support to enter into AptaFund. Shows employee/position, month-by-month day counts, annualized and pro-rated figures, Paid YTD, dock pay, balance, installments (pay periods, gross pay per check), balloon (pay calendar, balloon date, periods paid on balloon, balloon payment, total checks).
- Pay calendar is derived from the contract type through a per-school mapping (RGS: 190-day to 9-month, 205 to 11-month, 225 to 12-month, 240 to Director).
- Contract days = work days on the assigned calendar from start through end date, both ends counted.
- Pay periods = every period on the pay schedule overlapping the employee's start and end dates (Thru >= start and From <= end) for that pay calendar, plus that calendar's summer installment rows (paid on the balloon date). Total checks = periods - periods paid on balloon + 1.
- Expected test case (RGS, 190-day, 9-month, 11/16/2026 to 5/28/2027, salary 26,100, FTE 1): 119 days; pro-rated 15,150.73; 17 installments; 891.22 each; balloon date 6/10/2027 with 5 installments; 13 checks. The printed balloon 4,456.10 makes the checks total 15,150.74 (one cent over); under the rounding rule the balloon is 4,456.09.

## AptaFund steps for a new hire (from screenshots; layout only, no real data here)
1. **Add Employee Job** (General): Employee*, Job Name*, Job Type* (Salary), Primary (checkbox), Job Begin Date*, Job End Date*, FTE*, Hours Per Day*, Work Days (= contract days), Salary* (= pro-rated salary), Account Code (with Allocation button for splits), Contract Status/Date, Approved Date, Comment. Rate is blank for Salary jobs. Optional: Designation, Salary Schedule Name/Grade/Step. Buttons: Save, Save and Add, Cancel.
2. **Approve Job** (confirm dialog). Payroll fields are locked until the job is approved. After approval AptaFund assigns a position number.
3. **Payment Plan** (Payroll section): Payment Plan* = "Evenly Over N Periods - Balloon"; Pay Period Begin Date* (the From date of the first period to pay); Number of Periods* (= pay periods incl. summer installments; 17 in the test case); Lump Sum/Balloon Date* (the Thru date of the last regular period, e.g. 5/31/2027, not the pay date); Balloon Payment Multiplier (= periods paid on balloon; 5 in the test case). Plain "Evenly Over N Periods" needs only begin date and number of periods.
4. **Payment Plan Distribution** (read-only list per pay period: period, period end date, payable days, amount, contract days, amount, Paid/Unpaid). AptaFund's own rounding: regular periods 891.22, balloon period 4,456.09 (leftover cent on the balloon), which confirms the agreed rounding rule.
5. **Submit Job To Payroll**. Other buttons: Copy Job To, Close Job.
- The calculator output should therefore give payroll exactly these field values, plus the expected distribution to compare against what AptaFund shows. Open: the equivalent steps for a final payout.

## AptaFund steps for a final payout (from screenshots; layout only)
- The job shows: Job Begin Date, Job End Date = last day worked, Work Days = contract days (38 in the example), **Salary = the balance to be paid** (workbook: pro-rated salary minus Paid YTD minus dock pay; the example's 4,328.96 equals the final-payout tab's balance), Comment = "Final Payout.". Payroll section shows Job Payroll Status (Submitted), Employee Payroll Status (Paid). Extra buttons: Remove Job From Payroll, Close Job, Payment Plan, Payment Plan Distribution.
- **Payment Plan = "Lump Sum"** with a required Lump Sum/Balloon Date (the lump sum is not a series of installments).
- **Payment Plan Distribution** shows Totals To Date (Paid, Unencumbered, Undistributed, Remaining Salary) and one row per period (Payroll Period, End Date, Contract Days, Expenditure, Payable Days, Paycheck Amount, Status). The whole balance sits in ONE period, the one containing the last day (e.g. last day 10/26 sits in the period ending 10/31), status Paid; other periods show 0. This matches the rule: final payout is paid on the pay date of the period the last day falls in.
- Open: whether payroll edits the existing job (change end date, salary, plan) or adds a new job for the balance; what happens to amounts already paid.

## Final payout in AptaFund (confirmed by user)
- The ORIGINAL job is CLOSED (Job Status Closed) and a NEW job is created for the balance only (begin date = original begin date, end date = last day worked, work days = contract days to the last day, Salary = balance to be paid, plan = Lump Sum with a lump sum date = end date of the period containing the last day, comment "Final Payout."). AptaFund derives the rate from salary / work days.
- The employee record also gets a termination date (last day) and reason.
- The Payment Distribution Summary Report is the backup for what was paid on the closed job (that is where Paid YTD comes from).
- Employee record has an "Employee Group" (e.g. 9 Month) that matches the pay calendar name: the calculator can warn when the assigned pay calendar differs from the employee's group. An "ERB Job Category" custom field exists; out of scope for now.

## Records and privacy (decided)
- For now the PDF given to payroll is the record. The app stores NO employee names, salaries or payroll data: contract data, the Payment Distribution Summary and typed values are used in the page and discarded on close. Saved calculations may be added later.
- School setup (contract types, work calendars, closures, pay schedules, calendar-to-pay-calendar mapping) has no personal data and is saved per school and fiscal year in the browser, like school profiles.

## Placement and sharing (decided)
- Built as BOTH a screen in the full FACTS app and its own suite page (like the Journal Entry Maker: its own build, shared browser storage and school profiles).
- Users: Vertex employees (several people), not just the business manager.
- School setups are shared as a versioned **school setup file** (school id, fiscal year, contract types, calendars, closures, pay schedule, mappings; no employee data) that people exchange through SharePoint (import/export with the existing backup-style comparison). The file format is designed so a Vertex-wide database of schools can replace it later. Employee data never leaves the browser.

## Correction: inputs by scenario (decided)
- **New hire / mid-year start:** there is NO contract yet. The calculator produces the prorated amount to put on the contract. User supplies full-year (full-time) salary, FTE, contract type (calendar), start date, end date and hours per day. No upload is required for the contract.
- **Final payout:** contract data (filler spreadsheet or executed contract PDF) and the Payment Distribution Summary are uploaded; missing items typed in.
- **Daily rate** = full-year (full-time) salary / the calendar's full contract days, always; FTE is applied only afterward (days x daily rate x FTE).
- Worries to guard with visible checks: work calendar match, contract dates, contract days, Paid YTD, daily rate (see risk table in the plan).

## Rollout order and defaults (decided)
- Order: Rio Gallinas School for Ecology and the Arts (RGS) first, then Cesar Chavez Community School, then Gilbert L. Sena Charter High School. Their current profiles have no payroll setup yet; a school with no calendar/pay schedule gets a clear "no payroll setup" stop, never another school's data.
- New hire end date pre-fills with the contract type's last day (editable). A start date on a non-work day counts from the next work day, says so on the page, and is marked (default; to confirm).

## Build notes (step 1, 12/04/2026)
- `src/lib/prorate.js` built with tests. One period alone on the balloon pay date is a regular period (no balloon); a balloon needs 2+ periods on that date.
- DISCREPANCY to settle: the newest prorated tab (190-day calendar, 119 days) uses a typed daily rate of 127.3171 = 26,100 / 205, not 26,100 / 190 = 137.3684. The printed 15,150.73 and the AptaFund job use the 205 rate. All other trusted tabs divide by their calendar's days. RESOLVED by the user: 190 is correct. Corrected case: daily rate 137.3684, 119 days, pro-rated 16,346.84, 17 installments of 961.58, balloon (5 periods) 4,807.88. The earlier 15,150.73 (workbook, PDF, AptaFund job) was understated by 1,196.11. The expected test case earlier in this file (15,150.73 / 891.22 / 4,456.09) is the rounding example only.

## Calendar workbook conventions (decided 12/05/2026)
- Closed days and holidays use ONE color across all tabs. The reader warns when two colors in a workbook are confirmed as the same kind, or when a legend swatch differs from the color its days actually use (the PD gold #FFC000 vs the legend's orange). Day colors are always confirmed by the user before use, and each month is tied to the sheet's typed instructional / non-instructional counts.
- The FY2027 190-day tab did not color 5/31 (Memorial Day) as closed: 19 instructional days from colors vs 18 typed. User will fix the workbook; the test expects a clean tie once the corrected file is in `fixtures/rgs-work-calendars-fy2027.xlsx`.

## Everything varies by school (user, step 3 review)
Each school has its own work calendars and color coding, number of contract / work / instructional / non-instructional days, contract and stipend fillers, and contract wording and format. So nothing RGS-specific may live in code. Where each piece goes:
- Calendar colors and day counts: confirmed per upload and stored in the school's payroll setup (already so).
- Filler headers: the school's setup names the header for each field (`columns` option of `readContractFiller` / `readStipendFiller`, `suggestColumns` shows what matched). RGS names are only the first guess.
- Contract PDF wording and layout: `contractPdf.js` knows only the RGS Certified Employee Contract and Additional Services form. Another school's wording reads as "unknown" and is typed in; per-school patterns come later, from a real contract of that school. Scans stay hand-typed.
- Pay calendars, contract-type mapping and balloon rules: from the school's pay schedule and setup.

## Manual calendar route (user, step 4)
A school may have no work calendar file to upload. The Payroll setup screen therefore has a manual route: (1) a downloadable blank calendar template (`lib/calendarTemplate.js`): a Contract types tab (name, contract days, hours per day, pay calendar) and one tab per type with a row per weekday of the fiscal year, Kind = Instructional / Non-instructional / Admin / Closed and a Note; filled in and opened on the screen, it is checked like any calendar (weekends, duplicates, blank or unknown kinds and missing weekdays are reported, nothing guessed; work days must equal the declared contract days). (2) on-screen: add a contract type (every weekday starts instructional) and mark single days or date ranges (Winter Break, PD week, Labor Day) with a kind and a note. The same template, pre-filled with the school's current calendars, can be downloaded to edit offline.

## Manual route for contracts (user, step 4)
Like the calendar, the contract has a manual path when there is nothing to upload. One contract record (`lib/contractRecord.js`) holds the fields (name, position, contract type, FULL-YEAR salary, FTE, contract start and end, contract days, hours per day, installments, first installment, account codes with percents) and remembers each field's source: typed by hand, the school's filler, or a text PDF. Typed fields print as "entered by hand". Checks stop on: no name, no full-year salary, FTE outside 0 to 1, no or unknown contract type, missing or reversed dates, account percents not adding to 100; they warn on dates outside the contract type's window, contract days that differ from the setup's, and a code outside the school's layout. A PDF never supplies the full-year salary (it states the prorated one); a filler's Calendar label only suggests a contract type, the user confirms. The Payroll setup screen downloads a blank contract filler or stipend filler (the school's own header names where set). The Prorated Salary screen (step 5) has the same fields as a typed form.


## AptaFund payment schedules (user, 12/7/2026)

AptaFund has three: **Lump Sum**, **Paid Evenly over N Periods**, and **Paid Evenly over N Periods with Balloon date**. Balloon dates exist only on some schools' pay calendars: a calendar has a balloon only when 2 or more of its periods share the balloon pay date. RGS's Director/240-day calendar has none, so it is paid evenly over N periods (the workbook's Henry tab counts one of the 13 as a balloon; the engine does not, same dollars). `planName()` in `proratedCalc.js` picks the schedule: 1 period = Lump Sum; balloon periods > 0 = Balloon; else Evenly. A final payout is always Lump Sum.

A balloon means the summer payrolls are all paid on the last pay date (the balloon date). The undated summer rows count toward a contract only when it runs into the calendar's last dated period (`payPlan` in `prorate.js`); a contract that ends earlier, such as one ending in August, is paid evenly with no balloon.

## Pay schedule is per school (user, 12/7/2026)

RGS: every pay calendar has 24 periods per the FY27 Pay Schedule (dated rows, plus undated summer rows on the 9, 11 and 225-day calendars), paid semi-monthly on the 10th and 25th, or the business day before when that is a weekend or holiday. Other schools have other periods and pay dates, so none of this is in code: the schedule comes from the school's pay schedule file and the optional pay rule on the Payroll setup screen (`paySchedule.rule`: periods per calendar, pay days of the month; `payRuleChecks`). A date that breaks the rule is a warning (RGS's 12/18/2026 Christmas-week date is flagged as a known exception), never a stop. Exceptions (`rule.exceptions`: date + note, e.g. the last day of school before winter break) are accepted as they are.

## A second school's workbook (the "GSC" file, 12/7/2026)

Reference file `fixtures/gsc-prorated-salary-fy27.xlsm` (git-ignored). Its employee tabs say Cesar Chavez Community School and use FY25 dates; its calendar tabs (Director, Admin, Teacher) and pay schedule are titled Gilbert L. Sena High School. Differences from RGS that the tool must take from the school's setup, not from code:
- **Pay schedule layout:** columns Payroll Period / Period Begin Date / Period End Date / Pay Date / Work Days / one 1-flag column per pay calendar (the reader now finds these by name). Biweekly: 29 rows, three pay calendars with staggered starts (Director 7/1, Admin 7/20, Teacher 7/24) of 26 periods each; pay date = the Friday a week after the period ends; late-June rows are paid in July and August ("Process earlier"); no balloon date; the holiday list is an external link, so it is not in the file.
- **Daily rate rounded to cents** (`ROUND(salary / contract days, 2)`), then multiplied by the days: setup option `rules.roundDailyRate` (off for RGS).
- **Dock pay typed in dollars** (3,022.16), not hours; contract days typed per tab (one tab typed 186 where the calendar total is 198). Not built yet.
- Calendar colors mean different things per tab (yellow on Admin/Teacher July = before the group's contract starts). A date is now a school closure only when every calendar marks it closed.

## The FY27 Closures tab (12/7/2026)

Both schools' pay schedule workbooks now carry an "FY27 Closures" tab (date, name); the reader accepts "Holidays" or "Closures". RGS: 12 school-wide closures. GSC: the same 12 plus 38 rows named "School Closed/Holiday (Teacher)": a name ending in "(Group)" is a closure for that group only. It is kept with its group, checked only against the matching contract type's calendar (name, id, pay calendar or employee group), and is not a school closure or a pay-date holiday. Checking the GSC calendars against it flags real calendar questions: Director has 7/3 and 6/18 as work days, and Admin and Teacher have 5/31 (Memorial Day) as a work day.

## Positions and contract types (user, 12/9/2026)

Certain positions have certain contract types, and a contract type is assigned a work calendar (and a pay calendar and hours). The school's setup holds that list (`positions`: title -> contract type); the calculator takes the employee name, position, work calendar (the contract type, changeable for one employee), date ranges and salary info. Some calendars and positions have different numbers of work days: the manual calendar setup must ask for them per contract type when no work calendar file is uploaded (to build; the user will raise the questions then). GSC's real calendars: Director 234 work days; Admin and Teacher header says 191 but the colors count 208 (typed side panel 199 and 203), to resolve at that time.

## A third school's workbook, CCC (12/2026)

Reference file `fixtures/ccc-prorated-salary-fy27.xlsm` (git-ignored; Cesar Chavez Community School). Pay schedule tab is named "FY27 Pay Periods" (the reader now accepts "Pay Schedule" or "Pay Periods"): `#`, From, Thru, Pay Date, then one 1-flag column per pay calendar (Admin, Teachers/Ancillary), 26 rows, 24 periods each, semi-monthly on the 10th and 25th (matches the 24 / 10, 25 pay rule with no warnings), no balloon, 14 holidays on "FY27 Holidays". Work calendars are tabs "198-day" and "218-day". The employee tabs pick the calendar in a "Pay Calendar" cell and do not round the daily rate. Open: the calendars leave weekdays outside the contract (before the first PD day, after the last day, 6/9) uncolored, so the colors count 232 work days where the tabs say 198 and 218; the contract type's first and last day need to be applied (mark the days outside the window as not work days). The 218-day header still says "191 Total" (stale label).

## CCC calendar: gray "outside the contract" days (theme colors)
The newer CCC workbook marks days outside a contract with a gray fill that Excel stores as a theme color plus a tint, with no plain RGB. `calendarFile.js` now works the RGB out from the workbook's theme (`rgbOf` with the theme palette and Excel's tint), so the gray (D9D9D9) shows up as its own color to confirm. Confirm it as a closed / not-a-work-day kind. With that, the CCC 218-day tab counts 218 work days. The 198-day tab counts 200 (2 over) and still needs a look.
The 198-day gap was the two "Administrative Contract Days" (Fri 7/10/2026 and Fri 6/25/2027): they count for the 218-day (administrator) contract but not for the 198-day teacher contract. Each contract type now has an "Admin days count" box (`adminDays`). When off, the calendar keeps those days as closed days marked `adminOnly` (never counted as school closures) and the box turns them back on. On import the box is proposed off when that is what makes the work-day count equal the declared days.
Pay-only holidays: a holiday in the pay schedule list can be marked "School is open" (`payOnly`). It still moves pay dates to the business day before, but is not a school closure, so it no longer triggers "closure is a work day". CCC: Veterans Day (11/11/2026) and Juneteenth (6/18/2027) are work days; mark them on the Payroll setup screen under Pay schedule > Holidays.
Manual calendar setup (no calendar file): adding a contract type by hand now asks the school-specific questions up front: contract days, first and last day, hours per day, pay calendar, and whether to start with the school's closure list closed (group-only closures apply only to the matching type). Days outside the first/last day are not on the calendar. The message after adding says how many days are still to mark to reach the contract days. Different positions and calendars with different work-day counts are separate contract types.
Any school, no files: the manual route holds nothing school-specific. A contract type chooses its own days of the week (a four-day school leaves Friday off), first/last day, contract days, hours and pay calendar. The pay schedule can be entered by hand: name the pay calendars, then paste one period per line (start, end, pay date; a line with only a pay date is an undated summer row) or give an even length (7, 14 days) with the first start and pay date; holidays and group-only closures are added or removed in a list. Pay dates that fall on a weekend or holiday are the school's to correct (the optional pay rule only warns). Monthly (not weekly-based) schedules go in by pasting.
Different days off per calendar: each contract type has its own calendar. After a file is read, "Where the calendars differ" lists every weekday that is a work day for some types and a day off for others, and a press on a cell flips that day for that type (recorded "changed by hand"). "Mark days by hand" also takes "All contract types". By hand with no file, each new type has its own window, days of the week and closure list.
GSC check (12/18/2026): the calendar file has 5/31/2027 closed for Director, Admin and Teacher. The workbook's Closures tab still lists 5/24/2027 as "School Closed/Holiday (Teacher)", so the only closure warning left on Teacher is that row; remove it from the holiday list on Payroll setup or fix the tab. GSC pay calendars (Director, Admin, Teacher) match the contract type names and are assigned automatically.
E-signed contract PDFs: the audit trail ("Document e-signed by NAME ... Signature Date") gives the signers (the signer matching the employee name is the employee, any other is the director), and a job title that wraps around the account row is put back together. A real RGS new hire (signed contract and two continuous stipend forms, kept out of the repo) agrees with the calculator: 137 working days, 13 equal installments on the Director calendar, the first on the last school day before winter break (an exception to the 10th/25th rule), and the continuous stipends prorated over the 240-day contract.
School profile additions (12/2026): `abbrev` is the school's abbreviation (RGS, GSC, CCC) and starts the BAR upload and printout file names; `positions` [{title, code}] is the school's position list, typed or read from an AptaFund Master Position report (`lib/positionReport.js`; the header row is found by name, Name or Position or Title, plus Prefix as the code; the real RGS Master Positions report also gives status, type, FTE, hours, contract days and calendar, kept on each position). Payroll setup's Positions panel can add the school's positions and map each to a contract type per year; any position can still be typed on the Prorated salary screen. The AptaFund "Lump Sum/Balloon Date" is a per-school rule in the pay schedule (`rules.balloonDate`: end of the last regular period (default, RGS 5/31), the balloon pay date, or a set month/day).
Positions (12/18/2026): a position can have its own hours per day (Payroll setup > Positions; copied from the Master Positions report when the school's positions are added); choosing it on the Prorated salary screen fills the Hours per day box unless the hours were typed by hand. The report's contract days can differ from a calendar's declared days (RGS prints 191 for its 190-day calendar), so Payroll setup has a "contract days that mean another count" setting (`rules.dayAliases`, typed as 191=190) used when positions are matched to contract types. The Prorated salary screen now reads the saved setup each time it opens, so edits made on Payroll setup show up.
Stipends are their own AptaFund jobs that must not count as positions: every stipend line now shows FTE 0 and 0.10 hours per day (on the screen and the printout); a school's setup can override with `rules.stipendFte` and `rules.stipendHoursPerDay`. A position titled "Stipend" added from the school's list gets 0.10 hours per day (the Master Positions report prints the same).
Final payout against a real Payment Distribution Summary (RGS, kept out of the repo): AptaFund's own "Contract Days" per pay period matched the RGS 190-day calendar in every period up to the term date when the job's start date was the one AptaFund held, and differed in the first period when the contract's typed start date was two days later. The calculator now compares those report days with the calendar for every pay period up to the last day (warning `report-days`, naming the periods). When Paid YTD is more than the pro-rated salary (a regular payment dated on or after the last day has already gone out), the stop states both amounts and the difference; nothing is owed and the overpayment is researched.
A contract signed mid-year states a prorated salary, not a full-year one. The contract record has "The salary is the contract's prorated total" (`salaryProrated`): the daily rate is that total over the work days from the contract's first to last day (so the full-year equivalent is total x calendar days / contract days), a new hire then reproduces the contract total, and a final payout earns that daily rate for the days worked. A warning offers the box when the salary typed equals the contract's own stated prorated salary. Checked on a real RGS mid-year contract (kept out of the repo): the contract's work-day count equals the calendar count from the contract's printed start date, the new-hire calculation gives the contract total and its installment count, and AptaFund's per-period contract days agree; a start date two days later gives a different count.

## Step 9: Cesar Chavez setup check (12/2026)
Built from the school's own workbook (calendars and "FY27 Pay Periods"), as the Payroll setup screen does. Result: 198-day = 198 work days and 218-day = 218 (admin days only on the 218), 24 semi-monthly periods, no balloon. What the screen cannot know and the user sets: gray D9D9D9 = closed (outside the contract), the pay calendars (Admin -> 218-day, Teachers/Ancillary -> 198-day; the names differ so they do not auto-assign), hours per day (the workbook has none), and "School is open" on Veterans Day (11/11/2026) and Juneteenth (6/18/2027). With those, made-up new hires on both types calculate with no stops (198-day full year: 21 periods, no balloon). Fixed: the "no balloon pay date" warning no longer appears for a school with no summer pay rows.

## Step 9: Gilbert setup check (12/2026)
Built from the school's calendar file and its pay schedule/closures workbook. The three colors (closed, admin, professional development) are suggested right; the pay calendars Director, Admin and Teacher auto-assign by name; no balloon. Work days: Director 234, Admin 208, Teacher 208 (the header's "191" is not what the colors count; no declared days are in the file, so type them if the school wants the check). Made-up new hires on all three types calculate with no stops (Director full year 26 periods; Admin 24; Teacher 23). Left for the school to settle, not code: the Director calendar has 7/3/2026 and 6/18/2027 as work days while the closure list says closed, the Teacher closure list still has the 5/24/2027 row (Memorial Day is 5/31), and hours per day are not in the files.

## Stipend job FTE and hours (12/18/2026)
The stipend filler may carry "CY FTE" and "Hours/Day" (blank template columns added); the reader keeps them as `fte` and `jobHours`. Each stipend row on the Prorated salary screen has Job FTE and Job hours/day boxes (placeholder = the school's default, 0 and 0.10). A typed or filler value wins; blank uses `rules.stipendFte` / `rules.stipendHoursPerDay`, else 0 and 0.10. The printout and AptaFund job text show the value used. Hourly stipends still use the contract's hours for the estimate.

## New-hire check against AptaFund (12/18/2026, RGS)
The Payment Distribution Summary shows the plan AptaFund holds for a job, so any job keyed as a new hire is a real AptaFund result to compare with. Two RGS jobs were run through the calculator on the real RGS setup: (1) a full-year 190-day employee starting 8/3/2026 and (2) a mid-year hire whose contract salary is already a prorated total (start 10/26/2026). Both reproduce AptaFund exactly: the job total, the number of periods (24 with the summer rows; 19), the amount of every regular installment, the balloon amount on its pay date, and the contract days per period. Other start dates (8/4, 8/5, 8/10) do not match, so the first job really started 8/3. Not yet checked: a school other than RGS, and a hire keyed with a dock or a second FTE segment.

## CCC final payout check against AptaFund (12/18/2026)
A real CCC mid-year hire (198-day calendar, contract salary already a prorated total, a continuous stipend on a separate form) was run against its AptaFund Payment Distribution Summary. The contract's prorated salary matched the calculator (full-year salary x work days / calendar days). AptaFund's payment plan did not match until a school rule was added: **CCC pays a contract over every pay period from the start through the end of the pay schedule**, including the summer pay dates after the contract ends, not only the periods inside the contract dates. Setup rule `rules.payThroughSchedule` (checkbox on Payroll setup: "Pay a contract over every pay period through the end of the pay schedule"; `payPlan(..., { through })`); RGS leaves it off. With it on, the number of installments, the installment amount, the last installment (leftover cents) and the contract days per period all match the report, for the salary job and the stipend job. The contract text's installment count differs by one from what AptaFund holds (the wording is the template's); AptaFund's count follows the first pay date. The stipend job's AptaFund total is the form's whole-dollar amount, a few cents different from the contract's computed figure.
Final payout (a sample term date, employee still employed): earned = full-year salary / calendar days x work days to the last day; balance = earned - Paid YTD from the report; Lump Sum, comment "Final Payout.", lump sum date = end of the pay period holding the last day, pay date the next pay date. New: a continuous stipend at a final payout takes "Paid so far" (typed; the screen lists the report's stipend jobs) and pays earned minus paid, with a stop when more was paid than earned. A pay date that falls between the report's run date and the final payout pays a regular installment unless the job is closed first, and that payment reduces the balance.
