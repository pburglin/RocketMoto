# Huntington Canyon (UT-31) Alignment & Access Research

**Task IDs:** RM-001, RM-002, RM-003
**Reviewed:** 2026-12-25 (research only; no track edits, SQL, or publication)
**Source candidate:** [docs/catalog/research/utah.json](utah.json) (`Huntington Canyon from Fairview`, draft 42)
**Prior audit:** [docs/catalog/README.md#huntington-canyon--december-24-2026](../README.md#huntington-canyon--december-24-2026)

## 1. Current Hold Summary

The staged proposal remains **held** (`publicationHold` set in `docs/catalog/research/utah.json`):

- Total OSRM calculated length: **76.78 km** (~47.71 mi), of which **76.36 km** matched SR 31.
- Unmatched unnamed OSRM step: **0.42 km (421.6 m)** near the SR 264 junction:
  - Step start: `39.677427, -111.313954`
  - Step end: `39.675250, -111.315810`
- Prior agency comparison (2026-12-24, recorded in `docs/catalog/README.md`):
  - Against [UDOT_Routes_ALRS FeatureServer/0](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) object `2465` at 100 m spacing, **768 of 769** samples in each direction fell within 100 m; max offsets were **116.2 m** (track to road) and **146.5 m** (road to track).
  - Against [UtahRoads FeatureServer/0](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0) paved objects `142317` and `151803` at 10 m spacing, **10 of 44** samples exceeded 100 m; max offset was **122.7 m**.
- Reversing the route retained the diversion. Forcing a waypoint at `39.676399, -111.314620` produced a U-turn and still retained the diversion.

### Existing recorded anchors in `docs/catalog/research/utah.json`

| Role | Latitude | Longitude | Note |
| --- | ---: | ---: | --- |
| `start` | `39.63438` | `-111.43927` | Fairview area |
| `via[0]` | `39.64495` | `-111.33051` | West of the SR 264 junction |
| `via[1]` | `39.59905` | `-111.21102` | South/east of the SR 264 junction |
| `via[2]` | `39.4995` | `-111.15783` | Huntington Canyon |
| `via[3]` | `39.40449` | `-111.11213` | Lower Huntington Canyon |
| `end` | `39.33443` | `-110.96466` | Huntington area |

No new coordinates are fabricated in this document. Exact replacement coordinates must be extracted from the authoritative UDOT ALRS geometry or verified aerial/map inspection in a subsequent tool-enabled pass.

## 2. Official UT-31 and SR-264 Alignment Findings

### Statutory descriptions (Utah Code)

- **SR-31:** [Utah Code § 72-4-109](https://le.utah.gov/xcode/Title72/Chapter4/72-4-S109.html) defines SR-31 as running *"From Route 89 in Fairview southeasterly to Route 10 in Huntington."*
- **SR-264:** [Utah Code § 72-4-132](https://le.utah.gov/xcode/Title72/Chapter4/72-4-S132.html) defines SR-264 as running *"From Route 31 easterly through Flat Canyon and Eccles Canyon to Route 96 south of Scofield."*

### Corridor & junction context

- Total highway length is reported at **47.746 miles** (~76.84 km), which closely matches the OSRM total of **76.78 km** and confirms the proposal covers nearly the entire statutory route from Fairview (US-89) to Huntington (SR-10).
- SR-264 begins at **Milepost 0.000** at its junction with SR-31 in Sanpete County (approximately **Milepost 8.5** on SR-31 east of Fairview; exact official UDOT milepost log not directly read in this pass — mark as **to verify** against UDOT ALRS measure values).
- **Historical alignment context (secondary source):** In 1976, creation of Electric Lake led to a realignment of SR-31; the prior alignment near the northern end of Electric Lake was later restored to the state highway system in 1985 as SR-264. This makes the SR-31 / SR-264 hub prone to older spurs, turnouts, parking/wye connections, and Skyline Drive junctions.
- **Unverified claim (needs direct OSM / imagery inspection):** Web search did **not** confirm the exact physical cause of the 421.6 m unnamed OSRM step between `39.677427, -111.313954` and `39.675250, -111.315810`. Plausible hypotheses to test—*not* proven facts—include:
  1. An OSM highway way missing the `ref=UT 31` tag across the junction/turnout.
  2. A service road, pullout, scenic turnout, or wye/loop geometry near the SR-31 / SR-264 / Skyline Drive hub that OSRM treats as faster or required due to turn restrictions.
  3. A stale or offset centerline relative to UDOT ALRS object `2465` and paved Utah Roads objects `142317` / `151803`.
  4. A real physical realignment at the junction not yet reflected in either OSRM/OSM or the cached Utah Roads segments.

## 3. Proposed Evidence-Backed Anchor Corrections

Because `via[0]` (`39.64495, -111.33051`) and `via[1]` (`39.59905, -111.21102`) sit on opposite sides of the SR-264 junction—leaving ~12+ km unconstrained across the junction—and forcing a single point at `39.676399, -111.314620` caused a U-turn while keeping the diversion, apply the following **targeted anchor-correction procedure** in the next tool-enabled pass (do **not** copy third-party tracks):

1. **Inspect OSM topology and UDOT ALRS object `2465` together** around the unnamed step (`39.677427, -111.313954` to `39.675250, -111.315810`):
   - Plot `UDOT_Routes_ALRS` object `2465`, `UtahRoads` objects `142317` and `151803`, and the OSRM geometry/steps over current aerial imagery.
   - Check OSM way tags (`highway`, `ref`, `access`, `oneway`) and any `restriction` relations at the SR-31 / SR-264 / Skyline Drive junction.
2. **Bracket the junction with two on-centerline shaping anchors on SR-31** (replacing reliance on the single `39.676399, -111.314620` forced point, which triggered a U-turn):
   - **West approach anchor:** Sample a point directly on `UDOT_Routes_ALRS` object `2465` (verified on paved `UtahRoads` centerline) **~200–400 m west/northwest** of `39.677427, -111.313954`.
   - **East/south exit anchor:** Sample a point directly on `UDOT_Routes_ALRS` object `2465` (verified on paved `UtahRoads` centerline) **~200–400 m south/east** of `39.675250, -111.315810`.
   - Do **not** place a shaping anchor inside the SR-264 leg or the ambiguous turnout/wye itself.
   - Extract both coordinates directly from UDOT ALRS / OSM main carriageway in the tool-enabled pass; keep `start`, `via[0]`, `via[1]`, `via[2]`, `via[3]`, and `end` intact unless the inspection shows an endpoint or approach issue.
3. **If OSRM still leaves SR-31 after bracketing:**
   - Record whether the cause is (a) a missing `ref` tag on the true main carriageway (harmless naming gap if geometry matches UDOT ALRS within tolerance, though still verify surface and access), (b) an OSM turn restriction or one-way bug, or (c) an actual road realignment not yet in OSRM.
   - Only if the cause is a genuine **OSRM/OSM map defect** preventing clean routing along the verified paved SR-31 centerline should you consider whether to fix the upstream OSM data first (preferred) or hold publication pending verification. Do **not** silently publish a 122.7–146.5 m off-roadway diversion.
4. **Re-run standard validation gates after any anchor update:**
   - Confirm zero U-turns, exact snap distance check, single-highway SR-31 step coverage check, and bidirectional 100 m / 20 m sampling against `UDOT_Routes_ALRS` object `2465` and `UtahRoads` (`DOT_SRFTYP = P`).
   - Re-check surface breakdown (`paved`) across the entire corridor including the corrected junction before removing `publicationHold`.

## 4. Access, Seasonal, and Restriction Checks

| Check | Status | Source / Evidence |
| --- | --- | --- |
| Full winter closure (seasonal gate) | **Not listed as a standard total winter-closure route** (maintained/plowed; confirm live status before riding/publishing) | Secondary summaries distinguish SR-31 / SR-264 from UDOT's gated seasonal passes such as SR-150 and SR-92. Direct live check of [UDOT Seasonal Roads](https://udottraffic.utah.gov/seasonalroads) still **required**. |
| High-elevation weather, snow, ice, traction laws | **Active risk** (reaches ~9,600–10,000+ ft across the Wasatch Plateau; UDOT monitors SR-31 cameras/RWIS near Skyline Drive and Miller Flat Road) | Live status must be checked on [UDOT Traffic](https://udottraffic.utah.gov) before travel or release. |
| Summer flash flooding / mudslides / debris flows | **Documented intermittent hazard** (temporary emergency closures in Huntington Canyon, e.g., reported near milepost 29 during monsoon events) | Monitor [UDOT Traffic](https://udottraffic.utah.gov) for active incidents and emergency closures. |
| Oversize vehicle restrictions (context) | UDOT restricts oversize loads (>12 ft wide / >110 ft long without permit) on neighboring **SR-264** between SR-31 and SR-96. No motorcycle-specific prohibition surfaced in search. | Secondary summary referencing UDOT motor carrier restrictions; verify current UDOT corridor rules directly before publishing access notes. |
| Recreation / scenic byway context | Part of *The Energy Loop: Huntington and Eccles Canyons National Scenic Byway* traversing Manti-La Sal National Forest. | [Recreation.gov Energy Loop gateway](https://www.recreation.gov/camping/gateways/13704); U.S. Forest Service Manti-La Sal NF pages (exact direct URL not verified verbatim in this pass). |
| Motorcycle ride context | Existing candidate source covers Fairview to Huntington along UT-31. | [Best Biking Roads UT-31](https://bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington) |

## 5. Evidence Quality: Verified vs. Unverified

### Verified in repository or authoritative text
- Exact coordinates and metadata of the held draft in [docs/catalog/research/utah.json](utah.json).
- Prior 421.6 m unnamed step bounds, UDOT ALRS object `2465` offsets (116.2 m / 146.5 m max), and Utah Roads objects `142317` / `151803` offsets (10/44 samples > 100 m; 122.7 m max) in [docs/catalog/README.md](../README.md#huntington-canyon--december-24-2026).
- Statutory endpoints of SR-31 ([Utah Code § 72-4-109](https://le.utah.gov/xcode/Title72/Chapter4/72-4-S109.html)) and SR-264 ([Utah Code § 72-4-132](https://le.utah.gov/xcode/Title72/Chapter4/72-4-S132.html)).

### Unverified / unresolved (must be resolved before removing hold)
1. **Root cause of the 421.6 m diversion** between `39.677427, -111.313954` and `39.675250, -111.315810` (missing OSM `ref`, turn restriction, side-road/turnout shortcut, or real geometry change).
2. **Exact replacement anchor coordinates** west/northwest and south/east of the junction sampled from `UDOT_Routes_ALRS` object `2465` and verified paved on `UtahRoads`.
3. **Exact official UDOT milepost value** of the SR-31 / SR-264 junction (cited as ~MP 8.5 from secondary cycling/summary sources; confirm from UDOT ALRS measure field).
4. **Live road status and seasonal/incident check** directly on [UDOT Traffic](https://udottraffic.utah.gov) and [UDOT Seasonal Roads](https://udottraffic.utah.gov/seasonalroads) (not browsed live in this research-only pass).
5. **Direct UDOT/USFS construction & motorcycle-access confirmation** (no current 2026 UDOT project page URL was verified verbatim in search; confirm no active bridge/slide/paving detours at the junction).
6. **Surface breakdown verification** across the entire corridor (`DOT_SRFTYP = P` in `UtahRoads`) once the junction alignment is corrected.
7. **Full validation & duplicate-corridor rerun** (`catalog-validate-candidates.mjs` with live OSRM/Commons and updated public catalog index) and owner approval before any staging or production import.

## 6. Recommendation

**Keep `publicationHold` in place** on `Huntington Canyon from Fairview` in `docs/catalog/research/utah.json`. Do not edit coordinates blindly, do not copy external GPX tracks, and do not promote or publish until a tool-enabled pass inspects the SR-31 / SR-264 junction against `UDOT_Routes_ALRS` object `2465`, `UtahRoads` objects `142317`/`151803`, and OSM topology, extracts the two bracketing SR-31 anchors, clears the 421.6 m diversion with zero U-turns, and completes live UDOT access checks.
