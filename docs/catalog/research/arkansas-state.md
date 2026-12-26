# RM-001 · Arkansas motorcycle shortlist

15 candidates for review, including three designated motorcycle trails. Rank favors distinctive roads, strong access evidence and geographic variety. AR 309 and AR 154 published and verified.

[Arkansas Tourism’s motorcycle guide](https://www.arkansas.com/experiences/discover/all-experiences/motorcycling) supplies the road selections and linked maps. Proposed paved sections below often shorten a larger tour. Check each against the linked map before tracing. Never transfer whole-tour mileage or duration to a section.

| Rank | Ride and evidence | Proposed endpoints and alignment | Specific check before import |
| --- | --- | --- | --- |
| 1 | [Pig Trail](https://drive.google.com/open?id=1VXHC_VFRL9Pv1Q2JGswRemzHkB8yqH_S) | Ozark to Brashears via AR 23 | Retain the Mulberry River crossing. Exclude the Oark spur. |
| 2 | [Talimena ridge](https://drive.google.com/open?id=1ioCdRiq0uM2C44qHPqgxQvM5j0U) | Mena to Queen Wilhelmina State Park via AR 88 | Check ridge closures and legal parking before the Oklahoma border. |
| 3 | [Push Mountain](https://drive.google.com/open?id=15WleHpxTVrmCcYp3XcDczL3WBmY) | AR 14 junction near Big Flat to Norfork via AR 341 and AR 5 | Use only the contiguous southern section of AR 341. See the Norfork extension below. |
| 4 | Mill Creek Blue Loop · USFS 2508 | 35.761936, -93.861892 to 35.762320, -93.859977 | Endpoints differ. Resolve the short link to staging without closing the gap automatically. |
| 5 | [Mount Magazine](https://drive.google.com/open?id=1exB12f1V3gKkI4p0lr7PWOpfzzk7u3Ec) | Paris to Havana via AR 309 | Check park through road and avoid lodge driveways. |
| 6 | [Scenic 7](https://drive.google.com/open?id=1MrdAQEjTA5G92WKFa-RgMWn7RyU) | Harrison to Jasper via AR 7 and Pruitt | Verify the Buffalo River bridge approach and compare with Grand Canyon tours. |
| 7 | Brock Creek #20 · USFS 2331 | 35.491038, -92.807722 to 35.489440, -92.814566 | Identify legal approach from staging and check connected trail numbers and stream crossings. |
| 8 | [Petit Jean Mountain](https://drive.google.com/open?id=143BS2i_TDuyYFGonn8yM6tZ0PTW5CMFy) | Oppelo to Centerville via AR 154 | Check west descent and exclude hiking access paths. |
| 9 | [Scenic 71](https://drive.google.com/open?id=1Yvw7Sc8cd60d2aMjq4jz-BrTlrE1P9M5) | Alma to West Fork via US 71 and Artist Point | Reject I-49 substitutions. |
| 10 | Moccasin Gap Black Oak Ridge Loop · USFS 2305B | 35.552446, -93.094241 to 35.553928, -93.084938 | Confirm junctions with other designated trails. The mapped feature alone does not close. |
| 11 | [Crowley’s Ridge](https://drive.google.com/open?id=1ngjRPbWulWeOA2XyVLbi_TugSt7V9Dph) | Jonesboro to Crowley’s Ridge State Park via AR 141 and Lake Frierson | Check signed byway turns and park entrance. |
| 12 | [Peel Ferry approach](https://drive.google.com/open?id=1dfaOVm2J3Wk2_g6OUvaUauEtkNf2Fso5) | Yellville to the south ferry landing via AR 14 and AR 125 | Verify turnaround space and ferry service. End GPX on land. |
| 13 | [Spring River to Greers Ferry Lake](https://drive.google.com/open?id=1jdw7GAtGwQlEFMOthXEYozge4Ak) | Hardy to AR 16 near Shirley via the foothills | Reconcile map turns and lake endpoint. Check overlap with Push Mountain. |
| 14 | [Diamond Run](https://drive.google.com/open?id=1ZiUB4supIbfiA7tlPmO2R9jWonS8zESF) | Murfreesboro to Historic Washington State Park via Nashville | Verify paved side trip and public visitor parking. |
| 15 | [Great River Road](https://drive.google.com/open?id=178BrGsANHP3t-fDCAmqYGAGcg9oVr8VF) | Lake Village to AR 44 near Marianna | The linked map is titled Great River Off-Road Ride. Confirm surface, motorcycle access, levee restrictions and flood conditions before tracing. |

## Motorcycle designations and fees

The [Forest Service MVUM trail layer](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/2) lists motorcycle access separately from ATV use. The [feature query](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/2/query?where=id%20in%20%28%272308%27,%272508%27,%272331%27,%272305B%27%29&outFields=id,name,motorcycle,motorcycle_datesopen&outSR=4326&f=json) returned motorcycle=open and motorcycle_datesopen=01/01-12/31 for 2508, 2331 and 2305B. Coordinates above are first and last vertices in latitude, longitude order. They do not establish parking, legal direction, a complete loop or current conditions.

The [2026 Forest Service fee schedule](https://www.fs.usda.gov/media/260123) lists no special recreation permit fee for these uses.

- **Mill Creek** costs $3 per vehicle for day use or $30 annually. [RiderPlanet staging notes](https://www.riderplanet-usa.com/atv/trails/info/arkansas_08530/ride_8b75.htm) describe payment at the trailhead.
- **Brock Creek** lists free OHV use. [RiderPlanet](https://www.riderplanet-usa.com/atv/trails/info/arkansas_08949/ride_56d4.htm) describes mixed rock and water crossings across the network.
- **Moccasin Gap** charges $3 per OHV parking vehicle including one OHV pass. The trail fee is $3 per OHV. Verify additional units at the kiosk.

Before approval, check district orders, posted closures, trailhead access, state registration and equipment requirements, plate requirements on connectors and current fees. Preserve designated trail vertices and prevent road snapping. For every candidate, compare against live catalog geometry in both directions, confirm endpoints and surface independently, obtain two licensed photos with attribution and verify map, GPX, offline and navigation handoffs.

## Repeatable trail review

The number-only search also returned Colorado 2508. Use [the Arkansas identities](arkansas-mvum.json) with the administrative organization and route control number. Run from the repository root with Node 24.2 or later.

```sh
node scripts/catalog-mvum.mjs --live docs/catalog/research/arkansas-mvum.json
```

The read-only report preserves source order and measures consecutive vertices. It never adds connectors or generates import approval. December 25 results follow.

| Trail | Vertices | Measured km | Separation between ends |
| --- | ---: | ---: | ---: |
| Mill Creek 2508 | 6,608 | 41.66 | 178 m |
| Brock Creek 2331 | 97 | 0.81 | 645 m |
| Black Oak Ridge 2305B | 471 | 5.89 | 858 m |

See [access review](arkansas-access.md) for the first two. The third also needs verified staging, permitted direction, current restrictions and a complete itinerary. No photos cleared for any of these tracks. The [Moccasin Gap gallery](https://www.recreation.gov/camping/poi/10158788) shows staging without verified reuse terms or identification of the specific trail.

## Mainline checks

On 2026-12-26, compared OSRM driving traces against the [ARDOT on-system inventory](https://gis.ardot.gov/referenced/rest/services/SIR_TIS/Road_Inventory_OnSystem/FeatureServer/0). Query TypeRoad = 1 and AH_Route equal to the listed highway, in WGS84. Sample with scripts/audit-surface.mjs at about 20 m. SurfaceType 1 and 5 indicate asphalt and asphalt over asphalt, 3 indicates reinforced concrete. Inventory describes construction, not current road conditions or closures.

| Section | Start → finish (latitude, longitude) | Distance | Vertices | Surface samples by code | Maximum offset |
| --- | --- | ---: | ---: | --- | ---: |
| AR 341 | 36.010795, -92.342517 → 36.219862, -92.284051 | 41.938 km | 1,015 | 1 × 30, 3 × 13, 5 × 2,056 | 5.40 m |
| AR 309 | 35.277077, -93.730623 → 35.110095, -93.530265 | 43.128 km | 1,081 | 1 × 972, 5 × 1,185 | 5.62 m |
| AR 154 | 35.101229, -92.767653 → 35.112811, -93.169002 | 44.100 km | 908 | 5 × 2,204 | 3.62 m |

All three reverse traces matched point for point. No corridor flags against 472 full public tracks at 350 m tolerance. [ARDOT’s motorcycle feature](https://ardot.gov/wp-content/uploads/2020/10/ARHighwaysMagazine_May2016_web_spreads.pdf) and the inventory support ending Push Mountain at AR 5. Do not join the detached northern section. End Petit Jean at AR 7 in Centerville, before the AR 28 junction. Mount Magazine has a 20.245 km reverse instruction without a route number despite matching geometry. The reverse instruction starts on South Main Street at AR 10 in Havana and changes name straight ahead. ARDOT confirms the junction and continuous AR 309 alignment. The [Paris to Havana motorcycle ride](https://www.motorcycleroads.com/motorcycle-roads/arkansas/from-paris-and-havana-on-the-309) starts farther into Paris. This track begins at AR 109. The [Mena loop](https://www.motowhere.com/maps/route/Mena-Arkansas-Loop) confirms the Oppelo to Centerville section.

Reviewed four Commons landscapes and their licenses for AR 309 and AR 154. Both terrain profiles passed diagnostics with 174 and 178 samples respectively. The initial Push Mountain proposal lacked photos. The two geotagged results within 1 km showed a plant and a nearby bridge without a confirmed connection to the ride.

## Second mainline review

Applied the same ARDOT main lane and surface checks to three more proposed sections. Each OSRM return matched the forward vertices in reverse order. No corridor flags against 474 public tracks. Each candidate passed live routing and Commons checks with two visually reviewed landscape images.

| Ride and motorcycle evidence | Endpoints (latitude, longitude) | Vertices | Surface samples by code | Maximum offset |
| --- | --- | ---: | --- | ---: |
| [Pig Trail](https://www.motorcycleroads.com/motorcycle-roads/arkansas/arkansas-pig-trail-arkansas-23) | 35.489093, -93.843354 → 35.811490, -93.795087 | 1,314 | 1 × 335, 5 × 1,885 | 6.79 m |
| [Scenic 7](https://www.motorcycleroads.com/motorcycle-roads/arkansas/goblin-trail) | 36.219016, -93.115064 → 36.010892, -93.183880 | 770 | 1 × 1, 5 × 1,431 | 14.84 m |
| [Talimena](https://www.motorcycleroads.com/motorcycle-roads/arkansas/talimena-national-scenic-byway) | 34.583086, -94.235410 → 34.685878, -94.373490 | 763 | 5 × 1,027 | 3.54 m |

Pig Trail ends about 66 m before AR 16 to avoid asymmetric junction routing. Its historic bridge photo documents Turner Bend and does not identify the current crossing. Scenic 7 follows only the return leg described in the Goblin Trail directions, ridden southbound from AR 43 to AR 74. The mountain panorama is beyond Jasper and labeled accordingly. Talimena ends at the park access junction rather than continuing to Oklahoma. Terrain diagnostics retained 179, 116 and 84 samples respectively.

## Boston Mountains and Crowley’s Ridge

Compared three additional routes with 477 public geometries. No corridor flags. The two releases below have exact reverse traces, four reviewed Commons photos and terrain profiles of 223 and 99 samples respectively.

- [Boston Mountains](https://www.motorcycleroads.com/motorcycle-roads/arkansas/boston-mountains-scenic-drive). Use the southern AR 282 junction north of Alma through West Fork at AR 170. Reject the faster I-49 trace, the AR 74 spur and the divided highway U-turn near I-40. All 1,011 vertices follow US 71. ARDOT surface samples include 1,882 code 5 and 897 code 6 (asphalt over concrete), maximum offset 4.55 m.
- [Crowley’s Ridge](https://www.bestbikingroads.com/motorcycle-roads/united-states/arkansas/ride/141-jonesboro-crowley-s-ridge). Stay on AR 141 between AR 91 and the northern AR 168 junction. Both photos show nearby state park facilities outside the track. All 509 vertices match in reverse. ARDOT samples include 1,225 code 5 and three code 6, maximum offset 7.15 m.
- Rejected the initial Peel Ferry trace. Removing a misplaced via eliminated a backtrack on AR 14. The 39.85 km approach matches in reverse with 1,030 vertices. One of 1,995 samples exceeded 25 m from the inventory near the AR 14 / AR 125 junction (36.361490, -92.785350). See the corrected route below. Do not extend the road trace across the lake.

## Peel Ferry approach

The [motorcycle ride](https://motorcycleroads.com/motorcycle-roads/arkansas/highway-125) extends beyond Bull Shoals Lake. This version ends at the [Highway 125 Park access road](https://www.recreation.gov/camping/poi/232603), about half a kilometre before the landing. The park entrance is a navigation endpoint. No stopping, turnaround or ferry availability is assumed there. Riders must follow signs for parking. Neither the ramp nor the crossing is part of the GPX.

Reviewed the junction and south landing against [Esri World Imagery](https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer). The rejected trace cut across a side lane at the triangular junction. Pin the main intersection at 36.361138, -92.786101, retain the Summit approach to avoid a US 62 shortcut and end at 36.490248, -92.778171. Both OSRM directions matched exactly across 1,133 vertices on AR 14 and AR 125 with no U-turns. All 2,185 ARDOT samples were asphalt (2,026 type 1 and 159 type 5) within 4.55 m of a main lane. No corridor flags against 479 public routes. Terrain retained 176 samples. Two Semipaw images of the lake and cove passed visual and CC BY 3.0 checks.

## Push Mountain and Norfork

The [motorcycle route](https://motorcycleroads.com/motorcycle-roads/arkansas/push-mountain-road) follows the contiguous southern section of AR 341. Extend it 1.11 km south on AR 5 to the [Jacob Wolf House Historic Site](https://www.arkansasheritage.com/arkansas-preservation/properties/jacob-wolf-house). The final pin at 36.210509, -92.286572 stays on the highway. Removed a 7.6 m driveway stub. The historic North Fork Bridge photograph belongs to this added stretch, distinct from the White River crossing on AR 341. Both crossings and the site approach were checked against Esri World Imagery.

Both OSRM directions matched across 1,037 vertices. All 2,154 samples fell within 5.44 m of ARDOT main lanes (30 asphalt, 21 reinforced concrete, 2,103 asphalt overlay). No corridor flags against 480 tracks. Terrain diagnostics retained 174 samples. Verified Skullrik’s house photo and Louise T. Taft’s historic bridge photo against Commons.

## Diamond Run side trip

The [Arkansas motorcycle guide](https://www.arkansas.com/experiences/discover/all-experiences/motorcycling) links the [Diamond Run map](https://drive.google.com/open?id=1ZiUB4supIbfiA7tlPmO2R9jWonS8zESF&usp=sharing). Both import checks recognize only that specific Drive link as motorcycle evidence. The 49.86 km ride covers the Washington side trip from Murfreesboro via Nashville and Ozan. Of 585 independently routed vertices, 582 fell within 25 m of the published tour. The final three extend to the US 278 / AR 195 junction documented by the [state park guide](https://www.arkansasstateparks.com/sites/default/files/2025-10/oldwashgroupguide.pdf), at most 77 m beyond the mapped turn. The track stops on the public road. Follow posted directions for visitor parking.

Both directions matched vertex for vertex. ARDOT AR 27 and US 278 main lanes covered all 2,496 samples within 5.03 m (9 asphalt, 11 reinforced concrete and 2,476 asphalt overlay). No corridor flags against 481 public rides. Verified 201 terrain samples and two Valis55 Commons photos of the Royston House and Pike County Courthouse.

## Spring River to Greers Ferry Lake

The [motorcycle guide](https://www.arkansas.com/experiences/discover/all-experiences/motorcycling) links the [Hardy to Shirley tour](https://drive.google.com/open?id=1jdw7GAtGwQlEFMOthXEYozge4Ak&usp=sharing). Only reviewed map URLs qualify as Drive evidence. An initial automatic trace retraced US 63. Another used Larkin Road and County Road 15. Retained the Mammoth Spring, AR 289, AR 56 and Brockwell pins to stay on the highway. Of 3,992 outbound vertices, 3,902 were within 25 m of the guide map. The largest deviation (803 m) occurs in Mountain View where the ride stays on the numbered route.

- Outbound 228.05 km, 230 minutes. Of 11,404 samples, one exceeded 25 m from ARDOT main lanes. The 30.94 m offset at 36.236149, -91.600128 follows the paved turn lane to US 167 at Ash Flat.
- Return 227.99 km, 230 minutes, 3,999 vertices. All 11,401 samples within 25 m of ARDOT main lanes. Checked separate lanes at Hardy, Ash Flat and Brockwell against [Esri imagery](https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer). Use the separately routed return for GPX.
- No corridor flags against 482 live tracks. Verified 914 terrain samples and licensed landscape images of Greers Ferry Lake and the AR 289 bridge over English Creek.

## Great River Road review

The tourism page links a map titled [Great River Off-Road Ride](https://drive.google.com/open?id=178BrGsANHP3t-fDCAmqYGAGcg9oVr8VF). A first screen found long runs beyond 60 m of state highway main lanes near the start and finish. Do not infer motorcycle access or surface from the tour title. Verify local roads and land manager restrictions before import.

### St. Francis National Forest section

Use the [Mississippi River State Park road map](https://www.arkansas.com/sites/default/files/2025-12/14b5ac75fa1022313dd1f369dd83c407_MRSPMap2022.pdf) and [ARDOT statewide road inventory](https://gis.ardot.gov/referenced/rest/services/TPP_GISMapping/ARNOLD_Linear/FeatureServer/0). The state highway layer alone omits county roads. The statewide inventory confirms Phillips 217, Lee 217 and Lee 221 to AR 44. OSRM calls the final county stretch Lee 239. Follow the state park map to Bear Creek Lake. The route excludes the tourism map’s northern detour through Whiteside Hollow, where continuity to Lee 225 remains unverified. It also excludes the southern levee sections and all forest spurs.

The street-legal motorcycle route starts at AR 242 and ends at AR 44 and Lee 225. Both directions matched across 979 vertices after removing a forced U-turn near Bear Creek. No overlap flags against 483 public rides. All 1,659 samples were within 22.50 m of inventory geometry, including 726 paved and 933 unpaved. Rounded shares are 44% and 56%. ARDOT does not distinguish gravel from dirt in this field. No current conditions or flood clearance inferred. Reviewed 134 elevation samples and two nearby Commons landscape photos, labeled as outside the track.
