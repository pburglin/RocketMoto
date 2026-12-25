# Reviewed route candidates

These files contain proposed additions only. Keep production counts tied to inserted IDs. Never apply historical draft SQL.

## Mountain City Highway · Nevada

[Candidate and photo credits](nevadasr225.json) reviewed 2026-12-24. Ride from Elko to Owyhee. The [NDOT milepost description](https://www.dot.nv.gov/Home/Components/News/News/7584/16?cftype=News) places the highway start at Idaho Street and describes the reservoir segment. The [motorcycle route report](https://www.bestbikingroads.com/motorcycle-roads/united-states/nevada/ride/nv-225-elko-owyhee) supports Owyhee as a destination. The state line lies farther north. Check conditions on [Nevada 511](https://www.nvroads.com/) before riding.

The original start included 1.16 km of business highway. Snapping directly to the junction added a local detour. Starting on the northbound carriageway and using three intermediate points yielded only SR 225 in the driving steps. OSRM estimated 154.87 km and 144 minutes without stops. The track is calculated, with no claim of field verification. Routing data © [OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright).

Compare the decoded route every 100 m with the nearest line segment in [NDOT's route layer](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1), RouteID 43EL, output SR 4326. All 1,550 samples were within 17 m. The public title and endpoint check passed. Comparing with all 359 live polylines using catalog-corridors found no shared corridor. Visually checked both subjects. Commons metadata confirmed [Jrmichae's highway photograph](https://commons.wikimedia.org/wiki/File:Mountain_City_Highway_(225)_Double_Rainbow.JPG) under CC BY-SA 4.0 and [Famartin's reservoir photograph](https://commons.wikimedia.org/wiki/File:2013-06-16_12_46_26_View_southeast_across_Wild_Horse_Reservoir_in_Nevada.jpg) under CC BY-SA 3.0.

Recheck before release. Compare the returned polyline against the reviewed cache and inspect any change.

```sh
node scripts/catalog-public.mjs --out /tmp/current-catalog.json
node scripts/catalog-validate-candidates.mjs --input docs/catalog/nevadasr225.json --reconcile /tmp/current-catalog.json --out /tmp/checked-sr225.json --live-osrm --live-commons
```

## Import and recovery

Generate a new SQL file outside the repository. Supply the authorized catalog account UUID locally. Never substitute an arbitrary rider or the synthetic test owner.

```sh
node scripts/build-catalog-import.mjs --input docs/catalog/nevadasr225.json --owner "$CATALOG_OWNER_UUID" --out /tmp/review-sr225.sql
```

Review the generated insert-only transaction and verify the target project, account and current backup. For a dry run change the final commit to rollback in a separate copy. Check that one new route, one stage, one road cache, three tags and two photos are expected. A duplicate should add zero rows. Roll back on unexpected results. After commit, record the new route ID locally. If recovery is necessary, first check for saves, comments and other rider activity. Avoid cascading deletion. Use the backup and a reviewed correction specific to the recorded ID, preserving any new interactions. Verify the direct link, map, photo credits, GPX and Explore before counting a live addition.

## Other proposals held for review

The December 24 OSRM pass reported U-turn maneuvers in Markagunt High Plateau, Patchwork Parkway, La Sal Mountain Loop Road, Coal Creek Canyon, Grand Mesa Scenic Byway, Unaweep-Tabeguache Scenic Byway (two), Frontier Pathways and Deckers Run. Inspect each turn against the intended road before using it. The June Lake proposal includes Parker Lake Road and [Caltrans reports seasonal restrictions on SR 158](https://roads.dot.ca.gov/roadscell.php?roadnumber=158). Do not present that draft as an open through ride.
