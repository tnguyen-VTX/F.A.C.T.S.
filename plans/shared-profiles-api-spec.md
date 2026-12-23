# Shared school profiles: what the site needs to provide

For Andres. Draft for discussion, 12/23/2026. Background and decisions are in `shared-school-profiles.md`.

## What a profile is
One JSON object per school, about 2 to 30 KB (see `shared-profiles-sample-profile.json`, which uses made-up funds). It holds the school's setup: account code layout, funds, the 3-digit OBMS upload location rule, bank account pattern, benefit rates, the positions it hires and the payroll account codes. It holds **no** reports, employee pay or dates, saved BARs or journal entries; those stay in each person's browser. The site should treat the profile body as opaque JSON (FACTS adds fields over time) and only look at `id`.

`contacts` (the names and titles typed for BAR contacts) is part of the profile and is **stored on the site**, like everything else in it (decided 12/23/2026). That is another reason the API stays behind the sign-in.

## Who can do what
- **Read** (list and get): any signed-in Vertex user, even without dashboard access.
- **Save** and **restore**: only users with the new "can edit profiles" permission, checked on the server on every request. FACTS hides the edit buttons for everyone else, but the site is what enforces it.
- Everything requires the site sign-in. Nothing is public.

## Proposed endpoints (names are yours to choose; this is the shape FACTS needs)
All JSON. Same site, so no cross-origin setup.

| Call | Does | Returns |
|---|---|---|
| `GET /api/profiles` | List schools | `[{ id, name, abbrev, version, updatedAt, updatedBy }]` |
| `GET /api/profiles/:id` | One profile | `{ id, version, updatedAt, updatedBy, profile: {...} }` |
| `PUT /api/profiles/:id` | Save (create or replace). Body `{ baseVersion, profile }` | `{ id, version, updatedAt, updatedBy }` |
| `GET /api/profiles/:id/versions` | History, newest first | `[{ version, updatedAt, updatedBy, note }]` |
| `GET /api/profiles/:id/versions/:n` | One old version | same as get |
| `POST /api/profiles/:id/restore` | Body `{ version }`; saves that version as a new version | like save |
| `GET /api/me` | Who is signed in and whether they can edit | `{ email, name, canEditProfiles }` |

## Rules
- **id**: the dashboard school's `id` (e.g. `cvc`). FACTS keys everything by it and never by name. A `PUT` for an id that is not on the dashboard is **allowed** (decided 12/23/2026): the school gets a profile with no dashboard yet, and the dashboard can list it as such. The id of a school never changes once created. The profile body's own `id` field must equal the URL id.
- **Versions**: every save creates a new version number (1, 2, 3...). Old versions are never edited or deleted. A restore creates a new version that copies the old one.
- **Two people saving at once**: the save sends `baseVersion`, the version the person started from. If it is not the current version, reject with `409` and return the current version, so FACTS can show what changed instead of overwriting it.
- **Who and when**: stored by the server from the sign-in, never taken from the request body.
- **Validation**: the site only checks that the body is JSON, under a size limit (say 256 KB), and that `id` matches. FACTS validates the contents.
- **Errors**: `401` not signed in, `403` signed in but not allowed to edit, `404` unknown school or version, `409` stale `baseVersion`, `413` too large. A short JSON `{ error }` message with each.
- **Dashboard link** (optional): the dashboard could show a school's profile status ("profile set up / not yet") and link to each tool with the school preselected, e.g. `/bar-builder/?school=cvc`. FACTS would honor `?school=`.

## Questions for Andres once the build starts
1. What are the real URLs, request and response shapes, and error messages? (Share the finished spec or a sample call, and I will match FACTS to it.)
2. How does a page get the signed-in user? Is `/api/me` (or something like it) available, and does it say whether the user has the "can edit profiles" permission?
3. Does the sign-in work for the three tools' pages the same way it does for the dashboard (cookie on the same site), including the pages opened inside the site frame?
4. Rate and size limits on the API, if any.
5. Can a dashboard school be listed with no profile yet, so FACTS can show "no profile yet: set one up"? And the reverse: a profile with no dashboard school is allowed, so how should the dashboard show it? Which dashboard fields (name, abbreviation) should FACTS use to prefill a new profile?
6. Is there a test or staging copy of the site and the API where I can try it before it goes live?
7. Who gets the "can edit profiles" permission at first?
8. Are the existing browser-only profiles (Gilbert, Cesar Chavez, RGS and others) to be uploaded by the user who set them up, or would you load them directly? I need each one's dashboard `id` to match them.
