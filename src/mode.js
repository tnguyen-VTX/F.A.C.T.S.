// "Suite page" builds: `vite build --mode bar-builder` (npm run build:bar) and `--mode jem` (npm run build:jem). Each shows
// just the screens its tool needs and no FACTS header, for a page inside a site that has its own frame. The default
// build is the whole FACTS app.
const MODE = () => import.meta.env.MODE;
const PAGES = {
  'bar-builder': {
    title: 'BAR Builder',
    home: 'bars',
    homeLabel: 'Open the BAR Builder',
    screens: ['import', 'bars', 'schools', 'help', 'about'],
  },
  jem: {
    title: 'Journal Entry Maker',
    home: 'jem',
    homeLabel: 'Open the Journal Entry Maker',
    screens: ['import', 'jem', 'schools', 'help', 'about'],
  },
  // The Prorated Salary Calculator: needs no Account Summary or Fund Audit, so it opens without reports.
  prorate: {
    title: 'Prorated Salary Calculator',
    home: 'prorated',
    homeLabel: 'Open the Prorated Salary Calculator',
    screens: ['prorated', 'payroll', 'schools', 'help', 'about'],
    noReports: true,
  },
};
// `bar-single`: the BAR Builder as one self-contained .html file (npm run build:bar:single).
PAGES['bar-single'] = PAGES['bar-builder'];
// `jem-single`: the Journal Entry Maker as one self-contained .html file (npm run build:jem:single).
PAGES['jem-single'] = PAGES.jem;
// `prorate-single`: the Prorated Salary Calculator as one self-contained .html file (npm run build:prorate:single).
PAGES['prorate-single'] = PAGES.prorate;
const page = () => PAGES[MODE()] || null;
export const barOnly = () => !!page(); // true for either suite page
export const pageTitle = () => page()?.title || '';
export const homeScreen = () => page()?.home || 'budget';
export const homeLabel = () => page()?.homeLabel || 'Open the budget';
export const noReports = () => !!page()?.noReports; // a suite page that works with no reports loaded
export const pageScreens = () => new Set(page()?.screens || []);
export const BAR_SCREENS = new Set(PAGES['bar-builder'].screens);
