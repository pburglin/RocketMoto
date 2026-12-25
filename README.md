# RocketMoto v2

[Persistent task pipeline](docs/TASKS.md) · [Standing responsibilities](AGENTS.md)

A desert rally stage selector for Arizona motorcyclists, rebuilt from scratch with React 19, TypeScript, Vite 8, and Leaflet. Uses the v1 Supabase project when configured. Local development without credentials uses an isolated demo.

## Running locally

```bash
npm install
npm run dev        # development server on http://127.0.0.1:4187
npm run typecheck  # TypeScript strict check
npm run build      # production bundle in dist/
npm run preview    # serves dist/ on http://127.0.0.1:4187
```

## Demo features

- **Full-bleed desert rally stage selector (`/`):** Features Yarnell Hill (AZ-89) by default with warm ivory condensed racing typography on the dark left cliff, rider framed at `75% 60%`, tight telemetry (distance, estimated ride time, climb, surface/difficulty), and a keyboard-navigable numbered strip covering 9 Arizona stages:
  1. Yarnell Hill (AZ-89)
  2. Bartlett Lake Road
  3. Seven Springs & Cave Creek
  4. Castle Hot Springs Road
  5. Oak Creek Canyon (AZ-89A)
  6. Mingus Mountain & Jerome (AZ-89A)
  7. Apache Trail to Tortilla Flat (AZ-88)
  8. Catalina Highway (Mt. Lemmon)
  9. Beeline Rim Run (AZ-87)
- **Search, origin, and filters (`/search`):** Keyword search, Near me browser GPS lookup, manual Arizona city / ZIP / `lat,lng` origin, tag filtering (multi-tag match), surface filter, max distance from origin, max stage length, hide completed, and sorting by distance, length, popularity, or newest.
- **Stage detail (`/routes/:id`):** Interactive Leaflet map with numbered markers and yellow corridor line, terrain and elevation stats, Google Maps directions (multi-waypoint stage route and directions to start point), upvotes/downvotes, favorites, completion toggle, comments, photo upload/URL gallery, and local issue reports.
- **Author-only create, edit, and delete (`/routes/new`, `/routes/:id/edit`):** Plot waypoints by clicking directly on the interactive map or placing Arizona cities/coordinates, preview straight-line distance and estimated ride time, choose stage artwork, tags, surface, and difficulty. Only the creating rider can edit or delete a stage.
- **Demo mode (in-memory only):** Switch between four seeded demo riders (or guest mode) from the top bar. Demo app data stays strictly in memory for the current session (no `localStorage`); Supabase auth persistence remains enabled when configured.
- **Profile, favorites, leaderboards, FAQ, and terms:** Miles/kilometers unit toggle, dark/light theme toggle, completion history management, saved stages, live route and contributor leaderboards, safety-first FAQ, and Terms of Service.

## Preserved assets and history

- **`supabase/migrations/`:** Original migrations preserved. One additional migration provides the v2 extension.
- **`public/*.webp` and `art/*.png`:** All production stage illustrations and source artwork are preserved and wired directly into the stage selector, cards, and detail heroes.
- **`.agents/skills/`:** Project-local inert markdown skills installed from official repositories (`anthropics/skills` `frontend-design`, `pbakaus/impeccable`, `blader/humanizer`). No third-party scripts were executed.
- **Original frontend:** Replaced in the working tree on `rewrite/rocketmoto-v2`; git history preserves the prior implementation.

## Limitations & road guidance notice

- **Illustrative corridors:** Demo stage waypoints outline general highway and forest-road corridors rather than turn-by-turn road geometry. Straight-line preview distances in the route editor underestimate actual switchback mileage.
- **Demo in-memory state:** In demo mode without Supabase credentials, edits, comments, photos, votes, completions, and reports stay strictly in memory for the current session (no `localStorage`). There is no authentication or Supabase connection.
- **External map tiles, geocoding & routing:** Basemap tiles load from OpenStreetMap / CARTO when online. Address lookup runs only on explicit submit (no autocomplete), is serialized to ≤1 request/second with caching and an 8-second timeout, uses a configurable endpoint (`VITE_GEOCODER_URL`, defaulting to Nominatim), and follows the [OpenStreetMap Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/). Automatic road routing is off by default and persisted in rider auth metadata; when enabled (or clicked manually), waypoints are sent to the public OSRM demo server (`router.project-osrm.org`), with cancellation, retry, and straight-line fallback.
- **PWA & offline fallback:** Production builds register `/sw.js`, which removes retired versioned v1 RocketMoto caches and uses a network-first strategy for same-origin navigations with a static `/offline.html` fallback (no runtime HTML, API, Supabase, map, photo, or rider data caching). An internet connection is required to load routes and rider updates.
- **Always verify before riding:** Check ADOT closures, weather, wildfire restrictions, and surface conditions before departing. Never operate your phone while moving.

## Supabase and Netlify rollout

For the full reproducible self-hosting guide (including the offline fresh-database SQL generator `scripts/bootstrap-fresh.mjs`, all v2 migrations in dependency order, first-reviewer setup, optional settings, demo builds, and backup/rollback), see [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md).

For a **completely empty** Supabase database only, generate a single-transaction bootstrap SQL file offline:

```bash
node scripts/bootstrap-fresh.mjs --out /tmp/rocketmoto-fresh.sql
```

This guards against non-empty databases before any mutations, verifies Supabase auth/roles/extensions (`postgis`, `uuid-ossp`, `search_path = public, extensions`), preserves historical migration files, transforms invalid `DROP POLICY` syntax in `steep_shadow`/`dusty_bonus` only, skips superseded `stark_pond` and unused `add_leaderboard_functions`, and dynamically picks up new migrations (including `20261224000500_leaderboard_pages.sql` if present).

Use this checkout as the repository root. Use Node 24 and npm ci. Existing v1 browser variables VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY activate Supabase and the existing sb-auth-token session key. Never use a service key. In development omit both variables for the local demo. A compiled offline demo requires VITE_LOCAL_DEMO=true and both values absent. VITE_GEOCODER_URL remains optional.

1. Restore a recent backup into a separate staging project. Check the v1 tables, PostGIS, photo_blob text, user locations, interval durations and rating_type. Confirm the three v1 vote counter functions exist and update_route_rating_counts_trigger is absent. Do not replay old migrations on an existing database.
2. Run [20261222000100_v2_stages.sql](supabase/migrations/20261222000100_v2_stages.sql) in the staging SQL editor. This transaction adds `route_stages`, `save_stage`, `delete_stage`, and `vote_stage`. It adds self-profile creation and owner route deletion policies. Optionally run the additive [20261222000200_route_activity.sql](supabase/migrations/20261222000200_route_activity.sql) migration to enable `route_activity_timestamps()` (safe aggregate timestamps only, no private identities) for full community Route Board ordering; without it, the app falls back compatibly.
3. Set preview credentials to staging. Test guest deep links, old logins, registration with confirmation, sign-out, profile units, old photos and two-way v1/v2 edits. Use two riders to verify ownership, private bookmarks and reports, counters, completions and photo contributions. Check Supabase redirect URLs and email delivery. Review public access to v1 profile locations before inviting users.
4. Back up production, preserve the verified remote v1 commit, and record the previous Netlify deployment. Apply the same reviewed migration before promoting v2. Production uses the original two public variables. The build checks the public route schema with HEAD requests, then runs type checks, tests and Vite. This does not validate authenticated policies. No LLM or image generation credentials are used.
5. To roll back the UI, restore the prior deploy. Leave the additive table intact to preserve stops. Review the new policies separately if reverting database access. V1 only displays endpoints. If a v1 route moves, v2 ignores mismatched intermediate points.

Run npm test for the adapter fixtures. Run node scripts/test-migration.mjs with the absolute path to a local PGlite ESM entry as its argument to exercise SQL in a disposable database. The latter substitutes point functions and auth.uid() and does not contact Supabase.
