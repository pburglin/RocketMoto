# RocketMoto persistent task pipeline

[Standing responsibilities](../AGENTS.md) apply to every item. Codex owns design, coordination and review. Antigravity owns coding, browser work, research, assets, testing and deployment. The delivery target for requested features is [RocketMoto](https://rocketmoto.us).

Work top to bottom within each priority. Keep IDs stable when reordering. Update this file at handoff, review, release or blockage. Unchecked means queued unless marked in progress, in review or blocked. Record the next action and evidence beside each active ID. Check off only after verification. Keep a dated completion history.

## Delivery review · 2026-12-24

Mac checkout `release/rider-roadmap` starts from the task ledger at `cd71137`. The initial GitHub main revision is `ac95b33`. Keep existing approvals, private saves and original tracks intact.

### Local review · 17:58 Arizona

- RM-102 personal collections and leaderboard pagination implemented locally. All seven leaderboard SQL tests passed, including rollback. Rechecked 26/26 PostGIS cases. Verify browser payloads and signed-in journeys on hosted staging.
- RM-106 owner RPC and private column restrictions tested with two synthetic identities via scripts/test-own-profile.sql. Fresh install succeeded, refused repeat installation and allowed public identities, routes, Explore and both leaderboards without direct location reads. Simulated legacy upgrade redacted get_top_authors locations even with old column grants. See docs/PROFILE-PRIVACY.md and docs/SELF-HOSTING.md.
- Antigravity Helium Medium integrated the changes. Codex reran 256/256 tests, typecheck, production build and npm audit (zero known vulnerabilities). Main JS is 761.68 kB minified. Keep the bundle warning open.
- Owner confirmed there is no staging project. No remote writes. Before release, provision isolated Supabase staging, verify versions 8–12 and real guest/two-account flows, and complete physical offline/GPS checks. Continue catalog evidence and path review independently. Local SQL role simulation does not validate hosted authentication.

### Earlier recheck · 17:43 Arizona

Use Antigravity Helium Medium first, Antigravity Claude Sonnet 5.5 Medium second, Pi Astra 6.3 Light third and Codex Astra 6.3 Light last. Codex coordinates and reviews. The owner confirmed the repository is public after an approval check flagged possible GitHub transfer. Keep credentials, local reports and rider data out of handoffs. Pi failed to acquire its local trust lock in this session.

- RM-301 now opens saved packages in offline Ride Mode with explicit GPS start, deviation checks, stale and weak signal handling, stops, notices and package deletion. Verified Bartlett Lake save, offline page reopen, GPS off by default, and deletion in the desktop demo. Test actual loss of network and GPS on physical devices before closing. All 230 app tests, TypeScript, production build and whitespace checks passed.
- RM-102–103 and RM-108, 302–303 passed 26 checks twice with real PostGIS 3.7 using PGlite 0.6.4 and its PostGIS extension 0.3.4. To reproduce, point RM_PGLITE_DIR at the directory containing @electric-sql and run `node scripts/review-migrations.mjs --postgis`. Tucson page one returned 104,293 bytes and the bounds query used routes_start_point_gist_idx. Hosted authentication remains unverified.
- RM-001–003 now have scripts/catalog-corridors.mjs with seven synthetic tests. Use full route geometry in memory for overlap review. The safe public index omits actual track points. Do not infer clearance from endpoints.
- RM-001–003 local comparison of 39 OSRM paths against all 359 public cached tracks flagged three names for review. Nine Mile Canyon Road, Bear Lake Scenic Byway and Wolf Creek Pass need manual alias checks. The other 36 have no detected overlap, which does not establish access, photos or track correctness.
- RM-102 scoped personal collection reads are under review. Leaderboard pagination and a separate blank-instance SQL builder are in progress. Verify private bookmarks, queue items, profile history and guest trip links after scope changes.

### Earlier recheck · 17:07 Arizona

Antigravity Helium resumed implementation. Claude Sonnet also passed a connectivity check. For unattended CLI jobs use scoped built-in file tools. Run verification separately if the CLI cannot start its command tool. Keep local audit reports and credentials out of model prompts. The hourly follow-up is active. No production changes made.

1. RM-303 client wiring, status and opt-in fixes landed locally. RM-104–106, 201 and 204 now guard session changes and stale requests. Typecheck, build, git diff --check and 219/219 application tests passed after Home integration. The bundle exceeds the 700 kB warning threshold.
2. RM-102–103 scope Explore, detail and Home. Home queries up to 50 nearby summaries and 200 collection entries. It uses the existing activity RPC filtered by ID to preserve saves, photos, votes, comments and completions. Check ordering for dense regions and verify guest tag access, deep links and payload on real PostGIS. Favorites, Profile, My List and Leaderboards still have full-state reads.
3. RM-108 and RM-302–303 passed 26/26 disposable PGlite checks including populated rollback refusal, empty rollback, moderation and two-rider access. The 10,000-route Tucson fixture returned 105,565 bytes on page one and 13,251 on page two. Still require real PostGIS and authentication checks.
4. RM-001–003 public run decoded 359 tracks and flagged 43 distinct records for review. Investigate the Bagdad to Iron Springs photo. None of the 39 domestic candidates matched a production title, core name or endpoint pair. Twenty matched only historical drafts. Eighteen others passed automated screening and Feather River Highway needs another landscape image. Check actual corridors and rights independently. No new routes are cleared for publishing. Arizona and Netherlands research handed off.
   Review docs/catalog-sources.md for 11 Netherlands and 10 Arizona leads. Check NL-03/04/05/07/08/09/11 and AZ-03/06/07 for existing or overlapping corridors before further work. No evidence of clearance to count these as new. RM-107 coverage measured distance and duration on all 359, surface on 235 and difficulty on 192. No structured gain, peak, elevation profile, direction, surface percentages or technical sections were found. Only two of ten fields reached 95%.
5. RM-101, RM-104–107, RM-201–204 and RM-301 need the remaining acceptance scenarios in docs/RELEASE-REVIEW.md, including coverage, authenticated privacy, ride times and offline recovery. No staging configuration was available in this checkout. Run the full release checks on staging before publishing.

### Earlier handoffs and historical checks

- RM-001–003 in review. The prior 329-route sweep and 22 + 8 increments establish 359 reachable links. Reconcile the IDs before counting additions. The mixed-road report flagged Middlemarch Road, Swift Trail and Moki Dugway among published candidates. Check the newer stored geometry against those older findings. The report explicitly excluded FR 300, so review it separately.
- RM-102–103 handed off for bounded reads, paging and map discovery. Gate release on actual network payloads as well as synthetic page tests. Confirm a direct deep link works with a cold cache and no map tiles.
- RM-001–003 public read via scripts/catalog-public.mjs confirmed 359 IDs, all prior 329 plus 30, with 359 cached paths. Of 148 historical records 32 warranted review. The live FR 300 path is 69.771 km and marked verified. Do not restore the obsolete 130.63 km draft. Swift Trail and Moki Dugway require independent track evidence. The 28-candidate research queue yielded 5 existing entries, 10 rejections and 13 needing more evidence. No imports approved.
- RM-102–103 returned for migration numbering, rollback isolation and pagination fixes. Initial review ran 102 tests with failures in rollback and scroll restoration. Check direct detail and home reads as well as Explore.
- RM-101, RM-104–108, RM-201–204 and RM-301–303 handed off after approval for Helium project context. Review the Profile/Passport, garage/planner and detail/offline integrations together against docs/RELEASE-REVIEW.md. Confirm account isolation before release.

## P0 · Finish existing work first

- [ ] **RM-001 · Domestic routes.** The 151-ID baseline yields 28/100 Arizona and 49/100 combined California, Utah, Nevada and Colorado additions. Prior 40/64 counts remain unsubstantiated. Reconcile the 45 unmatched historical SQL rows before importing. Research remaining real motorcycle routes, verify intended roads, endpoints, metadata and two relevant licensed photos each. Reject duplicates and unsupported candidates. Confirm insert counts and test each new link.
- [ ] **RM-002 · International routes.** Reach 25 each from the last counts of France 23, UK 21, Netherlands 14, Morocco 21, Turkey 18, China 12 and Indonesia 22. Apply RM-001 checks with one licensed photo minimum. Verify motorcycle access and correct detours before publication.
- [ ] **RM-003 · Geometry audit.** Compare stored paths with named roads and credible tracks, starting with dirt roads and loops. Check map, GPX and Google Maps handoff, including Old Rim Road. Preserve originals, document unresolved discrepancies and retest repairs. Repeat the full link sweep after final imports.

## P1 · Trust, discovery and signed-in home

- [ ] **RM-101 · Route confidence.** Distinguish verified track, calculated route and insufficient evidence. Preserve imported GPX geometry, show provenance and verification date, support map-based corrections and flag navigation deviations. Test a trail bypass and a loop. Never infer verification from a cached path.
- [ ] **RM-102 · Scale Explore.** Replace global startup reads with bounded geographic queries, stable pagination and on-demand details. Test 10,000 records, first-page payload, duplicate-free scrolling, account changes and Back with Tucson filters intact.
- [ ] **RM-103 · Map discovery.** Build on RM-102 with synchronized cards, clustered map, desktop split view, mobile bottom sheet and Search this area. Preserve position, keyboard navigation and a usable list when tiles fail.
- [ ] **RM-104 · Signed-in landing recommendations.** Use surface, tags, difficulty and length from Favorites and My List to rank unseen nearby routes within the selected origin and preferences. Respect explicit filters. Explain each suggestion using actual signals. Deduplicate, hide completed rides by default in this section and keep already queued rides in RM-105. Test that changing either collection affects ranking independently.
- [ ] **RM-105 · Pick up where I left off.** Show the next ride in My List order, distance to start, quick access to Favorites and a return to the last Explore search. Reflect reorder, save, removal and completion across devices. Preserve the stable hero layout and arrow keys.
- [ ] **RM-106 · Personalization controls and privacy.** Ship alongside RM-104/105. Offer fewer like this, undo, reset suggestions and a personalization toggle. Never erase Favorites or My List on reset. Provide local picks for empty accounts, manual origin after GPS denial and the existing guest experience. Verify sign-out and account switching on shared devices with no stale recommendations or private notes.
- [ ] **RM-107 · Ride briefing.** Reconcile card and detail distance/time, separate travel to start, show surface breakdown, elevation profile, difficulty, direction, technical sections and persistent actions. Backfill from documented sources. Measure coverage against 95% for each essential field. Suppress unsupported values.
- [ ] **RM-108 · Current conditions.** Collect dated, geolocated obstacle and closure reports with optional photos, moderation, expiry and corrections. Show fresh reports on maps and details. Distinguish official restrictions from community observations and unknown status.

## P2 · Personalized planning

- [ ] **RM-201 · Motorcycle garage.** Save multiple bikes, active bike, range, skill and terrain preferences per rider. Explain compatibility and update RM-104 when switching bikes. Keep discovery usable without a garage.
- [ ] **RM-202 · Plan my ride.** Suggest up to three distinct loops from a start, time budget, bike, terrain and road preferences. Include outbound and return travel, reuse verified paths, allow regeneration and saving. Test a four-hour Peoria ride and an honest no-match state.
- [ ] **RM-203 · Fuel, stops and weather.** Add optional layers for fuel, rest, services and viewpoints. Flag gaps against active bike range, suggest alternatives and show forecasts along the ride at estimated arrival times. Display timestamps and handle unavailable data.
- [ ] **RM-204 · Saved ride updates.** Provide an opt-in signed-in digest of material changes to Favorites and My List, including closures, updated tracks and new condition reports. Link directly to the affected section, deduplicate and allow mute and mark read. Keep private notes out of notifications.

## P3 · Riding, trips and community

- [ ] **RM-301 · Offline downloads and Ride Mode.** Package licensed maps, tracks, stops, GPX and dated conditions. Provide storage controls, high contrast, large controls and off-course cues. Verify airplane-mode reopening, GPS loss and safe recovery on supported devices. Document platform limits.
- [ ] **RM-302 · My List trip planner.** Create named multi-day itineraries with ordered rides, legal reversals, connectors, lodging, meetups, fuel gaps and daily totals. Export GPX and revocable trip links or QR codes. Test recipient access and exclude private notes by default.
- [ ] **RM-303 · Riding Passport.** Show personal history, mileage, regions, map and achievements. Prompt for optional accuracy, difficulty, conditions and photos after completion. Verify undo, moderation and privacy. Retire synthetic rankings as genuine participation grows.

## Release checks

For application changes run npm test, npm run typecheck and npm run build. Include task-specific regression checks, mobile and desktop evidence, and guest and two-account isolation checks where relevant. Record migration and rollback plans for data changes. Verify the live deployment and affected journeys before closing. Measure discovery time, saves, navigation starts and repeat use with privacy-preserving aggregate data where available.

## Verified history · 2026-12-24

- [x] **RM-901 · First-contribution review.** Live at ac95b33 with one authorized reviewer. Approval enables automatic publication for future contributions.
- [x] **RM-902 · Current catalog link sweep.** Antigravity covered 329 + 22 + 8 = 359 routes across successive runs. Latest eight passed click/Back, direct links and map path rendering without reported errors. All 359 had cached paths. Intended-road accuracy remains RM-003.
