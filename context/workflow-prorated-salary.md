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
