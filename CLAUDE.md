# FACTS web app

FACTS (Financial Analysis & Control Tracking System) is a web app for a business manager serving several
New Mexico charter schools. It replaces the Excel workbooks used to track fund budgets, spending, journal
entries, budget adjustment requests (BARs), requests for reimbursement (RfRs), cash receipts, and capital
outlay projects. Anything that varies by school (district/parent code, account code format, report layouts,
funds, contacts) belongs in a school profile, never in code. One school's data must never mix with another's.
The current fiscal year is FY2027 (7/1/2026 to 6/30/2027).

## Planning

When I ask to plan a feature, read PLANNING_PARTNER.md and follow it. Draft plans live in `plans/`.
Do not write code until I say "Plan approved."

## How it works today (v0.1)

Version 0.1 was built from the Gilbert L. Sena Charter High School workbook and assumes its 6-segment account
codes. Other schools (e.g. Cesar Chavez Community School, 7-segment codes) need school profiles before they work.

The user drops the FACTS workbook (.xlsx) into the page. Everything is parsed **in the browser** with
SheetJS; nothing is uploaded. The last workbook is cached in IndexedDB. User-entered data (JE list, BAR
settings and notes) lives in `localStorage` under `facts.v1`, keyed by fiscal cycle (e.g. `FY2027`).

The app reads only these five raw sheets. Every pivot, slicer, and formula in the workbook is rebuilt in code.

| Sheet | Source system export | Parser | Used by |
|---|---|---|---|
| Account Summary Report | Account Summary, subtotaled by Fund, Function | `parseASR` | Budget by fund, BAR Builder |
| Fund Audit Report | Fund audit / transaction detail (table `Fund`) | `parseFA` | Transactions, Journal entries |
| RfR Summary Report | RfR summary (table `Table3`) | `parseRfR` | Reimbursements |
| Cash Receipts Journal Report | Cash receipts journal (table `Table1`) | `parseCR` | Cash receipts, Reimbursements |
| Capital Outlay Projects | Hand-maintained | `parseCap` | Capital outlay |

### Workbook sheet to screen mapping

- **Account Summary Report** side panel (fund subtotals, % Expensed / % Planned / % Encumbrance) → `views/budget.js`
- **Fund Audit Detail** pivot + slicers (Fund, Function, Object, Job Class, Program, Name, Detail) → `views/transactions.js`
- **JE Worksheet** pivot (Job Class filter; Account > Detail > Date; manual "Reclass" notes) → `views/journal.js`
- **BAR Worksheet** (share of a fund's lines × BAR amount, `ROUND(...,0)`, Transfer vs Increase) → `views/bar.js`
- **RfR Tracker** (monthly COUNTIFS/SUMIF by PeriodDateTo; cash received per RfR fund, objects `4*`) → `views/reimbursements.js`
- **Cash Receipts Pivot Table** (Fund > TransactionDate, sum of CreditAmount) → `views/cashReceipts.js`
- **Capital Outlay Projects** → `views/capitalOutlay.js`

## Schools and profiles (added after v0.1)

Everything that varies by school lives in a profile (`src/lib/profile.js`), edited on the Schools screen. The active
school is chosen in the sidebar. User entries (`S()`) are keyed `<school id>/<cycle>`; v0.1 data keyed by cycle alone is
migrated to Gilbert on first read. The cached workbook is stored per school (`workbook:<id>` in IndexedDB), so switching
schools never shows another school's file. Parsers take a profile; with none they use the Gilbert 6-segment default.
The OBMS upload location is 3 digits (spec v2.1.4); each profile's `locationRule` says how to derive it and is marked
unconfirmed until checked against an accepted upload (the PED school directory, `src/data/nm-schools.json`, agrees for the two schools seen: location segment = district code + Location ID). The Schools screen can search that directory to fill the district code and PED location ID(s); a BAR line at another location gets a warning. See `plans/` and `context/` for the approved plans, OBMS formats and
business rules, and `plans/build-checklist.md` for build progress.

## Load reports (added after v0.1)

The Load reports screen takes the AptaFund Account Summary (.xlsx) and Fund Audit (.csv) one file at a time, for the
selected school and fiscal year. Each file is checked before it loads (`lib/reportCheck.js`): a wrong school or a layout
that does not fit the school's account code stops it; a wrong year, a short date range, a filtered report or a Fund Audit
that does not tie to the Account Summary (fund by fund) asks the user to confirm. Some Fund Audit exports (Gilbert's) have zero in every Budget row: then only actuals and encumbrances are tied out and the Transactions screen hides Budget and Available. The v0.1 whole-workbook import is still
available under "Or load the whole FACTS workbook". The Fund Audit CSV has no Src column, so Source is derived from the
Number prefix and Detail (`deriveSource` in `lib/parse.js`: Reg → PR payroll register, Inv → IN invoice, Rec → RF fee within
a cash receipt, `J/E:` → JE, otherwise EN encumbrance). Report cycle `FY26-27` and `FY2027` both mean fiscal year 2027.
Accepted reports are kept as parsed rows (not the original file) in IndexedDB under `rpt:<school>:<fy>:<kind>:<time>`; the newest
of each kind is restored on reload, and loads older than 30 days are pruned (`lib/reportStore.js`). The Load reports screen lists earlier loads (30 days) for the school and year, and "Use this load" makes one current.
Real exports go in `fixtures/` (git-ignored: `*.xlsx`, `*.csv`); tests that use them are skipped when absent.

## BAR logic (added after v0.1; screen: BAR Builder)

`barLogic.js` finds deficits (a function within a fund whose subtotal Available is negative) and builds a balanced transfer:
over-budget lines first, then donors from other functions of the same fund. OBMS rejects a Transfer between functions of one series (first digit; `Same Func Xfer`) but accepts the same move as a Maintenance BAR, so a Transfer takes donors from other series only (`kind: 'T'`) and "Build a maintenance BAR" takes same-series donors (`kind: 'M'`). There is no object rule on Transfer and
Maintenance BARs. A function never gives more than its Available. One Transfer BAR can cover several over-budget functions of a fund (one button, "Build one transfer BAR for all N functions" or "Build one maintenance BAR for all N functions" following the BAR type picked under Start a BAR; or "Add to this transfer" on a row): `buildCombined` builds them one after the other on the Account Summary as changed by the lines so far (`applyBarLines`), so a donor line never gives more than its room across the whole BAR, functions that receive never give, no donor may be in the series (first digit) of ANY receiving function of the BAR (OBMS checks the BAR as a whole), and a repeated account line is merged (`mergeLines`). "Add to this transfer" plans all the receiving functions again when an existing donor is in the new function's series. Salary lines move with their benefits: when the school's profile lists `salaryBenefits` (Gilbert starts with ERA 52111 18.15%, RHC 52112 2%, FICA 52210 6.2%, Medicare 52220 1.45% on 51100 and 51300), a donor salary line and its benefit lines (same function, program, location, job class) give together as one package that adds up to the amount, sized so every line stays within its room (`donorUnits`, `splitPackage` in `barLogic.js`; the rounding difference goes on the salary line); a receiving salary line brings its benefit lines the same way. Flat and premium benefits (52311-52315, 52312, 52500, 52720) are not moved. `bar.js` checks a BAR before download: balance by type,
code layout, one fund, every line against the PED UCOA (a line not in the PED Chart Line Listing is a Stop, because OBMS rejects it as an "Invalid COA Line"; one missing from the school's AptaFund chart is a warning; the PED UCOA ships with the app as `src/data/ped-chart.json` (the packed FY2027 expenditure chart from the Account Code Advisor's `tools/pack-chart.js`, lazy loaded; `lib/pedChart.js`), so the check works with nothing loaded; revenue strings (object 4xxxx) are not in it and are not judged; a listing the user loads wins for its funds, and for another fiscal year only a loaded listing is used; the school's chart and an optional newer listing are loaded on the BAR Builder under "Account checks (UCOA)" and shared with the Journal Entry Maker, `views/coaChecks.js`), never over budget, flowthrough fields, justification and contact limits. Amounts are whole dollars. Lines are added one box per section of the school's account code (the profile's segments; an extra tail segment is the "Optional code"), which keep their values after Add line so the next line can change one section; or paste rows of `code<tab>amount` (negatives in parentheses fine, a code alone gets 0) under "Or paste several lines" (`parsePastedLines` in `lib/bar.js`): rows that do not fit the layout stay in the box with the reason. "Undo last add" takes off the lines of the last add (one or many) without touching others; "Redo" puts them back (a new add clears redo). Salary lines (profile `fteObjects`, default `511`) get a Line FTE box; the FTE adj is amount / the line's budget (or its actuals + encumbrances when it has no budget) x Line FTE (`suggestFte`; with no Line FTE typed the line is taken as 1.0 FTE, so the suggestion is the share of the budget that moves, and the note says so), a negative FTE adj (money moving off a line) counts as an FTE, only a blank or zero one is missing; a blank contact first or last name (middle is optional) or a blank justification gets a warning and a red outline on the field; and a salary line with no FTE gets a warning because OBMS rejected them ("Missing projected FTE"). A salary line with no FTE gets its FTE box outlined in red (award letter rows and the draft), and building from an award letter or downloading asks first. "Open a BAR file (.csv)" (`lib/barImport.js`) reads an OBMS upload file back into an editable draft (account codes rebuilt from the district and the 3-digit location; a file for another district is refused; the unchanged file reproduces byte for byte apart from FTE shown to 4 decimals). Saved BARs live in `S().bars` (school and year); a BAR is frozen once it reaches an OBMS status (Uploaded - Staging Validated or later; statuses use OBMS's own action names).
"Start from an award letter" (`views/awardPanel.js`) reads a PDF (or pasted text) in the browser (APS allocation-letter tables incl. Planning/Increase BAR/Final Award columns, PED's SEG BAR memo row for the school, an agreement's "not to exceed" amount, a state memo that lists every school's allocation with the revenue code in its header: only this school's row, by name or district and location), suggests an IB, Increase or Decrease BAR's values with the text each came from (several revenue lines allowed; expenditure lines start as a split of the award over the fund's existing budget when the Account Summary is loaded), and builds the BAR after the user confirms; the revenue object is remembered per fund on the profile (`awardRevenue`) and the Account Summary is not needed. Real award letters are git-ignored (`*.pdf`).
The backup file (profiles, saved BARs, drafts, settings only) restores with a per-BAR comparison; nothing is replaced silently.

## Journal Entry Maker (added after v0.1; screen: Journal Entry Maker)

Makes the debits and credits to key into AptaFund (nothing is sent anywhere); rules in `context/journal-entries.md`, plan in
`plans/journal-entry-maker.md`. It is its own suite page (`npm run build:jem`) and also a screen in the full app. Two kinds: **reclass of actuals** (filter the Fund Audit by any account code parts (each optional, matched by its start), a name/vendor dropdown and a detail text; a "Sum of actuals" table of what matches, grouped by two levels you choose (account code, date, month, fund, function, object, program, location, job class, detail, name) and sorted by name or amount (`summarize` in `reclass.js`); per account code type only the
segments that change, then amounts per charge; an entry per month and fund pair, dated the last day of the month; reclasses
between funds go through each fund's bank account, set on the Schools screen as a pattern with per-fund overrides) and **the Budget
entry for an approved BAR** (PED's approved BAR report as Excel; decrease = credit, increase = debit; dated the last signature).
Every code is checked against the school's AptaFund Chart Of Accounts report (loaded per school and year, kept in IndexedDB as
`chart:<school>:<fy>`); codes missing there are listed as strings to add in AptaFund. Codes are also checked against the PED Chart Line Listing (zip or CSVs, read as a stream and kept only for the funds the school uses, stored as `ped:<fy>`; no location in it; bank lines are skipped because the listing has object 11111, not 11011). Saved entries live in `S().jes` and the backup. Encumbrance entries are out of scope (AptaFund makes them).

## School-level spending, PED 3.4 (added after v0.1; screen: School-level spending (PED 3.4))

Accreditation component 3.4 check, reached from the nav or from Load reports once reports are loaded (full app only, not the suite pages). Uses the loaded Fund Audit (Account Summary if no Fund Audit) and 910B-5 school-level SEG amounts typed or pasted per site; compares site spending shares with SEG shares, checks Special Education, Gifted and At-Risk program alignment, and flags a charter over the program 0000 limit (default 60%). Rules and their open assumptions are in `context/business-rules.md`.

## Prorated Salary Calculator (added after v0.1; screens: Load reports (calculator page only), Payroll setup, Prorated salary)

Replaces the per-school "Prorated Salary Calculation" workbooks. On the calculator page the steps are Load reports, Payroll setup, Prorated salary, Schools (plan `plans/prorate-load-reports.md`). Plan `plans/prorated-salary-calculator.md`, rules and decisions `context/workflow-prorated-salary.md`. It is its own suite page (`npm run build:prorate`) and two screens in the full app. Nothing about an employee is stored: the printed PDF is the record. Everything that varies by school is in the school profile (abbreviation, positions) or the school's **Payroll setup** (per school and fiscal year, saved in the browser, downloadable as a setup file); none of it is in code.

- **Load reports** (`views/prorateLoad.js`, `lib/prorateReports.js`; calculator page only, where it opens): one card per report. Each dropped file is recognized first (`identifyReport`); a file meant for another card is named and nothing loads (`checkForCard`); a Pay Periods or allocation report for another school or year asks first. A report that loaded but has something to check shows its message in a yellow box (`.warn.caution`); red is only for a file that did not load. A recognized file goes through the same handler as the button on Payroll setup, Prorated salary or Schools, so confirmations stay there (positions and account codes are merged into the profile). Employee reports (fillers, contract PDFs, the Employee Job With Allocation Details report's jobs (card "Employee jobs and payroll account codes"; its codes still go to the profile), Payment Distribution Summary) stay only in the open page unless "Save this report in this browser" is ticked: then the parsed rows go to IndexedDB under `prr:<school>:<FY2027>:<kind>:<time>`, restored on load (newest of each kind, every saved contract PDF), pruned after 30 days, with Remove and "Remove all saved employee reports for this school". Several contract PDFs load at once; Prorated salary has a picker. "Manual setup: no reports to provide" (its button "Set up by hand", a box of its own under the school and year, `.manual-setup`) goes to Payroll setup.
- **Payroll setup** (`views/payroll.js`, `lib/payrollSetup*.js`): contract types (declared days, first/last day, pay calendar, hours per day, administrative contract days on or off: proposed off when the declared days equal the count without them, on a file read or when the declared days are typed, `proposeAdminDays`; the first/last day follow the work days when it changes), one work calendar per type (read from the school's calendar workbook by cell color, each color confirmed as instructional / non-instructional / admin / closed, theme and tint colors resolved; the result is a table per tab against the monthly counts typed on the sheet, `monthRows` in `lib/calendarFile.js`: a month whose total agrees but under the other heading (Gilbert's Director and Admin tabs type every day as Non-Instructional) is not an error; or built by hand: add a type, work week, mark day ranges, flip days where calendars differ), the pay schedule (periods with a pay date and the pay calendars they belong to, holidays incl. "School is open" pay-only ones and group-only closures (listed as a table to remove from, the group shown once; "Only for" is a dropdown of Everyone, the contract types and the pay calendars, to correct a group read wrong, `setHolidayGroup`), the 24/10-25 style pay rule check, balloon date rule `rules.balloonDate`, summer rows, and the school rule `rules.payThroughSchedule` (a contract that runs to the end of its calendar is paid over every pay period through the end of the pay schedule, as CCC and Gilbert do, instead of only the periods inside the contract dates, as RGS does; a contract ending earlier stops at its own period; `payPlan(..., { through, yearEnd })`); or from the school's own pay schedule workbook (`lib/paySchedule.js`: a tab per fiscal year named `FY27`, `FY27 Pay Schedule` or `FY27 Pay Periods`, a column per pay calendar marked 1 on its periods, holidays from `FY27 Holidays`/`Closures`; its calendars are listed with their period ranges and added on "Use this pay schedule"; one with no summer rows has no balloon pay date, which is set on the screen; the same file button takes it or the report; `test/payScheduleWorkbooks.test.js` checks the Gilbert, RGS and Cesar Chavez layouts, fixture-gated), or from AptaFund's Payroll Pay Periods Report (`lib/payPeriodsReport.js`: every period with its dates and pay date; the report has no calendars, so the user names each pay calendar with its first and last period number and picks the balloon pay date from the report's pay dates; holidays and rules are kept), or typed/pasted by hand), positions (title -> contract type, hours; from the AptaFund Master Positions report or typed; the report's Calendar and Contract Days pair points to one contract type, since one AptaFund calendar can hold several day counts (RGS's "Staff Calendar" has 190, 191 and 205): suggested by the calendar name, then a pay calendar of that name, then the days, confirmed once on Payroll setup and saved as `rules.positionCalendars` (`reportCalendars`, `suggestCalendarType`, `typeForReportPosition` in `lib/positionReport.js`); day aliases such as 191 = 190), filler column mapping. Checks list: a stop blocks any calculation; a warning can be marked good (saved with the setup as `rules.goodChecks` and in the setup file, back if its wording changes, Undo under "marked good"); a pay date off the pay-day rule has "Add as an exception" (adds it to `rule.exceptions`, typed under Pay schedule as Exception pay dates); once nothing stops and every warning is marked good, "Go on to Prorated salary" shows under Checks and at the bottom of the page (`setupReady`, `#paygo`).
- **Prorated salary** (`views/prorated.js`, `lib/proratedCalc.js`, `lib/prorate.js`): a mid-year start (a new hire, rehire or new job; mode `newHire`) or a final payout, picked in the "What are you calculating?" box at the top (two bordered option cards, `.mode-pick`). The contract is typed, read from a filler row, or read from a signed text PDF (`contractPdf.js`, e-signature audit trail names the signers; three layouts: RGS's Certified Employee Contract and Additional Services form, and Gilbert's combined PDF, a contract that "begins ... and ends ..." followed by stipend agreements, whose stipends are listed and added as stipend cards with "Add these N stipends"; that contract states no FTE, so none is filled in; every single-file build runs the pdf.js worker on the page, since its CSP allows no worker file). Daily = full-year salary / calendar contract days; pro-rated = daily x work days x FTE; balance = pro-rated - Paid YTD (Payment Distribution Summary, `paymentSummary.js`) - dock. On a mid-year start, Paid YTD and dock sit in a closed "Already paid on this contract, or dock pay?" section (rare: a move to a new contract partway through the year, or unpaid days before the first check; open when a value is filled, `.paid-dock`); the Payment Distribution Summary is used only at a final payout. A contract whose salary is already a prorated total (`salaryProrated`) is converted to its full-year equivalent. Money is integer cents rounded once. Gives the AptaFund values to key (job, payment plan: Lump Sum / Evenly over N periods / with balloon, lump-sum date, pay date) and the expected payment plan distribution; stipends are continuous, one-time or hourly (job FTE 0 and 0.10 hours per day unless the stipend filler or the row says otherwise; a continuous or one-time stipend at a final payout pays earned to the last day minus its "Paid YTD on this stipend", filled from the Payment Distribution Summary stipend job whose plan equals its amount (`matchStipendJobs` in `paymentSummary.js`; blank uses it, a typed number wins; the box shows only at a final payout), and the printout lists each stipend as one row, earned − Paid YTD = final payout, with a total; a stipend listed twice gets a warning; "Add these N stipends" (contract PDF) and "Add all N stipends from the filler" (stipend filler) add only the stipends not already listed; a stipend whose form states the total for its dates takes "Amount is the total for these dates"). A school with no setup gets a "no payroll setup" stop, never another school's data. A warning (never a stop) can be marked good on the Prorated salary screen: it leaves the checks list for a "marked good" list with Undo, comes back if its wording changes (`checkKey` in `proratedPrint.js`), and is kept only in the open page. The printout has no warnings or checks section: warnings, open or marked good, stay on the screen (12/20/2026).
- **Final payout from the jobs report** (plan `plans/final-payout-from-allocation-report.md`, approved 12/19/2026): AptaFund's Employee Job With Allocation Details report, run with the Primary column and "Job Status starts with Approved" (`lib/jobAllocationReport.js`). Rows with the same employee, job name, designation, type, dates and salary are one job split over codes (percentages add to 100; 99.99 accepted, for a job from the report only); a stipend is "Stipend - [Designation]" (one with 0 Work Days, RGS's short summer stipends, is a one-time payment); Hourly jobs are left out; Allocated Amount is never used (Paid YTD always comes from the Payment Distribution Summary). The report is recognized by its columns whatever school is open; its filter line may say `[Job Status]` or `[JobStatus]`; another school or year asks first; a missing column loads nothing. On Prorated salary at a final payout, the contract is filled from one source, shown as two cards under "Fill in the contract from one source" (`sourcesHTML`, `contractFrom`, `.src-card`): 1. the jobs report (tagged "Recommended for a final payout": it is the job AptaFund pays on) or 2. the contract filler / signed PDF; using one replaces what the other filled (never a mix), the card in use is outlined and tagged In use, and a contract from the filler or PDF while the jobs report is loaded gets a yellow note suggesting the report. A job contract has no `salaryProrated` box (its salary is already for its own dates and Work Days). Card 1 picks the employee and their Primary job (or asks which), and "Use this job for the contract" fills it (`contractFromJob`, `fromJob: true`): daily = the job's Salary / its Work Days, earned = daily x work days to the last day, FTE not applied again; Work Days can be changed by hand and stays the divisor even when the calendar counts more days (warning `job-days-differ`; Gilbert's teacher jobs say 203 where the calendar counts 204). The contract type comes from Job Name + Work Days, suggested (`suggestJobType` in `lib/jobTypes.js`: a position of that title, a type of that name, the type with those days) and confirmed once, saved as `rules.jobTypes` and listed on Payroll setup. "Add these N stipends" adds the stipend jobs (`stipendFromJob`), each paid over its own Work Days; a split stipend keeps its codes in the one AptaFund job. The PDS job whose plan equals the report's Salary is picked; a different plan is a warning. Checked on Gilbert's report (`test/gscAptafund.test.js`) and on RGS's report with a departed employee's Payment Distribution Summary (`test/proratedCalc.test.js`, fixture-gated: earned = Salary / Work Days x 35 days from the job's 10/26 start, less Paid YTD; the paid summer stipend adds nothing). The penny check against AptaFund waits until that final payout is keyed (not yet, 12/20/2026).
- **Report buttons** on Payroll setup and Prorated salary carry a tag: "✓ Loaded: file name" (green), "✓ In use: ..." when the saved setup already holds calendars or a pay schedule, or "Not loaded" (gray, dashed); a file that did not read stays Not loaded (`views/fileState.js`, `.file-state`). Every `.btn` in all the tools has a blue-gray border (12/20/2026).
- **Payroll account codes** (profile `accountCodes`, Schools screen; `lib/allocationReport.js`): read from AptaFund's Employee Job With Allocation Details report (.xlsx) or typed (`code, label`). Only distinct codes and a job-name label are kept (never names, pay or dates); a code outside the school's account code layout is skipped on import and an error on the profile. The Prorated salary screen offers them as suggestions (`#prCodes` datalist) on every account code box. Adding from a report keeps codes already listed.
- **Printout** (`lib/proratedPrint.js`, `.pp` classes in `styles.css`): one Letter page in the site's blue and gold; its footer lists the sources and what was typed by hand. Saved as `SCHOOL - Last, First - Prorated Salary - FY27` or `... - Final Payout - FY27` (`printFileName`; a name typed "First Last" is turned around). At a final payout with stipends the Balance box shows the salary balance, the stipends balance to be paid and the Total final payout (`stipendPayCents`, `totalPayoutCents` in `proratedCalc.js`); the final payout is keyed into AptaFund as ONE new job for the Total final payout (salary balance + stipends balance, one lump sum), each stipend's balance on its own account code (merged by code, the salary lines when it has none; `mergeAccounts`). Every date on the calculator's screens and printout reads M/D/YYYY (`usDates` in `proratedPrint.js`; date boxes and textareas keep their own values).
- Checked on real AptaFund data: RGS (new hires and a final payout) and Cesar Chavez (new-hire plan and a final payout; `test/cccAptafund.test.js`, fixture-gated); Gilbert (a fixed-term hire and a full-year teacher with stipends; `test/gscAptafund.test.js`) matches too; Gilbert final payouts are checked as samples on those reports (no one has left mid-year); the first real final payout still needs comparing with AptaFund (waiting: no one has left mid-year as of 12/19/2026). Real contracts, calendars and reports stay out of the repo (`fixtures/` is git-ignored); tests use made-up people.

## Suite page look (BAR Builder, Journal Entry Maker, Prorated Salary Calculator)

Every page is light only, whatever the computer's setting (no dark theme; 12/19/2026). Suite builds (`barOnly()`) draw the ledgerandlearning.com chrome themselves: a white top bar (eyebrow, "Suggest an improvement or report an error" link, Ledger & Learning logo from `src/brand/ledger-logo.png`), a Vertex Blue title band (tool name, subtitle, "All tools" link) and a blue left sidebar (`.app.portal`; school picker, nav with a gold active bar). The chrome is built in `shellHTML()` in `main.js` and styled at the end of `styles.css`. When the page is framed or opened with `?embed=1`, `html.embedded` hides the top bar and title band (the site supplies them) and keeps the sidebar. The "Suggest an improvement or report an error" button opens a small form (kind, details, optional name and email; `lib/feedback.js`) whose Send builds a `mailto:` draft to the contact address in `FEEDBACK_TO` (nothing is posted from the page; the user's mail app sends it). On the site the button is the site's own, handled by `shell.js`. The standalone NMPSIA Reconciliation page is kept as `standalone/NMPSIA-Reconciliation.html` (one self-contained file, no build; hand-restyled to the same chrome, its own styles all start with `nmx-`; its buttons have the suite's blue-gray border, matched by hand on 12/20/2026; it hides its top bar and title band when the site shell is present).

## Hosting (ledgersandlearning.com)

The built app is static files for the ledgerandlearning.com suite (facts.ledgerandlearning.com). Decisions: no sign-in and no
separate subdomain, so the page is public and shares a browser origin with the site's other tools (storage names start with
`barbuilder`; nothing is stored on a server). It loads nothing from other hosts: fonts are in `src/fonts`, and `vite.config.js` adds a Content-Security-Policy to the
built page and builds with relative paths. See `context/hosting.md` and `DEPLOY.md`.

## Domain notes

- Account code format: `FFFFF-NNNN-OOOOO-PPPP-LLLLLL-JJJJ` = Fund-Function-Object-Program-Location-JobClass,
  e.g. `11000-1000-51100-1010-001707-1411`. `splitCode()` in `lib/format.js` splits it.
- Account Summary rows are account lines, `Subtotal of Element: [Function] ...`, `Subtotal of Element: [Fund] ...`,
  `Subtotal of Element: Expenditure`, and `Grand Total`. The sheet has **two** Grand Total rows with different
  encumbrance; the parser stops at the first. Fund totals come from the `[Fund]` subtotal rows.
- Available = Budget − Actual − Encumbrance. Negative available = over budget (shown red).
- Fund Audit `Src` codes: DE deductions, PO purchase orders, JO jobs, IN vouchers, JE journal entries, CR cash receipts.
- RfR status classification (`rfrState`): contains "disapproved" → disapproved; "paid" → paid; "approved" → approved;
  else in review. This intentionally differs from the workbook, whose formula only counted statuses starting with
  "RfR Approved" and would have put "DC RfR Approved" under In review.
- BAR rounding matches Excel `ROUND` (half away from zero, `roundAway`). Optional: rounding remainder goes on the
  largest line. The workbook's BARs cover a subset of lines (e.g. benefits, objects `52xxx`); the builder supports
  an object-prefix filter and per-line include checkboxes.
- Reimbursements "by fund" includes funds with RfRs plus grant/state capital funds (24000–27999, 31200, 31400)
  that have revenue receipts. This list mirrors the RfR Tracker's hand-typed fund list; consider making it configurable.
- Dates arrive as Excel serial numbers and are converted with `serialToISO` (UTC, no timezone drift).

## Layout

```
index.html            Vite entry
vite.config.js        Relative base path and the build-time Content-Security-Policy
src/main.js           App shell, navigation, event delegation (data-act = clicks, data-in = inputs), file loading
src/mode.js           Suite page builds: barOnly() is true for every suite mode (bar-builder, jem, prorate and their -single files); pageTitle(), pageScreens(), homeScreen() (the prorate page opens on Load reports, `prload`)
src/state.js          D (parsed data), UI (view state), PF (school profiles), S()/saveStore (localStorage), loadBuffer()
src/lib/parse.js      Sheet parsers (pure; also run in Node tests). Account codes are read through a school profile
src/lib/profile.js    School profile model: segments, code pattern, 3-digit OBMS upload location rule, validation (pure)
src/lib/profileStore.js  Saves/loads profiles (localStorage key facts.profiles.v1); first run seeds the Gilbert preset
src/lib/csv.js        CSV reader (quoted fields, line breaks inside quotes)
src/lib/columns.js    Find report columns by header name (aliases, missing-column message)
src/lib/reportCheck.js  School/year/parameter checks and the Fund Audit vs Account Summary tie-out (pure)
src/lib/reportStore.js  Keys, pruning and records for parsed reports kept in IndexedDB (pure)
src/lib/importReport.js Reads a dropped .xlsx/.csv report for a school and runs the checks (pure)
src/lib/barLogic.js   Deficit finder, whole-dollar spreading, receiving lines and donor split for transfers (pure)
src/lib/bar.js        BAR model, totals and validation for T, M, I, IB, D (stop/warn checks before download) (pure)
src/lib/justify.js    Rule-based justification wording per BAR type (no commas, quotes or pipes; max 255) (pure)
src/lib/barCsv.js     OBMS BAR upload file (UBH 15 fields, UBL 9, CRLF) and its name (SCHOOL_-_OBMS_UPLOAD_-_FUND_FUNCTION_TYPE.csv, editable per BAR); none is made while a check says stop (pure)
src/lib/barLog.js     Saved BARs, status log, freeze/lock rules, backup export and restore planning (pure)
src/lib/narrativeTemplates.js  Longer-narrative wording for every BAR type (Transfer negative/positive function, Maintenance, separate Initial Budget and Increase, Decrease; same for all schools), the Transfer suggestion and the stale-text check (pure; never in the upload file)
src/lib/je.js         AptaFund journal entries: reclass of actuals (Type Actual, bank lines across funds, dated the last day of the charge's month) and Budget entries for approved BARs; balance checks (pure)
src/lib/reclass.js    Vendor charges grouped by account code then date, what is left to reclass, reclass choices to entries (pure)
src/lib/barReport.js  Reads PED's approved Budget Adjustment Request Report (.xlsx): lines, Doc ID, signature dates, checks (pure)
src/lib/chartOfAccounts.js  The school's AptaFund Chart Of Accounts report and the "add this string in AptaFund" check (pure)
src/lib/pedListing.js  PED Chart Line Listing stream parser (kept per fund as func|obj|prog|job) and the allowed-string check (pure)
src/lib/pedChart.js   The packed PED chart that ships with the app (src/data/ped-chart.json) and its allowed-string check (pure)
src/views/coaChecks.js  Loads/restores the school chart and the PED listing (shared by the BAR Builder and Journal Entry Maker) and the "Account checks" panel
src/lib/pedZip.js     Reads the listing from a CSV or zip byte stream, a piece at a time (fflate)
src/lib/jeLog.js      Saved journal entries, status log (Prepared, Entered in AptaFund, Posted, Cancelled), what is already reclassed (pure)
src/lib/awardLetter.js  Award letter text to suggestions (fund, award, dates, flowthrough amounts, budget rows) and the confirmed form to an IB/Increase BAR (pure)
src/lib/pdfText.js    PDF text as lines with pdf.js (lazy loaded; worker file bundled, `worker-src 'self'`)
src/lib/schoolLevel.js PED 3.4 school-level expenditures: site spending vs 910B-5 SEG shares, program alignment, charter program 0000 limit (pure)
src/lib/payrollSetup.js, payrollSetupBuild.js, payrollSetupStore.js, calendarFile.js, calendarTemplate.js, paySchedule.js, positionReport.js  Payroll setup model, builders, calendar/pay schedule/Master Positions readers (pure)
src/lib/proratedCalc.js, prorate.js, proratedPrint.js, paymentSummary.js, contractPdf.js, contractRecord.js, contractFiller.js  Prorated salary engine, pay plans, printout, Payment Distribution Summary and contract readers (pure)
src/lib/jobAllocationReport.js, jobTypes.js  The Employee Job With Allocation Details report's jobs, the contract and stipends filled from a job, and the school's Job Name + Work Days matches (pure)
src/lib/prorateReports.js, src/views/prorateLoad.js  The calculator's Load reports step: which report a file is, which card takes it, saved employee report keys; the screen
src/lib/fte.js        FTE change for salary lines (proportional to dollars; assumption to confirm) (pure)
src/lib/format.js     Formatting, math, and account-code helpers
src/lib/idb.js        IndexedDB cache for the last workbook
src/views/*.js        One module per screen (help.js = How to use, about.js = About and privacy; the calculator page has its own version of each: what it keeps (payroll setup, saved employee reports) and its reports) (barBuilder.js = BAR Builder: fund picker, deficits, OBMS-style view, download); each renders HTML strings into #main (schools.js = profile editor, import.js = Load reports for the BAR Builder and Journal Entry Maker, prorateLoad.js = the calculator's Load reports)
src/styles.css        Design tokens (light only: the page never switches to a dark theme, whatever the computer's setting), DM Sans and Red Hat Display (src/fonts), layout
test/                 Vitest: parser checks against real totals + jsdom smoke test of every screen
fixtures/             Put facts.xlsx here to run the data tests (git-ignored)
```

Views render HTML strings. Always pass user or workbook text through `esc()`. A screen that redraws with `<details>` sections uses `keepOpen(el, html)` (`views/keepOpen.js`) so each section stays open or closed as the user left it (Payroll setup, Prorated salary). A box the user types into (numbers, dates) must not redraw the screen on each key: update only what depends on it in place, or the box loses its focus after one character. Events use delegation: add a
handler to `ACT` (clicks on `[data-act]`) or `IN` (inputs on `[data-in]`) in `main.js`.

## Commands

- `npm install`, `npm run dev`, `npm run build`, `npm test`
- `npm run build:bar` / `npm run dev:bar`: BAR Builder-only build (`src/mode.js`; five screens, no FACTS header) for the ledgerandlearning.com suite page. Browser storage names start with `barbuilder`.
- `npm run build:bar:single`: the BAR Builder as ONE self-contained file, `dist-bar-single/FACTS-BAR-Builder.html` (fonts, images and code inlined; `--mode bar-single`, `scripts/inline-single-file.mjs`; its CSP allows the one inline script by hash and no network; pdf.js runs its worker on the page). Opens by double-click or served from any folder.
- `npm run build:jem:single`: the Journal Entry Maker as ONE self-contained file, `dist-jem-single/FACTS-Journal-Entry-Maker.html` (same method as the BAR Builder single file, `--mode jem-single`). The latest copies of both single files are committed at the repo root (`FACTS-BAR-Builder.html`, `FACTS-Journal-Entry-Maker.html`); rebuild and copy them after changing the app.
- `npm run build:jem` / `npm run dev:jem`: the Journal Entry Maker as its own suite page (`--mode jem`: Load reports, Journal Entry Maker, Schools, How to use, About). It shares the browser storage (profiles, stored reports) with the BAR Builder page.
- `npm run build:prorate:single`: the Prorated Salary Calculator as ONE self-contained file, `dist-prorate-single/FACTS-Prorated-Salary-Calculator.html` (a copy is committed at the repo root like the other single files; rebuild and copy it when the calculator changes).
- `npm run build:prorate` / `npm run dev:prorate`: the Prorated Salary Calculator as its own suite page (`--mode prorate`: Load reports, Payroll setup, Prorated salary, Schools, How to use, About; opens on Load reports; no report is required). The site owner adds its folder at `/prorated-salary/` (`DEPLOY.md` covers all three tools; not deployed yet as of 12/20/2026; the handoff files for him, a zip of `dist-prorate`, the single file and a note with a "What's new" list, are rebuilt in the git-ignored `handoff/` folder, last on 12/20/2026 after PR 54; since then the handoff also holds zips of the BAR Builder and Journal Entry Maker site folders, `dist-bar-builder` and `dist-jem`, rebuilt from `main` for the PR 48 button borders and the light-only page). Stipends: Continuous = full-year amount x work days / contract days, One-time = lump sum (at a final payout, what it earned less its Paid YTD), Hourly = estimate only.
- Data tests are skipped unless `fixtures/facts.xlsx` exists. `EXPECTED` in `test/parse.test.js` holds totals
  from the 9/29/2026 workbook; update them when the fixture changes.

## Rules

- Never commit real workbooks or exports. They contain employee names and payroll.
- Keep parsing client-side unless the user decides otherwise; if a backend is added, treat payroll data as sensitive.
- Verify numbers against the workbook's pivots before changing any calculation.

## Open questions / likely next steps

1. Data source: keep importing the whole workbook, or import each raw export (Account Summary, Fund Audit,
   RfR Summary, Cash Receipts) directly so the workbook is no longer needed?
2. Single user vs. business-office team: if shared, JE list, BAR notes, and capital outlay entries need a
   shared store with auth instead of localStorage.
3. Capital outlay projects are read-only from the sheet; they should become editable in the app.
4. The JE Worksheet and BAR Worksheet in the workbook hold hand-typed notes ("Posted 09/15/2026",
   "Submitted 09/09/2026") that are not imported yet.
5. Possible move to TypeScript and a component framework once the data model settles.
