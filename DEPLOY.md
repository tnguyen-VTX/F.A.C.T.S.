# Deploying the BAR Builder, the Journal Entry Maker and the Prorated Salary Calculator (for the site owner)

All three tools are static files, built from the same code (repository `tnguyen-VTX/F.A.C.T.S.`, branch `main`; the older `facts-tools` branch is out of date, do not build from it). There is no server code, no database and nothing is uploaded: every report is read in the user's browser.

## Build

Needs Node 18 or newer.

```bash
npm install
npm run build:bar      # writes dist-bar-builder/  (BAR Builder only; use this one for the suite)
npm run build:jem      # writes dist-jem/  (Journal Entry Maker only; a second tool page for the suite)
npm run build:prorate  # writes dist-prorate/  (Prorated Salary Calculator only; opens on Load reports, no report required)
npm run build:prorate:single  # one self-contained file, dist-prorate-single/FACTS-Prorated-Salary-Calculator.html (for handing out; not for the site)
npm run build          # writes dist/  (the whole FACTS app, including the older v0.1 screens)
```

If `npm install` cannot reach `cdn.sheetjs.com` (the spreadsheet reader is downloaded from there), install `xlsx` from the npm registry instead; the app works with 0.18.5 and 0.20.3.

## Put it on the site

1. Copy the whole `dist-bar-builder/` folder to the web server, for example to `/bar-builder/` on `facts.ledgerandlearning.com`, the whole `dist-jem/` folder to, for example, `/journal-entry-maker/`, and the whole `dist-prorate/` folder to, for example, `/prorated-salary/`, all on the **same subdomain** (the pages share browser storage: school profiles and loaded reports; the calculator also keeps each school's payroll setup there). Keep each folder's files together; a page loads `assets/` and `brand/` next to its `index.html`.
2. Add a link to each in the suite's sidebar. The BAR Builder page has its own menu (Load reports, BAR Builder, Schools, How to use, About) and the Journal Entry Maker page has its own (Load reports, Journal Entry Maker, Schools, How to use, About); the Prorated Salary Calculator page has Load reports, Payroll setup, Prorated salary, Schools, How to use and About (it opens on Load reports; no report is required, "Manual setup: no reports to provide" goes to Payroll setup, and a school needs a payroll setup before it can calculate; employee reports stay only in the open page unless the user saves them in the browser for 30 days); each has its own title and none draws a site header when the site's own top bar and title band are on the page.
3. Paths are relative, so any folder works. Serve it over HTTPS.

## Security notes

- **Sign-in:** none is planned (owner's decision). The page is public and holds no data until a user loads reports in their own browser. If sign-in is added later, it must cover this folder's files too.
- **Browser storage:** the page saves school profiles, BARs and the parsed rows of loaded reports (employee names and pay) in the user's browser, under names starting with `barbuilder`. Every tool on the same subdomain shares one browser origin and could read them; no separate subdomain is planned (owner's decision), so keep analytics, chat and other third-party scripts off this site.
- **Content-Security-Policy:** the build adds this as a meta tag: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`. If the server can send headers, send the same policy as a header and add `frame-ancestors 'self'`.
- The page makes no outside requests.

## Check after deploying

- Each page loads, its menu shows five items (six on the calculator), and the title is "BAR Builder", "Journal Entry Maker" or "Prorated Salary Calculator".
- On the calculator: one top bar and one title band (not two), it opens on Load reports, and a school's pay schedule workbook or Payroll Pay Periods Report can be dropped on the Pay schedule card (or chosen on Payroll setup) (read in the browser; nothing is sent).
- Load reports accepts an Account Summary (.xlsx) and a Fund Audit (.csv), on either page, and nothing is sent anywhere (browser developer tools, Network tab: only requests to the same site).
- Contact for problems: tim.nguyen@vertexeducation.com.
