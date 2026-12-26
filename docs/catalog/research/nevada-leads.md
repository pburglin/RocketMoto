# Nevada Underrepresented Paved Route Leads · RM-001

**Unverified research leads only.** Confirm each primary source, road restriction, photo and license before staging.

- **Date:** 2026-12-25
- **Task:** RM-001 (western US — Nevada)
- **Scope:** Research only — 5 distinct, underrepresented, paved Nevada state-highway motorcycle route leads screened against existing `RocketMoto-v2` docs.

## Follow-up · December 25, 2026

Use the [SR 361 review](../README.md#gabbs-valley-road--december-25-2026) in place of its preliminary notes. The remaining pins below are research estimates only. Repeated the same fifths and 100 m endpoint procedure for three additional NDOT lines. The original and reversed OSRM previews agreed point for point on all three. No flagged overlaps with the 436-route catalog at 350 m tolerance. Commons returned licensed metadata for the first nine file links covering SR 229, SR 361 and SR 359. Visual verification complete only for the two selected SR 361 images.

| Road | RouteID | Preview | Max departure from NDOT | Review |
|---|---|---:|---:|---|
| SR 229 | 47EL | 80.21 km | 35.0 m | Hold. OSRM reports a U-turn at 40.628286, -115.267218 both ways. Check junction geometry and rider sources. |
| SR 359 | 77MI | 53.45 km | 6.9 m | No U-turns. Verify an exact rider source before use. |
| SR 206 | 38DO | 24.63 km | 4.8 m | No U-turns. Verify the actual endpoints, rider source and photographs. |

## Verification & Uncertainty Legend

- **Verified via repository docs / `search_web`:** Highway numbers, county coverage, approximate NDOT lengths, paved surface status, general terminus junctions, exclusion against existing docs, and verbatim `commons.wikimedia.org/wiki/File:...` URLs returned in search results.
- **Uncertain / Provisional (verify locally before staging):**
  1. **Redirect-only deep URLs:** `search_web` wraps some rider and agency pages in `vertexaisearch.cloud.google.com/grounding-api-redirect/...` URLs. This document **never** records redirect links; only verbatim canonical URLs appear as links. Pages where only a redirect wrapper was returned are recorded by **domain + title** and marked `canonical deep URL pending direct resolution`.
  2. **Pins (coordinates):** Approximate WGS84 coordinates derived from search snippets/Wikipedia/GeoNames/TopoZone. Pin exact roadway carriageways against the NDOT route layer (`https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1`) and validate via `scripts/catalog-validate-candidates.mjs --live-osrm` before staging.
  3. **Commons assets:** Photo URLs below are verbatim Commons file pages returned by `search_web`, but MIME type, pixel dimensions (`width >= 800`), landscape orientation (`width > height`), `extmetadata` license (CC0 / PD / CC-BY / CC-BY-SA; no NC/ND), author string, geotag distance, and visual subject suitability are **unverified** until `--live-commons` and visual review run.
  4. **Live catalog & corridor deduplication:** Screened against repository markdown only (no database read). Re-run `scripts/catalog-public.mjs` and `catalog-corridors` against the current 435+ live index before import.
  5. **Current access & conditions:** Static highway status does not guarantee open roads. Recheck [Nevada 511](https://www.nvroads.com/) before publishing or riding.

## Existing Nevada Routes Excluded (Checked Against Repo Docs)

Checked against [docs/catalog/research/public-2026-12-25.md](public-2026-12-25.md), [docs/catalog/README.md](../README.md), [docs/catalog-sources.md](../../catalog-sources.md), [docs/catalog-review.md](../../catalog-review.md), [docs/road-evidence.md](../../road-evidence.md), [nv-318.md](nv-318.md), [nv-341.md](nv-341.md), [nv-375.md](nv-375.md), [nv-722.md](nv-722.md), [proposal-nv-156.md](proposal-nv-156.md), [proposal-nv-158.md](proposal-nv-158.md), and [proposal-nv-159.md](proposal-nv-159.md):

- **Published / staged / public NV:** `SR 225` (Mountain City Highway, Elko–Owyhee), `SR 278` (Eureka–Carlin), `SR 305` (Reese River Valley), `SR 266` (Lida Summit), `SR 376` (Big Smoky Valley), `SR 140` (Denio Junction / Sheldon), `SR 156` (Lee Canyon), `SR 158` (Deer Creek), `SR 159` (Red Rock Canyon Rd), `SR 341` (Geiger Grade), `SR 318` (Silver State Hwy), `SR 375` (Extraterrestrial Hwy), `SR 722` (Carroll Summit), `US 95` (Walker Lake Hwy), `Lamoille Canyon Scenic Byway` (`SR 227`), `Wheeler Peak Scenic Drive`, `Valley of Fire Scenic Drive (Mouse's Tank Rd)`, `Mount Charleston Loop` (Kyle Canyon), `US 50` (Fallon–Austin / Austin–Ely).
- **Held / research NV:** `SR 208` / `SR 339` (Wilson Canyon / Smith Valley), `SR 447` / `SR 446` (Truckee River Canyon / Pyramid Lake).

---

## 1. NV-229 · Secret Pass Road (Halleck to US-93)

- **Region:** Elko County (northeastern Nevada)
- **Named road / ref:** `NV-229` / `SR 229` (*Secret Pass Road* / *Halleck and Secret Pass Road*)
- **Length & surface:** **50.360 mi (81.047 km)**; paved two-lane state highway (NDOT).
- **Distinctness note:** Distinct from `Lamoille Canyon Scenic Byway` (`SR 227`) and `Mountain City Highway` (`SR 225`). Crosses Secret Pass (~6,463 ft / 1,970 m) separating the Ruby Mountains from the East Humboldt Range.
- **Exact rider links:**
  - `nevadarider.com` — *Secret Pass Ride* (78-mi Elko–I-80 Exit 321–SR 229–Secret Pass ride description; *non-allowlisted domain; canonical deep URL pending direct resolution — redirect-only in `search_web`*).
  - `rippin.app` — *Secret Pass / SR 229* (*non-allowlisted; canonical deep URL pending direct resolution*).
  - *Allowlisted-domain gap (uncertain):* **Warning — do NOT cite `dangerousroads.org`'s "Secret Pass (Nevada)" page here.** That page describes a different pass in the Bare Mountain range of **Nye County** (4,944 ft / 1,507 m), not Elko County's `SR 229`. Source an allowlisted-domain link (`motorcycleroads.com`, `bestbikingroads.com`, `ridermagazine.com`, etc.) or confirm non-allowlisted policy before staging.
- **Official access:**
  - **NDOT** state highway (`dot.nv.gov` / [Nevada 511](https://www.nvroads.com/)). No permanent closure alerts found in `search_web`. Seasonal snow/ice possible over Secret Pass (~6,463 ft). Confirm live status on NV Roads before riding.
- **Provisional pins (verify exact highway centerline against NDOT ALRS):**
  - **Start (West — I-80 Exit 321, Halleck):** `40.9133, -115.3493` *(uncertain — town/exit area approximate; snap directly onto SR 229 south of I-80 ramps before OSRM check)*
  - **Via (Secret Pass summit):** `40.8156, -115.1983` *(approx. `40°48'56"N, 115°11'54"W` per TopoZone)*
  - **End (East — US-93 junction south of Wells):** `40.766, -114.960` *(uncertain — verify exact SR 229 / US-93 junction coordinates in NDOT ALRS before routing)*
- **Commons landscape photo URLs (2 verbatim; license/dimensions/orientation pending `--live-commons`):**
  1. `https://commons.wikimedia.org/wiki/File:2012-10-17_001_View_southeast_along_Nevada_State_Route_229_(Secret_Pass_Road)_1.2_miles_from_Interstate_80_in_Elko_County,_Nevada.jpg` *(Famartin; license/dims provisional)*
  2. `https://commons.wikimedia.org/wiki/File:2012-10-17_007_View_southeast_along_Nevada_State_Route_229_(Secret_Pass_Road)_11.0_miles_from_Interstate_80_in_Elko_County,_Nevada.jpg` *(Famartin; license/dims provisional)*
  - *(Alt)* `https://commons.wikimedia.org/wiki/File:2012-10-17_101_View_northwest_along_Nevada_State_Route_229_(Secret_Pass_Road)_49.9_miles_from_Interstate_80_at_U.S._Route_93_in_Elko_County,_Nevada.jpg`

---

## 2. NV-361 · Gabbs Valley Road (Luning to Middlegate via Gabbs)

- **Region:** Mineral, Nye, and Churchill Counties (west-central Nevada)
- **Named road / ref:** `NV-361` / `SR 361` (*Gabbs Valley Road*)
- **Length & surface:** **62.853 mi (101.152 km)**; paved two-lane state highway (NDOT).
- **Distinctness note:** Remote north–south connector between `US-95` (near Luning) and `US-50` (Middlegate), passing Gabbs, Calavada Summit, and Petrified Summit. Distinct from `SR 376`, `SR 305`, `SR 722`, `US-50`, and `US-95`. Note: do not detour onto `SR 844` (Berlin-Ichthyosaur spur) unless intended separately. Very limited fuel/services.
- **Exact rider links:**
  - `ridermagazine.com` — *2016 Honda Africa Twin DCT touring review* (allowlisted domain; mentions using `SR 361` to reach fuel in Gabbs; *canonical deep URL pending direct resolution — redirect-only in `search_web`*; note article only references `SR 361` briefly as a fuel connector, so confirm whether a stronger dedicated `SR 361` rider account is desired).
- **Official access:**
  - **NDOT** state highway (`dot.nv.gov` / [Nevada 511](https://www.nvroads.com/)). No active long-term closure alerts surfaced in `search_web`. Remote desert highway; check NV Roads for weather/maintenance before riding.
- **Provisional pins (verify exact highway centerline against NDOT ALRS):**
  - **Start (South — US-95 junction ~1 mi NW of Luning):** `38.500, -118.183` *(uncertain — ~`38°30'N, 118°11'W` area approximate; snap 90 m inside SR 361 north of US-95)*
  - **Via (Gabbs area / midpoint):** `38.9422, -117.9606` *(approx. `38°56'32"N, 117°57'38"W` per Wikidata)*
  - **End (North — US-50 junction at Middlegate):** `39.2878, -118.0264` *(approx. `39°17'16"N, 118°01'35"W` per Wikipedia; snap just south of US-50)*
- **Commons landscape photo URLs (2 verbatim; license/dimensions/orientation pending `--live-commons`):**
  1. `https://commons.wikimedia.org/wiki/File:2014-07-28_10_35_56_View_south_along_Nevada_State_Route_361_(Gabbs_Valley_Road)_about_20.1_miles_north_of_U.S._Route_95_in_Mineral_County,_Nevada.JPG` *(license/dims/author provisional — verify exact URL encoding/casing via Commons API)*
  2. `https://commons.wikimedia.org/wiki/File:2014-07-28_10_20_40_Panorama_of_central_Gabbs,_Nevada.JPG` *(license/dims/author provisional — verify visual relevance & Commons API)*
  - *(Alt)* `https://commons.wikimedia.org/wiki/File:Gabbs,_Nevada_(6320237855).jpg`
  - **Note:** Exact Commons URLs for the `2014-07-28` files were synthesized from verbatim `File:` names returned by `search_web` without direct API fetch; confirm HTTP 200 and metadata via `--live-commons`.

---

## 3. NV-359 · Pole Line Road / Anchorite Pass (CA Border to Hawthorne)

- **Region:** Mineral County (west-central Nevada, near California border)
- **Named road / ref:** `NV-359` / `SR 359` (*Pole Line Road*; formerly `SR 31` pre-1976)
- **Length & surface:** **33.350 mi (53.672 km)**; paved two-lane state highway (NDOT).
- **Distinctness note:** Runs south from `US-95` in Hawthorne over Anchorite Pass (~7,626–7,631 ft) in the Excelsior Mountains to the California border (continuing as `CA-167` toward Mono City / Lee Vining). Distinct from `US-95` Walker Lake (which lies north of Hawthorne). **Stay on `SR 359`** — side tracks toward Bodie/Aurora turn unpaved/rough. Virtually no services along route.
- **Exact rider links:**
  - `dangerousroads.org` — *Anchorite Pass (NV-359)* (allowlisted domain; *canonical deep URL pending direct resolution — redirect-only in `search_web`*).
- **Official access:**
  - **NDOT** state highway (`dot.nv.gov` / [Nevada 511](https://www.nvroads.com/)). No active long-term closure alerts surfaced in `search_web`. High pass (~7,631 ft); check NV Roads for winter snow/ice before riding. Adjacent lands include Humboldt-Toiyabe National Forest.
- **Provisional pins (verify exact highway centerline against NDOT ALRS):**
  - **Start (South — CA/NV state line at CA-167):** `38.0600, -118.8572` *(approx. `38°03'36"N, 118°51'26"W`)*
  - **End (North — US-95 / E Street junction, Hawthorne):** `38.5300, -118.6200` *(approx. `38°31'48"N, 118°37'12"W`; snap onto SR 359 just south of US-95)*
  - *Via pin:* Anchorite Pass summit exact lat/lng **uncertain** — pick from NDOT ALRS `SR 359` polyline before running OSRM.
- **Commons landscape photo URLs (2 verbatim; license/dimensions/orientation pending `--live-commons`):**
  1. `https://commons.wikimedia.org/wiki/File:2015-04-29_16_24_11_View_south_from_the_north_end_of_Nevada_State_Route_359_(Pole_Line_Road)_in_Hawthorne,_Nevada.jpg` *(license/dims/author provisional)*
  2. `https://commons.wikimedia.org/wiki/File:Nevada_South_of_Hawthorne,_Nevada_(15516692739).jpg` *(context photo — license/dims/author & exact SR 359 corridor proximity provisional)*
  - *(Alt)* `https://commons.wikimedia.org/wiki/File:2015-04-29_16_23_38_View_south_along_E_Street_(U.S._Route_95)_at_the_junction_with_Pole_Line_Road_(Nevada_State_Route_359)_in_Hawthorne,_Nevada.jpg`
  - **Weakness flagged:** No mid-route Anchorite Pass photo appeared on Wikimedia Commons under `State Route 359` / `Anchorite Pass`. Check `https://commons.wikimedia.org/wiki/Category:Nevada_State_Route_359` directly during local QA if a stronger scenic pass photo is available.

---

## 4. NV-206 · Foothill Road & Genoa Lane (Centerville to US-395 via Genoa)

- **Region:** Douglas County (western Nevada — eastern base of the Carson Range / Carson Valley)
- **Named road / ref:** `NV-206` / `SR 206` (*Foothill Road*, plus *Genoa Lane* east from Genoa to `US-395`)
- **Length & surface:** **15.435 mi (24.840 km)**; paved two-lane state highway (NDOT).
- **Distinctness note:** Distinct from `SR 207` (Kingsbury Grade) and `SR 341` (Geiger Grade). Runs along the base of the Carson Range through Sheridan, Mottsville, and historic Genoa (Nevada's oldest settlement), then east on Genoa Lane to `US-395`. Note: older GPS maps sometimes mislabel Jacks Valley Road as `SR 206`.
- **Exact rider links:**
  - `nevadarider.com` — Carson Valley / Genoa area mention (*non-allowlisted domain; canonical deep URL pending direct resolution — redirect-only in `search_web`*).
  - `rippin.app` — *Foothill Road (NV-206)* (*non-allowlisted; canonical deep URL pending direct resolution*).
  - *Allowlisted-domain gap (uncertain):* **No standalone allowlisted-domain page (`motorcycleroads.com`, `bestbikingroads.com`, `ridermagazine.com`, `dangerousroads.org`, etc.) surfaced in `search_web`.** Source one before staging if domestic allowlist gate requires it.
- **Official access:**
  - **NDOT** state highway (`dot.nv.gov` / [Nevada 511](https://www.nvroads.com/)). No active long-term closure alerts surfaced in `search_web`. Open year-round; watch winter weather/wildlife along foothills.
- **Provisional pins (verify exact highway centerline against NDOT ALRS):**
  - **Start (South — SR-88 junction, Centerville):** `38.9105, -119.7793` *(uncertain — Centerville settlement coordinates per GeoNames; snap to exact SR 206 / SR 88 junction)*
  - **Via (Genoa — turn east onto Genoa Lane):** `39.0044, -119.8472` *(Genoa coordinates per GeoNames; verify Foothill Rd / Genoa Ln corner)*
  - **End (East — US-395 junction north of Minden):** `39.002, -119.825` *(uncertain — corridor area reported in search snippet; verify exact Genoa Ln / US-395 junction east of `-119.825` in NDOT ALRS)*
- **Commons landscape photo URLs (2 verbatim; license/dimensions/orientation pending `--live-commons`):**
  1. `https://commons.wikimedia.org/wiki/File:Carsonvalleyjobspeak.jpg` *(Jobs Peak and Carson Range from Wally's Hot Springs, Genoa — license/dims/author provisional)*
  2. `https://commons.wikimedia.org/wiki/File:Genoa,_Nevada.jpg` *(town context photo — license/dims/author provisional)*
  - *(Alt)* `https://commons.wikimedia.org/wiki/File:GENOA_HISTORIC_DISTRICT.jpg`
  - **Weakness flagged:** `Category:Nevada State Route 206` contains mostly `.svg` shields/maps. Confirm both `.jpg` files depict scenic context relevant to the route and pass `width >= 800`, landscape, and CC/PD license checks.

---

## 5. NV-317 · Rainbow Canyon Road (Caliente to Elgin) — **ACCESS HOLD**

- **Region:** Lincoln County (southeastern Nevada)
- **Named road / ref:** `NV-317` / `SR 317` (*Rainbow Canyon Road* / *Rainbow Canyon Scenic Drive*)
- **Length & surface:** **21.490 mi (34.585 km)**; paved two-lane state highway (NDOT), narrow and twisting (often 25–35 mph signed) along Meadow Valley Wash and the Union Pacific railroad.
- **Distinctness note:** Distinct from `SR 318` (Silver State Highway) and `SR 375` (Extraterrestrial Highway). Accesses Kershaw-Ryan State Park and Elgin Schoolhouse State Historic Site. **No fuel, services, or cell coverage south of Caliente.** South of Elgin, Kane Springs Road turns into remote unpaved gravel/dirt toward `I-15`.
- **Exact rider links:**
  - `travelnevada.com` — *Rainbow Canyon Scenic Drive / SR 317* (*official tourism, non-allowlisted; canonical deep URL pending direct resolution — redirect-only in `search_web`*).
  - `birdandhike.com` — *Rainbow Canyon (SR 317)* (*non-allowlisted trail/road guide; canonical deep URL pending direct resolution*).
  - *Allowlisted-domain gap (uncertain):* **No allowlisted motorcycle-domain page surfaced in `search_web`.** Source one before staging.
- **Official access — CRITICAL HOLD:**
  - **Active flood closure reported by NDOT (`dot.nv.gov` / [Nevada 511](https://www.nvroads.com/)):** **`SR 317` CLOSED in both directions between `US-93` and Kane Springs Road (Caliente to Elgin) due to flooding / storm damage.**
  - **Date uncertainty:** Search summaries did not expose the exact date of the latest closure or any confirmed reopening date. **Do NOT publish or mark open until live reopening is confirmed on Nevada 511 (`nvroads.com`) and NDOT press releases.**
- **Provisional pins (verify exact highway centerline against NDOT ALRS after reopening):**
  - **Start (North — US-93 junction, Caliente):** `37.600, -114.500` *(uncertain — approx. `37°36'N, 114°30'W`)*
  - **End (South — Elgin / Kane Springs Rd area):** `37.350, -114.467` *(uncertain — approx. `37°21'N, 114°28'W`)*
- **Commons landscape photo URLs (2 verbatim; license/dimensions/orientation pending `--live-commons`):**
  1. `https://commons.wikimedia.org/wiki/File:Elgin_Schoolhouse_State_Historic_Site.jpg` *(landmark along SR 317 southern end — license/dims/author provisional)*
  2. `https://commons.wikimedia.org/wiki/File:Meadow_Valley_Wash_1.jpg` *(canyon/wash context photo — license/dims/author & exact SR 317 proximity provisional)*
  - *(Alt — historic road-condition views, do NOT use as open-road hero images)* `https://commons.wikimedia.org/wiki/File:2015-01-15_10_58_59_View_south_from_the_north_end_of_Nevada_State_Route_317_at_U.S._Route_93_in_Caliente,_Nevada.JPG` (and `2015-01-15 15 08 58` / `2015-01-15 15 12 10` in the `SR 317` Commons category; avoid the `washed out` and `Road Closed` files unless specifically illustrating flood history).

---

## Summary & Next Steps for Local Verification

| Route | County | NDOT mi (km) | Surface | Allowlisted Rider Source | Access Status | Photo Readiness |
| --- | --- | ---: | --- | --- | --- | --- |
| `NV-229` Secret Pass | Elko | 50.36 (81.05) | Paved | Missing (`nevadarider.com` only; avoid Nye Co. page) | Check NV 511 (snow) | 2 verbatim `SR 229` URLs (API check pending) |
| `NV-361` Gabbs Valley | Mineral/Nye/Churchill | 62.85 (101.15) | Paved | `ridermagazine.com` (brief fuel mention; URL pending) | Check NV 511 | 2 verbatim `File:` names (API check pending) |
| `NV-359` Pole Line Rd | Mineral | 33.35 (53.67) | Paved | `dangerousroads.org` (Anchorite Pass; URL pending) | Check NV 511 (snow) | 2 verbatim URLs (no mid-pass photo found) |
| `NV-206` Foothill Rd | Douglas | 15.44 (24.84) | Paved | Missing (`nevadarider.com` / `rippin.app` only) | Check NV 511 | 2 verbatim Genoa/Carson Range URLs (API check pending) |
| `NV-317` Rainbow Canyon | Lincoln | 21.49 (34.59) | Paved | Missing (`travelnevada.com` / `birdandhike.com` only) | **HOLD — flood closure** | 2 verbatim URLs (API check pending) |

### Limitations of This Research Pass

1. **No terminal / network API execution:** Could not query NDOT ALRS, OSRM, Wikimedia Commons API, or the live RocketMoto catalog (`435`+ routes) directly.
2. **Search redirect wrappers:** `search_web` returned `vertexaisearch.cloud.google.com` redirects for rider/agency links, so verbatim deep URLs remain to be resolved before candidate JSON creation.
3. **Approximate pins:** Coordinates are town/junction approximations and must be snapped to exact NDOT `RouteID` geometry and validated for U-turns/detours in both directions (`--live-osrm`).
4. **Photo rights & visual QA:** Reported `File:` pages have not been fetched or visually inspected; run `--live-commons` to confirm license, attribution, MIME, `width >= 800`, and landscape orientation.

## Pole Line Road · December 26, 2026

[SR 359](../nevada-sr359.json) follows the Nevada leg of a [fall motorcycle trip](https://www.coyotebroad.com/travel/2026FallMotoTravel/fall2026ii.shtml) from the CA 167 transition to Hawthorne. Use the six saved roadway anchors instead of the preliminary pins above. Both directions measured 53.45 km, all 191 points reversed exactly, and maximum snap was 1.68 m. No repeated edges, U-turns or duplicate flags in either direction against 607 complete tracks at 350 m.

Compared at intervals up to 100 m with [NDOT](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) line 77MI. All 824 track samples fell within 6.2 m of the line. All 1,595 agency samples fell within 101 m of the track including the intentional 100 m endpoint offsets. All three [HPMS records](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) for RouteNumber 359 in Nevada returned null surface codes. Leave surface unknown. Terrain retained 215 samples. Reviewed the SR 359 sign photo and aerial view of Hawthorne with Commons credits.

[Nevada 511](https://www.nvroads.com/list/events/traffic) returned no matching traffic events for 359 or 206. Check current conditions before riding. The 229 search still returned an alternate-route advisory for bridge work. Keep that proposal on hold.

## Foothill Road through Genoa · December 26, 2026

[SR 206](../nevada-sr206.json) connects two separate US 395 junctions. [Visit Lake Tahoe motorcycle itineraries](https://visitlaketahoe.com/road-trips/best-motorcycle-rides-in-lake-tahoe/) describe both sides of Foothill Road from Kingsbury Grade. Use [NDOT line 38DO](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) for the Fairview Lane and Genoa Lane connections. No overlap flags at 350 m with 608 tracks including Kingsbury Grade.

OSRM stayed on SR 206 in both directions. All 446 points matched in reverse, 24.63 km with no repeated edges or U-turns and maximum snap under 1.33 m. At intervals up to 100 m, 996 route samples were within 5.2 m of the state linework. All 1,626 agency samples were within 102 m of the track including endpoint offsets. Leave surface unspecified because the 68 Nevada HPMS records for 206 include gaps in surface coding. Retain 100 elevation samples. Both credited landscape photographs were reviewed within 3 m of the road.
