# RocketMoto persistent task pipeline

[Standing responsibilities](../AGENTS.md) apply to every item. Codex owns design, coordination and review. Antigravity owns coding, browser work, research, assets, testing and deployment. The delivery target for requested features is [RocketMoto](https://rocketmoto.us).

Work top to bottom within each priority. Keep IDs stable when reordering. Update this file at handoff, review, release or blockage. Unchecked means queued unless marked in progress, in review or blocked. Record the next action and evidence beside each active ID. Check off only after verification. Keep a dated completion history.

## P0 · Finish existing work first

- [ ] **RM-001 · Domestic routes.** Reconcile production IDs against the import ledger. Last count was 40/100 Arizona and 64/100 combined California, Utah, Nevada and Colorado additions. Research remaining real motorcycle routes, verify intended roads, endpoints, metadata and two relevant licensed photos each. Reject duplicates and unsupported candidates. Confirm insert counts and test each new link.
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
