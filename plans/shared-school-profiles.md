# Shared school profiles (draft, not approved)

**Goal.** School profiles (district code, account code layout, funds, positions, payroll account codes, bank accounts, BAR defaults) live in one shared place, so every Vertex user sees the same schools in the BAR Builder, Journal Entry Maker and Prorated Salary Calculator, and ties them to the schools on the facts.ledgerandlearning.com School Dashboard.

**Today.** Profiles are saved in each person's browser (`facts.profiles.v1`), seeded with Gilbert on first run. Nothing is shared. The backup file can carry them between computers by hand.

**What we know.** Only a few admins may change a shared profile (decided 12/22/2026, changed from "any Vertex user"). Every signed-in Vertex user can read and use the shared schools; changes still keep a history and a way to undo. The dashboard sits behind a sign-in; how it stores schools is not known yet.

## Why this needs the site, not just FACTS
FACTS is static files in the browser with no server. A shared store needs something that runs on the site: a database or file store, an API, and the site's sign-in to say who is saving. Andres owns that side.

## Shape of the change (to confirm)
1. **Site side (Andres):** a small API, behind the existing sign-in: list schools, read a profile, save a profile (admins only; with who and when), list versions, restore a version. Keyed by the dashboard's school id.
2. **FACTS side:** on start, load the shared profiles (cached for offline); Schools screen is editable only for admins and saves to the site (others see it read-only, with "Ask an admin to change this"); each profile shows its last editor and date, with History and Restore. A local copy stays as a fallback when the site is unreachable.
3. **Tie to the dashboard:** a school on the dashboard gets its profile (or "no profile yet: set one up"). The dashboard could link to each tool with the school preselected.
4. **School picker:** in every tool that uses a profile (BAR Builder, Journal Entry Maker, Prorated Salary Calculator, the full app, and the multi-year financial planner, which has not been given to Andres yet and will use the shared profiles from the start), the sidebar school dropdown lists the shared schools. A school an admin adds shows up for everyone on their next load, with no setup on each computer. Per-school work (reports, BARs, journal entries, payroll setup) is still kept in that person's browser under the shared school's id, so one school's data never mixes with another's. If the site cannot be reached, the dropdown shows the last shared list saved in the browser.
5. **Never shared:** reports, saved BARs, journal entries, payroll setup and anything about employees stay in the browser. Only the profile is shared.
6. **Migration:** each user's existing browser profiles are offered once for upload; where a shared profile exists, they compare before anything is replaced.

## Risks
- Who is an admin: the site decides (a role or list on Andres's side); FACTS only asks the site "may this user save?" and hides the edit buttons otherwise. The site must also refuse a save from a non-admin, since hiding buttons is not security.
- Someone who needs a change that day: a local, this-browser-only copy of a school could still be allowed for trying things out, clearly marked as not shared (to decide).
- Two admins edit at once: last save wins unless saves carry the version they started from (proposed: reject a stale save and show the newer one).
- A bad edit to account code layout or location rule breaks BARs for every user: show what changed, and keep history.
- Profiles hold bank account codes and contact names: the API must require sign-in, never be public.

## Open questions
1. How does the dashboard store and load its schools today (database, API, file)?
2. Which dashboard field is the school id?
3. Do the profile's contact names and bank codes belong in the shared copy, or only the layout and funds?
4. Should a school that is not on the dashboard be allowed?
5. The multi-year financial planner: what it needs from a profile (funds, school size, other settings) is not known yet. Shared profiles should leave room for fields a later tool adds, so a new tool does not require a new site service.
6. Admins: Andres is the only one today (12/22/2026). Whether the site already has an admin role or group is not known; if not, Andres adds one (even a short list of emails) so more admins can be added later.
7. Does Andres want to build the API, or should FACTS use something he already has?

Plan approved: no.
