# RM-004 · Arkansas motorcycle access review · 2026-12-25

**Hold both routes.** The [Forest Service motor vehicle map][mv] designates both features for motorcycle use January 1 through December 31. Neither record establishes permitted travel direction, an uninterrupted route from parking or current freedom from temporary closures. Keep both out of navigation and automatic reversal until those checks pass.

## Mill Creek Blue Loop · 2508

- **Designation.** The MVUM shows a year-round special designation with motorcycles explicitly open. Its 6,608 vertices cover 26.131 GIS miles. The [national trail inventory][tr] splits the same numbered trail into 12.335 and 13.796 GIS miles on native material. These lengths add to the map length. Do not count either inventory segment twice.
- **Access gap.** The mapped ends at 35.761936, -93.861892 and 35.762320, -93.859977 are approximately 179 m apart. The loop name does not prove a closed track. The [recreation site inventory][sites] places staging at 35.763148, -93.861221, about 94 m from the nearest mapped trail vertex. No straight-line links approved.
- **Approach.** The site inventory directs visitors from Combs south on gravel FS 1007 for four miles, then southeast on FS 1509 for half a mile. [Road records][millroads] restrict 1509 to highway-legal vehicles. Do not use it as an unplated dirt bike connector. Nearby 95479B and 95479D list motorcycle access, but a continuous legal link through either remains unverified.
- **Operations.** The December 2 site record lists reduced services due to insufficient resources. The [recreation listing][rec] prohibits camping at the trailhead and flags helmet, spark arrester and muffler enforcement. It describes rough gravel, rock and unsurfaced stretches. The [2026 fee schedule][fees] lists $3 per vehicle per day or $30 annually and no special recreation permit fee.
- **Resolve with Boston Mountain Ranger District, 479-667-2191.** Confirm current orders, any clockwise or counterclockwise requirement, limits under the special designation, legal access from parking and the precise missing connection. Check the [trail map][millmap] against signage.

## Brock Creek #20 · 2331

- **Designation.** The MVUM lists year-round motorcycle access. The trail inventory shows native material. This 97-vertex segment measures 0.498 GIS miles. The much larger Brock Creek network is a separate extent. Do not describe #20 alone as a loop.
- **Junctions.** The end at 35.489440, -92.814566 coincides with a #40 vertex. The other end at 35.491038, -92.807722 lies about 110 m from the nearest #41 vertex. Proximity does not establish a legal connection. [Nearby FS 1334 and 93023V][brockroads] require highway-legal vehicles. The [site rules][rec] prohibit cross-country travel.
- **Staging conflict.** The December 2 [site inventory][sites] lists Zing, Mountain Man and Austin open. It places Zing at 35.510618, -92.817227, about 5 m from a #40 vertex. The [recreation listing][rec] uses 35.510618, -92.826227, about 815 m farther west. Confirm the lot before publishing either pin. Mountain Man at 35.529918, -92.839323 and Austin at 35.536206, -92.803724 agree across both datasets. Neither establishes a route to #20. The campground has a separate reduced-services record.
- **Resolve with Big Piney Ranger District, 479-284-3150.** The [2026 schedule][fees] lists Brock Creek OHV use as free with no special recreation permit fee. Check any new orders and the [trail map][brockmap], including whether #40 connects from Zing in a permitted direction, whether #20 is one-way and where a rider can legally exit. Hold as a segment until a complete ride is demonstrated.

## Evidence limits

[Forest alerts](https://www.fs.usda.gov/r08/ozark-stfrancis/alerts), the [Mill Creek page](https://www.fs.usda.gov/r08/ozark-stfrancis/recreation/mill-creek-trail) and both linked trail PDFs returned HTTP 403 during review. No live closure clearance or posted direction confirmed. The agency inventory timestamps predate this review. The [MVUM layer description](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/2) distinguishes legal seasons from conditions. GIS point order supplies no proof of travel direction. Distances above compare coordinates to vertices, not traversable paths. Check current state equipment and registration obligations separately. No district contact made.

[mv]: https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/2/query?where=motorcycle%3D%27open%27&geometry=-93.96,35.41,-92.74,35.85&geometryType=esriGeometryEnvelope&inSR=4326&outFields=id,name,motorcycle,motorcycle_datesopen,gis_miles,mvum_symbol_name&outSR=4326&f=json
[tr]: https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer/0/query?where=trail_no%20in%20%28%272508%27,%272331%27%29&geometry=-93.96,35.41,-92.74,35.85&geometryType=esriGeometryEnvelope&inSR=4326&outFields=*&returnGeometry=false&f=json
[sites]: https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0/query?where=1%3D1&geometry=-93.96,35.41,-92.74,35.85&geometryType=esriGeometryEnvelope&inSR=4326&outFields=*&returnGeometry=false&f=json
[rec]: https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_RecreationOpportunities_01/MapServer/0/query?where=1%3D1&geometry=-93.96,35.41,-92.74,35.85&geometryType=esriGeometryEnvelope&inSR=4326&outFields=*&returnGeometry=false&f=json
[millroads]: https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/1/query?where=1%3D1&geometry=-93.864,35.759,-93.858,35.765&geometryType=esriGeometryEnvelope&inSR=4326&outFields=*&outSR=4326&f=json
[brockroads]: https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/1/query?where=1%3D1&geometry=-92.817,35.488,-92.805,35.493&geometryType=esriGeometryEnvelope&inSR=4326&outFields=*&outSR=4326&f=json
[fees]: https://www.fs.usda.gov/media/260123
[millmap]: https://www.fs.usda.gov/Internet/FSE_DOCUMENTS/fseprd1221091.pdf
[brockmap]: https://www.fs.usda.gov/Internet/FSE_DOCUMENTS/fseprd632599.pdf

## Junction review · December 26

Run the read-only [Mill Creek identity pair](mill-creek-road.json) against the [MVUM roads][millroads] and [trails][mv] from the repository root.

```sh
node scripts/catalog-mvum.mjs --road-link docs/catalog/research/mill-creek-road.json
```

- **Mill Creek 2508.** Fisher Road 95479B (control 6028010318) is an existing native-material Forest Service road with a yearlong special designation and explicit motorcycle dates. Its vertex 0 coincides with the trail start. Vertex 61 is 0.484 m from the end. Both intersections are unique at polyline5 precision. Following the road vertices measures 259.23 m, compared with a 178 m straight line. These are zero-based indices. The tool leaves the discrepancy visible, produces no navigable track and rejects highway-only roads such as 1509. Confirm the special conditions, direction, current orders and parking access before connecting anything.
- **Brock Creek 2331.** The end coincides with #40 (2319). No neighboring feature in the local road and trail queries supplied a matching start vertex within 2 m. The Zing location discrepancy remains unresolved.
- **Black Oak Ridge 2305B.** The start coincides with 2305 (control 5033.006571) and the end with 2328 (control 55898010602). Both list yearlong motorcycle designations. These are trail junctions, not evidence of staging or a complete loop. [Order 08-10-03-22-139](https://www.fs.usda.gov/sites/nfs/files/r08/ozark-stfrancis/publication/alerts/08-10-03-22-139%20Moccasin%20Gap%202022%20Order%20signed%20with%20map.pdf) addresses horses and pack animals in the horse camp. It does not establish current motorcycle access.

All three remain withheld from publication. No closures were cleared and no staging links were added.

## Interior return review · December 26

The road-link command above now checks both trail endpoints against all interior vertices at least 100 m away along the track and within 2 m geographically. These are screening thresholds. It reports multiple matches without snapping points or inferring connectivity.

**Mill Creek.** The live query found exactly one candidate. The last trail vertex is 0.484 m from **trail vertex 61** as well as road vertex 61. The trail itself measures 259.234 m to that junction and another 41,404.030 m to the end. The apparent missing connection may be a return along the initial approach. Ask the district whether riders should retrace the approach and whether the lot has an authorized entrance to it. Do not append a new trail or assume identical road geometry from equal lengths. The two 62-point prefixes differ by up to 8 m at corresponding indices.

**Parking and Brock Creek.** Checked perpendicular distances to individual line segments, clamping projections to segment endpoints in local metric coordinates. The Mill Creek site point is about 25 m from 1509 but 94 m from the blue trail. The two Zing locations fall about 2 m and 731 m respectively from #40 in the [local trail extract][mv]. This favors the site inventory for further investigation only. At the start of #20 the nearest segment of Liberty Springs 1334 is about 50 m away and #41 remains 109 m away. Sparse vertices do not account for the gap. No cross-country link, parking pin or automatic reversal approved.
