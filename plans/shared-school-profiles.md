# Shared school profiles (draft, not approved)

**Goal.** School profiles (district code, account code layout, funds, positions, payroll account codes, bank accounts, BAR defaults) live in one shared place, so every Vertex user sees the same schools in the BAR Builder, Journal Entry Maker and Prorated Salary Calculator, and ties them to the schools on the facts.ledgerandlearning.com School Dashboard.

**Today.** Profiles are saved in each person's browser (`facts.profiles.v1`), seeded with Gilbert on first run. Nothing is shared. The backup file can carry them between computers by hand.

**Answers from Andres (12/23/2026).**
- Schools are stored in a database (Cloudflare D1). The dashboard loads and saves them through an API on the site, behind the sign-in.
- The site has an admin role (Andres is the built-in admin and can add others on the Admin page). Dashboard admins can see and manage every school's dashboard, so he will add a separate **"can edit profiles"** permission for the planner's owner and the team leads. Admin is not the same as profile editor.
- Andres will add the small service on the site: list schools, read a profile, save a profile, with the permission checked on every save. It keeps each version with who changed it and when, so a bad edit can be undone. Any signed-in Vertex user can read profiles, even without dashboard access.
- The school id is the field `id`, a short text code like `cvc`. It does not change when the school's name changes. FACTS keys everything by this id, never by name.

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
1. ~~How does the dashboard store its schools?~~ Answered: D1 database behind a site API.
2. ~~Which field is the school id?~~ Answered: `id`.
3. ~~Contacts and bank codes in the shared copy?~~ Decided 12/23/2026: yes, the whole profile is shared, including BAR contact names (name and title) and bank account codes. Contacts are stored on the site, so the API must stay behind the sign-in.
4. ~~A school not on the dashboard?~~ Decided 12/23/2026: yes, allowed. A profile can be saved for an id the dashboard does not have; the dashboard shows it as "profile, no dashboard yet". An editor chooses a new short id when creating it, and it cannot change afterwards.
5. The multi-year financial planner: what it needs from a profile (funds, school size, other settings) is not known yet. Shared profiles should leave room for fields a later tool adds, so a new tool does not require a new site service.
6. ~~Admins~~ Answered: a separate "can edit profiles" permission, held by Andres, the team leads and the planner's owner. Who gets it is Andres's and the user's call.
7. ~~Who builds the API~~ Answered: Andres adds it on the site. FACTS needs its exact shape (URLs, fields, errors, how the id and the current user come back) before any code is written.
8. Existing profiles: a school's profile has no `id` on the dashboard until someone links it. How do today's browser-only schools (Gilbert, Cesar Chavez, RGS...) get matched to dashboard ids?

Plan approved: no.
