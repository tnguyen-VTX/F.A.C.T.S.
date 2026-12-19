# Prorated Salary Calculator: Load reports first, then Payroll setup, the calculator, Schools

Status: **approved 12/19/2026; built** (`src/views/prorateLoad.js`, `src/lib/prorateReports.js`). Open questions decided as proposed: the cards are on the calculator page only, and several contract PDFs load at once.

## The problem

The calculator's files are spread over three screens. The work calendar workbook, pay schedule and Master Positions
report are on Payroll setup. The fillers, contract PDFs and Payment Distribution Summary are on Prorated salary. The
account codes report is on Schools. A new user doesn't know what to gather first, or which screen takes which file. The
BAR Builder already solves this with a Load reports screen first, so the calculator should work the same way.

## The solution

The calculator page's steps, in the sidebar, in this order:

1. **Load reports** (new, the page opens here)
2. **Payroll setup**
3. **Prorated salary**
4. **Schools**
5. How to use, About and privacy (as today)

### 1. Load reports

The same look as the BAR Builder's Load reports: the school and fiscal year at the top, then **one card per report**.
Each card says what the report is, where it comes from in AptaFund (or the school), and after a drop what was found.
For example: "3 calendar tabs: Director, Admin, Teacher", or "24 pay periods, 4 pay calendars".

**Setup reports** (school information, no employee data). Each one goes into this school's Payroll setup or profile,
which is saved as it is today:

| Card | Accepts | Goes to |
|---|---|---|
| Work calendars | The school's calendar workbook (one tab per contract type) or the filled-in blank template | Payroll setup, Work calendars (colors still confirmed there) |
| Pay schedule | The school's pay schedule workbook, or AptaFund's Payroll Pay Periods Report (one card; either is recognized, as the button does today) | Payroll setup, Pay schedule (the calendars and the balloon date are still confirmed there) |
| Master Positions | AptaFund's Master Positions report | Schools positions and Payroll setup, Positions (the calendar to contract type match is still confirmed there) |
| Payroll account codes | AptaFund's Employee Job With Allocation Details report | The school profile's account codes (only codes and job-name labels, as today) |
| Payroll setup file | A setup file downloaded earlier (.json) | Payroll setup (shows what would be replaced first, as today) |

**Employee reports** (names and pay). Each one goes to the Prorated salary screen:

| Card | Accepts | Goes to |
|---|---|---|
| Contract filler | The school's contract filler (.xlsx) | Prorated salary, "Employee in the filler" list |
| Stipend filler | The school's stipend filler | Prorated salary, the stipend rows to add |
| Contracts | One or more executed contract PDFs | Prorated salary: a list to pick an employee's contract from |
| Payment Distribution Summary | AptaFund's report (one or more) | Prorated salary, Paid YTD and the job to pick |

**How long employee reports are kept.** By default they are held **only until the page closes**: never written to the
browser, which keeps today's rule that nothing about an employee is stored. Each employee card has a box,
**"Save this report in this browser"**. When it's ticked, the parsed rows are kept in this browser like the BAR Builder's
reports: per school and fiscal year, the newest restored on reload, pruned after 30 days, and listed with a
**Remove** button. The card says plainly that the report has names and pay, and that anyone using this computer can
see it. The original file is never kept, only what was read from it. A PDF's text lines count as what was read.

**No reports?** A button, **"No reports: set everything up by hand"**, goes straight to Payroll setup. Every report is
optional, and the manual routes on Payroll setup and Prorated salary stay as they are.

**Checks on each file**, before it is used:
- **Wrong card:** a file dropped on the wrong card (a Pay Periods Report on Work calendars, say) is named
  ("This looks like a Payroll Pay Periods Report: drop it on Pay schedule") and nothing is loaded.
- **Wrong school or year:** where the file says its school or year, a mismatch with the selection at the top asks first.
  The Pay Periods Report and the Master Positions report carry them; a calendar workbook may not.
- **Unreadable file:** the message names the file and the card, and nothing changes.

Under the cards, a short **"What's loaded"** list shows each step's status, with a button to go on to Payroll setup:
"Work calendars: from the file, 3 contract types", "Pay schedule: not loaded, set it up by hand", "Contracts: 2 PDFs,
not saved".

### 2. Payroll setup

The screen stays as it is, and its file buttons stay too, so a file can still be added there. A section whose report
was loaded on step 1 opens with what was read and asks for the same confirmations as today (calendar colors, the pay
calendars, the balloon date, the position calendars). A section with no report says so and shows the manual route.
Nothing loaded on step 1 is applied without the confirmations Payroll setup already asks for.

### 3. Prorated salary

The screen stays as it is. Its file buttons also stay, and files loaded on step 1 are already there: the filler employee
list, the PDFs to pick from, and the Payment Distribution Summary jobs. Picking an employee from a loaded filler or PDF
works as it does today.

### 4. Schools

The screen stays as it is, moved to the end. The positions and account codes report buttons stay there too.

## What varies by school

Nothing new. Every reader already takes the school's own layout: the calendar colors, the pay schedule tabs, the filler
headers saved on Payroll setup, and the contract PDF layouts. The cards show what each one found for **the school
selected at the top**. Switching schools shows that school's setup and its own saved reports, never another school's.

## Data and privacy

- **Setup reports:** read in the browser and saved as part of the Payroll setup or profile, as today. The original file
  is not kept.
- **Employee reports:** held only in the open page unless "Save this report in this browser" is ticked. Saved ones are
  stored under the school and year, pruned after 30 days, and can be removed one by one or all at once
  ("Remove all saved employee reports for this school"). The page shares its browser storage with the site's other
  tools, as today.
- **Backup:** the setup file and the backup never include employee reports.

## How we prove it is right

No calculation changes: the same readers and the same engine. The tests show that:
- each card accepts its report and refuses the others, with the made-up sample files the tests already use, and with the
  real Gilbert, RGS and Cesar Chavez files where they are in `fixtures/` (git-ignored);
- a report loaded on step 1 gives the same Payroll setup and the same calculation as loading it on the old screen. The
  Gilbert and Cesar Chavez AptaFund comparisons are run again through the new route;
- an employee report is not written to storage unless "Save" is ticked, a saved one comes back after a reload, and it is
  gone after Remove and after 30 days;
- the skip button reaches Payroll setup with nothing loaded.

Plus a browser walkthrough of the four steps with Gilbert's real files.

## Rules vs AI

Fixed rules only. File recognition goes by the headers and tabs each reader already uses.

## Risks

- **Two places to load a file:** setup reports can be loaded on step 1 or on their own screen. Both use the same code,
  so they can't disagree. The newest load wins, with the same "this would replace" notice as today.
- **Saved employee data on a shared computer:** off by default, a warning on the box, and Remove buttons.
- **The wrong school selected:** the school and year are at the top of Load reports, and the same school-and-year
  checks as the BAR Builder's run where the file says its school.

## Build steps, smallest first

1. Page order: add `import` (a new prorate Load reports view) to the prorate page's screens and make it the home
   screen. Order: Load reports, Payroll setup, Prorated salary, Schools, How to use, About. Update How to use.
2. Load reports view with the setup cards (work calendars, pay schedule, Master Positions, account codes, setup file),
   calling the readers and Payroll setup builders that exist today; the "What's loaded" list; the skip button.
3. Recognize each file kind and refuse a file on the wrong card.
4. Employee cards held in the page (no storage), wired into the Prorated salary screen's state.
5. "Save this report in this browser": IndexedDB keys per school, year and kind; restore on reload; 30-day pruning;
   Remove and Remove all.
6. Payroll setup and Prorated salary show what came from step 1. Their own buttons are unchanged.
7. Tests for each step, the AptaFund comparisons through the new route, and a browser walkthrough. Rebuild the single
   file; update CLAUDE.md, DEPLOY.md if needed, and the checklist.

## Open questions

1. The full FACTS app has its own Load reports (Account Summary, Fund Audit). Should the calculator's cards also appear
   there, or only on the calculator page? Proposal: only on the calculator page; the full app's Payroll setup and
   Prorated salary screens stay as they are.
2. Contracts: several PDFs at once (one per employee) to pick from, or one at a time? Proposal: several, listed by
   employee name.

## How I'd explain it

"Gather the school's reports, drop them on Load reports, confirm what Payroll setup read, then work each employee on
the calculator. No reports? Skip straight to setup and type it in. Employee files stay only while the page is open
unless you choose to save them."
