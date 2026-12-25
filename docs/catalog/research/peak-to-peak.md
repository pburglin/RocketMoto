# Peak to Peak Highway · Corrective Review & Byway Reference

Review date: `2026-12-25`
Tasks: `RM-001`, `RM-002`, `RM-003`
Status: **Research & corrective proposal only — no track edits, no imports, no publication.**

> **Constraints & integrity note:** Built-in file reads, `search_web`, and this single markdown edit only (no shell, git, database, or deployment). No third-party tracks were copied, no coordinates were fabricated, and no direct HTTP fetches were possible to inspect raw PDFs or GIS layers.

---

## 1. Live Record Summary & Discrepancy

From the user brief and [docs/TASKS.md](../../TASKS.md):

| Field | Live value | Finding |
| --- | --- | --- |
| Route ID | `21d06f60-6266-42ab-b9a7-8e223efc6568` | Public live Peak to Peak Highway record |
| Start coordinates | `37.678099, -106.586149` | Lies in Rio Grande County, southwestern Colorado, along the US 160 corridor between South Fork and Del Norte — far south of the Front Range byway |
| End coordinates | `40.3771926, -105.523216` | Near Estes Park (exact offset to CO 7 / US 36 terminus not measured in this session) |
| Distance field | `451` | Marked as `451 distance field` in `docs/TASKS.md`; extends well beyond the official ~55-mile (89 km) Peak to Peak Scenic and Historic Byway. Unit confirmation (`km` vs `mi`) requires checking the live record schema/data |
| Stage / approach evidence | None found | No public stage evidence in `docs/TASKS.md` explains the southern Colorado approach from Rio Grande County to Estes Park |

**Coal Creek Canyon cross-reference:** [docs/catalog/README.md](../README.md) (`colorado-coal-creek.json`, staged December 25, 2026) notes `0.25 km` buffered proximity between CO 72 (Coal Creek Canyon) and the Peak to Peak corridor near Nederland/CO 119.

---

## 2. Official Colorado Byway Overview

- **Official name:** Peak to Peak Scenic and Historic Byway
- **Designation:** Established 1918 as Colorado's oldest scenic byway; U.S. Forest Service Byway (1989, per NSB Foundation search summary).
- **Official length:** ~`55 miles` (~`89 km`); average continuous driving time cited by CDOT as ~`80 minutes`.
- **Highways used:** Colorado State Highways **SH 119 (CO 119)**, **SH 72 (CO 72)**, and **SH 7 (CO 7)** along the Front Range in Clear Creek (approach), Gilpin, Boulder, and Larimer counties.
- **Termini distinction (verify in CDOT CMP):**
  - **Official southern gateway/terminus:** CDOT, Colorado Tourism, and USFS summaries describe **Black Hawk / Central City** as the southern end of the 55-mile byway, with **US 6 (Clear Creek Canyon)** and **I-70** serving as primary highway approaches from the Denver metro area. Secondary route logs place the SH 119 concurrency with the Peak to Peak Byway at **SH 46 (Golden Gate Canyon Road)** northwest of Black Hawk (around MP 12.49). Confirm the exact designated legal terminus in the official CDOT Corridor Management Plan before fixing endpoints.
  - **Northern terminus:** **Estes Park**, at the junction of **SH 7** and **US 36** (near US 34 and the eastern gateway to Rocky Mountain National Park).

---

## 3. Ordered Junctions (South to North)

Only sourced junction names, highways, and approximate milepoints returned in search results are listed. **No coordinates are included for intermediate junctions** to avoid fabrication; verify exact geometry against CDOT OTIS (`007A`, `072A`, `119A`) in a later step.

| Order | Highway | Junction / Location | County | Reported MP / Notes | Verification status |
| ---: | --- | --- | --- | --- | --- |
| 0 *(approach)* | US 6 / SH 119 | Clear Creek Canyon (US 6 & SH 119 signalized T-junction) | Clear Creek | SH 119 MP `0.00` (secondary route log) | Access approach; verify whether inside official byway boundary |
| 1 | SH 119 | Black Hawk / Central City area (local casino & Central City Pkwy access) | Gilpin | — | Official southern gateway community (CDOT / USFS summaries) |
| 2 | SH 119 / SH 46 | Northwest of Black Hawk — SH 46 (Golden Gate Canyon Rd) | Gilpin | SH 119 MP `12.49` (secondary route log) | Secondary source cites SH 119 joining Peak to Peak Byway here; verify in CDOT CMP |
| 3 | SH 119 | Rollinsville — East Portal Rd (access toward Moffat Tunnel / Rollins Pass) | Gilpin | — | Confirmed by USFS / secondary summaries; exact MP unverified |
| 4 | SH 119 / SH 72 | South of Nederland — SH 72 south (Coal Creek Canyon) merges northbound | Boulder | SH 119 MP `22.74` (secondary route log) | SH 119 & SH 72 run concurrently ~3 mi into Nederland |
| 5 | SH 119 / SH 72 | Nederland roundabout — SH 119 turns east (Boulder Canyon); SH 72 continues north | Boulder | SH 119 ~MP `26.0` (secondary route log) | Key highway transition onto SH 72 Peak to Peak |
| 6 | SH 72 | Ward & Peaceful Valley / Brainard Lake access corridor | Boulder | — | Confirmed by CDOT / USFS / secondary summaries; exact MPs unverified |
| 7 | SH 72 | Raymond area (east of highway, St. Vrain drainage) | Boulder | — | Secondary / USFS context; check if signed turnout vs. off-highway settlement |
| 8 | SH 72 / SH 7 | Northern terminus of SH 72 at SH 7 (east/south of Allenspark) | Boulder | SH 72 ~MP `54` (CDOT summary); SH 7 ~MP `19` from Estes Park (CDOT summary) | Key highway transition onto SH 7 |
| 9 | SH 7 | Allenspark (local access / Wild Basin & Chapel on the Rock area) | Boulder | ~MP `15` referenced locally (secondary) | Exact CDOT milepoint unverified |
| 10 | SH 7 | Lily Lake / Twin Sisters area approaching Estes Park | Larimer | — | Confirmed by secondary tourism summaries; exact MP unverified |
| 11 | SH 7 / US 36 | Estes Park — SH 7 northern/western terminus at US 36 (near US 34) | Larimer | SH 7 MP `0.00` (CDOT summary range 0–19) | Official northern terminus of Peak to Peak Byway |

---

## 4. Authoritative URLs & Source Limits

### Direct verbatim URLs confirmed in repo/search output

- **CDOT Peak to Peak Scenic Byway:** https://www.codot.gov/travel/coloradobyways/north-central/peak-to-peak/peak-to-peak
- **CDOT Highway Data Explorer (OTIS):** https://dtdapps.codot.gov/otis/
- **CDOT OTIS GIS Catalog:** https://dtdapps.codot.gov/otis/catalog/
- **CDOT portal:** https://www.codot.gov/
- **COtrip live road conditions / closures:** https://www.cotrip.org/

### Sources surfaced via `search_web` redirects only (canonical URLs not exposed verbatim)

- **USDA Forest Service (`fs.usda.gov`)** — Arapaho and Roosevelt National Forests & Pawnee National Grassland page for Peak to Peak Scenic and Historic Byway (confirms Estes Park to Black Hawk via CO 7, CO 72, CO 119; communities Allenspark, Ward, Nederland, Rollinsville; feeder highways CO 46, CO 6, US 36).
- **FHWA / DOT (`dot.gov`)** & **National Scenic Byway Foundation (`nsbfoundation.com`)** — summarizes 1918 state / 1989 USFS designation, 55-mile length, and Clear Creek/Gilpin/Boulder/Larimer corridor.
- **Colorado Tourism (`colorado.com`)** — confirms 55-mile historic byway linking Black Hawk/Central City and Estes Park.
- **Secondary route logs (`wikipedia.org`, `mesalek.com`)** — used *only* for provisional milepoint callouts (SH 119 MP 0.00, 12.49, 22.74, ~26.0; SH 72 ~51 mi / ~MP 54). Must be verified against CDOT OTIS before using as authoritative data.

> Note: Raw HTML, PDFs (including the *Peak to Peak Corridor Management Plan*, *Visual Intrusion Reduction Plan*, and *Wayshowing Framework*), and live CDOT GIS feature layers were not fetched directly in this session.

---

## 5. Non-Destructive Correction Proposal

### Principle: Preserve the original long ride

1. **Keep `21d06f60-6266-42ab-b9a7-8e223efc6568` intact.** Do **not** delete, overwrite, or truncate its saved track, ID, distance, or endpoints. Preserving it protects v1 compatibility, user saves, comments, and completion history.
2. **Confirm the original ride's intent & unit.** Check the live database/export record (by an authorized operator outside this task) to verify whether `451` is kilometers or miles and what highways the saved track follows between `37.678099, -106.586149` (US 160 between South Fork and Del Norte) and `40.3771926, -105.523216` (Estes Park).
3. **Relabel only after verification (optional, non-destructive).** If the long ride is an intentional southern-Colorado-to-Estes-Park route that merely finishes near the Peak to Peak Highway, update only its human-facing title/description/provenance note after owner approval (and keep an audit trail in `docs/TASKS.md`). Do not fabricate a missing stage narrative.
4. **Propose a separate official byway candidate (if desired).** To represent the true ~55-mile Peak to Peak Scenic and Historic Byway cleanly:
   - Create a **new** candidate entry (e.g., staged in a future `docs/catalog/` JSON batch, never overwriting the live ID).
   - Decide explicitly whether the southern terminus is **Black Hawk / SH 46–SH 119** (official byway core) or **US 6 / Clear Creek Canyon** (popular Denver approach).
   - Generate geometry strictly via approved routing + CDOT OTIS (`119A`, `072A`, `007A`) centerline comparison — never copy tracks from third-party sites.
   - Screen against all 359 live tracks and staged Colorado proposals (especially `colorado-coal-creek.json` and the preserved long ride near Estes Park).
   - Add two verified, licensed landscape photos and confirm access/works on `cotrip.org` prior to import.
   - Do not import or publish until owner confirmation and full `catalog-validate-candidates.mjs` / `build-catalog-import.mjs` checks pass.

---

## 6. Unresolved Checks

- [ ] Inspect the live geometry and metadata of `21d06f60-6266-42ab-b9a7-8e223efc6568` (confirm unit of `451` and actual highway path from `37.678099, -106.586149` to `40.3771926, -105.523216`).
- [ ] Confirm exact offset of `40.3771926, -105.523216` from the SH 7 / US 36 terminus in Estes Park.
- [ ] Obtain and inspect the official CDOT *Peak to Peak Corridor Management Plan* (CMP) to confirm the exact legal southern terminus (Black Hawk / SH 46 vs. US 6 Clear Creek Canyon) and exact ordered junction list.
- [ ] Query CDOT OTIS (`007A`, `072A`, `119A`) for authoritative milepoints and roadway centerlines; verify the secondary milepoints listed in Section 3 (note the apparent SH 72 ~51 mi length vs. ~MP 54 reference difference).
- [ ] Confirm direct canonical URLs for the USFS, FHWA/DOT, NSB Foundation, and Colorado Tourism pages surfaced only via redirects in `search_web`.
- [ ] Confirm owner decision on whether to relabel the preserved long ride and/or stage a separate ~55-mile official byway candidate.
- [ ] If staging a separate candidate: verify `0.25 km` Coal Creek Canyon (`colorado-coal-creek.json`) corridor proximity, source two licensed photos, check live conditions/closures on https://www.cotrip.org/, and run validation before any import.
