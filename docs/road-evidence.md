# RM-003 Official Road Evidence

Verification date: `2026-12-24`
Scope: RocketMoto-v2 (`RM-003 · Geometry audit`) for **FR 300 Mogollon Rim**, **Middlemarch Road**, **Swift Trail**, and **Moki Dugway**.

> **No tracks copied.** This document records named roads, junctions, surface extents, vehicle/motorcycle rules, seasonal/detour risks, source limits, and ordered path-audit checks.

## Web access limits and verification methodology

- **Tool limitation:** Only built-in `search_web` was available in this session. Direct HTTP page fetching is unavailable, and shell/`curl` commands were disallowed. `search_web` returns synthesized summaries and `vertexaisearch.cloud.google.com/grounding-api-redirect/...` links rather than raw HTML or PDFs.
- **What could not be verified directly:**
  - Full raw HTML text, PDF contents, or official **Motor Vehicle Use Maps (MVUMs)** for Coconino NF, Apache-Sitgreaves NF, and Coronado NF.
  - Live, day-of-ride road status, emergency closures, fire restrictions, or construction detours.
  - Exact sub-milepost paved/gravel transitions where only summary ranges or secondary sources appeared in search snippets.
  - Stored RocketMoto-v2 route geometry (no tracks were read or copied).
- **Direct canonical URLs returned verbatim in search output** are listed below as *Confirmed URL*. Where `search_web` only returned a redirect link without exposing the raw target URL verbatim, the agency domain is noted as *Redirect-only (target URL not exposed by tool)*.

---

## 1. FR 300 · Mogollon Rim (Rim Road / Old Rim Road, AZ)

- **Managing agencies:** USDA Forest Service — Coconino National Forest (Mogollon Rim Ranger District, 928-477-2255) and Apache-Sitgreaves National Forests (Black Mesa Ranger District, 928-535-7300).
- **Named road:** Forest Road 300 (`FR 300`), also referred to as **Rim Road** or **Old Rim Road**.
- **Repository context (`docs/TASKS.md`):** Live FR 300 path is recorded as `69.771 km` (~`43.35 mi`) and marked verified. Do **not** restore the obsolete `130.63 km` draft.
- **Approximate corridor length (web sources):** ~`40–42 mi` along the edge of the Mogollon Rim (secondary sources; aligns closely with `69.771 km` including approaches, pending raw track inspection).
- **Key junctions (from search summaries):**
  - **Western terminus:** Near **SR 87** north of Pine/Strawberry (near Clints Well / Mogollon Rim Ranger District).
  - **Eastern terminus:** **SR 260**, directly across from the Rim Visitor Information Station (~`25–26 mi` west of Heber / ~`30 mi` east of Payson).
  - **Intermediate intersections / landmarks:** FR 105 (Woods Canyon Lake turnoff), FR 141, FR 147, General Crook Trail (Trail 140), Bear Canyon Lake access, Mogollon Campground, Woods Canyon Vista.
- **Paved vs. dirt extent:**
  - Primarily **graded dirt / gravel forest road** across the rim.
  - Initial section north from SR 260 toward the Woods Canyon Lake turnoff is cited as **paved** for the first ~`3.3 mi` (cited in a secondary hiking guide excerpt; official USFS confirmation of the exact paved-to-gravel milepost was not directly fetched).
- **Motorcycle restrictions & vehicle rules:**
  - Coconino / Apache-Sitgreaves forest roads enforce **MVUM** rules requiring **highway-legal vehicles** unless specific trails/roads are designated otherwise.
  - No blanket motorcycle prohibition appeared in search summaries.
  - Heavy **logging / timber truck traffic** operates along FR 300 for watershed/timber projects.
- **Seasonal closures & detour risks:**
  - High elevation (~`7,000–7,500 ft`): subject to **seasonal winter snow/ice closures** and **wet-weather administrative closures** (secondary sources cite typical dry window mid-May through October; verify live dates before travel).
  - **Detour risk:** Closed winter/wet gates or "avoid unpaved" routing can snap the path onto paved **SR 260** / **SR 87** or divert onto parallel timber/spur roads (FR 141, FR 147, FR 105, or historic General Crook Trail alignments) instead of FR 300.
- **Canonical official URLs:**
  - *Confirmed URL:* `https://www.fs.usda.gov/alerts/asnf/alerts-notices` (Apache-Sitgreaves NF Alerts & Notices)
  - *Confirmed URL:* `https://www.fs.usda.gov/recmain/coconino/recreation` (Coconino NF Current Conditions & Road Status)
  - *Redirect-only (target URL not exposed by tool):* Additional `fs.usda.gov` FR 300 / Woods Canyon / Rim Visitor Information pages returned via `vertexaisearch.cloud.google.com` redirects.
- **Evidence limits:** Official Coconino/Apache-Sitgreaves MVUM PDFs were not opened; exact paved mileage near SR 260 and SR 87, plus exact forest-boundary milepost, remain to be confirmed from primary maps/pages.

---

## 2. Middlemarch Road (FR 345, Dragoon Mountains, AZ)

- **Managing agencies:** USDA Forest Service — Coronado National Forest (Douglas Ranger District) on National Forest segments; Cochise County on county approaches.
- **Named road:** **Middlemarch Road**, designated **Forest Road 345 (`FR 345`)** in Coronado National Forest documentation.
- **Key junctions (from search summaries):**
  - **Western side:** **US 80** just north of **Tombstone**, heading east toward Middlemarch Pass.
  - **Middle section:** Climbs over **Middlemarch Pass** through the Dragoon Mountains (between Cochise and Black Diamond Peaks).
  - **Eastern side:** Descends into Sulphur Springs Valley toward **Pearce** / Pearce Road, connecting to **US 191**.
- **Paved vs. dirt extent:**
  - **Unpaved dirt and gravel** through the Dragoon Mountains / Middlemarch Pass section.
  - Secondary sources describe flatter, wider graded dirt on the western approach near Tombstone, transitioning to narrower, rougher rock, ruts, wash crossings, and steep grades (up to ~`15%`) near the pass.
  - Exact paved-to-dirt transition mileage on the Tombstone and Pearce/Sunsites approaches could **not** be confirmed from direct Cochise County or USFS HTML fetch.
- **Motorcycle restrictions & vehicle rules:**
  - No blanket motorcycle prohibition appeared in Coronado National Forest search summaries.
  - Standard Arizona/USFS rules apply (applicable state registration/OHV compliance and a **USFS-approved spark arrester** cited in secondary OHV material — verify directly against the current Coronado NF MVUM).
- **Seasonal closures & detour risks:**
  - No fixed annual winter closure dates surfaced in official excerpts.
  - Monsoon rains / wet weather can create washouts, slick clay/mud, and rock hazards.
  - **Detour risk:** Routing engines may detour around the Dragoon Mountains via paved **US 80 / AZ-82 / US 191** or confuse motorized **Middlemarch Road (FR 345)** with non-motorized **Middlemarch Canyon Trail #277** (hiking trail recarea).
- **Canonical official URLs:**
  - *Confirmed URL:* `https://www.fs.usda.gov/recarea/coronado/recarea/?recareaid=80504` (Dragoon Mountains Recreation Area)
  - *Confirmed URL:* `https://www.fs.usda.gov/recarea/coronado/recarea/?recareaid=23234` (Middlemarch Canyon Trail #277 — note: trail, not FR 345 road)
  - *Redirect-only (target URL not exposed by tool):* Additional `fs.usda.gov` FR 345 scenic-drive pages returned via `vertexaisearch.cloud.google.com` redirects.
- **Evidence limits:** Direct Coronado NF FR 345 road-status/MVUM page and Cochise County road-surface inventory were not directly fetched; exact length, county-to-forest boundary, and paved apron lengths remain unverified from primary documents.

---

## 3. Swift Trail (SR 366 / Swift Trail Parkway, Mount Graham, AZ)

- **Managing agencies:** Arizona Department of Transportation (`ADOT`) and USDA Forest Service — Coronado National Forest.
- **Named road:** **Swift Trail Parkway / Arizona State Route 366 (`SR 366`)**, Pinaleño Mountains (Mount Graham).
- **Approximate corridor length:** ~`35 mi` climbing >`7,000 ft`.
- **Key junctions (from search summaries):**
  - **Lower / eastern terminus:** Junction with **US 191** south of Safford (ADOT milepost log starts near `MP 116`, ~`2.3 mi` past the US 191 junction).
  - **Paved-to-dirt transition / winter gate:** Near the **Shannon Campground** turnoff (~`21–22 mi` from US 191; secondary source cites ~`MP 137`; ADOT chip-seal maintenance references `MP 118–140`).
  - **Upper unpaved continuation:** Continues toward **Columbine** and **Riggs Flat Lake**.
- **Paved vs. dirt extent:**
  - **First `22 miles` paved**; **last `13 miles` unpaved (dirt)** (Coronado NF summary).
- **Motorcycle restrictions & vehicle rules:**
  - No motorcycle prohibition appeared in USFS or ADOT search summaries.
  - **Vehicle length advisory/restriction:** Vehicles and trailers **longer than `22 feet`** are not recommended (narrow road, steep drop-offs, tight switchbacks).
  - High-clearance vehicles recommended for the unpaved upper portion.
- **Seasonal closures & detour risks:**
  - **Seasonal winter closure:** Upper section (beyond the Shannon Campground / end-of-pavement gate) closes annually from **November 15 to April 15** (weather permitting; early or late snow may extend closure).
  - **Detour risk:** SR 366 is a **dead-end mountain spur** with no paved through-road across the Pinaleños. Route builders or Google Maps handoffs must not invent a loop continuation or route past the closed winter gate.
- **Canonical official URLs:**
  - *Confirmed URL:* `https://www.fs.usda.gov/recarea/coronado/recarea/?recareaid=23242` (Swift Trail Parkway / State Highway 366 Scenic Drive)
  - *Confirmed URL:* `https://www.fs.usda.gov/recarea/coronado/recarea/?recareaid=23238` (Pinaleño Mountains Recreation Area)
  - *Redirect-only (target URL not exposed by tool):* `azdot.gov` SR 366 milepost/closure/chip-seal pages returned via `vertexaisearch.cloud.google.com` redirects.
- **Evidence limits:** Direct `azdot.gov` highway log and live ADOT closure page (AZ511) were not directly fetched; exact milepost where pavement ends (`MP 137` vs `MP 140`) should be confirmed directly against ADOT highway logs.

---

## 4. Moki Dugway (SR-261 / UT-261, San Juan County, UT)

- **Managing agencies:** Utah Department of Transportation (`UDOT`) for `SR-261`; Bureau of Land Management (`BLM`, Monticello Field Office) for surrounding Bears Ears National Monument / Cedar Mesa / Valley of the Gods lands.
- **Named road:** **Utah State Route 261 (`SR-261` / `UT-261`)**, part of the *Trail of the Ancients* National Scenic Byway; **Moki Dugway** is the steep ~`3-mile` unpaved switchback section.
- **Approximate corridor length:** `SR-261` total ~`32.6–32.69 mi` (Wikipedia/secondary highway log); **Moki Dugway** ~`3 mi` climbing ~`1,200 ft` up Cedar Mesa.
- **Key junctions (from search summaries):**
  - **Southern terminus:** **US-163** (~`3 mi` north of Mexican Hat, `MP 0.000`).
  - **Base of Dugway (nearby spur):** **Valley of the Gods** (`17-mile` BLM gravel loop road).
  - **Moki Dugway section:** Approx. **RP/MP 7 to RP/MP 10** (UDOT secondary highway restriction range).
  - **Top of Dugway (nearby spur):** **Muley Point** (short side road past top of switchbacks).
  - **Northern terminus:** **SR-95** (just east of Natural Bridges National Monument, ~`MP 32.69`).
- **Paved vs. dirt extent:**
  - Most of `SR-261` is **paved**.
  - The **~`3-mile` Moki Dugway** section (approx. **RP 7–10**) is **unpaved gravel switchbacks** (grade cited as `10%` in one secondary source and `11%` in another; verify exact posted grade from UDOT).
- **Motorcycle restrictions & vehicle rules:**
  - **UDOT explicit restriction (`SR-261`, RP 7–RP 10):** *"Oversize/Overweight vehicles or loads prohibited."*
  - No blanket motorcycle prohibition appeared in UDOT search summaries.
  - Local/BLM/secondary guidance advises vehicles over **`28 ft` length or `10,000 lb`** (large RVs, buses, trailers) avoid the switchbacks.
  - Surrounding Bears Ears / Cedar Mesa / Valley of the Gods lands follow BLM *Visit with Respect* rules (stay on designated routes; permits/fire restrictions vary by zone).
- **Seasonal closures & detour risks:**
  - No fixed annual winter closure dates surfaced in UDOT search summaries; wet weather, snow, or ice can render the unpaved switchbacks hazardous or impassable.
  - **Detour risk:** Routing engines with "avoid unpaved" enabled may detour around Cedar Mesa via **US-163 / US-191 / SR-95**, or divert riders onto the **Valley of the Gods** `17-mile` gravel loop instead of staying on `SR-261`.
- **Canonical official URLs:**
  - *Redirect-only (target URL not exposed by tool):* `utah.gov` / `udot.utah.gov` Secondary Highway Restrictions listing `SR-261 (RP 7 - RP 10) Moki Dugway` and `blm.gov` Bears Ears / Valley of the Gods pages returned via `vertexaisearch.cloud.google.com` redirects.
- **Evidence limits:** Direct UDOT highway log PDF, live UDOT Traffic status, and BLM Bears Ears travel-management maps were not directly fetched; exact grade (`10%` vs `11%`) and exact sub-milepost pavement transitions remain to be confirmed from primary UDOT files.

---

## Actionable ordered path checks (for RM-003 geometry audit)

Execute these checks in order against RocketMoto-v2's stored path, map view, GPX export, and Google Maps handoff — **preserving original tracks** and recording any discrepancy:

1. **FR 300 (Mogollon Rim / Old Rim Road)**
   1. Confirm stored track length stays aligned with the verified `69.771 km` (~`43.35 mi`) corridor and does **not** revert to the obsolete `130.63 km` draft.
   2. Verify western anchor snaps to **FR 300** near **SR 87** (north of Pine/Strawberry), not a distant highway loop.
   3. Verify eastern anchor meets **SR 260** opposite the Rim Visitor Information Station (near Woods Canyon Lake / FR 105 area).
   4. Check intermediate geometry stays on **FR 300** rather than detouring onto General Crook Trail (Trail 140), FR 141, FR 147, or SR 260 pavement.
   5. Confirm map, GPX export, and Google Maps handoff surface the mixed-surface/seasonal-closure/logging-truck caution and do not label the full corridor paved.
   6. Open the Coconino and Apache-Sitgreaves MVUM PDFs directly (outside this tool-limited session) to confirm exact paved mileage near SR 260 and any highway-legal/OHV restrictions.

2. **Middlemarch Road (FR 345)**
   1. Verify western anchor leaves **US 80** just north of **Tombstone** onto **Middlemarch Road**.
   2. Verify pass traversal crosses **Middlemarch Pass** on **FR 345** (between Cochise and Black Diamond Peaks) and does **not** snap to non-motorized **Middlemarch Canyon Trail #277**.
   3. Verify eastern anchor connects toward **Pearce / Pearce Road** and **US 191**.
   4. Check Google Maps handoff does **not** detour around the Dragoon Mountains via paved **US 80 / AZ-82 / US 191**.
   5. Confirm surface metadata reflects unpaved dirt/gravel (not paved) and carries wet-weather/washout and spark-arrester notes pending direct MVUM check.

3. **Swift Trail (SR 366)**
   1. Verify base anchor starts at **US 191** south of Safford (ADOT ~`MP 116`).
   2. Verify geometry follows **SR 366** through the paved lower `22 mi` past the **Shannon Campground** turnoff / winter gate (~`MP 137–140` — confirm exact milepost from ADOT).
   3. Verify upper `13 mi` unpaved geometry goes toward **Columbine / Riggs Flat Lake** and terminates cleanly as a **dead-end out-and-back** (no fabricated through-road).
   4. Confirm route metadata displays the **Nov 15 – Apr 15** seasonal winter closure on the upper unpaved section and the `22 ft` length advisory.
   5. Test GPX export and Google Maps handoff to ensure neither attempts to route past the winter gate when closed or loop off the mountain via non-existent roads.

4. **Moki Dugway (SR-261 / UT-261)**
   1. Verify southern anchor connects to **US-163** (~`3 mi` north of Mexican Hat, `MP 0.000`).
   2. Verify geometry stays on **SR-261** through **RP/MP 7–10** (Moki Dugway switchbacks) and does **not** detour onto the **Valley of the Gods** `17-mile` gravel loop (unless explicitly modeled as a separate optional spur) or reroute via **US-163 / US-191 / SR-95**.
   3. Verify northern anchor reaches **SR-95** (east of Natural Bridges National Monument, ~`MP 32.69`).
   4. Confirm surface metadata accurately distinguishes the paved approach/top segments from the **~`3-mile` unpaved gravel switchbacks** and surfaces the UDOT oversize/overweight prohibition plus BLM *Visit with Respect* note.
   5. Fetch the UDOT highway log PDF directly (outside this tool-limited session) to lock the exact grade (`10%` vs `11%`) and sub-milepost paved/gravel transitions.

## Walker Lake and New Castle–Buford · 2026-12-24

Compared saved public polylines with agency lines in WGS84. Sample every 100 m along each continuous line starting at its first point, measure to the nearest segment in local metres, and never bridge gaps between separate agency features. Distances are approximate. This tests road proximity only. Neither source establishes current access or safe riding conditions.

- Walker Lake Highway, `5b6ee717-b444-4fa3-8f52-ac7cc63f9fa0`. The [Nevada DOT route layer](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) identifies US95N as RouteID 12MI. Of 551 saved-track samples, 549 fall within 100 m and all within 250 m. The middle waypoint is about 2,280 m from the agency line and 2,281 m from the saved track. The nearest saved vertex lies on the agency line to metre precision. Review the intended stop before moving it. Retain the track.
- New Castle–Buford, `f6ffc1a9-918d-4cfa-8b84-70430e39105e`. All 375 samples of four [Forest Service road sections](https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer/0) named NEW CASTLE - BUFORD, ID 245.1, fall within 11 m of the saved line. In reverse, only 389 of 1,001 saved samples lie within 250 m of these sections. The middle waypoint misses the track by 1,389 m. Check county approaches and the intended stop separately. Limited federal coverage cannot establish a detour.
- At 390 and 1,366 px, after geometry loaded, both local previews showed waypoint 2 warnings. Google Maps URLs retained the original middle coordinates. Downloads contained 309 and 1,899 points respectively. No external navigation or live edits.

## Arizona forest track comparison · December 24, 2026

Queried the [Forest Service motor vehicle use road layer](https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer/1) directly with WGS84 geometry. The [basic road inventory](https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer/0) corroborates the road numbers. These checks extend the earlier search-only review. Feature IDs refer to this snapshot. The selected map symbols indicate yearlong use by highway-legal vehicles. Motorcycle-specific fields were empty. Temporary closures, seasonal orders and unrepresented roads need separate checks.

Use [compareAgencyPath](../scripts/compare-agency-path.mjs) with a decoded public cache and the corresponding Esri JSON features in longitude/latitude order. Sample every 100 m along each path, including both ends. Measure to the nearest segment, restarting at each independent part. Counts below measure proximity in both directions. A partial feature match cannot establish the whole ride.

| Saved ride | Forest Service road and object IDs | Agency samples within 100 m of ride | Largest offset | Ride samples within 100 m of selected roads |
| --- | --- | ---: | ---: | ---: |
| [Rim Road](https://rocketmoto.us/routes/ddfd0d3c-a0c8-4198-ba24-a791d51122ff) | 00300, 23048060 | 409/409 | 18.5 m | 409/699 |
| [Middlemarch](https://rocketmoto.us/routes/25163671-5f17-4f3f-a18a-27b59b37d491) | 345, 23055618, 23060277, 23060282 | 111/111 | 2.4 m | 111/334 |
| [Rucker and Leslie](https://rocketmoto.us/routes/faefa0a0-4de3-4d1a-875a-3e5e5652add2) | 74 Tex Canyon, 23060124 | 221/221 | 3.6 m | 313/989 across all three roads |
| Same ride | 74 E Rucker Canyon, 23061144 | 2/90 | 5,319.6 m | See above |
| Same ride | 317 Price Canyon, 23050577 | 92/92 | 24.7 m | See above |

- The Coconino Rim Road feature ends near 34.40259, −111.09274. Obtain the eastern road record before validating the remaining roughly 29 km. Middlemarch still needs evidence for its approaches and the breaks between forest sections.
- The Rucker ride follows Tex Canyon and finishes on Price Canyon. The saved finish is within 1 m of FR 317, about 5 km from FR 74 E and 680.7 m from the requested endpoint. Confirm whether the author intended Price Canyon or a turn onto FR 74 E. Snapping the endpoint alone would leave the naming discrepancy unresolved. Retain the original and the mismatch warning.
- Chrome at 390 and 1366 px rendered map paths from the public API in the local release build. Google Maps links retained 8, 6 and 4 ordered stops respectively. GPX exports matched all 1,440, 1,153 and 2,327 original coordinates in order. Only the Rucker route showed the saved track mismatch. External navigation was not started.

## Arizona state and county centerlines · December 24, 2026

The [ADOT 2025 All Roads Network](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) and [Coconino County Streets](https://services1.arcgis.com/Rlvx5g8pKeK13apH/arcgis/rest/services/County_Streets/FeatureServer/0) fill gaps in the earlier Forest Service review. All distances below are sampled, rounded up to whole metres. Numbers identify the features in the December snapshot. Road location alone cannot establish surface, access, current closures or suitability for a motorcycle.

| Ride | Selected centerlines | Saved samples within 100 m | Maximum | Agency samples within 100 m |
| --- | --- | ---: | ---: | ---: |
| Rim Road | ADOT 25681, two western parts | 699/699 | 17 m | 703/703 |
| Rim Road | Coconino County, 162 RIM RD features | 699/699 | 17 m | 945/945 |
| Middlemarch | ADOT 15060 and 16298 | 334/334 | 8 m | 334/334 |
| [Swift Trail](https://rocketmoto.us/routes/2045e686-04fb-4856-97f2-3c8fb12c82ac) | ADOT 3364, 34730 and 33417 | 543/543 | 62 m | 1,004/1,020 |
| Rucker and Leslie | ADOT 15525, 17085, 13202, 14985, 13998, 15415, 13469 and 15202 | 989/989 | 62 m | 999/2,850 |

- Retain the 69.77 km Rim Road track. Both sources cover the eastern 29 km. The ADOT Rim Road endpoints match within 3 m. The separately named OLD RIM RD feature 25313 is a different alignment. Exclude the detached third part of 25681 east of longitude −110.88, beyond this ride. County selection uses Fullname equal to RIM RD inside the WGS84 envelope −111.41, 34.29, −110.88, 34.47.
- Both directions of the Middlemarch comparison support the full road including the approaches. The state road data identify the western highway as SR 80.
- Swift Trail ends within 4 m of the Riggs Flat campground road. The largest offset occurs at the start. Its two Maps stops cannot encode all bends. Chrome at 390 and 1366 px rendered the map, retained both stops and exported all 2,501 original points in order.
- East Rucker Canyon Road (13998) is distinct from the Forest Service feature named 74 E. The ride does use East Rucker Canyon Road before Tex Canyon, Highway 80 and Price Canyon. The state lines extend far beyond the ride. Confirm the intended final stop before editing because the waypoint still misses the saved finish by 681 m. Preserve the original.

### Replay the comparison

Export the selected features as Esri JSON with geometry, object IDs and output WKID 4326. Check returned IDs against the expected selection. For multipart roads retain only the reviewed sections described above. Save the decoded public track as a JSON array of objects with numeric lat and lng fields. Run from the repository root.

```sh
node scripts/audit-agency-export.mjs --track track.json --agency features.json
```

The command returns counts in both directions and per-feature summaries. It rejects service errors, transfer-limit flags, duplicate or missing object IDs and incompatible coordinate systems. A broad Swift Trail request returned exactly 1,000 features with the transfer limit flag. The final comparison used a fresh query restricted to the listed IDs.

## Moki Dugway state inventory · December 24, 2026

The [saved ride](https://rocketmoto.us/routes/ed55d92b-6c39-4930-9d28-e45805a50836) travels south. The [UDOT route network](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) measures SR 261 in the opposite direction. Object 2451, route 0261PM, spans US 163 to SR 95. Compare the saved line at zero-based vertices 44 through 726 inclusive. Both junctions are within 4 m of these vertices. All 528 track samples and all 527 UDOT samples were within 5 m of the other line. The track stays on the highway through the switchbacks. The [feature inventory](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Highway_Feature_Inventory/FeatureServer/0) locates the separate Valley of the Gods turn at measure 6.434.

The full 64.62 km track includes about 6.71 km before the SR 95 junction and 5.29 km after US 163. Combining UDOT objects 3090, 2451 and 3107 covers 639 of 648 ride samples within 100 m. Maximum offset is 397.2 m. A public OSRM check of the finish returned Main Avenue, East 3rd Avenue and unnamed roads. Verify destination and public access to that final approach before endorsing the complete ride. Preserve the original.

[Utah Roads](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0) returned 103 contiguous HWY 261 segments. Sorted by DOT_F_MILE, the surface code is P (paved) from 0 to 6.96657114, I (improved) to 9.677 on object 358637, then P to 32.691. The saved notes describe gravel. Improved alone does not specify aggregate or grade. Keep the mixed classification. The UDOT network and Utah Roads use slightly different end measures. Do not interpolate exact surface boundaries from overall ride mileage.

[UDOT secondary restrictions](https://connect.udot.utah.gov/wp-content/uploads/2019/11/Secondary-Highway-Restriction-map-NEW-1-1.pdf#page=2) prohibit oversize or overweight vehicles or loads at reference posts 7–10. The [BLM Cedar Mesa guide](https://www.blm.gov/sites/blm.gov/files/Utah_Cedar_Mesa_Trip_Planner.pdf) directs visitors to designated roads. Check current restrictions before riding. Exact posted grade remains unresolved.

## North Rim highway and park road · December 24, 2026 Arizona

The [saved North Rim ride](https://rocketmoto.us/routes/4f2af487-c445-41b5-9c79-90ba19aa19e1) has 766 points. The [ADOT highway inventory](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) ends at the park boundary. Treating that cutoff as the destination would incorrectly flag more than 20 km. The separate [Grand Canyon National Park GIS road layer](https://services3.arcgis.com/Pc99IDInqzgX1gjY/ArcGIS/rest/services/Grand_Canyon_Backcountry_Planning_Map_WFL1/FeatureServer/26) supplies the south end. Use WGS84 and zero-based track indices.

| Track section | Comparison | Spacing | Track samples and max offset | Agency samples and max offset |
| --- | --- | ---: | ---: | ---: |
| 0–462 | ADOT 3209 | 100 m | 498 within 63 m | 498 within 90 m |
| 462–765 | Park FID 56 and 136 | 20 m | 1,032 within 7 m | 1,060 within 60 m |

All 704 samples at 100 m on the uncut path fell within 63 m of the combined road inventory. The park layer includes the entire visitor center loop. The saved path ends partway around it. Preserve the original. Both park records have 2014 edit dates and asphalt classification. They cannot establish current access or post-fire facility status.

The [park access notice](https://www.nps.gov/grca/planyourvisit/directions_n_rim.htm) reports winter 2026–27 vehicle closure and no visitor services. May 15, 2027 is tentative. The [ADOT seasonal announcement](https://azdot.gov/news/seasonal-closures-arizona-high-country-highways-begin-soon) separately places the Swift Trail closure beyond pavement near Shannon Campground. Recheck both with [AZ 511](https://www.az511.gov/). New downloads carry the dated guidance. Existing offline packs need a refresh.

## Big Lake corridor review · December 24, 2026 Arizona

The [Big Lake motorcycle itinerary](https://www.motorcycleroads.com/motorcycle-roads/arizona/big-lake-recreation-area?s=32) follows SR 261 south and SR 273 northwest. ADOT 3337 vertex 0 joins 3344 vertex 1560. Screening the joined alignment against 359 public and 46 staged tracks found 1 km of buffered proximity to the Pinetop–Eagar highway at the approaches. Neither highway had a sample within 250 m of the Three Forks ride. Do not add the connecting SR 260 as another ride.

OSRM driving via ADOT 3337 vertices 1680, 1120, 480, 50 and 3344 vertices 1450, 930, 400, 10 returned 54.36 km with 7 m maximum snap. All 545 track and 546 agency samples were within 10 m of the other line. This is an open-ended ride between two SR 260 junctions. The ADOT schedule above lists December 31, 2026 closures with earlier restrictions possible. Hold for verified seasonal access. No import or count.

[Research file](catalog/research/arizona-big-lake.json) contains the 871-point calculated line, eight stops and two reviewed CC BY-SA 4.0 photos. [Greggens’ road view](https://commons.wikimedia.org/wiki/File:Arizona_SR_273.jpg) looks south, opposite the ride direction. The [Sunrise Park Resort aerial](https://commons.wikimedia.org/wiki/File:Sunrise_Park_Resort_Aerial_SWG_Media-3.jpg) by Mtntas12 shows the nearby ski area in winter, not road status. The geotags are about 283 m and 1.83 km from the line. The trimmed proposal has 0.5 km of buffered proximity to the staged Pinetop–Eagar ride and no other match among 405 tracks.

The combined highway check found both SR 261 and SR 273, covering all 54,360.7 m. Commons and routing passed. The separate publication hold requires a fresh check of both roads after winter. Before promotion, update the access note and its copy in the route details, add both credit records to the public manifest, remove the hold, move the file out of research and rerun the live review and local import checks.

## Optional track pins · December 25, 2026

All 37 previously flagged public polylines still matched the last audit. Rechecked the stage and cache coordinates for Walker Lake, New Castle–Buford and Rucker against their exact titles and IDs. The [earlier agency comparisons](#walker-lake-and-new-castlebuford--2026-12-24) cover these three roads. Preserve the author's pins. The voluntary alternate link uses the following zero-based vertices on the saved path, reversed when the rider switches direction.

| Route | Vertex indexes | Fresh OSRM routing check |
| --- | --- | --- |
| Walker Lake Highway | 0, 109, 308 | All 309 coordinates match in each direction. |
| New Castle–Buford Road | 0, 540, 1196, 1570, 1898 | All 1,899 match forward. Reverse uses a different urban approach near New Castle. |
| Rucker Canyon and Leslie Canyon | 0, 227, 694, 1240, 2326 | All 2,327 coordinates match in each direction. Price Canyon remains the endpoint of the stored line. |

For each sequence request OSRM driving with overview=full and geometries=polyline. Compare the decoded output against the stored track in trip order. Every input snapped within 0.4 m. On New Castle’s reversed result, 1,900 vertices, compareAgencyPath at 100 m intervals measured at most 88.2 m stored to calculated and 86.6 m calculated to stored. Forward vertices 38–50 were absent in the reverse result. Routing data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

These checks test point selection. Google Maps calculates its own route. The links exclude planner stops. They do not determine author intent or establish road access. Rucker's description mentions Camp Rucker. The [Forest Service project record](https://www.fs.usda.gov/sopa/components/reports/sopa-110305-2023-04.pdf#page=6) locates a former campground off 74 E, a distinct destination from the Price Canyon endpoint. Keep the route flagged pending clarification.

## Two-direction routing audit · December 25, 2026

Use scripts/review-route-pins.mjs on the original encoded track, vertex indexes and fresh forward and reverse OSRM driving responses with full polyline5 geometry. Check ordered snapping within 20 m. Compare both tracks at every vertex in both directions by interpolating the corresponding position at the same fractional distance along the other line. Reject offsets above 100 m or length differences above 2%. These are screening thresholds. OSRM and Google Maps can choose different roads. No assertion of current access or route safety follows from these tests.

For the remaining 26 routes with missed waypoints, keep endpoints, take the closest stored vertex for each intermediate pin away from the ends, then bisect the longest intervals up to five points. On failures repeat without the extra midpoints. The table reports maximum ordered offsets in meters rounded up, forward / reverse. A dash means no second pass. A held result leaves the author's original data unchanged. Routing data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

| Route | Five pins | Reduced set | Alternate link |
| --- | ---: | ---: | --- |
| Columbus to FDR State Park Loop | 2071 / 6879 | 22 / 4986 | Held |
| Johns Mountain to Cloudland Canyon | 0 / 195 | 0 / 195 | Held |
| Harriman State Park | 0 / 3126 | 0 / 3083 | Held |
| Wheeler Peak Scenic Drive | 0 / 83 | — | Reviewed |
| Lamoille Canyon Scenic Byway | 0 / 6619 | 0 / 51 | Reviewed |
| Geiger Grade | 0 / 167 | 0 / 167 | Held |
| Silver State Highway | 0 / 0 | — | Reviewed |
| Klamath River Highway (CA-96) | 0 / 0 | — | Reviewed |
| Carroll Summit (NV-722) | 0 / 414 | 0 / 414 | Held |
| Valley of Fire Scenic Drive (Mouse's Tank Rd) | 0 / 64 | — | Reviewed |
| Route des Cretes (Vosges Mountains) | 0 / 234 | 0 / 234 | Held |
| Dordogne Valley Scenic Run (Sarlat to Rocamadour) | 0 / 5829 | 0 / 5829 | Held |
| Glencoe & Glen Etive (A82) | 0 / 35 | — | Reviewed |
| Atlantic Highway (A39, Barnstaple to Bude) | 0 / 1647 | 0 / 1647 | Held |
| Zeeland Bridge & Oosterschelde Causeway | 0 / 1045 | 0 / 2860 | Held |
| Tizi n'Test Pass (Asni to Taroudant) | 1261 / 1157 | 0 / 367 | Held |
| Gallipoli Peninsula (Eceabat to Cape Helles) | 1 / 3071 | 1 / 1482 | Held |
| Mardin to Midyat (Mesopotamian Plains) | 0 / 6955 | 0 / 215 | Held |
| Yangshuo Li River & Ten-Mile Gallery | 0 / 3503 | 0 / 433 | Held |
| Berastagi to Parapat (Simarjarunjung Ridge) | 0 / 798 | 0 / 798 | Held |
| Lombok Mandalika & South Coast | 0 / 1172 | 0 / 843 | Held |
| Gorges du Tarn (Florac to Millau) | 0 / 135 | 0 / 135 | Held |
| El Kelaa M'Gouna Valley of Roses | 2 / 54 | — | Reviewed |
| Mutianyu Great Wall Run (Huairou, Beijing) | 0 / 1870 | 0 / 2198 | Held |
| Borobudur & Menoreh Hills (Central Java) | 0 / 1341 | 0 / 953 | Held |
| Soreang to Kawah Putih (Ciwidey) | 137 / 570 | 138 / 578 | Held |

### New Castle loop correction

The earlier proximity check missed a loop-order error. Although all but 13 original vertices were present on the reverse preview, the route reached the two branches in the wrong order. The maximum ordered difference was 2,299 m. Replacing the shared approach pins with vertices 1027 and 1228 corrected the loop but left a 113 m difference in town. Dropping vertex 1196 shortened the loop by about 5 km.

The revised sequence is 0, 42, 1027, 1196, 1228, 1898. Split into legs of five and two points with the fifth pin shared. Reverse the full sequence before splitting for the opposite direction. Both joins matched exactly. Joined previews scored 0 m forward and 11.74 m reverse at worst, rounded up. Walker Lake and Rucker retained exact matches under the ordered screen. These results supersede the New Castle indexes in the earlier comparison.

## Directional pin review · December 25, 2026

Rechecked the 19 held tracks with alternative shaping points. The table reports the chosen zero-based vertices and maximum ordered offsets in meters rounded up. Each offered direction passed the same OSRM driving screen with snaps within 20 m, ordered alignment within 100 m and length within 2% of the saved track. The reverse column shows the result for the same pins in reverse order. Only Geiger Grade and Carroll Summit passed both ways.

| Ride | Indexes | Forward (m) | Reverse (m) |
|---|---|---:|---:|
| Columbus to FDR State Park Loop | 0, 85, 216, 697, 895 | 22 | 7071 |
| Johns Mountain to Cloudland Canyon | 0, 383, 781, 1024, 1341 | 0 | 195 |
| Harriman State Park | 0, 377, 606, 704, 848 | 0 | 3126 |
| Geiger Grade | 0, 17, 65, 386, 775 | 0 | 94 |
| Carroll Summit (NV-722) | 0, 509, 512, 516, 809 | 1 | 1 |
| Route des Cretes (Vosges Mountains) | 0, 828, 1471, 2665, 3596 | 0 | 234 |
| Dordogne Valley Scenic Run (Sarlat to Rocamadour) | 0, 562, 1190, 1653, 2522 | 0 | 5829 |
| Atlantic Highway (A39, Barnstaple to Bude) | 0, 392, 881, 1258, 1891 | 0 | 1647 |
| Zeeland Bridge & Oosterschelde Causeway | 0, 180, 286, 398, 834 | 0 | 1045 |
| Tizi n'Test Pass (Asni to Taroudant) | 0, 4609, 7305 | 0 | 367 |
| Gallipoli Peninsula (Eceabat to Cape Helles) | 0, 377, 711, 892, 1315 | 1 | 3071 |
| Mardin to Midyat (Mesopotamian Plains) | 0, 432, 758, 1028, 1274 | 0 | 6955 |
| Yangshuo Li River & Ten-Mile Gallery | 0, 307, 448, 860, 1323 | 0 | 3503 |
| Berastagi to Parapat (Simarjarunjung Ridge) | 0, 928, 1768, 3209, 4227 | 0 | 798 |
| Lombok Mandalika & South Coast | 0, 200, 424, 579, 757 | 0 | 1172 |
| Gorges du Tarn (Florac to Millau) | 0, 1377, 2346, 3312, 4238 | 0 | 135 |
| Mutianyu Great Wall Run (Huairou, Beijing) | 0, 94, 177, 423, 519 | 0 | 1870 |
| Borobudur & Menoreh Hills (Central Java) | 0, 274, 487, 883 | 0 | 2159 |
| Soreang to Kawah Putih (Ciwidey) | 0, 8, 1251, 1561, 1566 | 1 | 891 |

Keep original destinations, geometry and GPX points. Hide the alternate link on reverse for the 17 failed previews. Preserve warnings in both directions. These tests measure track reproduction only. Google Maps can choose different roads. Destination intent, road conditions and motorcycle access remain unconfirmed.

## Poudre Canyon and CO 14 · December 25, 2026

[Public ride](https://rocketmoto.us/routes/09c58c63-8d4c-41d5-8320-5f1bdec02255). The existing Fort Collins–Walden road cache runs through Wyoming at 41.08661 N, 105.51349 W. The two endpoints align and there was no automated geometry flag. Its 206.783 km line therefore needs an explicit detour notice. Preserve the rider record, planner, offline copy and existing exports.

[CDOT describes the canyon byway](https://www.codot.gov/travel/coloradobyways/north-central/cache-la-poudre). For the separate preview use [the two CO 14 tracks](../src/data/poudre.json). Start just west of US 287, excluding downtown Fort Collins, and finish on Sixth Street in Walden. Request each ordered set with OSRM driving, full polyline5 geometry and steps. Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Seven pins diverted onto CR 74E, over 11 km off the highway. Two more near the eastern end left a Rustic side-road detour. Add the point near reference mile 90.204. End at 40.72782 N, 106.27918 W to avoid a turn onto Garfield Street.

Filter the [CDOT inventory](https://data.colorado.gov/resource/phvc-rwei.json) to route 014B. All 779 features contained geometry. Using the [same surface comparison](catalog/research/colorado-surface.md) as for Coal Creek, all 7,094 samples per direction matched asphalt within 7.60 m. Each result followed CO 14 for 141.96 km, with 3,831 vertices, maximum snap 3.56 m, no U-turns and exact reverse geometry. Suppress OSRM's 506-minute result because its speed profile has not been verified. Google Maps can recalculate between pins. [COtrip](https://www.cotrip.org/) listed no closures matching CO 14, Poudre or Cameron Pass during review. Check again before travel.

Use RM_ALTERNATIVE=poudre with scripts/test-tamiami.cjs. Run without the variable to check the original US 41 preview. Compare every GPX point and each shared segment endpoint on both widths in both directions.

### Nevada returns · December 25, 2026

Four of 28 Nevada tracks contained changes in heading above 175 degrees. For these four only, run detectTrackSpikes in scripts/catalog-track-turns.mjs with maxLoopDistanceMeters 12000. Compare each turnaround to the closest saved waypoint and request OSRM driving between the stored start, apex and end of each return with full geometry and steps. The larger search detects longer stretches of shared path than the original 1,500 m survey. It does not by itself establish a mistake.

| Ride | Return span | Nearest saved pin to apex | OSRM preview | Evidence and action |
|---|---:|---:|---:|---|
| Mount Rose Highway | 270 m | 11 m | 269 m | The description mentions an overlook, and a pin lies near the turnaround. Preserve pending site verification. |
| Fallon to Austin | 4,536 m | 536 m | 4,531 m | The description mentions Sand Mountain. The track doubles back on [Sand Mountain Road](https://www.openstreetmap.org/#map=15/39.28433/-118.40909). Flag the detour without assuming the rider wants to omit it. |
| Wheeler Peak | 1,653 m | 787 m | 1,681 m | Retain the existing off-track pin warning, seasonal notice and reviewed navigation pins. Verify the intended stop before any correction. |
| Ely to Pioche | 10,843 m | 619 m | 10,833 m | The return reaches 38.48745, -114.66848. The routing preview supplied no road name. Flag uncertain access and surface. |

For Ely to Pioche, query [NDOT](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) in the WGS84 envelope -114.69,38.47,-114.63,38.54. The result includes US93N (10LN) and Muleshoe Valley Road (203998LN). Compare the stored return at indexes 915–1210 against 10LN with auditSurface. The largest separation across 544 samples was 1,826.84 m. The other inventory line also fails to cover the return. Neither the road name nor current access can be inferred from this proximity check. No geometry has been replaced.

### Burr Trail and the six longest flagged returns · December 25, 2026

Use the [extended survey](catalog/research/extended-returns-441.md) with the original public cache waypoints in order. Request OSRM driving with steps, full overview and polyline5 geometry. Compare all decoded coordinates, not just route length. The scan limits a candidate return to 12 km, so look for earlier departures and later rejoins as well.

The [Burr Trail ride](https://rocketmoto.us/routes/55dbbe93-8d1d-4efb-9fe9-4d32afd37768) reproduces all 1,439 saved points. The 11.36 km detection is part of a larger excursion. The first intermediate waypoint lies on Wolverine Loop Road. The route leaves Burr Trail Road at 37.865701, -111.104027, continues past that pin, and comes back through it before rejoining at the same junction. The [National Park Service itinerary](https://www.nps.gov/thingstodo/driving-the-burr-trail.htm) places the remote side road at 29.2 miles from Boulder. The [park conditions page](https://www.nps.gov/care/planyourvisit/conditions.htm) listed high clearance on December 20. Neither source guarantees motorcycle access in current conditions.

For the [separate preview](../src/data/burrTrail.json) replace only that intermediate pin with the junction. The original vertices 517 and 1056 (zero based) are the same junction. Concatenate the original vertices before 517 with vertices 1056 through the end. All 900 points equal the new forward preview and the reversed return preview. Both OSRM runs snap exactly and follow SR 12 and Burr Trail Road. The estimate drops from 86.310 to 57.729 km. Preserve the original map, plan, offline package and GPX. The separate preview and GPX cover only the saved endpoints, not the entire road to Bullfrog.

| Other flagged ride | Preview finding | Decision |
|---|---|---|
| Tafraoute | Exact geometry, middle pin snapped about 75 m, return near that pin | Verify the intended stop and road identity. |
| Bandung to Subang | Exact geometry, middle pin snapped within 1 m, turnaround 26 m from pin | Check attraction access before changing the stop. |
| Tazekka | Exact geometry, middle pin snapped 204 m, turnaround about 2.7 km from pin | Verify road continuity independently. |
| SW Minnesota Loop | Preview differs from cache. Turnaround coincides with middle pin. | Check loop naming and intended finish. |
| Zhangye | Exact geometry, middle pin snapped within 1 m, turnaround 352 m from pin | Verify access and side roads. |

A reproduced preview only confirms the routing engine can generate the same line. All original tracks remain intact.

### Four intermediate pins and return legs · December 25, 2026

Compared [the longer sections](catalog/research/extended-returns-441.md#longer-sections-around-the-flagged-turns) with fresh [OSRM driving routes](https://router.project-osrm.org/) using all saved pins, then omitting only the indicated pin in both directions. Distances below use router metres. Match means equal vertex counts and coordinates within 0.000006 degrees per axis. For the omission, compare with the saved line cut between the two occurrences of the junction, retaining one copy.

| Ride | All pins | Omitted pin | Forward without pin | Reverse without pin |
|---|---|---:|---|---|
| Tazekka | 54,775.5 match | 2 | 30,761.4 match | 30,671.8 differs |
| Evo Triangle | 49,434.9 match | 3 | 27,898.0 match | 27,898.1 differs |
| Ait Benhaddou | 70,521.7 match | 2 | 45,823.5 match | 45,823.5 match |
| Colorado River | 96,263.3 differs from vertex 920 | 3 | 72,653.8 match | 71,955.0 differs |

Evo Triangle follows B4501 out and back and ends away from its start. Dropping pin 3 also loses B4501. The Colorado River reproduction includes Shura Road and Triangle Road off SR 128. Verify the saved branch before offering directions. Ounila is a candidate for a separate RP1506 preview after an independent road check. Tazekka requires separate return routing. None of the comparisons establishes access, road condition or why the contributor included the stop. Retain all four originals.

## Utah highway inventory gaps · December 25, 2026 (Arizona)

Sample each stored forward track roughly every 20 m with auditSurface and gapThresholdMeters set to 35. Compare with [UDOT 2025 pavement](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Pavement_Condition_2025/FeatureServer/0) mainlines and cross-check against [state routes](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0). Supplement the pavement inventory near gaps with active [Utah Roads](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0) features. A gap means distance from inventory geometry. It cannot establish surface, access or a routing error. Distances below use the saved start.

| Track | Samples | Pavement gaps (km) | Peak offset (m) | With local roads (m) |
|---|---:|---|---:|---:|
| [Wolf Creek Pass from Francis](https://rocketmoto.us/routes/0e3e7b61-72f8-4556-a13f-24220214f1ff) | 3381 | None | 9.7 | 9.7 |
| [Colorado River Scenic Byway](https://rocketmoto.us/routes/239071f0-77ab-4b21-93f4-321e1668c13a) | 4814 | 49.67–73.17, 92.18–96.24, 0.00–0.40, 0.74–0.92 | 4161.5 | 54.7 |
| [Monument Valley Highway](https://rocketmoto.us/routes/28c099d3-9151-4038-980c-e4322f6c1e58) | 4025 | 73.26–80.46, 0.00–0.14, 52.89–53.03 | 4958.3 | 2089.1 |
| [Capitol Reef Corridor (UT-24)](https://rocketmoto.us/routes/511008da-821d-411b-9429-6ca6ee8f86c7) | 3842 | 76.63–76.81, 0.00–0.12 | 175.8 | 28.4 |
| [Bicentennial Highway](https://rocketmoto.us/routes/8c064d58-5bcd-4953-b438-d6d5c4347a86) | 10133 | 0.00–0.18 | 175.8 | 24.6 |
| [Scenic Byway 12](https://rocketmoto.us/routes/9c7c3aba-fc63-4d9f-a909-6affd0cdb37f) | 10042 | 29.82–30.92, 96.80–97.22, 200.69–200.81 | 316.9 | 316.9 |
| [Mirror Lake Highway](https://rocketmoto.us/routes/b35f57e9-66c5-4b55-8342-c7168d7eb974) | 4519 | 88.04–90.36 | 1417.7 | 1254.0 |
| [Flaming Gorge-Uintas Byway](https://rocketmoto.us/routes/d1d4942a-f344-4eeb-8c6a-acf9f3675745) | 6090 | 31.32–72.85, 120.12–121.76 | 8042.4 | 272.3 |
| [Utah State Route 44 (Sheep Creek)](https://rocketmoto.us/routes/d4b71019-bce6-448f-a459-d7e3d52dd0dd) | 2415 | 34.78–36.34, 0.00–0.68 | 560.0 | 84.7 |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 1939 | 10.42–13.52, 27.58–30.46, 38.66–38.76, 38.22–38.62 | 1035.9 | 158.3 |
| [Moki Dugway](https://rocketmoto.us/routes/ed55d92b-6c39-4930-9d28-e45805a50836) | 3232 | 63.78–64.62 | 397.9 | 397.9 |

Colorado River includes matches to Triangle (D) and Shura (I). Flaming Gorge includes 10020 (P and I), East Park to RCL Road (P) and unclassified sections. The Sheep Creek excursion runs near Swett Ranch Road (I). Flag all three for uncertain pavement. Preserve original geometry and hold surface shares pending continuous evidence. Check state boundaries and missing inventory before retracing any remaining gaps.

### Surface decisions after the Utah review

The [Utah Roads field definition](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0?f=pjson) defines DOT_SRFTYP codes P as paved, D as dirt and I as improved.

- Colorado River has 965 nearest Triangle dirt samples. Only two samples on the entire route exceed 35 m after supplementation. Highway pavement and the sustained dirt match support mixed surface. Withhold percentages because Shura is classified only as improved.
- Flaming Gorge and Sheep Creek have improved and unclassified stretches. Remove the continuous pavement assumption and leave surface unknown pending better evidence.
- Bicentennial Highway has 10,110 asphalt matches on SR 24, SR 95 and US 191 plus 23 paved local matches on Main Street, Center Street and 100 N. All 10,133 samples fall within 25 m. Record 100% paved as an inventory estimate. Roadworks and current condition remain unverified.

Preserve the original four stage records in the private database backup. Only surface, supporting links and the Bicentennial breakdown and source change. Recheck if saved geometry changes.

## Listing and track distances · December 25, 2026 (Arizona)

Compare public routes.distance to route_road_cache.distance_km before rounding. Of 451 listings, six differed by more than 1 km and more than 5% of the listing. All six have aligned endpoints and no path audit flags. Sum haversine distances along decoded polyline5 vertices as a cross-check. Small differences from routing distances are expected. None of these comparisons establish current access or validate a scenic road name.

| Ride | Previous listing km | Cached road km | Decoded km | Decision |
|---|---:|---:|---:|---|
| Route des Vins d'Alsace | 573 | 491.456 | 490.47 | Use cache. Warn that the approach spans Versailles to Colmar. |
| Angeles Crest Highway | 117 | 92.884 | 92.89 | Use cache. Retain Caltrans warning. |
| Trail Ridge Road | 65 | 78.196 | 78.17 | Use cache. Retain NPS warning. |
| Palisades State Park Route | 41 | 37.164 | 37.13 | Use cache. |
| Delhi to Mussoorie | 279 | 257.638 | 258.13 | Preserve contributor listing. Show both estimates. |
| East Coast Road (ECR) | 168 | 150.365 | 150.94 | Preserve contributor listing. Show both estimates. |

The guarded update changed only the distance field on four catalog records, with a private backup and rollback trial. Compare full precision endpoint text and original cache pins, identity, title, duration, original distance and complete polyline before writing. Retain the contributor time estimates. Trail Ridge lists 204 minutes versus the cached 98 minutes. The briefing flags this time difference separately. Existing offline packages need a fresh download.

## New York duplicate tracks · December 25, 2026 (Arizona)

Compare the full, unmodified route_road_cache.polyline strings for all 451 public IDs. There are 449 distinct encodings. The two baseline pairs from [catalog review](catalog-review.md) share complete forward geometry.

| Listings | Vertices per track | Cached km | SHA-256 of UTF-8 polyline5 |
|---|---:|---:|---|
| Hudson River Bridge Tour and Escape from New York City on Route 22 | 1,245 | 37.772 | a613f55a31ac7440ba14bd1684efc154786615e35416e95c2e1ee34d6f58d339 |
| Upper Delaware Scenic Byway and Hawk's Nest Highway | 2,662 | 117.996 | f984bb1c0cb9336dfd26c567f9ac99fac365fba8824ab4d6f4da0de614cfa83c |

Preserve both listings and their associated activity for each pair. Shared geometry does not establish which road the author intended. Do not count these baseline listings toward new-route targets.

## India terrain checks on contributor tracks · December 25, 2026 (Arizona)

Rechecked both [listing discrepancies](#listing-and-track-distances--december-25-2026-arizona) against the 454-ride index. Both pass the waypoint and endpoint checks. Preserve the original listings and keep showing the separate track distances. Run scripts/build-terrain-fallback.mjs with --world --tile-paths --diagnostics at zooms 12 and 13 using the cached road lengths. Sample [Mapzen terrain](https://registry.opendata.aws/terrain-tiles/) every 250 m or less.

- [Delhi to Mussoorie](https://rocketmoto.us/routes/0a43554a-fda6-4809-a736-d520a5b1a531) has 1,032 samples. Eight consecutive-sample changes at zoom 12 and six at zoom 13 exceed 15% in absolute value. The largest change ends at km 254.64 in both runs (32.44% and 30.86%). These values describe terrain cells and cannot establish road grade.
- [East Coast Road](https://rocketmoto.us/routes/74274bea-446b-427c-88cc-5a1312d1a676) has 603 samples. Both runs pass the automated grade screen but have three below-sea-level cells each, with two recurring at km 42.71 and 111.90. The minimum is −3 ft in both runs. Check road or bridge heights independently before using this profile.

Withhold both profiles. Do not clamp negative values or smooth the mountain section to make it pass.

## Squaw Pass and A487 returns · December 25, 2026 (Arizona)

Both saved polyline5 strings matched OSRM driving with all three original pins, full overview and steps. Compare the decoded track to the [extended return screen](catalog/research/extended-returns-441.md). Preserve both originals. Repeating the query with only the endpoints changes other road choices too. The difference in total length cannot measure the spur alone.

- [Squaw Pass](https://rocketmoto.us/routes/6a2bf043-3c24-45f1-9712-0f6b3aab5411) runs 39,385.9 m. It leaves CR 103 for CR 422, returns to [the junction](https://www.openstreetmap.org/?mlat=39.67994&mlon=-105.47388#map=16/39.67994/-105.47388) and takes CR 151 toward Idaho Springs. The [CDOT byway description](https://www.codot.gov/travel/coloradobyways/north-central/mount-evans) includes Echo Lake. The saved route skips the lake and summit. The endpoint-only result was 26,495 m.
- [Machynlleth to Dolgellau](https://rocketmoto.us/routes/cc03dd1c-c946-44cc-a714-758421619b03) runs 35,479.2 m. The middle pin snaps 27.39 m away on an unnamed road. The track leaves and rejoins [the A487](https://www.openstreetmap.org/?mlat=52.66805&mlon=-3.86818#map=16/52.66805/-3.86818). Both the original and the endpoint-only result (26,845.1 m) include B4405 and A470.

No access, road surface or author intent established by routing. Display the return warning only for matching IDs, titles and pin sequences in either direction.

## Seven slow estimates and the Evo Triangle loop · December 25, 2026 (Arizona)

All seven public listings agree with their road cache times and distances. The independent Valhalla check used the original ordered waypoints and auto costing. No replacement qualified. Keep the existing estimates. These comparisons cannot establish current access or actual trip time.

| Ride | Saved km / minutes | Comparison km / minutes | First failed check |
|---|---|---|---|
| A487 | 35.48 / 77 | 33.892 / 111 | Break offset up to 27 m |
| Ounila Valley | 70.52 / 201 | 62.236 / 206 | Break offset up to 54 m |
| Bandung | 86.73 / 189 | 82.093 / 229 | Break offset up to 63 m |
| Evo Triangle | 49.43 / 147 | 46.133 / 115 | Break offset up to 116 m |
| Highway of Legends | 106.50 / 214 | 109.325 / 89 | Time restriction signal |
| Tanger Med | 32.83 / 77 | 34.704 / 66 | Break offset up to 219 m |
| Tazekka | 54.78 / 112 | 47.559 / 116 | Break offset up to 204 m |

Offsets rounded to the nearest metre. The time restriction signal concerns the comparison trip only. No closure inferred.

### Closed Evo Triangle preview

The [saved ride](https://rocketmoto.us/routes/3bb578be-2d0b-4d08-8584-5638469af958) keeps its B4501 retrace and distinct finish. Use the [separate track](../src/data/evoTriangle.json) for the [A5, A543 and B4501 circuit](https://www.drivingroads.co.uk/evo-triangle/) also described in a [motorcycle guide](https://www.rideholloway.com/scenic-roads/evo-triangle.html). Review [Welsh Government safety guidance](https://www.gov.wales/safety-improvements-evo-triangle). The A5 junction with Ffordd Tan Lan identifies the start and finish, without a parking claim.

Discarded the first draft because two misplaced pins routed onto side roads. OSRM driving with the seven final pins and full geometry returned 33,141.4 m in each direction. All 842 vertices reverse exactly, with only the first and last repeated. No U-turn maneuvers. The village connection includes 203.2 m of Ffordd Tan Lan and a short B5105 reference on the northbound approach. The two Google Maps links share a handoff pin and may recalculate. The loop GPX is independent of the main planner and offline downloads.
