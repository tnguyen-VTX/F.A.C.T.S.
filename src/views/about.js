import { $ } from '../lib/format.js';
import { barOnly, pageScreens } from '../mode.js';

const help = `<button class="linkbtn" data-act="nav" data-v="help">How to use</button>`;
const contact = `<section class="panel"><h2>Report a problem</h2>
  <p>Email <a href="mailto:tim.nguyen@vertexeducation.com">tim.nguyen@vertexeducation.com</a> with what you did and what you saw. Do not attach reports; they contain employee data.</p></section>`;

// The Prorated Salary Calculator: what it keeps, what it does not, and what to check
const proData = `<li>The <b>payroll setup</b> (contract types, work calendars, pay schedule, positions, the school's job matches and the warnings marked good) is saved in this browser for each school and year. It holds no employee data. Download the setup file on Payroll setup to keep a copy or move it to another computer.</li>
  <li><b>Employee reports</b> (contract and stipend fillers, contract PDFs, the Employee Job With Allocation Details report's jobs, the Payment Distribution Summary) stay only until the page is closed, unless you tick "Save this report in this browser": then they are kept here for 30 days, with Remove buttons. The jobs report's account codes (never names or pay) are added to the school profile.</li>
  <li>Nothing typed about an employee is stored, and a warning marked good on Prorated salary lasts only while the page is open. The printed or saved PDF is the record.</li>`;
const proChecks = `<li>Compare each result with AptaFund before keying it. FACTS warns about what it can see; warnings show on the screen only, not on the printout, so check each one before printing.</li>
  <li>A final payout from the jobs report uses the job's Salary / its Work Days. When the school's calendar counts a different number of days, you are warned; change Work Days on the contract if AptaFund's number is wrong.</li>`;
const proLimits = `<li>AptaFund reports: Master Positions, Payroll Pay Periods, Employee Job With Allocation Details and Payment Distribution Summary (.xlsx); the school's own calendar and pay schedule workbooks, contract and stipend fillers, and signed contract PDFs with text in the layouts it knows (RGS's Certified Employee Contract and Additional Services form, Gilbert's combined contract and stipends, Cesar Chavez's Licensed School contract with its Additional Services forms, Gordon Bernell's Certified Administrator contract; a scanned PDF or another layout is typed in). Off-contract work forms are not part of the calculation.</li>`;

// Plain-language page: what runs where, what is stored, and what to double-check.
export function viewAbout() {
  const pro = barOnly() ? pageScreens().has('prorated') : true; // the full app has the calculator's screens too
  if (barOnly() && pro) {
    $('#main').innerHTML = `<header class="ph"><h1>About, privacy and limits</h1><p class="sub">What the Prorated Salary Calculator does with your files, and what it cannot promise.</p></header>
  <section class="panel"><h2>Where your data goes</h2>
  <ul><li>Files are read <b>in your browser</b>. Nothing is uploaded, and the page makes no requests to other sites.</li>
  ${proData}
  <li>This site's other tools share this browser storage address, so they could read what is saved here. Do not use a shared or public computer.</li></ul></section>
  <section class="panel"><p>Step-by-step instructions are on ${help}.</p>
  <h2>What to check yourself</h2><ul>${proChecks}</ul></section>
  ${contact}
  <section class="panel"><h2>Limits</h2><ul>${proLimits}
  <li>Use a current desktop browser.</li>
  <li>No warranty. The calculator helps prepare prorated salaries and final payouts; you remain responsible for what is entered in AptaFund.</li></ul></section>`;
    return;
  }
  $('#main').innerHTML =
    `<header class="ph"><h1>About, privacy and limits</h1><p class="sub">What FACTS does with your files, and what it cannot promise.</p></header>
  <section class="panel"><h2>Where your data goes</h2>
  <ul><li>Reports are read <b>in your browser</b>. Nothing is uploaded, and the app makes no requests to other sites.</li>
  <li>An award letter PDF is read in this browser by a reader bundled with the app (nothing is sent anywhere) and is not stored; only the BAR you build from it is saved.</li>
  <li>The app keeps school profiles, saved BARs, drafts and the parsed rows of loaded reports in <b>this browser only</b>. Another computer or browser starts empty.</li>
  <li>This site's other tools share this browser storage address, so they could read what is saved here. Do not use a shared or public computer.</li>
  <li>Reports contain employee names and pay. Parsed rows older than 30 days are removed automatically. "Clear loaded reports" removes them at once.</li>
  <li>Use <b>Download a backup</b> on the BAR Builder regularly. It holds profiles, saved BARs, drafts and settings, never reports. Clearing the browser's site data erases everything else.</li>
  ${pro ? proData : ''}</ul></section>
  <section class="panel"><p>Step-by-step instructions are on ${help}.</p>
  <h2>What to check yourself</h2>
  <ul><li>Compare totals with the AptaFund reports and every BAR with OBMS before you submit. FACTS warns about problems it can see; it cannot see everything.</li>
  <li>The upload file follows the OBMS Import and Export File Specifications v2.1.4. Until a school's first upload has been accepted, its location rule and the FTE formula are unconfirmed.</li>
  <li>A BAR is frozen once it reaches any OBMS step (Uploaded - Staging Validated or later). Prior fiscal years lock after 10/31.</li>
  ${pro ? proChecks : ''}</ul></section>
  ${contact}
  <section class="panel"><h2>Limits</h2>
  <ul><li>AptaFund reports only: the Account Summary (.xlsx) and the Fund Audit (.csv)${pro ? ' for the BAR Builder and Journal Entry Maker' : ''}.</li>
  ${pro ? proLimits : ''}
  <li>Use a current desktop browser. Large exports need enough memory.</li>
  <li>No warranty. FACTS helps prepare BARs; you remain responsible for what is submitted.</li></ul></section>`;
}
