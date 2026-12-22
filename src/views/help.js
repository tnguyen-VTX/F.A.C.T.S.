import { barOnly, pageScreens } from '../mode.js';
import { $ } from '../lib/format.js';

const go = (v, label) => `<button class="linkbtn" data-act="nav" data-v="${v}">${label}</button>`;

// Plain-language steps for business managers. No user text goes into this page.
const proSection = (n) => `<section class="panel"><h2>${n}Prorated salary</h2><ol>
  ${pageScreens().has('prload') ? `<li>Start on ${go('prload', 'Load reports')}: drop each report the school has on its card (work calendars, pay schedule or Pay Periods Report, Master Positions, a setup file; then the contract filler, stipend filler, contract PDFs, the Employee Job With Allocation Details report (employee jobs and payroll account codes) and Payment Distribution Summary). A file on the wrong card is named and not loaded. Employee reports stay only until the page closes unless you tick "Save this report in this browser" (kept 30 days, with Remove buttons). No reports? Use "Manual setup: no reports to provide" (button "Set up by hand").</li>` : ''}
  <li>Open ${go('payroll', 'Payroll setup')} once per school and year: load the work calendars (or fill in the calendar template), confirm what each color means, set the pay schedule and the balloon pay date, and list the school's positions with their contract types (a contract type carries the work calendar, pay calendar and hours). A contract type takes the pay calendar of the same name when there is one. The setup holds no employee data.</li>
  <li>Open ${go('prorated', 'Prorated salary')} and choose Mid-year start (a new hire, rehire or new job) or Final payout. Type the employee's name, then pick the position: it fills in the contract type, which you can change for one employee. Load the contract filler or a signed contract PDF, or type the contract; each value shows where it came from. If the salary is the contract's prorated total, tick the box under it: the full-year salary it works out to shows below, and you can type the salary schedule's amount there and press "Use this full-year salary".</li>
  <li>For a final payout, load the Payment Distribution Summary for Paid YTD and type the last day worked. The quickest way to fill the contract is AptaFund's Employee Job With Allocation Details report (run it with the Primary column and Job Status starts with Approved): under "Fill in the contract from one source", card 1 (AptaFund's jobs report, recommended for a final payout because it is the job AptaFund pays on), pick the employee and press "Use this job for the contract". Use the jobs report or the contract filler / signed PDF (card 2, for an employee not in the report), not both: using one replaces what the other filled in, and the card in use is outlined. The job has no "salary above is the prorated total" box: its salary is already for its own dates and Work Days. It fills the job salary, Work Days, dates, hours and account codes with their percentages; the daily amount is the job salary / its Work Days (FTE is already in the salary). The first time a job title and Work Days appear, confirm which contract type they are; the school's Payroll setup remembers it. "Add these N stipends" adds the employee's stipend jobs. Hourly jobs are left out. You can still change any value, Work Days included.</li>
  <li>The final payout is entered in AptaFund as one job: the salary balance plus the stipends balance is the Total final payout, each part on its own account code.</li>
  <li>Stipends: <b>Continuous</b> works like an annual contract (type the full-year amount; it is prorated by work days and paid over the pay periods), <b>One-time</b> is a lump sum paid in full, <b>Hourly</b> works like an hourly contract (an estimate; it is paid as hours come in). At a final payout each continuous or one-time stipend pays what it earned to the last day minus its Paid YTD, which fills in from the Payment Distribution Summary job whose plan is the stipend's amount (type a number only to change it).</li>
  <li>A red Stop means the numbers cannot be trusted yet and no AptaFund values are shown. A warning you have checked can be marked good: it leaves the list (Undo under "marked good") and comes back if its numbers change. On Prorated salary the mark lasts only while the page is open (warnings are not printed); on Payroll setup it is saved with the school's setup, and once nothing stops the setup and every warning is marked good, "Go on to Prorated salary" appears under Checks and at the bottom of the page. A pay date flagged as off the pay-day rule has "Add as an exception", which adds it to Exception pay dates under Pay schedule. Otherwise copy the AptaFund values and print or save the page as PDF: nothing is stored, the PDF is the record.</li></ol></section>`;
export function viewHelp() {
  if (barOnly() && pageScreens().has('prorated')) {
    $('#main').innerHTML = `<header class="ph"><h1>How to use the Prorated Salary Calculator</h1><p class="sub">Set up a school once, then calculate each mid-year start or final payout.</p></header>${proSection('')}`;
    return;
  }
  $('#main').innerHTML =
    `<header class="ph"><h1>How to use FACTS</h1><p class="sub">From a new school to an uploaded BAR, in seven steps.</p></header>
  <section class="panel"><h2>1. First time: add your school</h2><ol>
  <li>Open ${go('schools', 'Schools')} and add your school: its name, the layout of its account codes, the district/parent code and its funds.</li>
  <li>Choose the school in the sidebar. Each school keeps its own reports and BARs, and they never mix.</li></ol></section>
  <section class="panel"><h2>2. Load reports</h2><ol>
  <li>Open ${go('import', 'Load reports')}. Pick the school and fiscal year.</li>
  <li>Drop the AptaFund Account Summary (.xlsx), then the Fund Audit (.csv). Run both for the whole fiscal year and all accounts.</li>
  <li>A red Stop means the file does not fit the school; fix the file or the school. An amber warning (wrong year, short date range, filtered report, totals that do not match) can be accepted if you know why.</li></ol></section>
  <section class="panel"><h2>3. Build a BAR</h2><ol>
  <li>Open ${go('bars', 'BAR Builder')}. Pick the funds you are working in.</li>
  <li><b>Transfer:</b> choose an over-budget function and "Build a transfer". FACTS takes from other functions of the same fund that have room. Change any amount.</li>
  <li>Several over-budget functions in one fund can go in one Transfer BAR: press "Build one transfer BAR for all N functions" under the Over budget list (it reads "Build one maintenance BAR for all N functions", taking donors from the same series, when the BAR type under Start a BAR is Maintenance), or build one function and press "Add to this transfer" on the others. The donor lines are shared out so none gives more than it has, and no donor is in the same series (first digit of the function) as any function that receives in the BAR, because OBMS rejects that.</li>
  <li>When your school's benefit rates are set on Schools, a salary line (51100, 51300) in a transfer moves together with its benefit lines (for example retirement, FICA and Medicare), and the lines add up to the amount needed.</li>
  <li><b>Maintenance:</b> moves money within one function. <b>Increase, Initial Budget and Decrease:</b> add a revenue line (object 4xxxx) and the expenditure lines; the two must match. Type the award amount to be warned about any difference.</li>
  <li><b>Initial Budget or Increase from an award letter:</b> on the BAR Builder choose a PDF award letter (or paste its text) under "Start from an award letter". FACTS suggests the fund, revenue object, amount, dates and budget lines with the text each came from (it reads APS allocation letters, the PED SEG memo row for your school and an agreement's "not to exceed" amount; for a revised letter it uses the Increase BAR amount). When the Account Summary is loaded the expenditure lines start as a split of the amount over the fund's budget; check every value against the letter, type the revenue object once, and press "Build the BAR". It does not need the Account Summary. A scanned PDF has no text to read: paste it instead.</li>
  <li>To change a file you already made, use "Open a BAR file (.csv)" on the BAR Builder. It loads the upload file as a draft you can edit and download again; the BAR type on the draft can be changed (for example Initial Budget to Increase). A file for a different school's district is refused.</li>
  <li>A salary line (51100) with no FTE is outlined in red, and FACTS asks before you build or download it: OBMS rejects a salary line with no FTE.</li>
  <li>Each BAR is for one fund. Make a separate BAR for each fund.</li></ol></section>
  <section class="panel"><h2>4. Check and download</h2><ol>
  <li>Read the checks under the lines. Every item marked Stop must be fixed before the file can be made.</li>
  <li>Add the contact name and the justification (the Suggest wording button gives a start). Use plain words: no commas, quotes or pipes, 255 characters at most.</li>
  <li>Check the file name (it starts with the school's short name from the Schools screen; you can type a different one), then choose "Download the OBMS upload file".</li>
  <li>Optional: under "Longer narrative", there is a template for each BAR type (for a Transfer FACTS suggests one; you can change it). Press "Fill from this BAR", then edit the wording. If you change the BAR's lines afterward, a warning says the narrative may be out of date. The narrative is for your records and the PED explanation; it is not part of the upload file.</li></ol></section>
  <section class="panel"><h2>5. Upload in OBMS</h2><ol>
  <li>In OBMS, open BAR Uploads and upload the file.</li>
  <li>Back in FACTS, choose Save BAR, type the Document ID OBMS gives you, and add statuses as it moves through OBMS (Uploaded - Staging Validated, Create Direct BAR, BM Approved ... BS Approval - PED Approval).</li>
  <li>From Uploaded - Staging Validated on, the BAR's lines are frozen so they match what you sent. To change it, make a new BAR.</li></ol></section>
  <section class="panel"><h2>6. Back up</h2><ol>
  <li>Your BARs live only in this browser. Choose "Download a backup" on the BAR Builder regularly and keep the file safe.</li>
  <li>To restore, choose "Restore from a backup". If a BAR differs from the one here, you choose which to keep. Reports are not in the backup: load them again.</li></ol></section>
  <section class="panel"><h2>7. If OBMS rejects a file</h2><ol>
  <li>Write down OBMS's message word for word.</li>
  <li>Fix the BAR in FACTS, download again and upload again.</li>
  <li>Email the message to <a href="mailto:tim.nguyen@vertexeducation.com">tim.nguyen@vertexeducation.com</a>, so the check can be added. See ${go('about', 'About and privacy')} for what FACTS cannot promise.</li></ol></section>
${
  !barOnly() || pageScreens().has('jem')
    ? `<section class="panel"><h2>8. Journal Entry Maker</h2><ol>
  <li>For a reclass of actuals: fill in any parts of the account code to list the expenditures (a short value matches everything that starts with it), or pick a name or vendor, or search the detail text; a Sum of actuals table then totals them, grouped and sorted the way you choose, type only the parts of each account code that change, type how much of each expenditure to move, and choose Make the entries. Each entry is dated the last day of the expenditure's month, and a reclass between funds goes through each fund's bank account (set on the Schools screen).</li>
  <li>For an approved BAR: load PED's approved Budget Adjustment Request Report as an Excel file. Decreases are credits and increases are debits, dated with the last PED approval date.</li>
  <li>Load the school's AptaFund Chart Of Accounts report and PED's Chart Line Listing (CSV, Excel or the zip; OBMS exports one fund at a time) once per year; FACTS then lists any account strings you must add in AptaFund first and stops codes PED does not allow. The Fix invalid UCOA codes tab finds those codes in a fund and makes the reclass entries.</li>
  <li>Copy the lines or download the Excel, key the entry into AptaFund, then save it here and add its status and AptaFund number. Expenditures you already reclassed are not offered twice. FACTS does not make Encumbrance entries; AptaFund does those.</li></ol></section>`
    : ''
}${!barOnly() ? proSection('9. ') : ''}`;
}
