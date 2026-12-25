# RocketMoto Catalog Review (RM-001, RM-002, RM-003)

- **Date:** 2026-12-24
- **Role:** Antigravity implementation lead (`RM-001-research` addendum; prior `RM-001-counts` offline/live review covered RM-001, RM-002, RM-003)
- **Status:** **`/tmp/rm24-live2.json` (`2026-12-24T17:07:11.302Z`) reconciled against `/tmp/rm24-final_AZ.json`, `/tmp/rm24-final_CA_NV.json`, `/tmp/rm24-final_UT_CO.json`, `/tmp/final_*.json`, and `/tmp/rm24-candidates-validated.json`. `FR 300` false-positive regex fixed in `scripts/catalog-reconcile.mjs`. `/tmp/rm24-selected.json` written with 39 truly net-new plausible domestic entries (0 duplicates, 6 held back with documented defects).**
- **Safety:** Zero git writes, zero deployments, zero live database writes, zero `.env`/credentials/private rider data read or emitted. `docs/TASKS.md` untouched.

## Environment Blockers (This Session)

1. **Shell sandbox blocked:** `run_command` fails immediately with `mkdir ~/.gemini/antigravity-cli/bin: operation not permitted`, so `node --check` and updated scripts could not be executed in this session. Built-in file tools were used to review `/tmp/rm24-catalog-reconcile-live.json` and update the scripts/docs.
2. **Re-run required for new fields:** The existing `/tmp/rm24-catalog-reconcile-live.json` (`2026-12-24T17:02:49.947Z`) was produced by the **prior** `catalog-reconcile.mjs`, which did not decode polylines or emit `fr300Check`, `watchRoutes`, `surfaceChecks`, `badPhotoAudit`, `accessRejectionsCheck`, or `ledgerReconciliation`. Re-run `scripts/catalog-public.mjs --out /tmp/rm24-catalog-reconcile-live.json` after Codex reviews the edits.

## Owned Artifacts Updated / Created

- [scripts/catalog-reconcile.mjs](../scripts/catalog-reconcile.mjs) — Read-only zero-dependency reconciler updated with:
  - **Fixed false-positive `staleCache` (was 116):** mirrors [src/lib/legacy.ts](../src/lib/legacy.ts#L36-L40) `readRoute()` fallback to `[start, end]` when `route_stages` is missing or unaligned (keeps `staleCacheVsStageOnlyCount` for comparison).
  - **Full ledger & overlap reconciliation (`ledgerReconciliation`):** reconciles `rm151.csv` (151), `/tmp/qa_routes_report.json` (214), `/tmp/qa_final_report.json` / `qa_final_state.json` (329 — exposing exact `+30` added since 329), all 7 local SQL batches (148 entries, by normalized title + 100 m endpoint match in either direction), `remainingIntl.sql` (27 entries), and `liveAdditionsNotInLocalSql`.
  - **Domestic count diagnosis (`domesticCountDiagnosis`):** explicitly breaks down `baselineWithStateCount`, `baselineUnsetCount`, `rm001LiveAdditions`, `rm001LiveAllWithStateTag`, and exact deltas vs `docs/TASKS.md` (`40/64`).
  - **RM-002 international reconciliation (`rm002Progress`):** adds `additions`, `baseline`, `localSqlCount`, `matchedFromLocalSql`, `missingFromLocalSql`, `extraInLiveNotInLocalSql`, `deltaVsTasksMd`, and `rm002TotalRemaining`.
  - **Live polyline decoding & FR 300 / RM-003 checks:** zero-dependency `decodePolyline5` (matching [src/lib/polyline.ts](../src/lib/polyline.ts#L43-L92)), `geometryAudit`, dedicated `fr300Check` (length, straight-line, detour ratio, waypoints, `status`), `watchRoutes`, `surfaceChecks` (checks `Three Forks / FR 249` surface & `dirt` tag), `badPhotoAudit` (3 known irrelevant photo URLs), and `accessRejectionsCheck` (Tianmen / Guoliang).
- [scripts/catalog-validate-candidates.mjs](../scripts/catalog-validate-candidates.mjs) — New reproducible, zero-dependency, read-only candidate validator:
  - Defaults to `--offline` (zero network). Validates required fields, coordinates, rider-source domains, photo counts (`>= 2` domestic, `>= 1` RM-002 intl), known access restrictions, known irrelevant photos, and exact/core-title + 100 m endpoint duplicates against `rm151.csv`, all 7 local SQL batches, and `--reconcile /tmp/rm24-catalog-reconcile-live.json`.
  - Opt-in `--live-commons`: rate-limited (`400 ms`) read-only GET to `https://commons.wikimedia.org/w/api.php` checking MIME, `width >= 800`, landscape (`width > height`), `extmetadata` CC/PD license allowlist (rejects NC/ND/missing), and attribution.
  - Opt-in `--live-osrm`: rate-limited (`1100 ms`) read-only GET to `https://router.project-osrm.org/route/v1/driving/...` checking `snap <= 500 m`, distance, duration, top step highway refs, and interstate/US/state highway share.
- [scripts/catalog-public.mjs](../scripts/catalog-public.mjs) — Unchanged. Already validates public anon/publishable config in memory and invokes `scripts/catalog-reconcile.mjs --out ...` with secret redaction.
- [scripts/catalog-geometry-audit.mjs](../scripts/catalog-geometry-audit.mjs) — Unchanged. Offline SQL audit remains 148 audited / 32 flagged.

## Live Public Summary Reviewed (`/tmp/rm24-catalog-reconcile-live.json`)

- **Generated:** `2026-12-24T17:02:49.947Z`
- **Mode:** `live_public_anon` (read-only public GET via `scripts/catalog-public.mjs`; zero keys written)

### Table Integrity (`liveSummary.tableChecks`)

| Table | Fetched | Reported Total | Duplicate Keys | Notes |
|---|---:|---:|---:|---|
| `routes` | 359 | 359 | 0 | Exact complete read |
| `route_stages` | 243 | 243 | 0 | **116 fewer rows than `routes`** (baseline rows without `route_stages`) |
| `route_tags` | 1,199 | 1,199 | 0 | Composite order verified |
| `route_photos` | 601 | 601 | 0 | Composite order verified; 0 photo gaps on additions |
| `route_road_cache` | 359 | 359 | 0 | Every live route has cached road geometry (`missingCacheCount: 0`) |

### Exact Live Count Arithmetic (359 Total)

```text
151 (baselinePresent from /tmp/rm151.csv; all 151 present)
+ 28 (AZ net additions)
+ 49 (CA 13 + UT 13 + NV 15 + CO 8 net additions)
+ 131 (RM-002 international: FR 23 + GB 21 + NL 14 + MA 21 + TR 18 + CN 12 + ID 22)
= 359 live routes (100% exact)
```

### Why Live Shows `28 / 49` vs `docs/TASKS.md` Expected `40 / 64`

The live reconciliation script **did not miscount** `28` and `49`:

| Bucket | Live `additionsByState` | Baseline w/ `details.state` | Live `byState` Total | `docs/TASKS.md` Expected | Delta (Additions vs Expected) | Remaining to 100 |
|---|---:|---:|---:|---:|---:|---:|
| **AZ** | **28** | 2 | 30 | 40 | **-12** | **72** |
| **CA** | **13** | 2 | 15 | — | — | — |
| **UT** | **13** | 0 | 13 | — | — | — |
| **NV** | **15** | 1 | 16 | — | — | — |
| **CO** | **8** | 4 | 12 | — | — | — |
| **West Combined (CA+UT+NV+CO)** | **49** | 7 | 56 | 64 | **-15** | **51** |
| **Domestic Total** | **77** | 9 | 86 | 104 | **-27** | **123** |
| **Baseline `UNSET`** | — | 142 | 142 | — | — | — |

Key proof:
- If `40 + 64 = 104` domestic additions existed on top of `151` baseline and `131` international routes, live total would be **`151 + 131 + 104 = 386`** — which is **27 routes higher** than the verified live total of **359**.
- Even counting the **9** baseline `rm151` routes that already carry `details.state` (`AZ: 2, CA: 2, CO: 4, NV: 1, UT: 0`; sum = 9, leaving `142` baseline `UNSET`), total tagged rows are **30 AZ / 56 West** (still `-10` / `-8` below `40 / 64`).
- Note also vs local SQL batches: `package_01.sql + package_02.sql` contain **14 CO** and **17 UT** routes (`package.txt`: AZ 5, CA 7, CO 14, UT 17), while live `additionsByState` only has **8 CO** and **13 UT** (and `byState` has 12 CO / 13 UT). Re-running the updated `catalog-reconcile.mjs` will pinpoint exactly which CO/UT/AZ/CA/NV local SQL entries matched `rm151`, were renamed (endpoint-only), or were never imported (`ledgerReconciliation.localSqlVsLive`).

### RM-002 International Counts (Exact Match with `docs/TASKS.md`)

All 7 international counts match `docs/TASKS.md` **exactly** (`0` baseline rows in these codes; all 131 are net additions):

| Country | Live Total (`byState`) | Live Additions | `docs/TASKS.md` | Local SQL (`intl175` + `remainingIntl`) | Delta (Live − Local SQL) | Target | Remaining |
|---|---:|---:|---:|---:|---:|---:|---:|
| **FR** | **23** | 23 | 23 | 14 (`9+5`) | +9 | 25 | **2** |
| **GB** | **21** | 21 | 21 | 11 (`10+1`) | +10 | 25 | **4** |
| **NL** | **14** | 14 | 14 | 19 (`15+4`) | -5 | 25 | **11** |
| **MA** | **21** | 21 | 21 | 17 (`11+6`) | +4 | 25 | **4** |
| **TR** | **18** | 18 | 18 | 13 (`11+2`) | +5 | 25 | **7** |
| **CN** | **12** | 12 | 12 | 8 (`4+4`) | +4 | 25 | **13** |
| **ID** | **22** | 22 | 22 | 16 (`11+5`) | +6 | 25 | **3** |
| **Total** | **131** | **131** | **131** | **98 (`71+27`)** | **+33** | **175** | **44** |

### Live Data Quality Findings (`/tmp/rm24-catalog-reconcile-live.json`)

1. **`staleCacheCount: 116` (FALSE POSITIVE from prior script):**
   - `routes` has **359** rows, `route_stages` has **243** rows (`359 - 243 = 116`).
   - All 116 flagged rows had `state: "UNSET"` (baseline `rm151` routes without a `route_stages` row). The prior script checked `waypointsMatchExact(cache.waypoints, details.waypoints ?? [])`, which always failed against `[]`. In production, [src/lib/legacy.ts](../src/lib/legacy.ts#L73) falls back to `[startPoint, endPoint]`.
   - Fixed in `scripts/catalog-reconcile.mjs`; re-run to obtain true `staleCacheCount` and `missingStageRowCount`.
2. **`missingCacheCount: 0`** and **`photoGapCount: 0`** across all 208 additions.
3. **`distanceMismatchCount: 2`** (both `UNSET` baseline routes, >15% divergence):
   - `Angeles Crest Highway` (`5ccc3c8a-aabe-486f-b328-c85568d77df2`): `routeDistanceKm: 117` vs `cacheDistanceKm: 92.884` (`ratio: 0.206`)
   - `Trail Ridge Road` (`c05f9639-5b52-41e2-950d-e4f54573359a`): `routeDistanceKm: 65` vs `cacheDistanceKm: 78.196` (`ratio: 0.203`)
4. **`duplicates.titleDupes: []`** (`0` title duplicates) and **`duplicates.endpointDupes: 2`** (both `UNSET` baseline NY pairs):
   - `Hudson River Bridge Tour` (`15a485c2-a49c-4b2f-85eb-ce97cbee16a0`) ↔ `Escape from New York City on Route 22` (`66644a39-9421-4494-b088-f7a6c60a142e`)
   - `Hawk's Nest Highway` (`776a575d-3d7c-462c-a15d-be5d01ea708a`) ↔ `Upper Delaware Scenic Byway` (`a509395c-9d0d-4c59-ab7d-ede184181ad7`)
5. **`missingRiderSourceCount: 146`** (counted from live summary):
   - **All 131 international routes (100%):** `FR: 23, GB: 21, NL: 14, MA: 21, TR: 18, CN: 12, ID: 22`
   - **15 domestic additions:** **13 AZ** (`Oracle Control Road`, `Bloody Basin Road`, `Madera Canyon Road`, `Harquahala Peak Scenic Backway`, `Sunset Crater to Wupatki Road`, `Swift Trail (Mount Graham)`, `Middlemarch Road (Dragoon Mountains)`, `Pinery Canyon & Onion Saddle (Chiricahua ADV)`, `Apache Pass & Fort Bowie Road`, `Chiricahua Approach (AZ-186 / AZ-181)`, `Canyon de Chelly South Rim Drive (Spider Rock)`, `Navajo National Monument Spur (AZ-564)`, `Rucker Canyon & Leslie Canyon (FR 74)`), **1 CA** (`CA-58 (McKittrick to Santa Margarita)`), **1 UT** (`Nine Mile Canyon Backway` — despite `package_01.sql` carrying `greatmotorcycleroads.com`, suggesting an earlier/different import matched it live).

### Critical Correction: Previously Listed International "Candidates" Already Live

Inspecting the 131 international UUIDs in `liveSummary.missingRiderSrc` revealed that **most routes previously queued in `docs/catalog-review.md` as candidates are ALREADY published in production**:

- **Already live (do NOT re-import as new):**
  - **GB:** `Cat and Fiddle (Buxton to Macclesfield)` (`14b5cd76-...`), `Buttertubs Pass (Hawes to Muker)` (`6aab0773-...`), `Cheddar Gorge (B3135, Somerset)` (`a08db85f-...`), `Kirkstone Pass (Windermere to Ullswater)` (`233166dc-...`).
  - **MA:** `Dades Gorge (Road of a Thousand Kasbahs)` (`b2eab946-...`), `Tizi n'Tichka Pass (Marrakech to Ouarzazate)` (`2c251a3d-...`).
  - **NL:** `Afsluitdijk Crossing (North Holland to Friesland)` (`7cef962a-...`).
  - **TR:** `Kackar Mountains & Uzungol (Trabzon)` (`b3c1f4fe-...`), `Amasra Black Sea Coast (Bartin to Cide)` (`b2523737-...`).
  - **CN:** `Sichuan–Tibet Highway (G318: Kangding to Litang)` (`121fe135-...`), `Karakoram Highway (Kashgar to Tashkurgan)` (`85f0e088-...`).
  - **ID:** `Kelok 44 (Maninjau Lake, West Sumatra)` (`78745795-...`), `Ijen Crater Highway (Banyuwangi to Paltuding)` (`4e09604e-...`).
- **Not seen in `missingRiderSrc` (still likely net-new candidates, confirm after re-run):**
  - **FR (need 2):** `Col de la Croix de Fer (D926)`, `Col d'Aspin (D918)`.
  - **TR (need 7):** `D915 Bayburt to Of (Derebasi Bends)` (unpaved, seasonal mid-Jul–mid-Sep).
  - **CN (need 13):** `Erhai Lake Loop (Dali)`.
  - **ID (need 3):** `Bali Jatiluwih Rice Terraces Loop`.

## RM-003 · Geometry, Label, Photo & Access Status

### Live FR 300 & Watched Routes Status (Updated from `/tmp/rm24-live2.json`, `2026-12-24T17:07:11.302Z`)

- **`staleCacheCount: 0`** (down from false positive `116`; `missingStageRowCount: 116`, `stageUnalignedCount: 0`).
- **FR 300 FALSE POSITIVE FIXED (`scripts/catalog-reconcile.mjs`):**
  - `fr300Check` previously matched `mogollon rim` generically, falsely flagging **`Mogollon Rim – Payson to Show Low`** (`cf665b6d-5094-42f9-9cd2-f1e48fb13a61`, `UNSET`, `surface: "paved"`, `143.7 km` / `89.3 mi`, `detourRatio: 1.21`) as `rim_road_fr300_excessive_length`. Web search confirms Payson to Show Low is **AZ-260** (fully paved ~90 mi highway), **not FR 300**.
  - Updated `FR300_RE` in `scripts/catalog-reconcile.mjs` to `/\bfr[\s-]*300\b|\bold\s+rim\s+road\b|\brim\s+road\b/i` and added `isFr300Route(route)` (checking `title` and `highway`). Re-running `catalog-public.mjs` will drop `cf665b6d-...` from `fr300Check` and `rim_road_fr300_excessive_length`.
  - Meanwhile, the **actual** live **`Rim Road (FR 300 — Mogollon Rim Dirt)`** (`ddfd0d3c-a0c8-4198-ba24-a791d51122ff`, `AZ`, `highway: "FR 300 / General Crook Trail"`, `surface: "mixed"`, `8` waypoints, `trailVerified: true`) is **`69.771 km` (`43.4 mi`, `decodedKm: 69.78`, `detourRatio: 1.43`, `flags: []`, `status: "plausible_fr300_range"`)** — matching real FR 300 length (~42–43 mi, ~3–4.5 mi paved east end near Woods Canyon Lake + ~38–40 mi graded dirt)! Only the old local `/tmp/nextverified.sql` copy holds the stale `130.63 km` geometry.
- **`Middlemarch Road (Dragoon Mountains)` (`25163671-5f17-4f3f-a18a-27b59b37d491`) — LIVE GEOMETRY IMPROVED:** `33.198 km` (`~20.6 mi`, `decodedKm: 33.2`, `6` waypoints, `detourRatio: 1.25`, `trailVerified: true`, `flags: []`) vs prior 39.2 mi report. Still listed in `missingRiderSrc` (`3` non-allowlisted sources).
- **`Three Forks Road (White Mountains)` (`fb2b1ca8-8ab7-446b-bcb9-5f3553e51812`) — CONFIRMED METADATA DEFECT LIVE:** Live row still has `surface: "mixed"` and `tags: ["dirt", ...]`, flagged `fr249_fully_paved_check_metadata`. Web search confirms USFS fully paved FR 249 (~2014, ~17–19 mi total; live row covers `18.47 km` / `11.5 mi` Big Lake Jct to FR 25). Reclassify to `paved` and remove `dirt` tag.
- **`badPhotoAudit` — 1 LIVE HIT:** `Bagdad to Iron Springs (AZ-96 / Skull Valley)` (`9f130c1e-1279-4358-9cb4-0feda152b5fe`) still carries `bagdad_barbed_wire` (`Barbed_wire_(21583514911).jpg`). Neither `bintan_1677_book_title_page` nor `imperial_dam_skydiving` appears live.
- **`accessRejectionsCheck: []`:** Confirmed 0 banned China shuttle-only roads (Tianmen / Guoliang) live.
- **`geometryAudit`:** `359` decoded, `0` invalid polylines, `44` flagged (`high_detour_ratio: 35`, `trail_unverified: 13`, `decoded_vs_declared_mismatch: 2`, `rim_road_fr300_excessive_length: 1` — the AZ-260 false positive fixed in `catalog-reconcile.mjs`).
- **`Swift Trail (AZ-366)` (`2045e686-...`, `54.13 km`) & `Moki Dugway (UT-261)` (`ed55d92b-...`, `64.56 km`):** Still confirmed heuristic false positives (genuine unpaved climbs/switchbacks). Note both have `trailVerified: false`.

## RM-001-research · Candidate Reconciliation & `/tmp/rm24-selected.json` (2026-12-24)

Reconciled `/tmp/rm24-live2.json` (`359` live routes = `151` baseline + `103` local-SQL-matched + `105` live-not-in-local-SQL) against `/tmp/rm24-final_AZ.json` (`73`), `/tmp/rm24-final_CA_NV.json` (`41`), `/tmp/rm24-final_UT_CO.json` (`42`), `/tmp/final_*.json`, `/tmp/package.txt`, and `/tmp/rm24-candidates-validated.json` (`28`).

### Critical Validator Discovery: 20 Unimported `package_01/02.sql` Domestic Routes

`scripts/catalog-validate-candidates.mjs` indexes `/tmp/package_01.sql` and `/tmp/package_02.sql` unconditionally, so it labeled **all 20 unimported domestic SQL routes** as `duplicate_already_live` even though `rm24-live2.json` (`ledgerReconciliation.localSqlVsLive.missingFromLive`) proves they are **NOT in live production**:
- **AZ (1):** `Bagdad Rollercoaster (AZ-97)` (distinct from live `Bagdad to Iron Springs` AZ-96)
- **CA (6):** `June Lake Loop`, `Palomar Mountain South Grade`, `Generals Highway`, `Nine Mile Canyon Road` (County J41 CA — distinct from live UT `Nine Mile Canyon Backway`), `Sherman Pass Road`, `Carmel Valley Road`
- **UT (5):** `Cedar Breaks Scenic Byway`, `Little Cottonwood Canyon` (distinct from `rm151` `Big Cottonwood Canyon`), `Wolf Creek Pass (UT-35)` (distinct from `rm151` CO `Wolf Creek Pass – US 160`), `Fishlake Scenic Byway`, `Energy Loop (Huntington Canyon)`
- **CO (8):** `Coal Creek Canyon`, `Cottonwood Pass`, `Rim Rock Drive`, `Cumbres Pass`, `Frontier Pathways (Bishop Castle)`, `Deckers Run (CO-67)`, `Boreas Pass Road` (`gravel`), `Kebler Pass` (`gravel`)

### `/tmp/rm24-selected.json` Summary — 39 Truly Net-New Plausible Domestic Entries

Formatted directly as an array matching `scripts/catalog-validate-candidates.mjs` (`normalizeCandidateList`). Every coordinate, source URL, Commons page, license, and attribution copied verbatim from `/tmp/final_*.json` (zero invented data, zero redirect URLs).

| State | Net-new from `final_*.json` | Unimported from `package_01/02.sql` | Total Selected | Notes |
|---|---:|---:|---:|---|
| **AZ** | 0 | 1 | **1** | `Bagdad Rollercoaster (AZ-97)` only (`Coronado Trail` held — see below) |
| **CA** | 4 | 6 | **10** | `Los Padres (CA-33)`, `Feather River (CA-70)`, `Montezuma Valley (S22)`, `Ice House Rd (FR 3)` + 6 `package_01.sql` (`Santa Rosa Mountains` photo on `CA-33` flagged for optional swap) |
| **NV** | 8 | 0 | **8** | `Lida Pass (NV-266)`, `Mountain City (NV-225)`, `Winnemucca-Denio (NV-140)`, `Wilson Canyon (NV-208)`, `Eureka-Carlin (NV-278)`, `Smoky Valley (NV-376)` (flag gold-specimen 2nd photo), `Reese River (NV-305)`, `Smith Valley (NV-339)` |
| **UT** | 5 | 5 | **10** | `Markagunt (UT-14)`, `Patchwork (UT-143)`, `Bear Lake (US-89)` (expand 78-char description; continues south past `rm151` `Logan Canyon`), `Guardsman Pass` (web-verified fully paved), `La Sal Loop` (minor 319m U-turn check) + 5 `package_01/02.sql` |
| **CO** | 2 | 8 | **10** | `Grand Mesa (CO-65)`, `Unaweep-Tabeguache (CO-141)` + 8 `package_01/02.sql` (`Boreas Pass` & `Kebler Pass` are gravel — verify per RM-003) |
| **Total** | **19** | **20** | **39** | If imported after live OSRM/Commons QA: AZ `29/100` (71 left), West `87/100` (13 left) |

### 6 `ready` Candidates HELD (Excluded from `/tmp/rm24-selected.json`)

| State | Title | Reason Held |
|---|---|---|
| **AZ** | **Coronado Trail Scenic Byway** (`US-191`, Clifton to Eagar) | **Alias guard:** Not live yet (distinct from UT `US-191` Flaming Gorge and southern AZ `Montezuma Pass / Coronado National Memorial`); known aliases *Devil's Highway* / *Old US-666* / *US-191 Clifton to Eagar* must be blocked against duplicate imports. **Held for detour:** `package.txt` flagged `forbidden_detour` onto `Clell Lee Trail #24`, `Foote Creek Trail #76`, and `Steeple Trail #73` with U-turns (`2056m`, `3890m`), inflating length to `138.2 mi` vs real `~120–123 mi` (web-verified). Re-pin `via` strictly on `US-191` first. |
| **CA** | **Tioga Pass** (`CA-120`) | `package.txt` flagged `uturn_of_concern:Tioga Road (11567.2m)`. Re-pin endpoints/`via` before import; seasonal Nov–May/Jun snow closure & NPS fee. |
| **CA** | **Nacimiento-Fergusson Road** (`FR 22S01`) | Web check confirms Monterey County / USFS Los Padres NF issues recurring storm/fire emergency closures on `FR 22S01` (with strict camping orders on first 12 mi). Verify live USFS Los Padres NF Alerts + shaping `via` points before publish. |
| **NV** | **Truckee River Canyon Run** (`NV-447`, Wadsworth to Nixon) | Source/photo mismatch: `final_CA_NV.json` cites `Nevada_State_Route_446` (Nixon–Sutcliffe south shore) instead of `Nevada_State_Route_447` (Wadsworth–Nixon *Arthur S. Jackson Memorial Hwy*), and photos show Pyramid Lake / `NV-445`. Fix source/photos first. |
| **UT** | **Beaver Canyon Scenic Byway** (`UT-153`, `31.4 mi`) | Surface defect: web-verified paved **only** to Eagle Point / Puffer Lake (`~17–20 mi`), turning **gravel** east over Big John Flat / Tushars (`Kimberly/Big John Scenic Backway`). `final_UT_CO.json` labels entire `31.4 mi` as `paved`. Reclassify to `mixed` or truncate at Puffer Lake. |
| **CO** | **Black Canyon North Rim (CO-92)** | `package.txt` flagged `uturn_of_concern:Curecanti Creek Road (8628.9m)`. Re-pin `via` strictly on `CO-92` first. |

### Duplicate / Rejected Summary (`rm24-final_*.json` & `rm24-candidates-validated.json`)

- **`rm24-final_AZ.json` (73):** `1 ready` (Coronado Trail, held above), `6 duplicate_already_live` (5 actually live + `Bagdad Rollercoaster` unimported -> selected), `66 rejected` (missing allowlisted motorcycle rider source; note `11` of those are already live without rider source, and `Bagdad to Iron Springs` + `Imperial Dam` also hit `known_irrelevant_photo`). **Web-sourced AZ leads:** `Superior–Winkelman–Globe Triangle` (`AZ-177`/`AZ-77`/`US-60`) confirmed on `motorcycleroads.com` (ref `#34759`) and `AZ-83` (I-10/Sahuarita to Sonoita/Parker Canyon Lake) confirmed on `motorcycleroads.com` — fetch direct canonical URLs before promoting.
- **`rm24-final_CA_NV.json` (41):** `15 ready` (12 selected, 3 held above), `1 needs_review` (`Kings Canyon Scenic Byway` — **duplicate**, live as `Kings Canyon Scenic Byway (CA-180)` `11d22de2-...`), `25 duplicate_already_live` (19 actually live + 6 CA `package_01.sql` unimported -> selected).
- **`rm24-final_UT_CO.json` (42):** `9 ready` (7 selected, 2 held above), `2 rejected` (`Hoosier Pass` already live `26403596-...`; `Cameron Pass` overlaps `rm151` `Poudre Canyon` CO-14 and lacks rider source), `31 duplicate_already_live` (18 actually live + 13 UT/CO `package_01/02.sql` unimported -> selected).
- **`rm24-candidates-validated.json` (28 queue items):** `5 duplicate_already_live` (`Buttertubs Pass`, `Cheddar Gorge`, `Amasra`, `Sichuan–Tibet G318`, `Ijen Crater`), `10 rejected` (domestic `AZ_AND_WEST_RIDER_SOURCES_VERIFIED` placeholders lacking URLs/photos/waypoints; note `Skaggs Springs`, `Kitt Peak`, `Monitor Pass` are already live and `Carmel Valley` / `Sherman Pass` are in `/tmp/rm24-selected.json`), `13 needs_review` (of which `Cat and Fiddle`, `Kirkstone Pass`, `Dades Gorge`, `Tizi n'Tichka`, `Afsluitdijk`, `Karakoram`, `Kelok 44` are `possible_existing_match` already live; remaining likely net-new RM-002 candidates are `Col de la Croix de Fer`, `Col d'Aspin`, `D915 Bayburt to Of`, `Uzungol` [check vs live `Kackar Mountains & Uzungol`], `Erhai Lake Loop`, and `Bali Jatiluwih Rice Terraces Loop`).

### Confirmed Prior Defects (Unchanged Pending Live Re-Run)

| Status | Route | Artifact | Evidence & Real-World Check |
|---|---|---|---|
| **FIXED LIVE / STALE LOCAL SQL** | **Rim Road (FR 300 — Mogollon Rim Dirt)** (AZ) | `ddfd0d3c-...` / `/tmp/nextverified.sql` | Live row is **`69.77 km` (`43.4 mi`, `trailVerified: true`, `flags: []`)** — plausible! Only `/tmp/nextverified.sql` has stale `130.63 km`. Separate `Mogollon Rim – Payson to Show Low` (`cf665b6d-...`, `143.7 km`, paved) is **AZ-260**, NOT FR 300 (`FR300_RE` fixed in `catalog-reconcile.mjs`). |
| **IMPROVED LIVE** | **Middlemarch Road (Dragoon Mountains)** (AZ) | `25163671-...` / `/tmp/rm24-live2.json` | Live row is **`33.20 km` (`20.6 mi`, `detourRatio: 1.25`, `trailVerified: true`, `flags: []`)** vs old 39.2 mi report. Still needs allowlisted motorcycle rider source URL. |
| **SURFACE DEFECT (CONFIRMED LIVE)** | **Three Forks Road (FR 249, White Mountains)** (AZ) | `fb2b1ca8-...` / `/tmp/rm24-live2.json` | Live row still has `surface: "mixed"` and `dirt` tag, but FR 249 was **fully paved by USFS** (~2014). Reclassify to `paved` and remove `dirt` tag. |
| **UNPUBLISHED DEFECT** | **Geronimo Trail (Peloncillo Mountains)** (AZ) | `/tmp/final_AZ.json` | Mislabeled `FR 74` (real FR 74 is live as `Rucker Canyon & Leslie Canyon (FR 74)` `faefa0a0-...`); Geronimo Trail is **FR 63**. |
| **UNPUBLISHED DEFECT** | **Cherry Road (FR 372 — Black Hills Backway)** (AZ) | `/tmp/final_AZ.json` | Conflates Cherry Rd (`FR 372`, Dewey/Mingus) with BLM Black Hills Back Country Byway (Safford/Clifton); 50% paved highway in OSRM. |
| **UNPUBLISHED DEFECT** | **Cibola National Wildlife Refuge Loop** (AZ) | `/tmp/final_AZ.json` | Cached OSRM took 60% interstate/highway (`I-10 BUS`, `CA-78`, `US-95`). Needs AZ-side shaping waypoints. |
| **LABEL FIX** | **Perkinsville Road (Verde Valley to Williams)** (AZ) | `/tmp/final_AZ.json` | Real refs are **CR 73** (Coconino) → **CR 70** (Yavapai), `0%` paved highway share. |
| **BLOCKED IN PACKAGE** | **Coronado Trail Scenic Byway (US-191)** (AZ) | `/tmp/package.txt` | NARA photos OK, but OSRM detoured onto Clell Lee / Foote Creek / Steeple Trails with U-turns (`2056m`, `3890m`). |
| **OK (False Positive)** | **Swift Trail (AZ-366)** (`2045e686-...`) & **Moki Dugway (UT-261)** | `/tmp/trailAudit.txt` | Genuine unpaved climbs/switchbacks despite state-route highway refs. |
| **PHOTO AUDIT — Pending `badPhotoAudit`** | `Bintan Coastal Loop`, `Bagdad to Iron Springs`, `Imperial Dam & Martinez Lake Rd` | Local SQL / JSON | Replace `1677 book title page`, `barbed wire`, and `military skydiving` photos if present live. |
| **ACCESS REJECT** | `Zhangjiajie Tianmen Mountain (99 Bends)` & `Guoliang Tunnel Road` (CN) | RM-002 | Private vehicles/motorcycles prohibited (park shuttle buses only). |

## Prior Offline Evidence Summary

| Artifact | Count | Notes |
|---|---:|---|
| `/tmp/rm151.csv` | 151 | Initial baseline export; **all 151 confirmed live** |
| `/tmp/qa_routes_report.json` | 214 | Earlier sweep |
| `/tmp/qa_final_report.json` | 329 | 329/329 passed; exact `+30` diff vs 359 live will be emitted by updated `catalog-reconcile.mjs` |
| `/tmp/rm24-catalog-geometry-report.json` | 148 | Offline SQL geometry audit: 148 audited, 32 flagged (`high_detour_ratio: 26`, `trail_unverified: 8`, `rim_road_fr300_excessive_length: 1`) |
| `/tmp/rm24-catalog-reconcile-offline.json` | 151 / 148 | 151 baseline, 148 local SQL entries (`package_01: 31`, `package_02: 12`, `nextverified: 7`, `intl175_01: 34`, `intl175_02: 34`, `intl175_03: 3`, `remainingIntl: 27`), 0 local dupes |
| `/tmp/package.txt` | 156 | 43 included (AZ 5, CA 7, CO 14, UT 17), 113 excluded (68 missing rider source, 33 endpoint-only, 21 u-turn, 10 wrong highway, 4 no cache, 1 forbidden detour, 1 short description) |

## Next Commands for Codex Review & Reproduction

```bash
# 1. Syntax-check all three scripts (zero network, zero writes)
node --check scripts/catalog-public.mjs && node --check scripts/catalog-reconcile.mjs && node --check scripts/catalog-validate-candidates.mjs

# 2. Re-run read-only live public GET reconciliation (verifies FR 300 regex fix drops AZ-260 Payson to Show Low from fr300Check)
node scripts/catalog-public.mjs --out /tmp/rm24-live3.json

# 3. Validate /tmp/rm24-selected.json (39 domestic entries) OFFLINE against rm151 + local SQL + rm24-live2.json
#    (Note: expect already_exists_exact:package_01.sql / package_02.sql warnings for the 20 unimported SQL entries confirmed missingFromLive in rm24-live2.json)
node scripts/catalog-validate-candidates.mjs --input /tmp/rm24-selected.json --reconcile /tmp/rm24-live2.json --out /tmp/rm24-selected-offline.json

# 4. Optional opt-in live Commons + OSRM check on the 39 selected entries (flags CA-33/NV-376/UT Guardsman photos & minor U-turns on UT-14/UT-143/La Sal/CO-65/CO-141)
node scripts/catalog-validate-candidates.mjs --input /tmp/rm24-selected.json --reconcile /tmp/rm24-live2.json --live-commons --live-osrm --out /tmp/rm24-selected-live.json

# 5. Offline reconcile regression check (zero network)
node scripts/catalog-reconcile.mjs --offline --out /tmp/rm24-catalog-reconcile-offline.json
```

After Codex reviews the updated `/tmp/rm24-catalog-reconcile-live.json`:
1. Confirm `fr300Check` live length/waypoints, `surfaceChecks` for `Three Forks (FR 249)`, `badPhotoAudit`, `accessRejectionsCheck`, and `staleCacheCount` after the `[start, end]` fallback fix.
2. Reconcile `docs/TASKS.md` RM-001 counts (`28/100 AZ`, `49/100 West` net additions vs prior `40/64`) and inspect `ledgerReconciliation.localSqlVsLive.missingFromLive` for the missing CO/UT and `remainingIntl.sql` entries.
3. Exclude already-live routes flagged as `duplicate_already_live` or `possible_existing_match` by `catalog-validate-candidates.mjs` before sourcing remaining RM-001 (`72 AZ`, `51 West`) and RM-002 (`44` intl) routes.

## December 25, 2026 · 415 public routes

Use a private output directory with fresh filenames. Run from the project root with the same Node runtime as the tests.

```sh
node scripts/catalog-public.mjs --out "$AUDIT_DIR/public.json"
node scripts/geometry-review-queue.mjs --input "$AUDIT_DIR/public.json" --format markdown --out "$AUDIT_DIR/review.md"
```

The read-only queue combines geometry and path findings by public ID. Of 80 flagged rides, 14 dirt or mixed-surface rides lead the queue. Nine endpoint offsets over 250 m overlap with the 29 waypoint misses. Both detected loops had no path flags. Review the actual maps, authoritative road data and GPX before changing any alignment. A high detour ratio alone may reflect switchbacks.

Compare liveSummary.rm107Coverage (stored data) with liveSummary.rm107ReviewedCoverage (including the checkout's matching terrain and technical data). Neither estimates what an older offline installation has downloaded. At 415 rides the 95% threshold requires 395 per field.

| Field | Stored | With reviewed data |
| --- | ---: | ---: |
| Distance and duration, each | 415 | 415 |
| Surface | 291 | 291 |
| Difficulty | 281 | 281 |
| Profile, gain and peak, each | 46 | 188 |
| Direction | 31 | 31 |
| Surface breakdown | 33 | 33 |
| Technical sections | 9 | 11 |

Presence does not prove accuracy. The Angeles Crest and Trail Ridge distance discrepancies persist. Preserve closure and distance warnings until track review resolves them.

## December 25, 2026 · 416-route sweep

The guest Chrome sweep enumerated 415 unique Explore cards before US 60 was added. All 415 opened through Explore and direct navigation with matching IDs and rendered map paths. No page, console or network errors recorded. Repeated public responses were cached. The harness blocked mutations and skipped third-party tiles, fonts and large images. These results do not verify external photo availability, road access or route accuracy.

[US 60](https://rocketmoto.us/routes/1297adcb-b18c-417e-99be-2fbc2b195d17) passed separately at 390 and 1366 px after publication. Search by full title, open the card, verify both photo licenses and the Leaflet track, compare every downloaded GPX point with the stored forward polyline, reopen the direct URL and repeat the comparison after reversing. All checks passed. The union of passing IDs for each navigation method exactly matched the new 416-ID public index. The 57 additions since 359 have 99 photos and a single verified owner.

The reviewed coverage report shows distance and ride time on 416, surface on 292, difficulty on 282, elevation profile, peak and gain on 242 each, direction on 31, surface percentages on 34 and technical sections on 11. The 95% minimum is 396 per field. There are still 80 flagged geometry reviews. Count the Poudre warning and separate preview as a precaution, not a correction to the original rider record.

### December 25, 2026 · 418 public routes

Public read returned 418 distinct IDs and zero duplicates. All IDs appeared in successful Explore and direct navigation results from the 415-route sweep plus US 60, Topock and SR 73 checks. Repeat the full sweep after final imports.

On e488c13 Chrome verified all 11 technical fallback routes in both directions at 390 and 1366 px. Each of 44 cases compared section order, source attribution and exact geometry across online, offline page and Ride Mode GPX. The Harquahala label fix passed both locally and live. These browser checks do not test physical GPS recovery.

The 95% target requires 398 rides per field. Distance and duration cover 418, surface 294, difficulty 284, elevation gain, peak and profile 244 each, direction 33, surface breakdown 36, technical sections 20. Counts include matching reviewed fallback data. [Arizona bend evidence](catalog/README.md#arizona-centerline-bend-review--december-25-2026).

### December 25, 2026 · 426 public routes

The public index has 426 unique IDs, zero duplicates. The 415-route sweep plus 11 individually verified additions covers every ID in both Explore and direct-link results. The five new [Turkish rides](catalog/research/turkey-access.md) passed live Chrome and WebKit at 390 and 1366 px, including map, photo attribution and exact forward and return GPX tracks. Repeat the complete sweep after the final imports.

The reviewed briefing report requires 405 rides per field to meet 95%. Distance and duration cover 426 rides each. Surface covers 302, difficulty 292, elevation gain, peak and profile 249 each, direction 36, surface breakdown 36 and technical sections 20.

### December 25, 2026 · 428 public routes

The public index has 428 unique IDs, zero duplicates. The 415-route sweep plus 13 individually verified additions covers every ID in both Explore and direct-link results. The seven new [Turkish rides](catalog/research/turkey-access.md) passed live Chrome and WebKit at 390 and 1366 px, including map, photo attribution and exact forward and return GPX tracks. Repeat the complete sweep after the final imports.

The reviewed briefing report requires 407 rides per field to meet 95%. Distance and duration cover 428 rides each. Surface covers 304, difficulty 294, elevation gain, peak and profile 250 each, direction 36, surface breakdown 36 and technical sections 20.

### December 25, 2026 · 429 public routes

The 415-route sweep and 14 individual additions cover all 429 unique public IDs in Explore and direct-link results. No duplicate IDs. Repeat the sweep after the last import. The 95% target requires 408 rides per field. Distance and duration each cover 429, surface 305, difficulty 295, elevation gain, peak and profile 251 each, direction and surface breakdown 36 each, technical sections 20.

### December 25, 2026 · 430 public routes

The 415-route sweep and 15 individual additions cover all 430 unique public IDs in Explore and direct-link results. No duplicate IDs. Repeat the sweep after the last import. The 95% target requires 409 rides per field. Distance and duration each cover 430, surface 306, difficulty 296, elevation gain, peak and profile 252 each, direction and surface breakdown 36 each, technical sections 20.

### December 25, 2026 · 432 public routes

The 415-route sweep and 17 individual additions cover all 432 unique public IDs in Explore and direct-link results. No duplicate IDs. Repeat the sweep after the last import. The 95% target requires 411 rides per field. Distance and duration each cover 432, surface 308, difficulty 298, elevation gain, peak and profile 254 each, direction and surface breakdown 36 each, technical sections 20.

### December 25, 2026 · 433 public routes

The 415-route sweep and 18 individual additions cover all 433 unique public IDs in Explore and direct-link results. No duplicate IDs. Repeat the sweep after the last import. The 95% target requires 412 rides per field. Distance and duration each cover 433, surface 309, difficulty 299, elevation gain, peak and profile 254 each, direction and surface breakdown 36 each, technical sections 20.

### December 25, 2026 · 434 public routes

The 415-route sweep and 19 individual additions cover all 434 unique public IDs in Explore and direct-link results. No duplicate IDs. Repeat the sweep after the last import. The 95% target requires 413 rides per field. Distance and duration each cover 434, surface 310, difficulty 300, elevation gain, peak and profile 255 each, direction and surface breakdown 37 each, technical sections 20.

### December 25, 2026 · 435 public routes

The 415-route sweep and 20 individual additions cover all 435 unique public IDs in Explore and direct-link results. No duplicate IDs. Repeat the sweep after the last import. The 95% target requires 414 rides per field. Distance and duration each cover 435, surface 311, difficulty 301, elevation gain, peak and profile 256 each, direction and surface breakdown 38 each, technical sections 21.

### December 25, 2026 · 436 public routes

The 415-route sweep and 21 individual additions cover all 436 unique public IDs in Explore and direct-link results. No duplicate IDs. Repeat the sweep after the last import. The 95% target requires 415 rides per field. Distance and duration each cover 436, surface 312, difficulty 302, elevation gain, peak and profile 257 each, direction and surface breakdown 39 each, technical sections 21.

Parallel review of [short retraces](catalog/research/retraces-435.md) left five candidates unresolved. The nearest saved pins were 327 m away on Alpine Loop, 7,978 m on Burr Trail, 1,211 m and 819 m on Oracle Control Road, and 558 m on Montezuma Pass. Preserve all four tracks until road and stop evidence confirms whether the returns were intended.

### SR 361 · December 25, 2026

The complete index contains 437 unique public IDs, no duplicates. The earlier 415-route sweep plus 22 individual checks cover all IDs through Explore and direct links. Repeat after final import. The 95% threshold is 416. Distance and duration each cover 437, surface 312, difficulty 302, elevation gain, peak and profile 258 each, direction 40, surface breakdown 39 and technical sections 21.

### SR 228 and SR 290 · December 25, 2026

The 415-route sweep and 24 individual additions cover all 439 unique public IDs through Explore and direct links. No duplicate IDs. Repeat the full sweep after the last import. The 95% threshold is 418 rides per field. Distance and duration each cover 439, surface 312, difficulty 302, elevation gain, peak and profile 260 each, direction 42, surface breakdown 39 and technical sections 21.

### Pinal Pioneer Parkway · December 25, 2026

The 415-route sweep and 25 individual additions cover all 440 unique public IDs through Explore and direct links. Repeat the full sweep after final import. The 95% threshold is 418 rides per field. Distance and duration each cover 440, surface 313, difficulty 302, elevation gain, peak and profile 261 each, direction 43, surface breakdown 40 and technical sections 21.

### Globe to Thatcher · December 25, 2026

[US 70](catalog/README.md#globe-to-thatcher--december-25-2026) now ends in Thatcher, west of Safford. The 415-route sweep plus 26 individual additions cover 441 distinct public IDs with no duplicates. Repeat the full sweep after the last import. The 95% threshold is 419. Distance and duration each cover 441, surface 314, difficulty 302, elevation gain, peak and profile 262 each, direction 44, surface breakdown 41 and technical sections 21.
