# Explore Discovery Contract (RM-102 / RM-103)

Status: **RM-102-fix applied locally for Codex review** (no git writes, no live DB writes, no deployment).
Owner: Antigravity implementation lead for `RM-102-fix` (scoped to existing discovery edits, tests, and this contract).

## 1. File Ownership & Boundaries

### Modified (owned)
- `src/pages/SearchResults.tsx` — split/list/map Explore UI, synchronized card/pin highlight & preview, mobile bottom sheet, Search this area, Back filter/bounds/map-position/scroll restoration, keyboard controls, reused `entryToMapPin`, and fixed multi-page Back restore pin merging under `rpc_page` fallback.
- `src/lib/explore.ts` — bounded RPC caller (`fetchExploreBoundedPage`), staged legacy fallbacks, memory bounds/pin pagination, preserved legacy `fetchExplorePage` 11-arg contract, added optional `page_rank` typing on `ExploreRpcRow`, and stopped swallowing non-missing `route_stages` errors in Stage 3 fallback.
- `src/lib/explorePreferences.ts` — optional v1-compatible persistence for `bounds`, `mapCenter`, `mapZoom`, `viewMode`, plus `bbox` and `view` URL parsing; strict per-user isolation and no persisted GPS coords for `near_me`.
- `src/lib/exploreScroll.ts` — optional `selectedRouteId` restoration alongside `filterKey`, `scrollY`, `loadedCount`.
- `src/lib/repository.ts` — preserved all existing exports plus bounded `loadRouteById` and `loadRoutesByIds` helpers (legacy `route_stages` missing-table only, non-missing errors propagated, `roadCache`/`roadGeometry` stripped).
- `src/context/AppStore.tsx` — preserved full `AppContextValue` interface and staged non-Explore hydration; fixed `currentRefreshState` to stay strictly scoped (`loadOwnProfile` only) on `/search`; added `inFlightFullLoadRef` so concurrent `ensureRouteLoaded` calls reuse an in-flight `loadState` instead of triggering duplicate global reads.

### Added (dedicated new files)
- `src/lib/exploreMap.ts` — bounding-box math (including antimeridian), URL `bbox` codecs, deterministic O(N) Web Mercator grid clustering, Search-this-area detection.
- `src/components/ExploreMap.tsx` — Leaflet discovery map with clustered pins, surface legend, keyboard-accessible pin/cluster activation, Escape dismissal, Search this area / Clear area controls, selected pin preview card, programmatic card focus, and tile-failure resilience banner.
- `src/components/ExploreDiscovery.css` — dedicated Explore layout & map styles using existing `theme.css` tokens.
- `supabase/migrations/20261224000200_explore_bounds_and_clusters.sql` — renamed from colliding `20261224000100`; ownership-tracked additive spatial/filter indexes (`routes_created_at_id_idx` aligned to `created_at desc nulls last, id asc`) and `public.explore_routes_in_bounds(...)` (`security invoker`, stable `global_rank` route numbers, double-offset `page_rank` fixed).
- `supabase/rollbacks/20261224000200_explore_bounds_and_clusters.rollback.sql` — moved outside `supabase/migrations/`; drops only `explore_routes_in_bounds` and indexes stamped with `owned_by:20261224000200_explore_bounds_and_clusters` (never drops preexisting indexes).
- `tests/exploreDiscovery.test.ts` — 10,000-route scale simulation, clustering, bounds/antimeridian, staged fallback, `stage_number` vs `page_rank` parity, non-missing `route_stages` error propagation, repository bounded helpers, Tucson Back restoration, cold direct URL parsing, account isolation, and `20261224000200` migration/rollback ownership assertions.
- `docs/discovery-contract.md` — this coordination contract.

### Superseded untracked files (already moved out)
The two superseded untracked `20261224000100_explore_bounds_and_clusters.*` files were already moved out of `supabase/migrations/` (verified absent at both former paths below and not present in `supabase/rollbacks/`). No manual deletion is required before commit:
- ~~`supabase/migrations/20261224000100_explore_bounds_and_clusters.sql`~~ (moved out)
- ~~`supabase/migrations/20261224000100_explore_bounds_and_clusters.rollback.sql`~~ (moved out)

### Explicitly NOT edited (owned by other sessions / outside scope)
- `docs/TASKS.md`, `src/types.ts`, `src/styles/theme.css`, `src/components/Account.tsx`, `src/components/RouteCard.tsx`, `src/pages/Home.tsx`, `src/pages/Favorites.tsx`, `src/pages/MyList.tsx`, `src/pages/Leaderboards.tsx`, `src/pages/Profile.tsx`, `src/pages/RouteDetails.tsx`, `src/pages/RouteEditor.tsx`, `src/pages/Moderation.tsx`, `supabase/migrations/20261223000400_explore_page.sql`.

---

## 2. Startup Global Reads — Safe Staged Fallback & Quantified Limitations

### Why full repo-wide removal of startup `loadState` cannot ship solely inside RM-102-103 owned files
1. `src/components/Account.tsx` (not owned here) selects `loadMinimalState` **only** on `/search` and calls global `loadState(db, user)` on every other route before rendering `<AppProvider>` children.
2. `Home.tsx`, `Favorites.tsx`, `MyList.tsx`, `Leaderboards.tsx`, `Profile.tsx`, and `RouteDetails.tsx` (not owned here) read directly from `state.routes`, `state.users`, `state.completions`, `state.comments`, and `state.bookmarks`. Removing `loadState` in `AppStore.tsx` alone would break all six pages (blank lists, missing stats, missing contributor rows, empty favorites/queue details).

### What IS bounded right now (zero global reads)
| Entry / Action | Supabase Reads | Notes |
| --- | --- | --- |
| Direct load `/search` (guest) | `0` table reads + `1` RPC (`explore_routes_in_bounds`, fallback `explore_routes_page`) | First page: `<= 20` route cards + `<= 400` compact map pins (`roadCache`/`roadGeometry` stripped). |
| Direct load `/search` (signed in) | `1` PK read (`users` own row) + `1` RPC | Never fetches global `routes`, `route_stages`, `completed_routes`, `route_comments`, `route_activity_timestamps`, or all `users`. |
| Infinite scroll page 2+ on `/search` | `1` RPC with `p_include_map_pins = false` | Fetches `<= 20` cards only; never re-downloads map pins. |
| `refreshState()` while on `/search` | `0` (guest) or `1` PK read (`users` own row) | Marks `needsFullReloadRef = true` for future non-Explore navigation; no global read. |
| Non-profile write while on `/search` | Write + `1` PK read (`users` own row) | Marks `needsFullReloadRef = true`. |
| Invalid/missing `/routes/:id` lookup | `1` PK read (`routeExistsById`) | Does not refetch full catalog on 404. |
| Non-Explore startup (`/`, `/favorites`, `/my-list`, `/leaderboards`, `/profile`, valid `/routes/:id`) | **Staged fallback:** existing `loadState` | Preserves 100% compatibility until owning sessions migrate each page. |

### Follow-up work for owning sessions to eliminate remaining global reads
1. **`Account.tsx`**: Default to `loadMinimalState(db, user)` on all routes (or route-level scoped loaders).
2. **`Home.tsx`**: Call `explore_routes_in_bounds` with `p_max_from_km = 100`, `p_limit = 12` (nearest) + scoped local activity RPC.
3. **`Favorites.tsx` / `MyList.tsx`**: Load user's bookmark/queue IDs, then call `loadRoutesByIds(db, ids)` from `src/lib/repository.ts`.
4. **`RouteDetails.tsx`**: Call `loadRouteById(db, id)` + `photosFor(db, id)` + bounded `explore_routes_in_bounds` (50 km nearby) + per-route comments/ratings/completions.
5. **`Leaderboards.tsx` / `Profile.tsx`**: Back with dedicated aggregate RPCs and user-scoped completion/route queries.

---

## 3. Data & RPC Contracts

### Stage 1 (primary): `public.explore_routes_in_bounds(...)`
Parameters (all nullable/defaulted, `security invoker`, `set search_path = public, extensions, pg_temp`):
- Filters: `p_query`, `p_tags`, `p_surface`, `p_max_from_km`, `p_max_length_km`, `p_sort` (`distance | routeDistance | popularity | newest`), `p_hide_completed`, `p_origin_lat`, `p_origin_lng`.
- Bounds: `p_south`, `p_west`, `p_north`, `p_east` (antimeridian-safe when `p_west > p_east`).
- Pagination & pins: `p_limit` (1–50, default 20), `p_offset` (>= 0), `p_include_map_pins` (default true), `p_max_pins` (1–1000, default 400).

Response JSON:
```json
{
  "items": [ /* ExploreRpcRow[], roadCache & roadGeometry stripped */ ],
  "total": 1234,
  "limit": 20,
  "offset": 0,
  "hasMore": true,
  "pins": [
    {
      "id": "uuid",
      "title": "string",
      "lat": 32.2226,
      "lng": -110.9747,
      "surface": "paved",
      "distance_km": 44.2,
      "score": 12,
      "distance_from_user_km": 18.5,
      "is_completed": false,
      "is_bookmarked": false
    }
  ],
  "pinsTruncated": true
}
```
Note on `stage_number` and `page_rank`:
- `stage_number` is computed from a lightweight `global_ranks` CTE scanning only `public.routes (id, created_at)` ordered by `created_at desc nulls last, id asc` (backed by `routes_created_at_id_idx`, no `route_stages`/JSONB/PostGIS distance). Every route keeps a **stable route number** matching `loadState` and `explore_routes_page` across sorts, filters, viewport pans, and pagination.
- `page_rank` is computed as `row_number() over (...)` inside `paged` **without** adding `v_offset` (in PostgreSQL, window functions run before `LIMIT`/`OFFSET`, so `v_offset + row_number()` previously double-offset page 2 to `41..60` instead of `21..40`). `explore_routes_page` remains untouched for legacy callers.

### Stage 2 (fallback): `public.explore_routes_page(...)`
Triggered only when `explore_routes_in_bounds` returns a missing-function/relation error (`42883`, `42P01`, `PGRST202`, `PGRST205`).
- Preserves the exact existing 11-argument RPC contract (`fetchExplorePage`).
- Without `bounds`: returns paged items directly and pins grow as pages load, with an honest notice bar.
- With `bounds`: scans at most `250` rows (`5 × 50`) in compatibility mode, filters client-side by `bounds`, sets `pinsTruncated: true` when `total > 250`, and displays a compatibility notice.

### Stage 3 (legacy table fallback): `routes` + optional `route_stages`
Triggered only when both RPCs are missing.
- Fetches strictly `0..249` rows ordered deterministically (`distance` or `created_at`, plus `id ASC`).
- Strips `roadCache`/`roadGeometry` if `route_stages` exists; succeeds if `route_stages` is missing.
- Known limitation: `isCompleted`, `isBookmarked`, and `userVote` default to `false`/`0` in Stage 3; surfaced honestly via `notice`.
- Auth/network errors (`42501`, offline, etc.) are **never** swallowed into fallback mode.

---

## 4. Payload & Scale Estimate (10,000 Routes)
- **Full `loadState` (legacy worst case):** 10,000 routes + `route_stages` + comments/completions/users -> multi-megabyte payload (tens of MB if cached polylines are present).
- **Stage 1 first Explore page (`offset=0`, `limit=20`, `maxPins=400`):** 20 route rows (~12–20 KB) + up to 400 compact pins (~45–65 KB) = **~60–85 KB uncompressed** (~15–25 KB gzipped).
- **Stage 1 subsequent pages (`offset>=20`, `includeMapPins=false`):** 20 route rows = **~12–20 KB uncompressed**.
- **Clustering (`computeMapClusters`):** O(N) Web Mercator grid hash — handles 10,000 pins cleanly in single-digit milliseconds without external dependencies.

---

## 5. UX, Privacy & Accessibility Contract
- **Desktop (`>= 960px`):** Split view (sticky map right, scrollable cards left) + `Split | List | Map` toggle.
- **Mobile (`< 960px`):** Interactive map with inline accessible bottom sheet (`Map` / `Half` / `List` snaps, `ArrowUp`/`ArrowDown` keyboard resize, `Enter`/`Space` cycle).
- **Card ↔ Map Sync:** Card hover/focus highlights pin; card `Map` button pans & selects; pin click/Enter/Space selects pin, shows floating preview card with `Open route`, and scrolls matching card into view when loaded.
- **Search this area:** Shown only after user-initiated pan/zoom away from `activeBounds`; never triggered by initial mount or programmatic focus/cluster zoom.
- **Tile failure resilience:** After 3 consecutive tile errors with 0 loads (or 6 consecutive errors), shows inline banner with `Retry tiles` over a styled grid canvas; pins, clusters, and route list stay fully usable.
- **Back navigation & account isolation:** Preferences and scroll snapshots are scoped by `user:<id>` or `guest`. `exploreSynced: true` history state prevents stale URLs from overwriting newer preferences or resurrecting cleared filters. `near_me` never persists exact GPS coordinates. Switching riders unmounts `<SearchResultsInner key={riderKey}>`.
- **XSS safety & reduced motion:** All HTML inside Leaflet `divIcon`/tooltips is escaped via `escapeHtml`. Animations honor `prefers-reduced-motion: reduce`.

---

## 6. Migration & Rollback Plan
1. **Superseded files already removed:** The two obsolete untracked files (`20261224000100_explore_bounds_and_clusters.sql` and `20261224000100_explore_bounds_and_clusters.rollback.sql`) have already been moved out of `supabase/migrations/`, avoiding any collision with `20261224000100` and ensuring no `.rollback.sql` remains inside `supabase/migrations/`.
2. **Apply:** Run `supabase/migrations/20261224000200_explore_bounds_and_clusters.sql` on target Supabase DB (only after Codex review and explicit user approval). Indexes are created only when `to_regclass('public.<idx>') is null` and stamped with `comment on index ... is 'owned_by:20261224000200_explore_bounds_and_clusters'`.
3. **Verify:** Confirm `explore_routes_in_bounds` executes as `anon` and `authenticated`, RLS policies remain enforced, `EXPLAIN ANALYZE` shows index usage on `routes_start_point_gist_idx` (confirming `start_point` column type matches `::geometry` operator class) and `routes_created_at_id_idx`, page 2 (`offset=20, limit=20`) returns `page_rank` `21..40`, `stage_number` matches `explore_routes_page`, and `p_include_map_pins=false` returns `pins: []`.
4. **Rollback (`20261224000200` — RPC & indexes only):** Run `supabase/rollbacks/20261224000200_explore_bounds_and_clusters.rollback.sql`. Drops `explore_routes_in_bounds` and only indexes whose `obj_description(..., 'pg_class')` strictly equals `'owned_by:20261224000200_explore_bounds_and_clusters'`; preexisting indexes are preserved untouched. Client automatically falls back to Stage 2 (`explore_routes_page`) without redeployment.
5. **App-only rollback for populated data-bearing additive migrations (`20261224000300`, `20261224000400`):** When any new table contains rider data (`public.route_conditions`, `public.rider_trips`, `public.trip_shares`, or `public.passport_checkins`), do **not** run destructive schema rollbacks. Instead, roll back the Netlify/application deployment to the prior revision and leave the additive tables, policies, triggers, RPCs, and user data intact; older app revisions ignore them safely. The rollback scripts under `supabase/rollbacks/20261224000300_route_conditions.rollback.sql` and `supabase/rollbacks/20261224000400_trips_and_passport.rollback.sql` are for empty-database schema rollback only and abort their transaction before any drops if any new table contains rows.

---

## 7. Verification Status & Blocker Note
- **Shell execution blocker in this session:** `run_command` failed with `mkdir ~/.gemini/antigravity-cli/bin: operation not permitted`, so `npm test`, `npm run typecheck`, `npm run build`, SQL PGlite checks, and browser verification could **not** be executed inside this environment.
- **Required before merge/deploy:** Codex or an environment with shell access must run:
  1. `npm test`
  2. `npm run typecheck`
  3. `npm run build`
  4. SQL verification against disposable PGlite/staging DB covering: preexisting index preservation on `20261224000200` rollback, `page_rank` `21..40` on `offset=20`, stable `stage_number` parity with `explore_routes_page`, `EXPLAIN ANALYZE` on `routes.start_point` GiST index, `anon`/`authenticated` RLS, and empty-vs-populated transaction-abort guards on `20261224000300` and `20261224000400` rollbacks.
  5. Desktop + mobile browser verification of split view, clustering, mobile bottom sheet, Search this area, cold direct links (`/search?...&view=list` and `/search` with `tile.openstreetmap.org` blocked), keyboard navigation, Tucson filter + Back restoration, and guest/Account A/Account B isolation.
- **Remaining cross-session gaps:**
  1. Cold direct links to `/routes/:id` (and other non-Explore routes `/`, `/favorites`, `/my-list`, `/leaderboards`, `/profile`) still trigger global `loadState` via `Account.tsx` until owning sessions migrate them to `loadMinimalState`, `loadRouteById`, and `loadRoutesByIds`.
  2. `loadRouteById` defaults `stageNumber` index to `0` (`RTE 01`) to remain a single primary-key lookup without scanning `routes` (callers needing stable `stage_number` should pass it from a list/RPC query or wait for a dedicated column/RPC).
  3. `src/context/AppStore.tsx` deduplicates concurrent `loadState` calls via `inFlightFullLoadRef`, but the transition `/search` -> `/routes/:id` still performs one full `loadState` until `RouteDetails.tsx` migrates to `loadRouteById` + scoped nearby/comments queries.
