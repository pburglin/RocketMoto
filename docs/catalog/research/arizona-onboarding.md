# Arizona Route Onboarding Research — RM-001

- **Date:** 2026-12-25 (Arizona)
- **Scope:** Research-only brief for two Arizona candidates (`SR 188`, `SR 288`) absent from the staged catalog.
- **Status:** Draft research only. No coordinates fabricated, no tracks copied, no SQL generated, no database imports, no publication.

## Source Status Legend

- **Confirmed in repo:** Checked directly against `docs/TASKS.md`, `docs/catalog/README.md`, and `docs/catalog-sources.md`.
- **Reported via web research:** Agency/rider/Commons details summarized from web lookup; deep URLs not confirmed verbatim are marked `canonical deep URL pending direct resolution`.
- **Pending local validation:** Must be verified via `scripts/catalog-public.mjs`, `scripts/catalog-corridors.mjs`, `scripts/catalog-validate-candidates.mjs --live-osrm --live-commons`, and ADOT GIS checks before staging.

## Absence from Staged Catalog (Confirmed in Repo)

Neither **SR 188** nor **SR 288** appears in the 10 staged Arizona batches in [`docs/catalog/README.md`](../README.md) (`arizona-highways.json`, `arizona-southeast.json`, `arizona-sr92.json`, `arizona-us89.json`, `arizona-rim-highways.json`, `arizona-echo-cliffs.json`, `arizona-white-mountains.json`, `arizona-cactus-forest.json`, `arizona-sr85.json`, `arizona-sr86.json`) or in the excluded live/held list in [`docs/catalog-sources.md`](../../catalog-sources.md). Both were listed only as unstarted leads (`AZ-04`, `AZ-05`).

---

## ADOT Junction Order Correction (`SR 188` vs. `SR 288`)

A prior draft of this note incorrectly placed the `SR 188` / `SR 288` junction north of Roosevelt Lake Bridge. ADOT highway log and administrative records confirm the opposite order traveling northwest along `SR 188`:

| Location on `SR 188` | ADOT Milepost | Note |
| --- | --- | --- |
| `US 60` / `SR 188` junction (near Claypool / Globe) | MP 214.92 | Southern terminus of `SR 188` |
| `SR 188` / `SR 288` junction | MP 229.58 | **South/southeast** of Roosevelt Lake Bridge (~14.7 mi before the bridge) |
| `SR 188` / `SR 88` junction (Roosevelt) | MP 244.15 | Just south of the bridge |
| Roosevelt Lake Bridge (Structure 2028) | MP 244.28 | **North/northwest** of both the `SR 288` and `SR 88` junctions |

*Source basis:* ADOT (`azdot.gov`) highway inventory/restriction documents and Arizona Administrative Code (`azsos.gov`) bridge permit records *(canonical deep PDF/HTML URLs pending direct resolution)*. `SR 288` runs north from `SR 188` MP 229.58 toward Young, AZ, crossing its own historic Salt River Bridge (near `SR 288` MP 262.44).

---

## Live Conflict Check — Sampled Public Tracks

A local sampled public-track extract (retaining **every 30th point plus the final point** of each source polyline) contained only two nearby public rides:

| Sampled Public Track | Sampled Points | Extent (lat, lng) | Apparent Corridor & Conflict Risk |
| --- | ---: | --- | --- |
| `Apache Trail` | 33 | `33.41517, -111.54978` → `33.52651, -111.38992` | Ends well west/southwest of Roosevelt Dam and Roosevelt Lake Bridge in this sample. No overlap shown with either candidate. |
| `AZ-188 to Mesa` | 74 | `33.84094, -111.30074` → `34.03635, -111.36792` → `33.4151, -111.83148` | Covers northern `SR 188` north to the `SR 87` junction vicinity (`34.03635, -111.36792`), then continues southwest toward Mesa. **Direct conflict risk on the northern `SR 188` leg.** |

### Takeaways

- **Do not onboard the full `SR 188` corridor as originally drafted.** The northern leg overlaps the sampled `AZ-188 to Mesa` track.
- **Proposed distinct segment (`SR 188` south):** **`US 60` / `SR 188` junction (MP 214.92, near Claypool/Globe) → past the `SR 288` junction (MP 229.58) → Roosevelt / `SR 88` junction vicinity (MP 244.15) → Roosevelt Lake Bridge (MP 244.28) → ending on `SR 188` immediately after the bridge**, with **no backtracking**.
- **`SR 288` (Young Highway):** Appears distinct from both sampled tracks; its reported Salt River Bridge (`33.619417, -110.921763`) and Sierra Ancha photo (`33.762828, -110.978436`) lie east of `AZ-188 to Mesa` (eastmost lng `-111.30074`) and `Apache Trail` (eastmost lng `-111.38992`).

### Sampling Limitations

- The extract covers only **two** public polylines, downsampled to **every 30th point plus the last point** (33 and 74 retained points), not the full 359+ live public catalog or full-resolution tracks.
- Because intermediate curves and short approaches between sampled points are omitted, exact mileage, endpoint alignment, and 350 m corridor overlap cannot be measured from this sample alone.
- The sample includes only `title` and `path` coordinates—no route IDs, road labels, or exact junction attributes.
- No overlap in this sample does **not** prove absence of live conflict elsewhere (other Globe, Salt River, `SR 87`, or Tonto NF routes were not included).
- Do not treat either candidate as cleared for staging until checked against the full live index and staged batches.

---

## Candidate 1: Southern `SR 188` (`US 60` to Roosevelt Lake Bridge)

- **Region:** Gila County, central Arizona (Tonto National Forest)
- **Highway Ref:** `SR 188` (`AZ-188`)
- **Length:** Approximate ADOT milepost span from MP 214.92 (`US 60`) to just past MP 244.28 (Roosevelt Lake Bridge) is ~29.4 mi; **exact routed length is unverified** until run locally with `--live-osrm`.
- **Surface (reported):** Paved *(confirm against ADOT HPMS before publishing any percentage breakdown)*
- **Direction:** Two-way point-to-point
- **Proposed Difficulty:** `Unknown` until an allowlisted rider source states a rating (RM-104/107 convention)

### Ordered Anchors (No Fabricated Coordinates)

1. **Start:** `US 60` / `SR 188` junction near Claypool / Globe (MP 214.92; pin directly on `SR 188`)
2. **Via:** Pass the `SR 188` / `SR 288` junction (MP 229.58, south/southeast of Roosevelt Lake Bridge; stay on `SR 188`)
3. **Via:** Roosevelt / `SR 88` junction vicinity near Theodore Roosevelt Dam (MP 244.15; stay on `SR 188`)
4. **Via:** Roosevelt Lake Bridge (MP 244.28, steel through-arch span across Theodore Roosevelt Lake)
5. **End:** On `SR 188` **immediately after** crossing Roosevelt Lake Bridge (north/northwest abutment), **without backtracking** *(exact pin coordinates to be confirmed locally against full-resolution `AZ-188 to Mesa` and ADOT GIS)*

### Official & Rider Evidence

- **Closures/status:** Check [AZ511](https://www.az511.gov/). ADOT notes seasonal monsoon flash flooding, debris, and mudflows on `SR 188` (including near past wildfire burn scars). *ADOT deep URL pending direct resolution.*
- **ADOT highway/bridge reference:** `azdot.gov` and `azsos.gov` milepost/restriction records for `SR 188` MP 214.92, MP 229.58, MP 244.15, and MP 244.28 *(canonical deep URLs pending direct resolution)*.
- **Centerline target:** [ADOT 2025 All Roads Network (FeatureServer/6)](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6)
- **Surface target:** [ADOT 2025 HPMS TravelSurfaceType (FeatureServer/54)](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54)
- **Rider-source references** *(canonical deep URLs pending direct resolution)*: `greatmotorcycleroads.com` (*AZ-188 to Mesa*; recommends Oct–Apr), `motorcycleroads.com` (Mesa/Globe/Punkin Center reference).
- **Do not claim until verified:** Exact segment length, posted speed limits, current closures, fuel availability, or pavement percentages.

### Candidate Photos (Commons API & Visual QA Pending)

1. [`File:Roosevelt_Lake_Bridge.jpg`](https://commons.wikimedia.org/wiki/File:Roosevelt_Lake_Bridge.jpg) — reported author Bernard Gagnon; dual GFDL 1.2+ / [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/); reported coords `33.673889, -111.156944` (verify via API).
2. [`File:Roosevelt_Lake_SW01.jpg`](https://commons.wikimedia.org/wiki/File:Roosevelt_Lake_SW01.jpg) — reported author Scotwriter21; [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); embedded geotag not reported.
3. [`File:Roosevelt_Lake_Bridge20120106-OC-AMW-0722.jpg`](https://commons.wikimedia.org/wiki/File:Roosevelt_Lake_Bridge20120106-OC-AMW-0722.jpg) — reported USDA (Bob Nichols); reported [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) *(confirm PD/USDA vs CC BY 2.0 via API)*; embedded geotag not reported.

---

## Candidate 2: Young Highway / Desert to Tall Pines Scenic Road (`SR 288`)

- **Region:** Gila County, central Arizona (Tonto National Forest / Sierra Ancha)
- **Highway Ref:** `SR 288` (`AZ-288`)
- **Length:** Unverified until routed locally with `--live-osrm` *(prior summaries vary depending on whether northern forest-road extensions past Young are included)*.
- **Surface (reported):** **Mixed / predominantly unpaved (dirt and gravel)**. Do **not** label as paved.
- **Direction:** Two-way point-to-point
- **Proposed Difficulty:** `Unknown` until an allowlisted rider source establishes a rating

### Ordered Anchors (No Fabricated Coordinates)

1. **Start:** `SR 188` / `SR 288` junction (**`SR 188` MP 229.58, south/southeast of Roosevelt Lake Bridge**; pin directly on `SR 288`)
2. **Via:** Historic Salt River Bridge (1920 single-lane truss bridge near `SR 288` MP 262.44)
3. **Via:** Sierra Ancha ascent corridor on `SR 288`
4. **Via:** McFadden Peak / high-elevation ponderosa pine pass vicinity on `SR 288`
5. **End:** Young, AZ area *(exact terminus of `SR 288` designation vs. `FR 512` transition pending ADOT centerline check)*

### Official & Rider Evidence

- **Closures/status:** Check [AZ511](https://www.az511.gov/) and Tonto National Forest alerts (`fs.usda.gov`, canonical deep URL pending direct resolution). Subject to temporary culvert/storm repairs, burn-scar debris, and winter snow at elevation.
- **Centerline target:** [ADOT 2025 All Roads Network (FeatureServer/6)](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6)
- **Surface target:** [ADOT 2025 HPMS TravelSurfaceType (FeatureServer/54)](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54) *(verify exact paved vs. unpaved split)*
- **Rider-source reference** *(canonical deep URL pending direct resolution)*: `ridebdr.com` (`AZBDR` context only; **do not copy BDR GPX tracks**).
- **Do not claim until verified:** Exact surface percentage split, bridge weight/width limits, snow closure dates, fuel/services in Young, or cell coverage.

### Candidate Photos (Commons API & Visual QA Pending)

1. [`File:Salt-river-bridge-az-state-route-288.jpg`](https://commons.wikimedia.org/wiki/File:Salt-river-bridge-az-state-route-288.jpg) — author pending API lookup; dual GFDL 1.2+ / [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/); BridgeHunter subject location `33.619417, -110.921763` (embedded EXIF geotag unverified).
2. [`File:Gateway,_Sierra_Ancha,_Tonto_National_Forest,_April_2016_-_panoramio.jpg`](https://commons.wikimedia.org/wiki/File:Gateway,_Sierra_Ancha,_Tonto_National_Forest,_April_2016_-_panoramio.jpg) — reported author Z Glyph (Panoramio `7308615`); [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/); reported coords `33.762828, -110.978436` (verify via API).

---

## Unresolved Checks Before Staging

1. **Full live deduplication:** Run `scripts/catalog-public.mjs` and `scripts/catalog-corridors.mjs` against all 359+ live routes and staged batches—especially the exact full-resolution `AZ-188 to Mesa` track, `Apache Trail`, and any Globe / Salt River / Tonto NF / `FR 512` routes.
2. **Endpoint pinning & OSRM validation:** Pin real coordinates locally and run `--live-osrm` for the scoped **southern `SR 188`** segment and **`SR 288`** (confirm distance, zero U-turns, snap distance, and road-reference share).
3. **ADOT GIS audits:** Check bidirectional 100 m centerline offsets (`FeatureServer/6`) and travel-surface breakdown (`FeatureServer/54`); keep `SR 288` marked mixed/unpaved.
4. **Deep URL & Commons API checks:** Resolve verbatim canonical URLs and run `--live-commons` for dimensions, MIME type, author, license, geotag, and track distance.
5. **Access & rights:** Re-check [AZ511](https://www.az511.gov/) and Tonto NF alerts before staging/publishing. Do not copy commercial or BDR GPX tracks.

## Western US 160 · December 25, 2026

The full Arizona alignment overlaps the published Kayenta to Four Corners Monument track. Retain only [US 89 to Kayenta](us160-west.json), ending just west of US 163. [Rider Magazine](https://ridermagazine.com/arizona-u-s-160-high-desert-distance-through-navajo-and-hopi-country/) describes riding through Tuba City and Kayenta. The six pins use Arizona DOT U 160 mainline vertices 0–1023, inset 100 m from both ends with interior pins at fifths of the centerline length.

- OSRM driving, 131,859 m. Both directions follow US 160 with no U-turns. All 750 decoded vertices match in reverse order. No corridor flag at 350 m against 441 complete tracks.
- Using [the same ADOT inventories as Topock](../arizona-topock.json), all 6,589 samples matched asphaltic concrete. Maximum offset 9.75 m.
- Hold publication. Commons lists [the western terminus](https://commons.wikimedia.org/wiki/File:US_160_End.jpg) under CC BY-SA 4.0 and [BIA 591](https://commons.wikimedia.org/wiki/File:US-160_and_BIA-591.jpg) under CC BY 2.0. Check the scope of [Navajo Nation photography rules](https://navajonationparks.org/rules-regulations/) and supporting permission for the proposed use, or find two independently cleared photos. Neither file was published.
