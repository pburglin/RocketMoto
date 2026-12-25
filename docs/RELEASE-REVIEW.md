# Rider roadmap review · 24 December 2026

Baseline is GitHub main at ac95b33. The local ledger commit is cd71137. The local checks below cover only part of the acceptance plan.

## Evidence from the Mac preview

- The desktop demo returned one Bartlett Lake Road card and one map pin. Opening details displayed confidence, conditions, planning and briefing. Back restored the query and the pin.
- Switching demo profiles changed the history and Passport from two rides to one. Guest mode removed the personal profile. This exercises rendering only. Supabase session isolation still requires staging.
- At 390 × 844, the Explore and detail pages measured 390 pixels wide with no horizontal overflow. Selecting the card highlighted its pin. A demo download changed the pack count from zero to one. Removing it restored zero. Reopening in airplane mode and testing GPS loss on a device remain outstanding.
- Live public reads counted 359 routes, 243 stage metadata records, 601 photo records and 359 route caches. The 116 missing stage rows are distinct from stale caches. Do not confuse the paved Payson–Show Low route with FR 300.

## Release dependencies

The Netlify production command validates the existing public schema and builds the frontend. It does not install SQL. Apply only missing migrations from `20261224000200` through `20261224000600` in version order on a staging copy with real PostGIS and authentication. Verify guest access, two rider accounts, moderation, private sharing, browser payload and recovery before promotion. If riders have contributed records, roll back the application only. Never drop populated tables.

### Guest preflight for migrations 8–12

Netlify runs `node scripts/check-production.mjs` before building production. It requires an HTTPS Supabase URL and a public publishable or anon key. Every probe uses `HEAD`, refuses redirects and times out after 15 seconds. Errors identify the failed check without logging credentials, response bodies or rider records.

- Public tables must allow zero-row projections for routes, stages, conditions and public user identities.
- The bounded Explore RPC and both leaderboard RPCs must accept one-item requests. Explore uses a small bounding box with map pins disabled. The shared-trip lookup uses a fresh synthetic UUID without creating a share.
- After confirming public identity access, each separate `users` projection for `location`, `theme` and `distance_unit` must return HTTP 401 or 403 at `limit=0`. Missing columns, server errors and successful private reads block release.

Run `node --test tests/preflight.test.ts` offline with mock responses. These probes check guest HTTP access only. Verify response contents, owner profile access, share creation and revocation, trip and Passport isolation, and authenticated policies separately on staging.

No hosted staging environment exists yet. The local PostGIS tests emulate identity claims. They do not cover GoTrue, PostgREST grants, session refresh or Netlify configuration. Before production, verify a guest and two distinct accounts through the hosted client, including profile updates and isolation, with synthetic data.

## What counts as evidence

1. Separate a route's author, source, permission to reproduce the track, date checked and evidence for motorcycle access. An OSRM result proves none of those. Preserve original GPX points and per-segment breaks. Compare the ordered path against reference turns in both directions. Google Maps can recalculate a road, so make the track available independently.
2. For each proposed import, record the country or state, normalized road identifiers, end points, surface, travel direction, geometry source, rights, photo subject and original license URLs. Check for a reverse duplicate and near-identical corridors even when titles differ. Record rejected candidates and quarantine uncertain ones. Only count the unique production IDs returned after insert.
3. Reconcile the 329 + 22 + 8 prior checks by ID. Recheck FR 300, Middlemarch, Swift Trail and Moki Dugway against the latest revision. A previous report marking a route unpublished is not evidence to modify an existing ride. Test a loop with coincident endpoints and a trail where driving directions bypass the dirt segment.

## Release scenarios

| Scope | Exercise | Pass criteria |
|---|---|---|
| RM-101, 107 | Load a confirmed GPX, calculated road and route with only end points | Status, dates and attribution correspond to evidence. GPX round trip retains ordered points. Card and detail agree. Access mileage stays separate. Show numerator and denominator by supported field. |
| RM-102, 103 | Open Tucson via cold link, filter, pan, search area, page, open a result and go back | No global startup fan-out. Record browser bytes and rows for a 10k fixture. No repeated IDs or lost query, list scroll, bounds or focused item. Block tile access and repeat by keyboard. |
| RM-104–106 | Use a blank account, favorite a twisty road, then queue a short gravel ride. Reorder and finish a ride in a second session | Both collections independently affect the explanation. Queue order wins over score. The same ride appears once. Undo, reset and disable preserve collections. Sign-out removes suggestions before the next session renders. |
| RM-108, 204 | Add a dated obstacle, approve, correct and expire it | Only approved fresh observations appear publicly. No private notes in the digest. A repeated refresh cannot duplicate a notice. Muting and read state follow the account. |
| RM-201–203 | Switch street and trail bikes, plan four hours from Peoria, then shorten the budget below feasible travel | Include verified return travel and fuel reserve. Do not imply an unverified trail is open. Show data age and handle unavailable forecasts or services. No fabricated loop to fill an empty result. |
| RM-301 | Explicitly download a route, close the browser, reopen offline, interrupt GPS and delete the download | Store only licensed, requested material. Never cache auth or private API responses. Distinguish no position from off course. Verify recovery and deletion. |
| RM-302, 303 | Export and revoke a two-day trip, view as an unrelated rider, undo a completion | Check each leg, connector and day total. Exclude notes and identity from shared exports. Revocation prevents subsequent fetches. Passport history and mileage reconcile with completions. |

## Promotion

For every data change, test an isolated upgrade with existing records, guest and two riders. Verify author and reviewer boundaries and roll back without losing contributions. Inspect generated bundles for secrets. Capture the previous deploy, approved commit, successful production build and live checks against that revision. If an integration cannot be exercised, keep its item open. Keep synthetic benchmarks separate from production measurements.
