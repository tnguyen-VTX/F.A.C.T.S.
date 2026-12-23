# Note for Andres: loading the updated tools onto facts.ledgerandlearning.com

## What changed

These files are from before any site name or logo change (the ABACUS rename is being considered). Once the name and logo are final, they will be updated and sent again.

- **BAR Builder:** combined maintenance BARs are grouped by function series, account lines are added one box per section, a paste box takes rows of `code<tab>amount`, Undo and Redo for adds, and every line is checked against the PED UCOA (a line not in it is a Stop, because OBMS rejects it as an "Invalid COA Line"). A button on that Stop opens the Journal Entry Maker. The sideways scroll on Load reports is fixed.
- **Journal Entry Maker:** the same UCOA check, plus a "Fix invalid UCOA codes" tab (one fund at a time: lists codes PED does not allow, suggests allowed ones, makes the reclass entries). The PED Chart Line Listing upload reads Excel as well as CSV and zip. Exported entries have the school name on row 1 and file names like `CCC - JE To reclass expenditures-11000 - 2026 10 31.xlsx`.
- **Schools (all tools):** funds can be added from an Account Summary Report.
- **Prorated Salary Calculator:** new page, not deployed yet (see the table).
- **NMPSIA Reconciliation:** restyled to the FACTS colors and fonts (logic unchanged), light only, and it now has the current Ledger & Learning logo.
- **Look:** all can draw the site look themselves (top bar, blue title band, blue left sidebar) with the current logo. On your site they notice that your shell is already on the page (a `.portal-bar` or `.portal-hero` straight under `<body>`) and draw none of their own, so nothing is doubled.

## Which files to use

| Tool | For the site | For handing out as one file |
|---|---|---|
| BAR Builder | `npm run build:bar` then upload `dist-bar-builder/` to `/bar-builder/` | `FACTS-BAR-Builder.html` |
| Journal Entry Maker | `npm run build:jem` then upload `dist-jem/` to `/journal-entry-maker/` | `FACTS-Journal-Entry-Maker.html` |
| Prorated Salary Calculator | `npm run build:prorate` then upload `dist-prorate/` to `/prorated-salary/` | `FACTS-Prorated-Salary-Calculator.html` |
| NMPSIA Reconciliation | `standalone/NMPSIA-Reconciliation.html` (one file, no build; it is in the repo) | same file |

Use the folder builds on the site, not the single files. Your page's Content-Security-Policy says `script-src 'self'`, and the single file carries its script inline.

Keep your shell as it is: `shell.css`, `shell.js`, the feedback dialog, the title band and the footer. The tools' own markup (`.app`, `.side`, `.nav`) is unchanged, so your `shell.css` keeps styling the sidebar.

NMPSIA is a single file. If you wrap it in your shell, its own header is hidden automatically (same rule), and it keeps a blue "Steps" sidebar of its own. All of its own style names start with `nmx-`, so they will not clash with `shell.css`.

## Prompt for Claude Code (paste into a session opened in the F.A.C.T.S. repository)

> This repo is the FACTS tools for facts.ledgerandlearning.com (see CLAUDE.md and DEPLOY.md). Check out the branch `main` (not the out-of-date `facts-tools`). Run `npm install` (if cdn.sheetjs.com is blocked, install `xlsx` 0.20.3 from npm instead), then `npm test`, then `npm run build:bar`, `npm run build:jem` and `npm run build:prorate`. Replace the existing `/bar-builder/` and `/journal-entry-maker/` folders on the site with `dist-bar-builder/` and `dist-jem/`, put `dist-prorate/` at `/prorated-salary/`, keeping our `shell.css`, `shell.js` and the shell markup in each `index.html` (the `<!-- facts-shell -->` block). Put `standalone/NMPSIA-Reconciliation.html` at `/nmpsia-reconciliation/index.html`. Do not change the tools' own code. After deploying, check in the browser that each page shows one top bar and one title band (not two), the blue sidebar, Load reports accepts an Account Summary (.xlsx) and a Fund Audit (.csv), and the Network tab shows only same-site requests.

## If something looks off

- **Two headers on a page:** the tool did not find your shell. It looks for an element with class `portal-bar` or `portal-hero` as a direct child of `<body>`. Keep them there.
- **Sidebar not blue:** your `shell.css` must load on that page.
- **Feedback button:** in the standalone files it opens a form and Send opens an email draft to the contact address (`FEEDBACK_TO` in `src/lib/feedback.js`; NMPSIA has it inline). On the site your own button and `shell.js` are used and the tool's is not drawn.
- **Logo:** the standalone files carry the site's own logo (`logo.png` from facts.ledgerandlearning.com, in `src/brand/ledger-logo.png`). On the site your shell's logo is used.
