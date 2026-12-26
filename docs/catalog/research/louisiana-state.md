# RM-001 · Louisiana motorcycle shortlist

Ranked for riding interest, scenery, variety and evidence. These proposed corridors and trail loops still need exact tracks and current access checks.

| Rank | Proposed ride and endpoints | Appeal and source | Unresolved checks |
|---|---|---|---|
| 1 | Bayou Grosse Tête · Livonia to Plaquemine via LA 77 | Live oaks and waterway curves. [Rider][swamp] and [motorcycle guide][la] | Keep the Maringouin alignment. Verify bridge work. |
| 2 | French Settlement · Ponchatoula to Sorrento via LA 22 | River crossings and tight bayou bends. [Motorcycle guide][la] | Check low-lying sections and detours. |
| 3 | Cane River · Natchitoches to the Melrose area via LA 494 and LA 484 | Mossy trees beside Cane River Lake. [Rider][cane] | Verify bank changes, bridge pins and public endpoint. |
| 4 | Claiborne · Boy Scout Loop via Loran/Claiborne staging and back | Forest Service singletrack through former military camp terrain. [USFS][claiborne] | Confirm motorcycle designation, current trail reroutes and signed staging link. |
| 5 | Ouachita bends · US 165 north of Monroe to Horseshoe Lake area on LA 553 | Levee views and twisting farm country. [Rider][monroe] | Check repairs. Exclude unverified levee tracks. |
| 6 | Bayou country · LA 1 junction near White Castle to Morgan City via LA 69 and LA 70 | Swamp scenery and Grand Bayou. [Rider][swamp] | Check start junction, Pierre Part approach and final highway connector. |
| 7 | Sandstone · Lotus Camp staging around North Loop and back | Upland pines and sandy forest trail. [USFS][sand] | Annual closure begins January 2 and runs until the first weekend of May. Confirm reopening. |
| 8 | Boom or Bust · Vivian toward Homer via LA 2 | Northern Louisiana hills and old oil towns. [Motorcycle guide][la] | Confirm signed byway links and exclude any LA 146 extension until traced. |
| 9 | Chicot country · Glenmora to Washington via Turkey Creek, US 167, Chicot Park Road and LA 363 | Rolling woodland and small towns. [Motorcycle guide][la] | Check public access through park area and any entrance fee. |
| 10 | Livingston · Hickman Trail from Hickman trailhead and back | Forest bottoms and stream crossings. [USFS][living] | Confirm wet-weather status and correct yellow-marked loop. |
| 11 | Bayou Boeuf · Raceland area LA 182 junction to LA 20 via LA 307 | Close bayou bends and cane fields. [Motorcycle guide][la] | Verify terminal intersections and bridge status. |
| 12 | False River approach · New Roads toward Baton Rouge via LA 415 | Levee country and open floodplain views. [Motorcycle guide][la] | Trace missing connectors. End on west bank before interstate traffic if appropriate. |
| 13 | Bogue Chitto · Covington area to Bush via LA 21 with LA 40 extension | Northshore woodland turns. [Motorcycle guide][la] | Confirm LA 40 junction and return alignment before calling it a loop. |
| 14 | Coastal cane country · Baldwin to New Iberia via LA 83 | Low marsh and sugar fields. [Rider][swamp] | Verify branch through Weeks Island and flood advisories. |
| 15 | Avery Island · New Iberia to Avery Island entrance on LA 329 | Short salt-dome country approach. [Rider][swamp] | End before private admission gate and check public turnaround. |

For ranks 4, 7 and 10, the Forest Service leaflets describe OHV routes and motorcycle rules. Check the current motor vehicle use map for each line. Respect the 50-inch limit, spark arrester rules and road restrictions. Verify fees, temporary closures and trailhead status with the Kisatchie OHV hotline at 318-473-7069. Never join loops via an unauthorized road.

Check [Louisiana 511](https://www.511la.org/), local restrictions, duplicates in either direction and route fidelity across map, GPX and navigation. Clear two relevant licensed photos per candidate before publication.

[la]: https://greatmotorcycleroads.com/louisiana/
[swamp]: https://ridermagazine.com/swamp-people-and-hot-sauce/
[cane]: https://ridermagazine.com/louisiana-motorcycle-rides-natchitoches/
[monroe]: https://ridermagazine.com/favorite-ride-cajun-curves-and-catfish-in-louisiana/
[claiborne]: https://www.fs.usda.gov/media/226784
[sand]: https://www.fs.usda.gov/media/226787
[living]: https://www.fs.usda.gov/media/226786

## Bayou rides · December 26, 2026

Compare [FHWA HPMS](https://services.arcgis.com/xOi1kZaI0eWDREZv/ArcGIS/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) state 22 intersection samples with OpenStreetMap junctions. The western query hit the feature limit, so use the returned points as anchors only. Reproduce both OSRM driving directions with full polyline5 and steps using the ordered waypoints in each linked file.

- [LA 77](../louisiana-bayoula.json) follows the [rider account][swamp] from Maringouin south and the [guide][la] for the town pair. The first trial crossed to LA 411 twice. Anchors at 30.478811 and 30.430376 keep the line on LA 77. US 190 to LA 1 measures 57.26 km and the return 57.23 km. Maximum snap 1.37 m. The [bridge reopening notice](https://wwwapps.dotd.la.gov/administration/announcements/announcement.aspx?key=37245) records the 2024 repair. Check 511 for present restrictions.
- [LA 22](../louisiana-frenchla.json) follows the [guide][la] through Springfield and French Settlement. The far carriageway of US 61 caused a U-turn. End on the near side at Main Street and Airline Highway. Measured 63.29 km west and 63.24 km east. Maximum snap 4.87 m.
- Both have distinct reverse tracks. No U-turns, repeated edges or duplicate flags in either direction against 591 full tracks at 350 m. The two terrain profiles have 231 and 255 samples with no flagged grades. Elevation estimates cannot establish flood clearance.
- Rank 14 remains on hold. The first trial left LA 83 for US 90 and South Lewis Street. An additional anchor south of the interchange introduced U-turns. Rank 15 follows LA 329 but the island gate boundary still needs checking.

The rank 15 test ends at 29.915133, -91.904176, roughly 65 m northeast of the [mapped gate](https://www.openstreetmap.org/node/1044649095). The last junctions are a private service road and an unnamed service road. Neither establishes a public turnaround. Hayes Road at 29.938710, -91.885431 is a possible earlier exit to investigate.

## Cypremort Point · December 26, 2026

Rank 14 now follows the [rider's park visit][swamp] from Baldwin to [Cypremort Point State Park](https://www.lastateparks.com/parks-preserves/cypremort-point-state-park). The original New Iberia option stays unpublished. A two-way anchor at -91.824361,29.967300 corrected the US 90 diversion but that alignment crosses the [Bayou Patout closure](https://wwwapps.dotd.la.gov/administration/announcements/announcement.aspx?key=53041). DOTD projects work through February 2027 while the park lists January 17. Require confirmed reopening before considering that crossing.

The [new track](../louisiana-pointla.json) starts at Main Street in Baldwin and follows the park's eastern approach on LA 83 via Glencoe. Turn at the LA 319 junction (-91.773974,29.780990 in FHWA HPMS state 22) before the closed section. Both directions stay more than 6 km from the [Bayou Patout launch](https://iberiatravel.com/things-to-do/outdoors/paddling-boating/). Beach Lane leads to the final 187 m of vehicle access beside the [day-use lot](https://www.openstreetmap.org/way/630034926). No beach or footpath travel. Gate hours and admission apply.

OSRM forward 36.6845 km and reverse 36.6814 km. The divided approach requires distinct tracks. Maximum snap 0.57 m. No U-turns, repeated edges or duplicate flags against 593 tracks at 350 m. All 148 terrain samples passed the grade screen. Both photos depict the destination.

## Cane River and Bayou Boeuf · December 26, 2026

FHWA HPMS state 22 highway samples and OpenStreetMap intersection nodes informed OSRM driving trials with full polyline5 and steps. Reproduce with the ordered waypoints in each file.

- [Cane River](../louisiana-riverla.json) starts at Masonic Drive on Keyser Avenue. Endpoint routing skipped the [rider's][cane] lakeside roads in favor of LA 1 and LA 119. Interior anchors preserve LA 494 and LA 484 with a 27 m stagger at LA 493. End at LA 119. Both directions measure 33.60 km with 606 vertices and maximum snap 2.19 m. Oakland Plantation and Badin-Roque House photos illustrate the corridor.
- [Bayou Boeuf](../louisiana-boeufla.json) follows the [motorcycle guide][la] on LA 307. The southern junction is LA 182. The northern anchor moved 14 m to the LA 20 junction to eliminate travel along LA 20. Both directions measure 31.19 km with 443 vertices and maximum snap 0.39 m. Photos show the junction and the settlement at Kraemer.
- Both tracks reverse exactly. No repeated edges, U-turns or overlap flags in either direction against 594 live tracks at 350 m. All 136 and 126 terrain samples respectively passed the grade screen. Check Louisiana 511 before riding.

## Ouachita and Bush trials · December 26, 2026

- LA 553. Using the opposite US 165 carriageway added a U-turn. Endpoint-only routing bypassed Horseshoe Lake on US 165 and LA 2. Use -92.07134,32.582541 → -92.093592,32.610037 → -92.125118,32.652067 → -92.078247,32.694293 to stay on LA 553 in both directions. 20.67 km, 329 points.
- LA 21 and LA 40. The first Bush waypoint overshot the west turn, adding 15 repeated edges. Use -90.085909,30.477182 → -90.045441,30.52213 → -89.940057,30.620461 → -89.9807127,30.6288224 from US 190 Business to J C Williams Road. 29.20 km, 367 points. The turn is west of central Bush. No repeated edges or U-turns on either revised ride in either direction.

Both final alignments follow signed state highways and reverse exactly. No duplicate flags in either direction against 596 tracks at 350 m. Maximum snaps 1.91 m and 1.35 m respectively. Terrain checks passed for 84 and 118 samples. Check Louisiana 511 before departure.

- [Horseshoe Lake Road](../louisiana-horsela.json) uses the [rider account][monroe] for the bends and rough pavement. The Sterlington sign illustrates the destination. The [Black Bayou Lake refuge](https://www.fws.gov/locations/black-bayou-lake-national-wildlife-refuge) photo is identified as off-route near US 165. No refuge paths or gravel levee tracks are included.
- [Covington to LA 40](../louisiana-bushla.json) uses the western LA 40 turn near Bush. The [guide][la] describes the wider Northshore region. The park and house photos show nearby Covington. Neither is a waypoint.

## Pierre Part, River Road and Vivian · December 26, 2026

Use the ordered anchors in the linked files with OSRM driving, full polyline5 and steps. Compare FHWA HPMS state 22 samples with OpenStreetMap junctions. The northern Louisiana query reached the feature limit, so the samples alone do not establish highway continuity.

- [White Castle to Morgan City](../louisiana-grandla.json) follows the [rider account][swamp] through Pierre Part. Ending at the divided US 90 approach introduced an 88 m return segment on US 90 Business. End at Victor II Boulevard instead. Both directions stay on LA 69 and LA 70 and reverse exactly over 822 points, 61.95 km, zero snap. See [DOTD monitoring near Bayou Corne](https://wwwapps.dotd.la.gov/administration/public_info/projects/home.aspx?key=47) for the heavy truck warning.
- [LA 415](../louisiana-leveela.json) covers the paved rural portion of the [guide ride][la] from LA 413 to LA 986. It ends north of Port Allen and does not cross the Mississippi into Baton Rouge. Junction anchors on LA 982 and LA 620 caused 16 repeated edges. Interior highway anchors removed both excursions. Exact reversal over 414 points, 34.25 km, maximum snap 2.16 m.
- [Vivian to Homer](../louisiana-boomla.json) follows LA 2 through the [byway towns](https://boomorbustbyway.com/tour-the-towns/) and continues to the US 79 bypass junction. The initial LA 2 Spur and LA 160 detours caused 27 repeated edges. The revised line stays on LA 2 including signed concurrencies. Forward 933 vertices and reverse 936, each 100.19 km with separate return geometry. Maximum snap 1.49 m. The [Plain Dealing crossing work](https://wwwapps.dotd.la.gov/administration/announcements/announcement.aspx?key=53030) was scheduled for October 26–28.

No repeated edges, U-turns or duplicate flags against 598 tracks at 350 m in either direction. Terrain grade checks passed on 249, 138 and 402 samples respectively. Check Louisiana 511 before riding. Historic and downtown photos illustrate the area without promising site access.

## Kisatchie trail geometry · December 26, 2026

Query the [USFS motor vehicle trail layer](https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_02/MapServer/2) in EPSG 4326 with envelope -93.5,30.9,-92.35,32.3. Seven features returned without truncation. The following are research holds. Motorcycle designations do not establish current conditions. Check posted orders and the Forest Service OHV hotline (318-473-7069).

- [Hickman][living]. Both 1005 and 1004 designate motorcycles January–December. The 1,161-point 1005 line has endpoints 1.93 km apart. Both match Little Creek (1004) exactly on its 3,207-vertex path at zero-based indices 668 and 963 respectively. Following 1005 then 1004 indices 962 down through 668 gives 1,456 points with only the start repeated. The estimate of 12.84 miles differs from the leaflet's 12.5. Check the shared section, yellow markings, staging off LA 3130, travel direction and wet-weather status before publishing.
- [Boy Scout][claiborne]. Trail 2011 permits motorcycles January–December. The 22 parts have eight ends more than a meter from any other end. Check junctions against Woodworth and North before assembling a loop.
- [Sandstone][sand]. Trail 3007 has motorcycle dates May 1–December 31 and one 33.361-mile line with endpoints about 6.46 km apart. Resolve the leaflet's different seasonal dates and isolate North Loop and Lotus Camp access. Do not draw a direct connector.

## Chicot Park Road · December 26, 2026

[Rank 9](../louisiana-chicotla.json) follows the [motorcycle guide][la] through Turkey Creek, Ville Platte and Washington. The original US 167 anchor caused a U-turn. Dropping the town anchor introduced a shortcut through Chemin Lincoln Estate. Use the LA 3042 junction at -92.283493,30.692108 to retain the divided through roads and the separate North Thompson Street return. The [park bridge notice](https://wwwapps.dotd.la.gov/administration/announcements/announcement.aspx?key=38885) lists LA 106 and LA 3042 as the detour. This track follows those roads and does not enter the park.

[Onyx Road](https://www.openstreetmap.org/way/12641892) is mapped unpaved from -92.449733,30.935540 to -92.404370,30.941984. The OSRM step between these points is 4.795 km. FHWA HPMS state 22 lists the local road names but has null surface codes on these connectors. Use mixed surface and avoid an unsupported paved percentage. The Lake Chicot photo shows an off-route park view. The Washington photo shows the finish.

Full OSRM polyline5 forward 90.43 km and reverse 90.61 km. Maximum snap 3.26 m. No repeated edges, U-turns or duplicate flags against 601 tracks at 350 m. All 363 elevation samples passed grade screening.

## Avery Island Road alternatives · December 26, 2026

Rank 15 stays on hold. The first Rynella return reused 29 edges. A 19.25 km alternative via Hayes Road, Lee Station Road and LA 14 avoided the gate with no repeated edges. The [parish flood notice](https://iberiaparishgovernment.com/road-closures-due-to-rainfall/) named Hayes Road in June 2025. Verify reopening before using this option. A short loop from Creighton Broussard Road via LA 329, Rynella Road and Derouen Road reversed exactly (6.16 km, 75 points) but omits the New Iberia approach. FHWA HPMS lists all five local roads without surface codes.
