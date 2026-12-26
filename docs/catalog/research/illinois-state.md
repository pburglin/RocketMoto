# RM-004 · Illinois motorcycle shortlist

Rider reports identify road candidates. Agency and operator sources cover dirt bike access. No trail network mileage is assigned to a proposed circuit. Rank favors scenery, distinct corridors and documented motorcycle access. Endpoints are proposals pending track review.

| Rank | Ride and source | Proposed endpoints | Open check |
| --- | --- | --- | --- |
| 1 | [Blackjack Road](https://www.motorcycleroads.com/motorcycle-roads/illinois/blackjack-road-galena-to-savanna) | Galena to Savanna | Confirm transition from US 20 to Blackjack and southern connector. |
| 2 | [Rock River](https://www.motorcycleroads.com/motorcycle-roads/illinois/rock-river-run) | Rockford to Dixon via IL 2 | Retain riverside alignment through Oregon. |
| 3 | [Great River Road](https://www.motorcycleroads.com/motorcycle-roads/illinois/great-river-road) | Alton to Pere Marquette State Park via Grafton on IL 100 | Check bluff closures and park entrance. |
| 4 | [Sahara Woods](https://dnr.illinois.gov/content/dam/soi/en/web/dnr/parks/offroad/saharawoods-ohv-map.pdf) | Carrier Mills OHV lot at 505 Trail Head Lane back to lot | Trace signed trail sequence and direction. Require trailer arrival. |
| 5 | [Illinois River bluffs](https://www.motorcycleroads.com/motorcycle-roads/illinois/the-oswego-to-starved-rock-run) | Oswego at US 34 to Starved Rock via IL 71 | Verify two turns through Ottawa. |
| 6 | [Elizabeth ridge](https://www.motorcycleroads.com/motorcycle-roads/illinois/mt-carroll-to-elizabeth) | Mount Carroll to Elizabeth via IL 78 and County Road 10 | Check county road name changes. |
| 7 | [Bluff Road](https://www.motorcycleroads.com/motorcycle-roads/illinois/bluff-road-columbia-to-ellis-grove) | Columbia near IL 3 at Palmer Road to Ellis Grove | Confirm lowland flood detours. |
| 8 | [Fox Valley Off Road](https://utica-il.gov/fox-valley-off-road) | Utica staging at 1030 N 2803rd Road back to lot | Winter hold. Confirm public riding day, trail markings and fees. |
| 9 | [Kankakee circuit](https://www.motorcycleroads.com/motorcycle-roads/illinois/wilmington-kankakee-river-loop) | Wilmington via IL 102 to Kankakee and back | Check return bank and crossings. |
| 10 | [Scales Mound](https://www.motorcycleroads.com/motorcycle-roads/illinois/elizabeth-scales-mound-road) | US 20 west of Elizabeth to Stagecoach Trail | Keep endpoint south of Scales Mound. |
| 11 | [Illinois River loop](https://www.motorcycleroads.com/motorcycle-roads/illinois/river-loop-from-peru-to-peoria) | Peru to Peoria on west bank and back on east bank | Check bridge selection and detours. |
| 12 | [Southern orchards](https://www.motorcycleroads.com/motorcycle-roads/illinois/the-murphysboro-to-anna-to-carbondale-loop) | Murphysboro via Anna and Carbondale to Murphysboro | Verify IL 127 to IL 146 turn. |
| 13 | [Giant City](https://www.motorcycleroads.com/motorcycle-roads/illinois/the-giant-city-and-tunnel-hill-run) | Crab Orchard Lake Spillway Road via Little Grassy Road to Makanda | Shorten before shared IL 127. Verify park access. |
| 14 | [River Road](https://www.motorcycleroads.com/motorcycle-roads/illinois/river-road-belvidere) | Bloods Point Road to Cherry Valley Road near Belvidere | Confirm short section remains public and paved. |
| 15 | [IL 37](https://www.motorcycleroads.com/motorcycle-roads/illinois/route-37) | Mount Vernon via Salem to Effingham | Avoid routing onto I-57. |

## Access checks

[Illinois DNR](https://dnr.illinois.gov/parks/offroad/park.saharawoods.html) permits off-highway motorcycles at Sahara Woods. Trailer transport, waiver and a per-vehicle permit are required. Listed rates are $20 for one day or $65 for four. Check the office notice about interrupted online sales through January 2, 2027 and the seasonal closure after January’s last full weekend. Verify capacity, check-in and weather before approval.

Fox Valley is a privately managed motorcycle park. [Operator information](https://foxvalleyoffroad.com/foxinfo.htm) gives the address. The [operator’s homepage](https://www.foxvalleyoffroad.com/) reports winter closure. Race days also displace open riding. Verify reopening and permission to publish a route.

Before import, compare both directions with live tracks, independently confirm every road and trail segment, check closures, surface and vehicle rules, secure two licensed photos per ride and test map, GPX, offline and navigation handoffs. No imports approved.

## Initial routing checks · December 26, 2026

OSRM driving, full polyline5, maneuver steps, waypoints in longitude/latitude order. Reversed waypoint order for each return. All eight responses snapped at zero reported distance, had no U-turn maneuvers and passed the 350 m corridor screen against 539 public geometries. These checks do not establish motorcycle access. Recheck state road conditions, photos and live duplicates before importing.

| Candidate | Out / back km | Points out / back | Routing decision |
| --- | --- | --- | --- |
| Blackjack | 46.848 / 46.848 | 1023 / 1023 | Exact reverse. Removed West Batey Hollow Road spur and end on IL 84 at Quincy Street. Check northern start relative to Galena before naming. |
| Rock River | 64.729 / 64.720 | 780 / 775 | Retain separate return. Replaced westward IL 72 excursion with the Byron junction. Both tracks stay on IL 2 including its shared portion with IL 72. |
| Great River Road | 33.629 / 33.608 | 369 / 408 | Retain separate return. End at Scenic Drive junction to keep both tracks on IL 100 and avoid routing through lodge parking. |
| Starved Rock | 74.581 / 74.437 | 964 / 936 | Hold. Removed James Court detour, but both tracks still take North 2753rd Road and Green Street through Ottawa. Verify US 6 and IL 71 concurrency and one-way downtown streets. |

Reproduction inputs for each row, in shortlist order.

- blackjack `-90.426555,42.408467;-90.342466,42.293781;-90.285381,42.261028;-90.157206,42.096247`
- rockriver `-89.104569,42.251278;-89.282016,42.125652;-89.333198,42.006124;-89.482283,41.842644`
- alton `-90.191422,38.891026;-90.431,38.969812;-90.543335,38.971713`
- starved `-88.362765,41.675318;-88.80983,41.350471;-88.841552,41.343719;-88.867703,41.327516;-89.010059,41.31335`

Released ranks 1, 2 and 3 on main 91041ad. The Blackjack start is on the road south of Galena. Terrain samples retained in rank order were 189, 260 and 136. Rider accounts linked above document the road corridors. Consult [IDOT closures](https://idot.illinois.gov/travel-and-maps/roadways/road-closures.html) before departure. No current opening guarantee or surface percentages inferred.

Rank 5 remains on hold. Forcing a shared waypoint on the westbound side of East Norris Drive removed the Green Street shortcut but introduced two U-turns on return. A third appeared by Douglas Street near Oswego. Reject this variant and check divided carriageways separately.

### Starved Rock correction · December 26, 2026

Supersedes the rank 5 hold above. Start on IL 71 southwest of Oswego to avoid a turnaround on the divided approach. Use distinct waypoints at Ottawa. Follow the shared US 6 segment into the signed IL 23 and IL 71 corridor. Southbound uses La Salle Street after the curve from Columbus. Northbound follows Columbus Street to East Norris Drive. Compare the [city downtown plan](https://www.cityofottawa.org/wp-content/uploads/pdfs/OttawaDowntownPlan.pdf) for street context, and follow current posted signs.

Both OSRM tracks stay on IL 71 until the short IL 178 connection at Starved Rock. No U-turns or interstate legs. Maximum waypoint snap 0.51 m. Outbound 71.3005 km and 937 points, return 71.2103 km and 929 points. Neither direction flagged against 542 public geometries. Retained 287 terrain samples. Reproduce with the forward waypoints in [the draft](../illinois-starved.json) and the matching return in [reverse roads](../../../src/data/reverseRoads.json).

### Elizabeth ridge roads · December 26, 2026

Rank 6 follows the [Mount Carroll rider directions](https://www.motorcycleroads.com/motorcycle-roads/illinois/mt-carroll-to-elizabeth). The unconstrained route went to Stockton. A first correction diverted onto Reusch Road. Junction waypoints keep the revised ride on Elizabeth Road with its short Zion jog (13.46 km combined), Massbach (5.78 km), Albrecht (0.44 km) and Derinda (12.44 km) between IL 78 and US 20. Total 37.905 km, 625 points and 153 terrain samples.

Rank 10 follows [Elizabeth Scales Mound Road](https://www.motorcycleroads.com/motorcycle-roads/illinois/elizabeth-scales-mound-road). A separate westbound turn check located CR 3 at 42.467975, -90.253089. End there, 555 m before the original Franklin Street transition. CR 4 covers 19.972 km with 451 points and 81 terrain samples. Long Hollow Overlook and the historic district are nearby regional photos, outside the track.

Both routes reversed exactly with zero reported waypoint offset and no U-turns. Neither direction flagged against 543 public tracks at 350 m tolerance. Check county conditions before riding.

### Sahara Woods access · December 26, 2026

[Illinois DNR](https://dnr.illinois.gov/parks/offroad/park.saharawoods.html) accepts off-highway motorcycles and requires trailer arrival. Check open dates before purchasing a permit per vehicle. Bring the printed receipt and complete check-in. The [agency map](https://dnr.illinois.gov/content/dam/soi/en/web/dnr/parks/offroad/saharawoods-ohv-map.pdf) marks all trails two-way. The white D1 approach from the office and D4, D6 and D3 form a candidate return circuit clear of the yellow youth-only area. This is a map review only. The PDF has one 1275 × 1650 raster image and no usable trail coordinates. Hold until the junctions and staging connection can be matched to authorized track data.

### Bluff Road and Illinois 37 · December 26, 2026

Rank 7 starts at the Palmer Road transition to Bluff Road to avoid a slip road near IL 3. Use Third and East Main to South Mitchell in Valmeyer, the short Chalfin Bridge Road connection near Maeystown and Market Street through Prairie du Rocher. Finish at Roots Road and IL 3. This follows the valley rather than the inland IL 156 / IL 3 shortcut. Review [Monroe County highway information](https://monroecountyil.gov/departments/highway-department/) and current flood closures before riding. The rider source describes asphalt and chip seal without proportions. 73.921 km, 1,391 points, 297 terrain samples.

Rank 15 uses 11 waypoints to avoid I-57 shortcuts around Salem and Watson. All legs use IL 37 or the US 45 connection into Effingham. 106.402 km, 1,040 points, 427 terrain samples.

Both tracks reverse exactly with zero reported waypoint offset, no U-turn maneuvers and no corridor flags in either direction against 545 public geometries.

Rank 9 remains on hold. IL 102 routing between CH 20 and CH 7 diverts via West 8000N Road. A forced point produced a U-turn. Verify the park section before accepting the loop. Do not infer a legal closure from the routing result alone.

Rank 8 checked December 26. The [Fox Valley Off Road operator](https://www.foxvalleyoffroad.com/) posted a winter closure on December 2, 2026. That dated notice takes precedence over generic open-track language further down the page. Wait for a public open-ride date, then verify the bike-only course and exclude youth sections. Season membership and riding fees are separate.

### Cobden and Giant City · December 26, 2026

Rank 12 closes at Walnut Street and South Fifth in Murphysboro. Take IL 127 south, stay on IL 146 at Jonesboro and use Old Highway 51 through Cobden. Rejected the Bell Hill shortcut, the Jonesboro overshoot and Bee Tree Lane spur. Carbondale differs by direction, including South Oakland Avenue and West Mill Street on the return. Store separate geometries of 86.772 km (1,736 points) and 86.649 km (1,749 points). Retained 349 terrain samples.

Rank 13 covers the first part of the rider account. Use Spillway Road at Broken Handle Lane, Grassy Road, Giant City Road, South Church Road and Baptist Hill Road to the Crackers Neck junction. Removed the campground spur. Ends before the shared IL 127 corridor. The 21.348 km track reverses exactly with 490 points and 87 terrain samples. Photos show walking destinations only. Check [park hours](https://dnr.illinois.gov/parks/park.giantcity.html) and [DNR closures](https://dnr.illinois.gov/closures/currentclosuresofdnrsitesandareas.html).

All four directional checks had zero reported waypoint offset and no U-turn maneuvers or corridor flags against 547 public tracks.

Rank 14. [Census local roads](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/8) gives a 154-point River Rd centerline. Endpoint-only routing took Wheeler Road instead. Adding interior controls produced 6.919 km and 94 points, exact reverse, no U-turns or corridor flags against 549 rides. OSRM labels the northern endpoint Genoa Road. Reconcile that name with the rider account and confirm surface and access before publication.

- River Road controls (longitude, latitude) `-88.939853,42.174089;-88.946450,42.184605;-88.954699,42.203678;-88.942813,42.224946`

### Cherry Valley correction · December 26, 2026

Supersedes the rank 14 preliminary controls. The [IDOT Cherry Valley Township sheet](https://idot.illinois.gov/content/dam/soi/en/web/idot/documents/travel-and-maps/highway-maps/highway/township/township__cherry%20valley%20twp.pdf) shows bituminous surfacing from Sweeny Road north to the Genoa Road junction. The southern approach from Bloods Point uses the unspecified road symbol, so omit that section. [TIGERweb local roads](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/8) spells the southern cross street Sweeney. Genoa Road changes name at the Boone County line southeast of the northern junction.

The final [three controls](../illinois-belvidere.json) remove the 3.5 m Genoa Road tail. Both directions stay on River Road, 4.663 km with 59 points, no reported waypoint offset or U-turns and no matches against 549 rides. All 235 samples lie within 5.75 m of the Census River Rd centerline. Surface classification comes from the IDOT map legend. Retained 20 terrain samples. The river and water tower photos depict the nearby area.

### Peru loop screening · December 26, 2026

Rank 11. Reject early alignments crossing on IL 89 back to US 6, detouring to Spring Lake Road or taking I-80 on return. Revised OSRM controls below use the IL 251 crossing at Peru. Forward 206.824 km (2,729 points), reverse 206.849 km (2,805 points). Both had zero reported waypoint offset, U-turn maneuvers, repeated exact undirected edges or corridor flags against 550 live rides. Verify the different Peoria approaches, bridge restrictions and surface on the county connections before release. In particular check 2900 East Street, 1400 North Avenue, 2850 East Street and CH 16/63.

- Peru candidate in longitude, latitude order `-89.125169,41.327516;-89.209758,41.327811;-89.314403,41.333529;-89.369545,41.11147;-89.48604,40.940188;-89.58806,40.694376;-89.574403,40.670089;-89.520516,40.730321;-89.430965,40.938015;-89.339827,41.098897;-89.201612,41.228444;-89.202064,41.257738;-89.118698,41.314292;-89.125169,41.327516`

### Peru loop correction · December 26, 2026

Supersedes the initial rank 11 controls. The [Selby Township sheet](https://idot.illinois.gov/content/dam/soi/en/web/idot/documents/travel-and-maps/highway-maps/highway/township/township__selby%20twp.pdf) shows gravel and stone on 1400N and 2850E. Reject that shortcut. The revised [loop](../illinois-peruil.json) uses DePue Spur (2775E) from US 6 to the IL 29 approach. The [Granville](https://idot.illinois.gov/content/dam/soi/en/web/idot/documents/travel-and-maps/highway-maps/highway/township/township__granville%20twp.pdf) and [Peru](https://idot.illinois.gov/content/dam/soi/en/web/idot/documents/travel-and-maps/highway-maps/highway/township/township__peru%20twp.pdf) sheets show bituminous CH 16 and CH 63. Keep percentages unset because the maps do not establish every connector surface.

Both directions cross on I-74 at Murray Baker Bridge and IL 251 at Peru. The interstate segment requires a highway-capable motorcycle. Direct riders to check IDOT closures. The [separate return](../../../src/data/reverseRoads.json) exits toward Northeast Adams Street without doubling back on North Main Street. No reported waypoint offsets, U-turns, repeated exact undirected edges or corridor flags against 550 live geometries. Forward 207.536 km and 2,731 points, reverse 206.765 km and 2,768 points. Retained 832 terrain samples.

Rank 9 follow-up. Controls from the [Census secondary road centerline](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/6) at -87.994011,41.209873 and -87.980893,41.204861 snap within 2.3 m. Both orders still yield a U-turn at -87.983901,41.206087 on IL 102 and a diversion over 6000W, 8000N and 5000W. Hold pending confirmation of this specific segment or a reviewed surfaced bypass.

### Kankakee River loop via Deselm · December 26, 2026

Rank 9 uses a reviewed bypass in both directions. The [Rockville Township map](https://idot.illinois.gov/content/dam/soi/en/web/idot/documents/travel-and-maps/highway-maps/highway/township/township__rockville%20twp.pdf) marks part of 6000W and the western portion of 8000N as gravel and stone. Reject those shortcuts. Leave IL 102 on Warner Bridge Road (CH 20), cross to Deselm on 9000N (CH 9) and rejoin IL 102 via 5000W (CH 7). The map marks these connectors bituminous. See also [Bourbonnais Township](https://idot.illinois.gov/content/dam/soi/en/web/idot/documents/travel-and-maps/highway-maps/highway/township/township__bourbonnais%20twp.pdf) for the continuation of CH 7. This avoids the unresolved Rock Creek routing issue without claiming an official closure.

Removed controls that caused brief reverse overlaps at Wall and Court and at Marsile. Final tracks cross the river on IL 17 and IL 53. Forward 84.668 km (976 points), reverse 84.728 km (983 points). Both had zero reported waypoint offsets, U-turns, repeated exact undirected edges or corridor matches against 551 rides. Retained 340 terrain samples.
