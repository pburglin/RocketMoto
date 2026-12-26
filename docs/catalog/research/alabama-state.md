# RM-004 · Alabama motorcycle shortlist

Ranked by scenery, riding character, variety and evidence. These are proposed corridors. Every road and trail still needs current access and track verification.

| Rank | Proposed ride and endpoints | Appeal and evidence | Unresolved checks |
|---|---|---|---|
| 1 | Little River Canyon · Little River Falls to the AL 176 junction with the Canyon Mouth approach | Rim overlooks and seasonal waterfalls. [Rider][canyon] | Verify current road numbers. Exclude steep Route 275 extension. |
| 2 | Alabama Dragon · Vincent to Leeds via AL 25 | Ridge switchbacks and quick elevation changes. [Ride guide][al] | Confirm urban endpoint and truck restrictions. |
| 3 | Cheaha · Anniston area toward Sylacauga via AL 281, AL 49 and AL 9 | High ridges and Talladega forest. [Ride guide][al] | Verify all connector roads. Listed loop has different endpoints. Treat as one way pending review. |
| 4 | Kentuck · OHV trailhead back via designated loops | Four loops from gentle bends to rock and log obstacles. [Federal pass][kentuck] | Select signed loop sequence and verify parking, pass and seasonal status. |
| 5 | Lake Guntersville · Guntersville to Scottsboro via AL 227 and County Road 67 | Reservoir shoreline and wooded turns. [Huntsville ride guide][north] | Resolve county-road transitions and final approach. |
| 6 | Bankhead · Moulton to Jasper via AL 33 and AL 195 | Forest curves across northwestern Alabama. [Ride guide][al] | Verify Double Springs junction and forest construction. |
| 7 | Flint Creek · Bankhead trailhead back via multi-use trail | Forest Service explicitly lists motorcycles on shared dirt route. [USFS visitor guide][flint] | Check signed direction, staging access, fee and wet-weather closures. |
| 8 | Paint Rock Valley · Paint Rock to Estillfork via AL 65 | Narrow valley below the plateau. [Huntsville ride guide][north] | Confirm Estillfork turnoff and final local connector. |
| 9 | Natchez Trace · Cherokee area US 72 interchange south to Mississippi line | Quiet wooded parkway. [Ride guide][al] | Identify safe southern stop and verify parkway closures. |
| 10 | Alabama River hills · Monroeville to Camden on AL 41 | Forest hills and river-country approach. [Mobile ride guide][south] | Confirm Camden intersection and bridge conditions. |
| 11 | Skyway Motorway South · AL 148 near Roselle to the signed end of FR 600-1 | Backcountry forest road for dual-sport review. [REVER][rever] | Hold for current motor vehicle designation, surface and gate checks. Require street legality. |
| 12 | West Alabama · Gordo to Fayette on AL 159 | Quiet pastoral hills. [Ride guide][al] | Confirm endpoints and check pavement through rural sections. |
| 13 | Skyline · Huntsville circuit east and north via Skyline | Plateau approach and northern hills. [REVER][rever] | Recover route pins, verify it stays in Alabama and compare with Paint Rock. |
| 14 | Coffeeville country · Jackson to Thomasville via Coffeeville, AL 154 and AL 69 | Wooded southern backroads. [Mobile ride guide][south] | Resolve missing highway links before accepting the itinerary. |
| 15 | Gulf approach · Mobile west to Mississippi line via US 90 | Coastal plain and small towns. [Mobile ride guide][south] | Locate legal terminal stop and check overlap with Mississippi coast rides. |

[Forest Service rules](https://www.fs.usda.gov/media/237553) identify Kentuck and Flint Creek as the two designated national forest OHV systems in Alabama. Kentuck lists April 1 through December 31 and requires a pass per operator. Flint Creek also hosts horses, cyclists and walkers. Keep any road transfers separate from trail authorization.

Before release verify local orders, compare existing routes in both directions, test map, GPX and navigation and obtain two relevant licensed photos per ride.

[al]: https://greatmotorcycleroads.com/alabama-motorcycle-roads/
[north]: https://greatmotorcycleroads.com/alabama-motorcycle-roads/best-motorcycle-rides-near-huntsville/
[south]: https://greatmotorcycleroads.com/alabama-motorcycle-roads/best-motorcycle-rides-near-mobile/
[canyon]: https://ridermagazine.com/alabama-motorcycle-roads-little-river-canyon-national-preserve/
[rever]: https://www.rever.co/common-tread/explore/motorcycle-roads/us-routes/alabama
[kentuck]: https://www.recreation.gov/activitypass/AP2264
[flint]: https://www.fs.usda.gov/media/236107

## Motorcycle inventory and junction review · December 26

Run `node scripts/catalog-trail-inventory.mjs` for the [Forest Service management inventory](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer/0). The separate [motor vehicle map service](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/2) returned zero features for the search envelope −87.5, 33.3 to −85.4, 34.6. This absence establishes neither permission nor prohibition.

**Kentuck · hold for conflicting sources.** The [federal pass page][kentuck] lists motorcycle riding from April through December. All five management records, 6K1 through 6K5, instead carry motorcycle_restricted from January 1 through December 31. The April through December management dates apply to ATVs. Do not route motorcycles here pending a current signed designation or district clarification. Do not include the children's circuit.

**Flint Creek · hold for staging and operations.** The [district guide][flint] and both inventory records support managed motorcycle use. No motorcycle restriction dates appear on 268A or 268B. The [site inventory](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0/query?geometry=-87.2,34.32,-87.15,34.36&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=*&f=json) lists sunrise to sunset, $3 per operator per day and access via Leola Road. Verify current fees and wet-weather orders before publication.

- A measures 17.744 km over 835 vertices and closes exactly. The site pin lies 40.4 m from the nearest vertex. Confirm signed parking access instead of connecting the pin directly.
- B measures 8.515 km over 376 vertices and has a 338.6 m endpoint gap. Its ends meet A at zero-based indices 117 and 151, with 492.36 m of A between them. Do not draw a chord, assume direction or count the shared portion twice. Verify signed flow and licensed photos before release.

## First road batch · December 26

Compared both OSRM directions at about 20 m intervals with [FHWA HPMS 2024](https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0), STATE_ID 1 and RouteSigning 4. [Field 49 code 6](https://www.fhwa.dot.gov/policyinformation/hpms/fieldmanual/page06.cfm) indicates an asphalt overlay. Nulls remain unknown. The road guides and inventory support paved road descriptions but the drafts omit exact pavement percentages. No overlap flags against 491 public tracks.

| Highway | Samples per direction | Maximum offset | Forward null samples | Terrain samples |
|---|---:|---:|---:|---:|
| AL 176 | 921 | 12.80 m | 1 | 75 |
| AL 25 | 1,480 | 3.19 m | 1,107 | 120 |
| AL 281 | 2,121 | 6.63 m | 13 | 171 |

- **Little River Canyon.** Follow the [NPS scenic drive](https://www.nps.gov/liri/planyourvisit/scenic-drive-little-river-canyon-rim-parkway.htm) described in [Rider][canyon]. Removed a 4.9 m AL 35 stub and ended before the county road diverges near Eberhart Point. Retained a shaping point and a separate return line. Excludes the steep descent to Canyon Mouth.
- **Alabama Dragon.** [Ride guide][al] identifies the paved ridge route. Start at the US 231 split, end at Parkway Drive and exclude the downtown Leeds alley and US 78 overlap. The Leeds visitor center photo shows the nearby town, not an added stop. No authoritative truck exclusion confirmed, so do not claim an absence of trucks.
- **Cheaha.** Follow [AL 281](https://www.aaroads.com/guides/al-281) from the US 78 approach to Adams Gap as a point-to-point motorcycle ride. Exclude the unverified AL 49 and AL 9 connectors and all park and forest road extensions. Both this track and the Dragon reverse exactly.

### Verified highway bends

Compared heading changes on routed tracks in both directions against the matching FHWA HPMS route. Joined agency line sections only at unique endpoint matches within 1 cm. Required forward centers within 8 m of HPMS, angles within 10 degrees, and a return bend within 10 m of each forward center. Excluded centers within 150 m of mapped routing intersections in either direction. Both centers must fall inside the displayed windows. Angles describe geometry only.

Section | Forward km | Return km | Track ° | HPMS ° | Offset m | Nearest junction m
---|---:|---:|---:|---:|---:|---:
Rim Parkway sharp bend | 4.4834 | 13.9022 | 97.9 | 90.8 | 2.0 | 208
Canyon bend A | 8.8049 | 9.5806 | 65.2 | 65.1 | 4.7 | 670
Canyon bend B | 10.4004 | 7.9851 | 63.2 | 67.1 | 0.1 | 437
Canyon bend C | 13.4404 | 4.9451 | 61.7 | 62.4 | 3.7 | 536
Eberhart approach bend | 17.5636 | 0.8219 | 66.2 | 68.7 | 2.9 | 546
Talladega paired bends | 31.0652 | 11.331 | 84.3 | 86.2 | 5.1 | 673
Talladega paired bends | 31.3938 | 11.0024 | 74.9 | 74.7 | 2.2 | 538
Dragon linked bends | 24.7454 | 4.815 | 64.1 | 64.6 | 4.1 | 317
Dragon linked bends | 24.8942 | 4.6663 | 100.2 | 103.5 | 4.8 | 306
Dragon quarter turn | 25.4946 | 4.0659 | 94.5 | 95.6 | 0.9 | 380
Dragon sharp bend | 26.0048 | 3.5556 | 101.8 | 101.2 | 1.5 | 191

### Second road batch screening

All four initial tracks cleared the comparison against 494 published rides, but none is ready for navigation. Recheck each revised geometry in both directions.

- Paint Rock. The HPMS AL 65 southern endpoint sent the forward router onto US 72 with a U-turn. Return stayed within 5.01 m of the AL 65 line. Start on AL 65 north of the divided junction and verify the northern destination separately.
- Gordo. The AL 159 trace reverses exactly but departs by 181 m near the beginning. Inspect the Gordo junctions and freeway changes before accepting the route.
- Camden. The quickest route between Monroeville and Camden follows AL 21, AL 47 and AL 265, reaching 18.5 km from the selected AL 41 centerline. Require intermediate points on the intended highway.
- Bankhead. The AL 33 and AL 195 inventory alone cannot validate a transfer via US 278 and Old Cheatham Road in Double Springs. Verify the intervening roads independently and compare alternatives.

### Revised tracks for ranks 6, 8, 10 and 12

Both directions now match exactly in reverse point order with no routed U-turns or corridor flags against 494 tracks. Maximum offsets below compare samples at 20 m intervals with the 2024 federal HPMS inventory in each draft. These checks establish alignment, not current access. Check ALGO before riding.

| Track | Adjustment | Distance | Maximum offset | Missing surface samples |
|---|---|---:|---:|---:|
| Paint Rock | Start on AL 65 past the divided junction. Follow the state road to the Tennessee line north of Francisco, excluding the local Estillfork connector. | 44.31 km | 3.84 m | 9 of 2,219 |
| Gordo | Omit the southern approach through the US 82 changes. Finish at [AL 171 in Fayette](https://www.aaroads.com/guides/al-159). | 44.10 km | 3.29 m | 0 of 2,210 |
| Camden | Pin AL 41 west of the faster alternative and trim the town approaches. | 64.30 km | 3.80 m | 1,338 of 3,221 |
| Bankhead | Pin AL 195 in Double Springs to avoid the Old Cheatham Road diversion. | 79.76 km | 13.94 m | 18 of 3,995 |

Only Gordo has a complete surface breakdown. All four terrain profiles passed the 15% grade screen. The eight Commons photos include nearby landmarks and approach roads, not additional waypoints.

### Second batch bend review

None of the four revised rides supports a technical section under the same two-direction and intersection checks as the first batch. Paint Rock had five track and HPMS matches. Four centers coincided with routing intersections. The fifth, at 39.506 km forward and 4.849 km back, was only 135 m from one. Gordo, Camden and Bankhead had no qualifying matches. Leave these fields unset. This does not imply easy riding.

### Third batch road references

- Coffeeville. Follow [AL 69 from AL 177 in Jackson](https://www.aaroads.com/guides/al-069) toward Coffeeville, then [AL 154 east to US 43 at Nicol Avenue](https://www.aaroads.com/guides/us-043-north-thomasville-al) in Thomasville. Check the junction at Coffeeville for any shared US 84 segment. Avoid the US 43 shortcut through Grove Hill.
- Lake Guntersville. The [rider description](https://www.motorcycleroads.com/motorcycle-roads/alabama/guntersville-to-scottsboro) follows AL 227, then 67 to AL 35 and the bridge. Verify the county road separately from state highway 67 before accepting the connector.
- Gulf approach. [US 90](https://www.aaroads.com/guides/us-090-al) shares the AL 16 designation. Check opposing carriageways near Theodore and Irvington separately. The two-lane portion west of Grand Bay needs a safe endpoint before the state line.

### Coffeeville routing trials

Compared both directions with 779 AL 69 and AL 154 inventory records plus the AL 12 inventory for US 84. The statewide query hit the 2,000 feature cap. Restricting to the corridor returned complete results.

- The junction alone produced a U-turn and a diversion over 7 km from the alignment. Two pins farther east on AL 154 alone bypassed Coffeeville via US 43, US 84 and CR 21, over 9 km off alignment.
- Combining all three pins eliminated both diversions. From Jackson to Thomasville, use longitude/latitude pairs (-87.895817, 31.520681), (-88.077707, 31.784008), (-88.004420, 31.787970), (-87.822915, 31.813161), (-87.741167, 31.913156). Forward distance 87.17 km. No U-turns in either direction or forward corridor flags against 498 rides.
- Maximum sampled offset 19.66 m forward and 19.67 m back. Missing surface codes at 35 and 36 of 4,362 samples respectively. Do not assign a complete breakdown. Preserve the separate return track through the US 84 concurrency. Review the short College Avenue and West Cleveland Street approach before release. Photo, terrain and publication checks remain open.

### Coffeeville release alignment

Moved the Jackson start onto AL 69 at (-87.896984, 31.521946) to remove the College Avenue and West Cleveland Street approach. This supersedes the trial start. Retained the three shaping pins and separate US 84 return. Both directions cleared the U-turn check. The 86.97 km forward route cleared comparison with 498 live tracks. Maximum offsets were 19.62 m forward and 19.65 m back. Both directions lacked surface codes at 36 of 4,352 samples. The 349-point terrain estimate passed the grade screen. The bridge photo shows a nearby landmark west of the route.

### Lake Guntersville to Scottsboro

The first trace looped through downtown Guntersville. Starting on Lake Guntersville Park Drive removes that detour. Follow [AL 227 toward South Sauty](https://www.lakeguntersville.info/POI/Boat-Ramps/South-Sauty-Creek-Camp/167/) and [CR 67 through Langston to AL 35](https://www.lakeguntersville.info/POI/Boat-Ramps/Langston-Road/228/). The county inventory uses IV0005220095 and IV0000670071. Searching only for route number 67 omitted the first section.

The initial return comparison found two gaps up to 43.66 m from the forward bridge centerline. The [FHWA inventory](https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) records separate AL 35 carriageways. Using AL0000350000 outbound and AL0000351000 on return, maximum offsets were 21.24 and 21.14 m respectively. Preserve the dedicated return. No routed U-turns or forward overlap flags against 499 tracks. Surface codes missing at 1,596 of 2,680 outbound samples and 1,747 of 2,678 return samples. Omit percentages. Terrain profile passed the grade screen with 216 samples.

### Flint Creek distance reconciliation

The [Forest Service TR004 map dated February 17, 2016](https://www.govinfo.gov/content/pkg/GOVPUB-A13-PURL-gpo159700/pdf/GOVPUB-A13-PURL-gpo159700.pdf) labels 268A White Loop 11.0 mi and 268B Red Loop 5.3 mi. It identifies the shared trailhead near CR 249. The [2025 fee schedule](https://www.fs.usda.gov/sites/nfs/files/r08/alabama/publication/2025%20Recreation%20Fee%20Schedule_0.pdf) lists $3 per operator and year-round operation. These dated sources cannot resolve current closures or signed direction.

The December 26 inventory rerun measured junction offsets of 0 and 0.001 m. The 5.3 mi figure agrees with B alone (8.515 km), which is open-ended. The two possible arcs of A between those junctions measure 0.492 and 17.252 km. Adding B gives 9.007 km (5.60 mi) or 25.767 km (16.01 mi), before any access from parking. Neither figure establishes a signed motorcycle itinerary. Do not present 5.3 mi as the complete return distance or join the endpoints across the woods. Keep off the public map pending the operating and staging checks above.

### Grand Bay and Bayou La Batre

Rank 15 revised. The original Mobile approach made two U-turns and diverted to I-65 and I-10. Start west of Theodore on [US 90](https://www.aaroads.com/guides/us-090-east-mobile-al), turn at Grand Bay onto the [Coastal Connection](https://alabamascoastalconnection.com/itineraries/connecting-with-the-land-and-the-sea/daily-itinerary/) and finish at AL 193. This replaces the state-line endpoint and adds the fishing community on AL 188.

The revised 42.11 km ride clears all 500 live tracks and both directions avoid U-turns. HPMS AL 16 and AL 188 comparisons at 20 m intervals found a single forward exception from km 24.274 to 24.334 (39.70 m maximum). HPMS depicts the prior junction. The [construction notice](https://www.thecallnews.com/2023/03/29/mobile-county-public-notices-3-29-2023/) and [January 2024 opening report](https://www.fox10tv.com/2024/01/24/bayou-la-batre-roundabout-opens/) confirm the new roundabout at CR 19. Preserve the distinct routed arcs of 20.8 m outbound and 60.6 m back. Return maximum offset 19.37 m. Missing surface codes on 358 of 2,106 outbound samples and 357 of 2,108 return samples preclude a percentage. Terrain estimate passed with 170 samples.

### Swaim to Scottsboro via Skyline

Rank 13 revised. [REVER][rever] identifies the southbound Skyline corridor. This independent point-to-point ride avoids repeating the published AL 65 track or claiming the full Huntsville loop. [ALDOT's highway description](https://www.aldot.gov/publications/Media/pdf/AnnualReports/FY24AnnualReport.pdf#page=49) places AL 146 between AL 65 at Swaim and AL 79 north of Skyline. Take AL 79 south to AL 35 and finish on Willow Street in Scottsboro.

The 36.14 km forward track passed comparison against 501 rides. Both directions follow AL 146, AL 79 and AL 35 without U-turns. The two AL 35 junction turns differ, so retain the separately routed return. Maximum HPMS offsets were 14.28 m forward and 6.03 m back. Of 1,809 samples per direction, 12 forward and 13 return had no surface code. Omit exact percentages. Terrain estimate passed with 146 samples. Both landmark photos show Scottsboro near the finish.

### Natchez Trace from Colbert Ferry to Bear Creek

Rank 9 revised to run between the [Colbert Ferry](https://home.nps.gov/places/colbert-ferry-picnic-area.htm) and [Bear Creek](https://home.nps.gov/places/bear-creek-picnic-area.htm) areas, entirely on the parkway. [NPS design guidance](https://www.nps.gov/natr/learn/natr-design-guidelines.htm) includes motorcycle travel. Use signed pullouts only. Neither endpoint represents a guaranteed parking space. Bear Creek can flood after heavy rain. Check [NPS alerts](https://www.nps.gov/natr/planyourvisit/conditions.htm) before riding. Both photos show the [Buzzard Roost Spring walk](https://www.nps.gov/natr/planyourvisit/north-central-trails.htm) near milepost 320.3.

The original Colbert Ferry junction pin added a 16 m return spur. The next pin added a U-turn. Moving to the undivided section removed both. The final 334 vertices reverse exactly, with no overlap flags against 502 rides. Both tracks remain within 8.17 m of HPMS IV0000080033. That inventory labels the line Co Rd 7, so use the parkway name from the routed steps and NPS mileposts. All 1,117 samples lacked surface codes. Omit the percentage. The 91-point terrain estimate passed the grade check.

### Skyway Motorway South · hold for motorcycle designation

Run `node scripts/catalog-trail-inventory.mjs --skyway` against the [Forest Service road inventory](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_RoadBasic_01/MapServer/0). The [motor vehicle use road layer](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/1) returned zero roads even without an ID filter in the envelope −86.4, 32.9 to −85.65, 33.65. This cannot establish access. The 600-1 inventory value ALL does not resolve current gate status or motorcycle designation.

- Lower Skyway 600-1, control 951010402, is a single-lane high-clearance gravel road. Its 1,429 vertices measure 22.453 km (13.95 mi), consistent with the [14-mile trail description](https://www.trailsoffroad.com/US/alabama/trails/2261-lower-skyway-motorway). Do not use the inventory end measure of 15.2 as track mileage. The nearest AL 148 and AL 77 HPMS vertices lie 4.06 m and 7.88 m from the respective ends. No overlap flags against 503 live rides.
- Middle Skyway 600-2, control 1620010402, starts over 3 km from the lower road's northern end. Its native-surface records skip measures 1.2 to 1.4 with a 254.73 m endpoint gap. Do not combine these records or bridge the gap without separately verified legal connecting roads.
