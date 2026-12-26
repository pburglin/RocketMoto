# Reviewed route candidates

These reviewed inputs include published routes. Check the current public index before selecting unpublished candidates. Keep production counts tied to inserted IDs. Never apply historical draft SQL.

## Mountain City Highway · Nevada

[Candidate and photo credits](nevadasr225.json) reviewed 2026-12-24. Ride from Elko to Owyhee. The [NDOT milepost description](https://www.dot.nv.gov/Home/Components/News/News/7584/16?cftype=News) places the highway start at Idaho Street and describes the reservoir segment. The [motorcycle route report](https://www.bestbikingroads.com/motorcycle-roads/united-states/nevada/ride/nv-225-elko-owyhee) supports Owyhee as a destination. The state line lies farther north. Check conditions on [Nevada 511](https://www.nvroads.com/) before riding.

The original start included 1.16 km of business highway. Snapping directly to the junction added a local detour. Starting on the northbound carriageway and using three intermediate points yielded only SR 225 in the driving steps. OSRM estimated 154.87 km and 144 minutes without stops. The track is calculated, with no claim of field verification. Routing data © [OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright).

Compare the decoded route every 100 m with the nearest line segment in [NDOT's route layer](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1), RouteID 43EL, output SR 4326. All 1,550 samples were within 17 m. The public title and endpoint check passed. Comparing with all 359 live polylines using catalog-corridors found no shared corridor. Visually checked both subjects. Commons metadata confirmed [Jrmichae's highway photograph](https://commons.wikimedia.org/wiki/File:Mountain_City_Highway_(225)_Double_Rainbow.JPG) under CC BY-SA 4.0 and [Famartin's reservoir photograph](https://commons.wikimedia.org/wiki/File:2013-06-16_12_46_26_View_southeast_across_Wild_Horse_Reservoir_in_Nevada.jpg) under CC BY-SA 3.0.

Recheck before release. Compare the returned polyline against the reviewed cache and inspect any change.

```sh
node scripts/catalog-public.mjs --out /tmp/current-catalog.json
node scripts/catalog-validate-candidates.mjs --input docs/catalog/nevadasr225.json --reconcile /tmp/current-catalog.json --out /tmp/checked-sr225.json --live-osrm --live-commons
```

## Multi-road checks and publication holds

For domestic itineraries written as a slash-separated list of recognized highway references, every named highway must have positive matching mileage. At least 75% of the total distance must follow the listed roads. A segment carrying two numbers counts once. On December 24, 2026 the Copper Corridor Triangle matched AZ 177, AZ 77 and US 60 over 99.88% of its distance.

A non-null top-level `publicationHold` records why a candidate cannot ship. The validator reports `publication_hold` and the SQL generator independently refuses the row. See the [Big Lake review](../road-evidence.md#big-lake-corridor-review--december-24-2026-arizona).

## Import and recovery

Use the report from the preceding validation run for the same JSON batch. The CLI compares the parsed input digest, complete catalog index, ordered results, route geometry, metrics and Commons file identities. A warning, missing check or changed batch stops SQL generation. Resolve the cause and rerun validation. The digest detects accidental changes. It cannot authenticate the report or establish current road access.

Generate a new SQL file outside the repository. For pending batches use the verified contributor stored in local Git configuration. If this checkout lacks the setting, verify the authorized account before importing. Never substitute an arbitrary rider or the synthetic test owner.

```sh
CATALOG_OWNER_UUID="$(git config --local --get rocketmoto.catalogOwner)" || exit 1
node scripts/build-catalog-import.mjs --input docs/catalog/nevadasr225.json --report /tmp/checked-sr225.json --owner "$CATALOG_OWNER_UUID" --out /tmp/review-sr225.sql
```

Review the generated insert-only transaction and verify the target project, account and current backup. For a dry run change the final commit to rollback in a separate copy. Check that one new route, one stage, one road cache, three tags and two photos are expected. A duplicate should add zero rows. Roll back on unexpected results. After commit, record the new route ID locally. If recovery is necessary, first check for saves, comments and other rider activity. Avoid cascading deletion. Use the backup and a reviewed correction specific to the recorded ID, preserving any new interactions. Verify the direct link, map, photo credits, GPX and Explore before counting a live addition.

## Other proposals held for review

The December 24 OSRM pass reported U-turn maneuvers in Markagunt High Plateau, Patchwork Parkway, La Sal Mountain Loop Road, Coal Creek Canyon, Grand Mesa Scenic Byway, Unaweep-Tabeguache Scenic Byway (two), Frontier Pathways and Deckers Run. Inspect each turn against the intended road before using it. The June Lake proposal includes Parker Lake Road and [Caltrans reports seasonal restrictions on SR 158](https://roads.dot.ca.gov/roadscell.php?roadnumber=158). Do not present that draft as an open through ride.

## Five Nevada highways · December 24, 2026

[Reviewed batch](nevada-highways.json). Use the same recheck and generation commands with this input and fresh output filenames. Expect five routes, five stages, five caches, ten photos and fifteen tags on a clean run. No live additions counted.

Each OSRM driving result reported only the intended SR number. Compare each 100 m sample with the nearest [NDOT line](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) as above. The highway sections begin and end about 90 m inside the mapped limits to keep routing away from the crossing roads. These are calculated paths, not field surveys. Check current access separately. Sources describe the roads and do not guarantee fuel or services.

| Route and rider evidence | NDOT IDs | Distance | Samples | Largest offset | GPX points |
| --- | --- | ---: | ---: | ---: | ---: |
| [SR 278, Eureka to Carlin](https://ridermagazine.com/2024-yamaha-tracer-9-gt-review-road-test/) | 56EU, 56EL | 140.82 km | 1,410 | 9 m | 1,525 |
| [SR 305, Austin area to Battle Mountain](https://epubs.nsla.nv.gov/statepubs/epubs/31428003094758-2015.pdf#page=19) | 64LA | 140.94 km | 1,411 | 16 m | 651 |
| [SR 266, Lida Summit](https://ridermagazine.com/visiting-ghostly-towns-in-nevadas-esmeralda-county/) | 54ES | 64.73 km | 647 | 4 m | 625 |
| [SR 376, Big Smoky Valley](https://ridermagazine.com/2016-honda-africa-twin-dct-touring-review/) | 85NY, 85LA | 160.39 km | 1,606 | 12 m | 982 |
| [SR 140, Denio Junction](https://ridermagazine.com/road-test-2012-moto-guzzi-stelvio-ntx/) | 21HU | 176.98 km | 1,768 | 6 m | 1,017 |

The reverse screen placed all sampled NDOT points within 100 m of the corresponding track. Additional intermediate points resolved three long gaps on SR 305 and SR 140. Comparing all five with 359 public paths, SR 225 and each other found only short proximity near US 50. SR 278 approached the Austin–Ely ride for 350 m. SR 305 approached Fallon–Austin for 460 m and Carroll Summit for 540 m. None reached the 2 km review threshold. Each image has an individual Commons source and license link in the batch. All ten subjects were inspected.

Wilson Canyon remains on hold. The old proposal spends 17.12 km on SR 339. [NDOT](https://www.dot.nv.gov/Home/Components/News/News/7685/395) and [BLM](https://www.blm.gov/visit/wilson-canyon) identify SR 208 through the canyon. Verify the intended approach and a rider source before publication.

## Arizona highways · December 24, 2026

[Arizona batch](arizona-highways.json). Follow the same recheck and import procedure with a new filename. Expected first insert counts are three routes, three stages, three caches, six photos and nine tags. These are calculated tracks using OpenStreetMap data. Riding conditions and availability can change. Check [AZ511](https://az511.gov/) before departure.

Compared samples at 100 m intervals against the [ADOT state highway system](https://www.arcgis.com/home/item.html?id=981f821037564077b129ebcff2ddde89), using minimum distance to individual segments without joining disconnected features. These tests check mapped road proximity only.

| Rider reference | ADOT roads | Distance | Samples | Largest offset | GPX points |
| --- | --- | ---: | ---: | ---: | ---: |
| [Copper Corridor loop](https://www.motorcycleroads.com/motorcycle-roads/arizona/superior-winkleman-globe-triangle) | SR 177, SR 77, US 70 and US 60 | 147.25 km | 1,474 | 39 m | 2,641 |
| [Sonoita north](https://www.motorcycleroads.com/motorcycle-roads/arizona/arizona-state-route-83-from-sonoita-to-sahuarita-road) | SR 83 | 39.51 km | 396 | 5 m | 509 |
| [Kayenta toward Monument Valley](https://ridermagazine.com/riding-in-the-shadow-of-giants-monument-valley-by-motorcycle/) | US 163 | 37.15 km | 372 | 8 m | 262 |

The revised loop stays on US 60 through Globe instead of detouring onto Broad Street. Compared with all 359 public tracks, the loop is within the 350 m corridor screen of Salt River Canyon for 2.95 km around Globe. The Kayenta ride approaches the Four Corners route for 1.75 km before the highways diverge. The distinct destinations and remaining paths support separate listings. The Sonoita segment ends south of I-10. The Arizona US 163 ride ends before Utah and excludes the tribal park drive.

The former Ray Mine photo lacked attribution metadata. Replaced with the Apache Leap view by Marine 69-71. Inspected all six thumbnails. The JSON includes author, license and original Commons page per file. Repeat live validation returned identical polylines and six successful photo checks.

## France · December 24, 2026

[France batch](france-highways.json). Two calculated rides, each with one Commons photo, three tags, one stage and one road cache. Reuse the import procedure above with fresh filenames. They would bring France from 23 to 25 only if both are inserted and verified. The public title, endpoint and corridor checks found no duplicate among 359 public routes, the nine Arizona and Nevada proposals or each other.

- **Ardèche, D290.** Ride 36.55 km from Vallon-Pont-d’Arc toward Saint-Martin-d’Ardèche. The [rider account](https://www.bestbikingroads.com/motorcycle-roads/france/rhone-alpes-inc/tour/gorges-de-lardeche-ardeche) and [departmental visitor guide](https://www.ardeche-guide.com/equipement-loisir/route-touristique-des-gorges-de-lardeche-39923/) describe this road. Use [Ardèche road information](https://www.ardeche.fr/demarches/routes/je-suis-un-usager/jai-besoin-de-connaitre-les-conditions-de-circulation-en-ardeche/) for current restrictions.
- **Var, D559.** Ride the 17.62 km coastal section from Boulouris through Agay to Le Trayas. This is one section of [Estérel Côte d’Azur’s motorcycle itinerary](https://circuits.esterel-cotedazur.com/itineraire/moto-frejus-nice-par-le-bord-de-mer-retour-grasse/pdf/). Stay on the highway. Check [Var traffic information](https://var.fr/info-routes) before riding.

The two OSRM driving routes returned only D290 and D559 respectively. Comparison every 100 m against [IGN BD TOPO](https://www.data.gouv.fr/datasets/bd-topo-r) road segments found maximum offsets of 10 m over 366 samples and 3 m over 177 samples. The nearby features inspected were in service, non-private and marked open to light vehicles without a listed closure period. Static road inventory cannot rule out temporary restrictions.

Reproduce the road check using the IGN Géoplateforme WFS GetFeature endpoint at https://data.geopf.fr/wfs with type BDTOPO_V3:troncon_de_route, CRS:84, GeoJSON, and CQL filters on cpx_numero (D290 or D559) and insee_commune_gauche (prefix 07 or 83 respectively). Confirm a complete response before analyzing each features array. Data © IGN, BD TOPO, accessed December 2026, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).

Generate profile estimates from the matching IGN 3D road lines with the command below. Keep the input arrays local. The script skips features marked as missing height and requires a usable segment within 25 m. It interpolates height every 200 m and at the final endpoint. This sampling may miss short climbs. These are estimates, with no assurance of precise riding grades.

```sh
node scripts/catalog-ign-profile.mjs --input docs/catalog/france-highways.json --ign /tmp/rm46-290.json --ign /tmp/rm46-559.json --out /tmp/review-france.json
```

D290 yielded 184 samples and D559 yielded 90. Maximum offsets to height-bearing segments were 3.05 m and 2.47 m respectively. Rerunning on the reviewed batch with the same local road extracts produced identical JSON. [Pont d’Arc by Mboesch](https://commons.wikimedia.org/wiki/File:Ardeche-pont-d-arc.JPG) and [Corniche d’Or by Céréales Killer](https://commons.wikimedia.org/wiki/File:Corniche_d%E2%80%99or%2C_Esterel.jpg) were checked visually. Individual credit and license URLs are in the batch.

## Scotland · December 24, 2026

[Scottish batch](scotland-highways.json). Four GB rides, four stages, four road caches, four credited Commons photographs and twelve tags. Reuse the recheck and dry-run procedure above with this input and new output paths. The UK total stays at 21 until publication and verification.

Compared each calculated path at 100 m intervals with matching ROAD_UID features in the [Scottish trunk roads layer](https://services2.arcgis.com/fq3IIWzrdf1xBoPI/arcgis/rest/services/Trunk_Roads_Network/FeatureServer/2). Each driving result reported a single road number. These rides use sections of the linked motorcycle routes. Check [Traffic Scotland](https://www.traffic.gov.scot/) before departure. The static road layer and ride accounts do not establish current access.

| Rider reference | Route length | Samples | Maximum offset | GPX points |
| --- | ---: | ---: | ---: | ---: |
| [A86, Newtonmore to Spean Bridge](https://www.bestbikingroads.com/motorcycle-roads/united-kingdom/north-east-scotland/ride/a86-newtonmore-spean-bridge-loch-laggan) | 57.38 km | 573 | 11 m | 1,412 |
| [A87, Invergarry to Kyle of Lochalsh](https://www.bestbikingroads.com/motorcycle-roads/united-kingdom/highland-scotland/ride/a87-invergarry-kyle-of-lochalsh) | 78.19 km | 780 | 18 m | 1,852 |
| [A85, Tyndrum to Oban](https://www.bestbikingroads.com/motorcycle-roads/united-kingdom/north-east-scotland/ride/a85-tyndrum-oban) | 54.68 km | 546 | 11 m | 1,552 |
| [A835, Gorstan to Braemore Junction](https://www.bestbikingroads.com/motorcycle-roads/united-kingdom/highland-scotland/ride/a835-tore-ullapool-ledmore) | 28.57 km | 285 | 11 m | 377 |

Moving the shaping points onto through roads removed two U-turns from the A87 and one from the A85. The A835 starts north of the [Loch Garve works](https://www.traffic.gov.scot/travel-news/projects-and-events/a835-loch-garve-major-works-replace-retaining-wall) and finishes before the A832 turn at Braemore. Comparing with 359 public paths, eleven earlier proposals and one another found only 250 m of proximity to North Coast 500 West at the junction. All four image subjects were reviewed visually. The batch includes individual author, file and license links.

## Morocco · December 24, 2026

[Moroccan batch](morocco-highways.json). Follow the same review procedure with new filenames. Four routes, four stages, four caches, four credited photographs and twelve tags. These calculated tracks have rider and road references but no field survey. Check current restrictions locally. This check used the road references returned for individual driving steps, without an independent government centerline comparison.

| Segment and motorcycle reference | Routing result | GPX points | Photo distance |
| --- | --- | ---: | ---: |
| [Taliouine to Tazenakht](https://www.bestbikingroads.com/motorcycle-roads/morocco/moroccan-regions/ride/n10-taroudannt-ouarzazate) | RN10, 83.17 km | 1,029 | 347 m |
| [Igherm to Tata](https://www.bestbikingroads.com/motorcycle-roads/morocco/moroccan-regions/ride/irherm-tata) | RR116, 86.46 km | 3,264 | 413 m |
| [Middle Atlas via Timahdite](https://www.bestbikingroads.com/motorcycle-roads/morocco/moroccan-regions/ride/mid-atlas-to-the-southern-oasis) | RN13, 116.78 km | 1,866 | 224 m |
| [Tangier to Ksar es-Seghir](https://www.bestbikingroads.com/motorcycle-roads/morocco/moroccan-regions/ride/tangier-ceuta-el-hoceima) | RN16, 28.24 km | 862 | 42 m |

The Igherm route follows the shorter [RR116 corridor via the Tagmout area](https://www.marokko-erfahren.de/erleben/orte/igherm-antiatlas). The N13 ride starts beyond the N8 approach outside Azrou and includes 3.19 km mapped as RN13 and RN29. The coastal ride ends before the port approaches. No overlap surfaced against the 359 public paths, fifteen earlier proposals and other rides in the batch.

Distances measure the nearest track segment to each Commons geotag, rounded up to metres. They do not establish viewing direction or a legal stopping place. Inspect the subjects separately. The validator now flags a separation above 5 km for review and preserves missing positions as unknown. All four subjects were reviewed visually. Per-file attribution and license URLs are in the batch.

## Indonesia · December 24, 2026

`indonesia-highways.json` contains three point-to-point proposals with six stops each. The Lombok and Bintan drafts do not close a loop. The Sumatra track includes the elevated road.

| Ride | OSRM driving distance | GPX points |
| --- | ---: | ---: |
| [Pusuk Sembalun](https://sisparnas.kemenpar.go.id/p/101172) | 22.71 km | 1,237 |
| [Kelok Sembilan](https://disparpora.limapuluhkotakab.go.id/destinasi-wisata/kelok-sembilan) | 24.16 km | 842 |
| [Trikora coast](https://sisparnas.kemenpar.go.id/p/24837) | 34.35 km | 915 |

Reviewed three Commons photos and compared the routes against 359 public tracks, 19 earlier proposals and each other. No duplicate surfaced. Rider descriptions support the destinations. Driving estimates do not verify motorcycle access or current restrictions. Confirm local signage before riding.

## Turkey · December 24, 2026

[Two proposed rides](turkey-highways.json) replace the [research waypoints](../historical-review.md#turkey-corrections--december-24-2026) with complete import candidates. The [Safranbolu and Kastamonu ride description](https://www.youtube.com/watch?v=6UsEPorCp3s) names both towns. The [old Çeşme road ride description](https://www.youtube.com/watch?v=Y5DZ36WzeOA) describes using the old road toward Alaçatı. Only the indexed descriptions were reviewed. Neither verifies the complete alignment or current motorcycle access.

D030 covers 101.51 km with four stops. The old-town photo is 3,082 m from the track and labelled off-route. D300 covers 43.10 km with six stops. The harbour image is 101 m from the path. Both Commons images were visually inspected and carry CC BY 3.0 attribution. Confirm current restrictions before publication.

## Netherlands · December 24, 2026

[Three proposals](netherlands-highways.json) follow the [Dutch road audit](../historical-review.md#netherlands-road-audit--december-24-2026). [Suzuki’s riding guide](https://admin.prd.suzuki.nl/motoren/nieuws/de-mooiste-motorroutes-van-nederland/) identifies Driebergen and the Frisian cities of Franeker and Harlingen. [MotoPlus](https://www.motoplus.nl/artikel/motoplus-weekendtour-twente/) covers the Oldenzaal and Ootmarsum area. These are regional references. OSRM calculated the actual routes. Check signed motorcycle access before publishing.

| Route | Distance | GPX points | Photo location relative to track |
| --- | ---: | ---: | --- |
| N225 toward Driebergen-Rijsenburg | 24.52 km | 918 | Huis Doorn grounds, 343 m |
| N736 toward Ootmarsum | 9.53 km | 270 | Old town hall, 187 m |
| Franeker to Zuiderhaven | 8.28 km | 341 | Harbour, 52 m |

The N736 proposal ends on the approach to the centre, omitting Molenstraat, Molendwarsstraat and Kapelstraat. No corridor matches against the other proposals or 359 public tracks. All three landscape photographs were inspected visually.

## Colorado · December 24, 2026

[Rim Rock Drive](colorado-highways.json) replaces draft 35. Its original 51.40 km path continued past the park onto South Camp Road and finished on Water Tank Service Road. The corrected 36.38 km path starts at CO 340 and ends at Monument Road. OSRM reported only Rim Rock Drive for the full distance, with no U-turns and at most one metre of waypoint offset. No overlap surfaced against 359 live and 27 proposed tracks.

The [National Park Service](https://www.nps.gov/colm/planyourvisit/scenic-rim-rock-drive.htm) describes a 23-mile drive and recommends an hour plus stops. OSRM estimates 57 minutes. The park lists [motorcycle admission](https://www.nps.gov/colm/planyourvisit/fees.htm) and [three tunnels](https://www.nps.gov/colm/planyourvisit/gettingaround.htm). [Rider Magazine](https://ridermagazine.com/motoring-from-denver-to-moab-favorite-ride/) provides motorcycle touring context. Check current park alerts before travel.

Visually inspected both Commons files. The Independence Monument photograph is geotagged 110 m from the route. The Coke Ovens Overlook sign is legible in the second image, which lacks coordinates. Both credits and license links are in the batch.

## Utah · December 24, 2026

[Wolf Creek Pass from Francis](utah-highways.json) follows SR 35 for 67.64 km to the 3850 North junction. The [motorcycle itinerary](https://www.motorcycleroads.com/motorcycle-roads/utah/heber-to-hannah-the-wolf-creek-pass-loop) travels this road as part of a longer loop. Check [UDOT seasonal status](https://udottraffic.utah.gov/seasonalroads) before riding. The comparison with 359 public and 28 proposed paths found a title match in Colorado on US 160, with no shared corridor. Both photos were inspected visually. The Francis junction image lacks coordinates. The Stockmore Ranger Station image is geotagged 101 m from the track.

Of the [four research alignments](research/utah.json), Little Cottonwood and Fish Lake are staged. Huntington Canyon is held. Cedar Breaks awaits seasonal reopening. OSRM driving data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). No U-turns or corridor matches surfaced.

| Draft | Corrected distance | Remaining review |
| --- | ---: | --- |
| 16 · Cedar Breaks | 12.27 km | Restored the SR 14 approach. Hold for reopening after the [winter closure](https://www.nps.gov/cebr/learn/news/seasonal-state-route-148-closure-provides-winter-recreation-access-at-cedar-breaks.htm). |
| 23 · Little Cottonwood | 12.52 km | Trimmed SR 209 and Alta Entry Road. Check canyon travel restrictions. |
| 25 · Fish Lake | 9.38 km | Excluded Mytoge Road and FS 640. Confirm public stopping areas. |
| 42 · Huntington Canyon | 76.78 km | SR 31 accounts for 76.36 km. Hold for the diversion near SR 264. |

## California · December 24, 2026

[County G16](california-highways.json) follows Carmel Valley Road, Arroyo Seco Road and Elm Avenue from Carmel Valley Village to El Camino Real in Greenfield. The [motorcycle report](https://motorcycleroads.com/motorcycle-roads/california/carmel-valley-road-south-of-monterey) covers the Carmel Valley section. The [G16 inventory](https://cahighways.org/CR-G16.html) lists the approach into Greenfield. Check Monterey County closures before departure.

OSRM returned 65.85 km entirely on G16, with no reversal. The nearest track segment is 978 m from the former side-road stop. Both images depict the village area. The welcome sign photo was taken 165 m from the track and the airfield view 353 m away. Both were inspected visually and carry CC BY-SA 4.0 credits.

## Cumbres Pass · December 24, 2026

[Antonito to Cumbres Pass](colorado-cumbres.json) follows CO 17 for 57.56 km. The [motorcycle report](https://www.motorcycleroads.com/motorcycle-roads/colorado/espanola-to-chama-to-sa-luis-to-taos-loop) describes riding the corridor in reverse. The finish is 13.4 m from the [historical marker](https://www.hmdb.org/m.asp?m=125500). The nearest track segment stays 175 m from the previous forest road stop. [CDOT’s November reopening](https://www.codot.gov/news/2026/november2026news/co-17-open-to-travel-nov6) is historical. Check [COtrip](https://www.cotrip.org/) before departure.

Visually reviewed the La Manga Pass road and Cumbres summit sign. Their Commons geotags fall within 6 m and 1 m of the route respectively. The batch includes author and license links.

## Palomar Mountain · December 24, 2026

[South Grade Road](california-palomar.json) follows the southern climb from CA 76 to the East Grade junction. See the [motorcycle loop](https://www.motorcycleroads.com/motorcycle-roads/california/the-palomar-mountain-loop) and [San Diego road guide](https://www.pcasdr.org/palomar-mountain-rd-south). The selected 11 km segment avoids the draft’s Tribal Access Lane and Canfield Road extensions. OSRM returned CR S6 and the shared S6/S7 section with no U-turns and a maximum snap of 1 m. Check current conditions before riding.

Reviewed the geotagged La Jolla Amago valley view and Palomar cloud cover images. The batch includes the Commons source pages, authors and licenses.

## Nine Mile Canyon · December 24, 2026

[California J41](california-j41.json) covers 36.93 km from near US 395 to Kennedy Meadows. [Pashnit](https://www.pashnit.com/sherman-pass-rd) describes the wider ride. [Sierra Mountain Passes](https://sierramountainpasses.com/listings/unnamed-pass/) locates the county line pass. OSRM followed CR J41 throughout, with no U-turn and a maximum snap of 1 m. Neither the separate Sherman Pass crossing nor Utah’s Nine Mile Canyon Backway is part of this track.

The two Commons photos show road curves and canyon greenery. Their geotags are 63 m and 6 m from the track. The batch includes credit and license links. Check [Inyo](https://www.inyocounty.us/services/public-works/news/inyo-county-road-openclosed-status) and [Tulare](https://tularecounty.ca.gov/rma/public-works/roads/road-bridge-information-and-closures) for current closures. No claim of year-round access.

## Colorado foothills · December 24, 2026

[Two corrected highway segments](colorado-foothills.json) follow their numbered roads throughout the OSRM replay. Each has six stops, no U-turns and at most 1 m of reported snap distance. Recheck [COtrip](https://www.cotrip.org/) before departure.

- CO 67 runs 37.11 km south from Deckers to Woodland Park. See the [motorcycle route](https://motorcycleroads.com/motorcycle-roads/colorado/pine-junction-to-woodland-park-route-67?s=32) and [CDOT corridor description](https://www.codot.gov/projects/archives/co67safetydouglasteller). The Deckers sign and Woodland Park street photos were taken within 4 m and 142 m of the track.
- CO 165 covers 19.25 km from near Rye past San Isabel. The [rider report](https://www.motorcycleroads.com/motorcycle-roads/colorado/the-canon-city-westcliff-florence-loop?s=55) describes the wider corridor. The [Rye ride](https://www.motowhere.com/maps/route/Colorado-Springs-Loop) and [Lake Isabel recreation area](https://www.recreation.gov/camping/poi/232066) provide local context. The Rye street scene is 283 m from the track and the lake photo is within 8 m. This segment excludes the detour to Ophir Creek and ends before Bishop Castle.

## Southeast Arizona · December 24, 2026

[SR 80 and SR 82](arizona-southeast.json) cover two parts of the [Nogales to Douglas rider report](https://www.motorcycleroads.com/motorcycle-roads/arizona/nogales-to-douglas). Check [AZ 511](https://www.az511.gov/) before departure. OSRM followed each numbered road throughout, with six stops per ride, no U-turns and maximum snap of 2 m. The comparison against [ADOT 2025 centerlines](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) samples both directions every 100 m and includes endpoints.

- SR 80 from Bisbee to Douglas covers 38.53 km. End at the intersection on SR 80, avoiding a 3.3 m turn onto North K Avenue. ADOT feature 3239, zero-based vertices 640–900 inclusive, matched all 386 samples in each direction within 6 m. The two photos show the Bisbee panorama and historic Douglas railway station. The latter is a nearby landmark off the track.
- SR 82 from Sonoita to the SR 80 junction covers 57.03 km. ADOT feature 3242, vertices 2330–3030, matched all 571 samples in each direction within 5 m. The second photo shows the schoolhouse at the [Fairbank Historic Townsite](https://www.blm.gov/visit/fairbank-historic-townsite). Its BLMArizona Commons record identifies it as public domain, with the source page linked in the caption. The first photo shows Sonoita Inn.

The buffered comparison against 359 public and 35 staged tracks found 1 km near the Bisbee ride and two 0.5 km sections at SR 82 connections. None reached the 2 km review threshold. Preserve the existing Benson–Bisbee, Patagonia Highway and SR 83 tracks.

## Sierra Vista to Bisbee · December 24, 2026

[SR 92](arizona-sr92.json) follows the [Rider Magazine itinerary](https://ridermagazine.com/southeast-arizonas-wild-west/) in reverse. The start is just south of East Busby Drive. Moving to the highway removed a 5 m side-street approach. The ride ends before the Lowell junction. OSRM returned 53.62 km on SR 92, no U-turns and at most 2 m of snap. All 538 samples in each direction matched [ADOT](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) feature 3275, vertices 2–400 inclusive, within 17 m. Comparison with 359 public and 37 staged tracks found 0.25 km of buffered proximity to SR 80 near Lowell.

Reviewed both StellarD images under CC BY-SA 4.0. The Miracle Valley scene and former Palominas Trading Post are within 40 m of the road. The latter depicts old fuel pumps and is excluded from fuel planning. Check [AZ 511](https://www.az511.gov/) before departure.

Two other leads remain on hold. The continuation of SR 80 east of Douglas shares a section with the Rucker ride. Sampling ADOT feature 3239 from vertex 900 to the state line placed 62 of 783 samples within 100 m of the saved ride. For SR 90 north of Sierra Vista, look for a second relevant licensed road photo before staging. Omit unrelated incident photos.

### US 89 north of Flagstaff · December 24, 2026

[US 89](arizona-us89.json) follows the opening leg of the [Motorcycle Roads ride](https://www.motorcycleroads.com/motorcycle-roads/arizona/grand-canyon-south-rim) along [ADOT’s historic Flagstaff–Cameron highway](https://azdot.gov/about/historic-and-scenic-roads/list-historic-roads). The original calculation included two U-turns and 2.25 km of buffered overlap with Desert View Drive. Revised endpoints and fewer intermediate stops kept the track northbound throughout. The ride finishes south of SR 64. A second comparison with 359 public and 38 staged tracks found no overlap.

OSRM returned 69.32 km entirely on US 89 with no U-turns and a maximum 5 m snap. All 696 samples in each direction fell within 14 m of the corresponding path using [ADOT feature 5924](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6), vertices 110–1160 inclusive. The two reviewed CC BY-SA 2.0 images show open country north of Flagstaff and the Cameron Trading Post beyond the endpoint. The latter is a destination photo. Check [AZ 511](https://www.az511.gov/) for current conditions.

### Verde Valley and Winslow · December 24, 2026

[Two separate highway proposals](arizona-rim-highways.json) follow the [Camp Verde ride and its suggested Winslow continuation](https://www.motorcycleroads.com/motorcycle-roads/arizona/route-260-to-87). The gap between them deliberately avoids the existing Lake Mary Road ride. Neither route showed buffered overlap against 359 public tracks, 39 earlier proposals or the other new route.

| Highway | [ADOT](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) feature and inclusive vertices | OSRM distance | Max snap | Track / agency samples | Max separation either way |
| --- | --- | ---: | ---: | ---: | ---: |
| SR 260 from Camp Verde toward SR 87 | 3332 · 1480–3890 | 47.03 km | 4 m | 472 / 471 | 7.3 m |
| SR 87 northeast of Clints Well to Winslow | 3263 · 9250–11435 | 81.43 km | 2 m | 816 / 816 | 6.4 m |

Both calculations stayed on the named highway with zero U-turns. The generic highway heuristic counted 89.6% on SR 87 because 8.51 km used the SR reference instead of AZ. Both references match the same road. See [ADOT’s account of the paved Clints Well–Winslow section](https://azdot.gov/adot-blog/throwback-thursday-turning-point). These checks establish alignment only. Check [AZ 511](https://www.az511.gov/) for current access.

Reviewed Commons images of Fort Verde and clouds above SR 260, plus a sunset panorama along SR 87 and the entrance to La Posada in Winslow. The landmark photos show nearby places. No stop or detour to those sites is encoded. Individual attribution and license links are in the proposal.

### Echo Cliffs and US 89A · December 24, 2026

[Three proposals](arizona-echo-cliffs.json) use the [Riders Share US 89 itinerary](https://www.riders-share.com/blog/article/top-10-motorcycle-rides-in-arizona), the [Motorcycle Roads loop](https://www.motorcycleroads.com/motorcycle-roads/arizona/southern-utah-northern-arizona-hwy-89-loop) and [ADOT’s US 89A history](https://azdot.gov/adot-blog/highway-history-us-89a-bitter-springs-fredonia). The validator accepts that individual Riders Share article only. OSRM followed the designated road throughout each ride with no U-turns. Both directions were sampled against [ADOT 2025](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6).

| Ride | Feature and inclusive vertices | Distance | Samples each way | Maximum separation |
| --- | --- | ---: | ---: | ---: |
| Cameron north to the Page approach | 5924 · 1348–4160 | 125.10 km | 1,254 | 21.6 m |
| Bitter Springs to Marble Canyon | 6975 · 4–645 | 22.59 km | 228 | 4.2 m |
| Jacob Lake to Fredonia | 6975 · 2756–4310 | 47.20 km | 473 | 7.0 m |

Compared with 359 public tracks and 41 preceding proposals. The US 89 name match near Cameron is a separate segment north of the earlier ride. The bridge ride has 0.31 km of buffered proximity to US 89 near the fork and 0.25 km to the existing Vermilion Cliffs ride at the other end. That existing ride covers the interval toward Jacob Lake. The road crossing follows ADOT geometry. The [National Park Service](https://www.nps.gov/places/navajo-bridge.htm) identifies the historic span as pedestrian access.

Reviewed six landscape previews and attribution records. Historic Cameron bridge, Lees Ferry river scenery and the Fredonia aerial are context photos. The other views show US 89 scenery, the paired spans and the Jacob Lake junction. Use [AZ 511](https://www.az511.gov/) for current restrictions. The Fredonia track stays off the North Rim road.

### White Mountains and Coronado Trail · December 24, 2026

[Two eastern Arizona rides](arizona-white-mountains.json) were checked against the [ADOT road network](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6), 359 public tracks and 44 earlier proposals. No duplicate corridor or U-turn was found.

- [Coronado Trail](https://motorcycleroads.com/motorcycle-roads/arizona/coronado-trail?s=32) starts in Morenci and ends at Alpine. OSRM returned 144.02 km, including 16.83 km labeled US 191 Temp and 2.01 km shared with US 180. All 1,443 track samples and 1,439 agency samples matched within 57 m using feature 5944, vertices 2950–10480 inclusive. See ADOT’s [route description](https://azdot.gov/adot-blog/coronado-trail-leads-arizonas-heavenly-high-country) and [mine realignment plan](https://azdot.gov/news/partnership-realign-us-191-near-morenci-mine). The mine image is a landscape view, not an access point. The second image shows the Alpine sign.
- [Pinetop to Eagar](https://www.motorcycleroads.com/motorcycle-roads/united-states/pinetop-to-eagar-on-route-260) follows SR 260 for 73.19 km. All 733 samples each way matched within 11 m using feature 3332, vertices 10950–13260. The Woodland Reservoir and Springerville views illustrate the two ends of the ride. The route does not detour to the photo locations.

**Hold the Clifton approach.** The longer 152.73 km calculation cut inside the bend around ADOT vertex 2826 (33.05060, −109.32467). Two agency samples exceeded 100 m separation, with a peak of 150 m. Verify the current bend independently before extending the route. Neither the OSRM temporary reference nor the historical realignment plan establishes current access. Check [AZ 511](https://www.az511.gov/) before departure.

US 180 toward Petrified Forest remains research only. The initial source search yielded road histories and maps without a confirmed motorcycle itinerary through St Johns.

### Turkish coastal roads · December 24, 2026

[Five local proposals](turkey-coasts.json) fill the numerical gap from 18 published rides plus two earlier proposals. These do not change the production count. The access review remains open. Direct requests to KGM’s live closure list and bulletin timed out. Check [KGM road notices](https://yol.kgm.gov.tr/kapaliyollar/) and motorcycle restrictions before publishing. No track or photo was taken from a commercial itinerary.

| Road | Ride | OSRM km | GPX points | Photo subject and approximate distance from track |
| --- | --- | ---: | ---: | --- |
| D400 | East of Alanya to Anamur | 108.89 | 2,247 | Gazipaşa ruins, 2.53 km |
| D400 | Anamur to Silifke | 120.04 | 1,491 | Anamur coast castle, 3.34 km |
| D010 | Cide to Sinop approach | 243.03 | 5,739 | Ayancık coast, 3.30 km |
| D010 | Sinop approach to Atakum | 137.56 | 1,371 | Clouds near Bafra, 771 m |
| D400 | Gökova plain to Fethiye approach | 88.07 | 1,388 | Göcek waterfront, 705 m |

[Tornanty](https://tornanty.com/motorcycle-routes/cilician-coast/alanya-gazipasa-anamur-silifke-motorcycle-ride) describes the two Cilician legs as a longer ride. The first ends west of central Anamur and the second starts east of it. Steps without D400 references use coastal street or Antalya–Mersin road names. [MotoRider](https://motorider.tr/rotalar/amasra-sinop-sahil-yolu/) describes the western Black Sea ride. [KGM region 15](https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/YolDanisma/CalismaYapilanYollarYeni.aspx?Bolge=15) listed controlled passage on section 010-11 from October 19. [Turkey Roads](https://turkeyroads.com/routes/black-sea/sinop-gerze-samsun/) identifies the Gerze corridor. [Dayı Motor](https://dayimotor.com.tr/bolgeler/fethiye-motosiklet-servisi) describes motorcycle use on the Köyceğiz–Dalaman–Göcek–Fethiye stretch, and [Muğla Gazetesi](https://www.muglagazetesi.com.tr/fethiye-haberleri/fethiye-dalaman-hattini-kullananlar-dikkat-gocek-tunelinde-yeni-213803h) reports a motorcycle toll class. Check current rates before riding.

The final paths use sampled highway points in place of initial town-centre detours. No U-turn or motorway flags were returned. Comparison with 359 public and 46 staged paths and among the five proposals found no buffered overlap. The five Commons previews were inspected individually. The photo locations are context, not riding stops.

### Veluwe and IJssel · December 24, 2026

[Two Dutch proposals](netherlands-veluwe-ijssel.json) use calculated tracks. Neither matched the 359 public or 51 previously staged corridors. The rider references in the JSON establish regional context only.

- Veluwe, 52.76 km. Removed a turnaround south of Otterlo. The N304 and N310 are connected by roads including the N302. Check [Gelderland works](https://www.gelderland.nl/wegwerkzaamheden/n310) near Uddel before publication.
- IJssel valley, 25.40 km. All calculated distance follows N337. The [provincial filing](https://zoek.officielebekendmakingen.nl/prb-2026-4691.html) concerns diversion signs for dike work. Confirm current restrictions separately.

Both tracks had zero reported U-turns. The Harskamp mill and Olst church photos were taken roughly 450 and 425 metres from the respective tracks. Neither is a route stop.

### Little Cottonwood Canyon · December 24, 2026

[SR 210](utah-little-cottonwood.json) follows the [CanyonChasers ride](https://www.canyonchasers.net/maps/?id=36) toward Alta. All 12.52 km of the calculated track matched SR 210, with no U-turns and a maximum snap of one metre. No corridor match against 359 public and 53 staged tracks. Two eastbound road views by Famartin carry CC BY-SA 4.0 credits. Check [UDOT road information](https://cottonwoodcanyons.udot.utah.gov/road-information/) for avalanche control, closures and traction requirements before publication.

### Fish Lake · December 24, 2026

[Fish Lake shore](utah-fish-lake.json) covers the lakeside part of the [CanyonChasers route](https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/). See also the [Forest Service byway description](https://www.recreation.gov/gateways/13645). SR 25 matched all 9.38 km with no U-turns and a maximum snap of one metre. No corridor match against 359 public and 54 staged paths. The Pando aerial and Twin Creeks visitor center photos carry CC BY-SA 4.0 and CC0 respectively. The [CC0 deed](https://creativecommons.org/publicdomain/zero/1.0/deed.en) returned HTTP 200. Appending a slash returned 404. Recheck mountain conditions before release.

### Huntington Canyon · December 24, 2026

[Best Biking Roads](https://bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington) and [Recreation.gov](https://www.recreation.gov/camping/gateways/13704) describe the corridor. The [research record](research/utah.json) includes Fairview and Huntington Canyon photos. No overlap flagged against 359 public and 55 staged tracks.

- At 100 m spacing, 768 of 769 samples in each direction were within 100 m of the opposite line when comparing the proposed path against [UDOT](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) object 2465. Maximum offsets were 116.2 m from track to road and 146.5 m from road to track.
- The unnamed OSRM step runs from 39.677427, −111.313954 to 39.675250, −111.315810. At 10 m spacing, 10 of 44 samples fell more than 100 m from paved [Utah Roads](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0) objects 142317 and 151803. Maximum offset was 122.7 m.
- Reversing the ride kept the diversion. Forcing the junction at 39.676399, −111.314620 added a U-turn and kept the diversion. Verify road access and recalculate before removing the hold. These findings do not establish a closure.

### Cedar Breaks · December 24, 2026

The original 9.36 km draft omitted the southern approach. The [revised track](research/utah.json) starts at the SR 14 junction and ends at SR 143. [CanyonChasers](https://www.canyonchasers.net/maps/?id=44) describes the ride. OSRM assigned all 12.27 km to SR 148 with no reversals. No matches against 359 public and 55 staged paths.

[UDOT](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) splits the road into SR 148 (1159) and the park road FA 1800 (467). At 25 m spacing all 493 track samples and 494 agency samples matched within 7 m. Maximum offsets were 6.71 m and 6.69 m respectively. The [November 17 closure notice](https://www.nps.gov/cebr/learn/news/seasonal-state-route-148-closure-provides-winter-recreation-access-at-cedar-breaks.htm) takes precedence over routing availability. Live checks flagged the hold and SQL generation refused the candidate.

### Saguaro East · December 24, 2026

[The clockwise loop](arizona-cactus-forest.json) begins and ends at the visitor center junction. OSRM attributed all 13.22 km to Cactus Forest Drive with no U-turns or snap distance. The [park guide](https://www.nps.gov/sagu/planyourvisit/gettingaround.htm) lists 8 miles (12.9 km). The [motorcycle guide](https://lawtigers.com/a-motorcycle-tour-of-tucsons-saguaro-national-park/) supports riding this road, but its 10.3-mile estimate exceeds the measured loop. No duplicate corridor flagged against 359 public and 55 staged tracks.

The signed area of the decoded longitude/latitude ring was negative, confirming clockwise travel. Chrome at 390 and 1366 px preserved all eight Maps stops, both credits and all 729 GPX points in order. Check [park alerts](https://www.nps.gov/sagu/planyourvisit/conditions.htm) before release. The one-way section closes December 27, 2026 from 4:30 to 10 pm local time for the Holiday Caravan. Remove the dated warning and update its regression after the event.

### US terrain profiles · December 24, 2026

Sampled the 31 domestic proposals using [Mapzen Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/). United States 3DEP terrain data courtesy of the U.S. Geological Survey. See [attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) and [Terrarium encoding](https://github.com/tilezen/joerd/blob/master/docs/formats.md). December 2026 is the retrieval date.

Reproduce with [catalog-terrain.mjs](../../scripts/catalog-terrain.mjs). Decode each roadCache polyline at precision 5. Call sampleTrack with the full line and route distanceKm. At each point call terrariumPixel at zoom 11, read the containing pixel of the 256 × 256 PNG at `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/{x}/{y}.png`, and call terrariumFeet on the original RGB bytes. Require complete samples including endpoints. No elevation tiles are shipped.

The 19 retained profiles contain 5,297 samples. Treat elevation, peaks and accumulated climb as terrain estimates. The raster may reflect slopes, the ground below bridges or land above tunnels. As a review screen, withhold a profile if any adjacent elevations differ by more than 15% of distance traveled. This is a data quality heuristic, not a posted road grade. Review the 12 withheld rides against finer data before importing estimates.

Across the 56 staged proposals, distance, duration and surface each cover 56, difficulty 55, profile, gain and peak each 21, direction 2, surface breakdown and technical sections 0. Only the first four metrics meet the 95% target. These figures exclude production and held research records.

#### Higher resolution review · December 24, 2026

Repeated the 12 withheld tracks at zoom 13 using the same sample positions, attribution and 15% review screen. Six passed with 1,634 samples. Largest adjacent absolute change in feet at zoom 11 and zoom 13 follows.

| Road | Zoom 11 | Zoom 13 |
| --- | ---: | ---: |
| Echo Cliffs | 134 | 94 |
| Carmel Valley | 127 | 108 |
| Nine Mile Canyon | 166 | 108 |
| Palomar Mountain | 126 | 86 |
| Mountain City Highway | 160 | 65 |
| Little Cottonwood | 140 | 99 |

Keep elevation estimates off Bitter Springs to Navajo Bridge, Copper Corridor Triangle, Camp Verde to Mogollon Rim, Coronado Trail, Rim Rock Drive and Wolf Creek Pass until road-specific data resolves the remaining jumps. The affected routes themselves remain staged.

The import now derives positive gain and peak from sourced profiles with the same function used by the briefing. This makes summaries available without loading the full chart in trip and offline views. Elevation coverage for the staged catalog is now 27 of 56 (48.2%).

#### International terrain review · December 24, 2026

For the 23 international proposals without French IGN profiles, the zoom 12 [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) review retained 2,932 samples on 14 routes. The attribution labels use the union of [tile source metadata](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md) across each track. Those labels identify contributing datasets, not the precise origin of each pixel.

European terrain estimates produced using Copernicus data and information funded by the European Union – EU-DEM layers. SRTM and GMTED2010 data courtesy of the U.S. Geological Survey. ETOPO1 bathymetry courtesy of NOAA. See [dataset credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Coasts, bridges, tunnels and near-sea-level differences require particular care. The estimated climb can include terrain noise.

The importer checks Mapzen sampling intervals and the 15% change limit. Withhold the profiles for Pusuk Sembalun, Kelok Sembilan, the Strait coast to Ksar es-Seghir, Loch Cluanie and Glen Shiel, and all five turkey-coasts.json rides pending finer evidence. These holds concern elevation only. Including the two French profiles, 41 of 56 staged rides have profiles, gain and peak estimates.

### Surface evidence · December 24, 2026

The importer requires a listed source and a breakdown totaling 100%. It does not derive percentages from the general surface field. The National Park Service identifies both [Cactus Forest Drive](https://www.nps.gov/sagu/planyourvisit/gettingaround.htm) and [Rim Rock Drive](https://www.nps.gov/places/rim-rock-drive-colorado-national-monument.htm) as paved.

[Utah Roads](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0) uses DOT_SRFTYP P for paved. Query DOT_RTNAME in WGS84 to include local name changes. Compare the proposed track to the segments at 20 m spacing.

| Ride | Inventory | Track samples | Maximum offset |
| --- | --- | ---: | ---: |
| Wolf Creek Pass | 0035P, 67 segments | 3,381 | 9.63 m |
| Little Cottonwood Canyon | 0210P, 45 segments | 627 | 5.11 m |
| Fish Lake | 0025P, 32 segments plus Fremont River Road objects 175755 and 325376 | 470 | 4.14 m |

All listed segments carried code P. The Fish Lake routing engine calls the full track SR 25, while the inventory switches to Fremont River Road near Bowery Haven. The route description follows the inventory. This evidence describes construction surface, not current suitability or access.

### Arizona pavement review · December 24, 2026

[ADOT 2025 TravelSurfaceType](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54) covers travel lanes separately from shoulders. Fetch WGS84 geometry for each listed RouteId (two leading spaces, right-padded to 32 characters). Run [auditSurface](../../scripts/audit-surface.mjs) on decoded tracks at approximately 20 m spacing. Maximum offsets below are rounded up to the next tenth of a meter.

| Ride | ID | Samples | Max m | Materials |
| --- | --- | ---: | ---: | --- |
| Echo Cliffs on US 89 from Cameron toward Page | U 089 | 6265 | 22.5 | AC, PCC, PPC, MBL |
| Bitter Springs to Navajo Bridge on US 89A | UA089 | 1132 | 4.3 | AC |
| Kaibab Plateau descent from Jacob Lake to Fredonia | UA089 | 2360 | 7.2 | AC |
| Sonoita grasslands on SR 83 | S 083 | 1981 | 5.9 | AC, MBL |
| Kayenta to the Utah line | U 163 | 1861 | 8.9 | AC |
| Camp Verde to the Mogollon Rim on SR 260 | S 260 | 2352 | 7.8 | AC, BST |
| Clints Well to Winslow on SR 87 | S 087 | 4073 | 7.4 | AC, PCC, BST |
| Bisbee to Douglas on SR 80 | S 080 | 1926 | 5.8 | AC, MBH, PCC |
| Sonoita to the Tombstone junction via Fairbank | S 082 | 2849 | 4.5 | AC, MBL, PPC |
| Sierra Vista to Bisbee on SR 92 | S 092 | 2682 | 10 | AC |
| Flagstaff to the Cameron approach on US 89 | U 089 | 3474 | 15.6 | AC, Combo, Bonded Wearing Course |
| Pinetop to Eagar through the White Mountains | S 260 | 3657 | 10.9 | AC, PCC |

AC, PCC and PPC denote asphaltic, Portland cement and polyester polymer concrete. MBL and MBH denote mixed bituminous treatments. BST is bituminous surface treatment. The US 89 combination records specify a bonded wearing course, polymer-modified membrane and asphalt. All 34,612 nearest samples correspond to paved materials. The estimates reflect the inventory year and do not certify current pavement condition.

The Copper Corridor requires US 70 through Globe and a check of the short unnamed connector. Including US 70 reduced the largest offset from 1,579 m to 39.1 m. The Coronado Trail comparison with US 191 and US 180 still leaves a 7.67 km maximum offset near the temporary alignment. Keep percentages off both pending confirmation.

#### Superior and Morenci follow-up · December 24, 2026

The [Copper Corridor](arizona-highways.json) connector is the 176.1 m unnamed OSRM step returning to South Magma Avenue at Superior. Add [travel surface](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54) objects 14556–14560 (US 60 at exit 226) to S 177, S 077, U 070 and U 060. All ten connector samples matched asphaltic concrete within 8.7 m. All 7,367 loop samples matched asphaltic concrete within 13.8 m. The sourced breakdown now covers this loop.

For Coronado Trail, the temporary road uses UX191. The shared approach to Alpine uses U 180 with the trailing 2 identifier. Including both reduces the maximum travel-surface offset from 7.67 km to 181.3 m. UX191 has a gap between measures 9.494821 and 9.7126993 near 33.092, −109.369. The separate [2025 pavement inventory](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Pavement_Conditions/FeatureServer/35) also has a gap between measures 9.50016815 and 9.66632991. The nearest sample comparison on the temporary segment still reaches 132.6 m. Confirm that stretch before adding percentages. Missing records do not establish an unpaved segment or a closure.

### Coal Creek Canyon · December 25, 2026

[Colorado draft 28](colorado-coal-creek.json) now follows [the rider's CO 93 to CO 119 stretch](https://www.bestbikingroads.com/motorcycle-roads/united-states/colorado/ride/coal-creek-golden-gate-canyon-loop). The earlier 25.14 km proposal ended short. Keeping its finish as a shaping point introduced a CR 11 and Camp Nizhoni Road reversal. Moving that point to 39.935457, −105.449448 gives 30.01 km entirely on CO 72, zero U-turns and at most 1 m snap. The 350 m corridor check against 359 public and 56 staged paths flagged no duplicates. Buffered proximity to Peak to Peak was 0.25 km. OSRM driving data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

Visually reviewed both Jeffrey Beall photos. Entrance and village views lie 11 m and 5 m from the path. Credits and CC BY licenses are in the batch. [CDOT reported bridge work](https://www.codot.gov/news/2026/december2026news/co72-closure-near-arvada-to-continue-through-the-weekend-for-railroad-bridge-repairs) and [CBS reported reopening](https://www.cbsnews.com/colorado/news/colorado-highway-72-reopens-crews-repair-bridge-damage/). Recheck [COtrip](https://www.cotrip.org/) before release.

### Checking multiple reports

Save each validation report under its input filename in a separate private report directory. Run `node scripts/check-catalog-batches.mjs /path/to/reports` from the repository root. This checks every top-level catalog JSON batch against its matching report, validates the proposed rows and totals the passing batches. A missing or inconsistent report fails the check. It does not check road closures, establish ownership or execute SQL.

### Organ Pipe · December 25, 2026

[Ajo to Organ Pipe](arizona-sr85.json) follows SR 85 through Why. [Rider Magazine](https://ridermagazine.com/riding-a-thousand-miles-of-arizona-highways/) describes riding south from Why into the monument. [NPS directions](https://www.nps.gov/orpi/planyourvisit/directions.htm) confirm paved vehicle access. Stop at the Puerto Blanco Drive junction. A separate OSRM calculation to the visitor center confirmed the turn at 31.953838, −112.799798. The route omits the side roads and ends north of Lukeville.

OSRM reported 53.43 km entirely on AZ 85 with no U-turns and less than one metre of snap. The 350 m corridor check found no overlaps against 359 live and 57 staged paths. Driving data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Visually reviewed the downtown Ajo and visitor center images. Commons geotags are 1 m and 141 m from the ride. The center lies west of the finish. Recheck access with the park before publishing.

### Tucson to Why · December 25, 2026

[SR 86](arizona-sr86.json) follows the [Rider Magazine account](https://ridermagazine.com/riding-a-thousand-miles-of-arizona-highways/) west through Sells to Why. OSRM returned 187.28 km entirely on AZ 86 with no reversal. Omit the original Opha Road approach and SR 85 extension. The 350 m proximity screen across 417 tracks found 6.02 km near the Kitt Peak route (17 shared vertices before the observatory climb) and 0.50 km around Why near the SR 85 proposal. Both have distinct endpoints and destinations. Driving data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

Reviewed both CC BY 2.0 context photos. Kennedy Lake is 312 m from the line and the Why store 96 m. No fuel availability is inferred. Recheck traffic restrictions and weather before promotion.

### Ride briefing evidence · December 25, 2026

Using the ADOT TravelSurfaceType procedure above, [SR 85](arizona-sr85.json) matched 2,678 samples within 4.7 m on RouteId `S 085` with two leading spaces and 1 at character 32. The unsuffixed ID misses the route. All matches were AC, MBL or BST. [SR 86](arizona-sr86.json) matched 9,356 samples within 29.2 m on the unsuffixed `S 086` with AC, MBL, PPC, PCC or BST. Both estimates are 100% paved. For [SR 288](arizona-sr288.json), the two adjoining gravel records span inventory measures 22.4774189–30.6765592 and 30.6765592–44.0506077. These are agency references, independent of riding direction. The inventory establishes material, not current road conditions.

The US terrain procedure above yielded complete zoom 11 profiles for SR 85 (215 samples), SR 86 (751) and SR 289 (66). At zoom 12, SR 288 (341) and Coal Creek Canyon (122) cleared the same 15% screen after failing at zoom 11. SR 188 failed both resolutions and remains without a profile.

See the [California surface audit](research/california-surface.md), [Colorado surface audit](research/colorado-surface.md) and [Nevada surface audit](research/nevada-surface.md). The batch checker now displays coverage for the staged set only after all reports pass. Compare with liveSummary.rm107Coverage from the public reconciliation separately.

## Terrain estimates

The December 25 build screened 170 aligned US road tracks. Use a JSON array of public records with `route_id`, `polyline` (polyline5) and `distance_km`. Cache [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) Terrarium PNGs by zoom as `x-y.png`. Set NODE_PATH to a directory containing pngjs 7. Run the following for zoom 11, then repeat for the rejected rows at zoom 12 with the matching tile directory.

```sh
node scripts/build-terrain-fallback.mjs rows.json tiles11 11 > profiles11.json
```

Merge accepted profiles by route ID into `src/data/terrain.json`. Zoom 11 supplied 76 and zoom 12 added 40. Leave the remaining 54 out pending review. The browser checks track identity before using estimates. Terrain can differ from road height at bridges, tunnels and steep slopes. Data courtesy of the US Geological Survey, USGS 3DEP via Mapzen. See [source attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

### Higher resolution review · December 25

Run `node scripts/build-terrain-fallback.mjs rejected.json tiles13 13 --list-tiles` for the 54 zoom 12 rejects. The projected set was 1,432 tiles. Sampling stopped at the first excessive rise or fall per route. This used 715 distinct tiles. Rebuild complete profiles for survivors without the flag. Seven cleared the unchanged spacing and 15% screens, adding 1,984 samples across Kings Canyon, Salt River Canyon, Montezuma Pass, Ebbetts Pass, McClure Pass, Mingus Mountain and Catalina Highway. The other 47 remain withheld. The full browser resolver checked all 123 against their original public tracks.

### Morenci surface follow-up · December 25

The [2024 federal inventory](https://www.arcgis.com/home/item.html?id=d903901ec1604ab5a37932b6dbbc2f3a) fills the UX191 gap in the state inventory above. Query the [full join](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0/query) with WGS84 envelope -109.46,33.04,-109.30,33.19. Retain the 164 UX191 records with surface code 6. They span measures 0 to 14.3435 without gaps. Objects 870761, 868804, 876817 and 821669 cover 9.4 through 9.8. [ADOT also documents asphalt rehabilitation](https://azdot.gov/news/project-spotlight-us-191-through-clifton-morenci-gets-fresh-surface) near Morenci.

With the 2025 ADOT travel surfaces for U 191, UX191 and U 180 with trailing 2, auditSurface matched 3,982 asphalt concrete, 1,382 bituminous surface treated, 1,458 mixed bituminous and 385 federal code 6 samples. Maximum offset 56.75 m, consistent with the separate agency alignment review above. The staged 100% paved estimate covers the 7,207 samples. Mine realignments and temporary bypasses can change actual conditions.

### Arizona technical sections · December 25

Use findBends in scripts/catalog-bends.mjs with the decoded polyline5 track. Compare headings over approximately 60 m on both sides of each sample and vertex. Retain changes of at least 60 degrees and keep the strongest candidate within 140 m. Project candidates onto WGS84 line segments from [ADOT EngineeringCurve 2025](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/17) using projectPointToSegment. Inspect the adjacent records and road designation to exclude intersections or access roads. This screen identifies selected bends. It cannot establish safe speeds, road access or an overall difficulty rating.

| Road | Reviewed segment | ADOT example object IDs |
| --- | --- | --- |
| Apache Trail SR 88 | 13.4–14.6 km from stored start, six bends | 39158, 39179, 39189, 39205, 39217, 39240 |
| Apache Trail SR 88 | 16.2–17.2 km, three bends | 39355, 39394, 39415 |
| Wickenburg to Prescott SR 89 | 79.5–80.2 km, two bends | 44048, 44083 |
| Wickenburg to Prescott SR 89 | 84.1–85.7 km, three bends | 44372, 44438, 44469 |
| Ruby Road SR 289 | Near agency measure 8.4, roughly 138 degrees across the switchback | 73754 |
| Coronado Trail US 191 | Agency measures near 170.7 and 171.0, then multiple switchbacks from 180.7 through 188.6 | 102723, 102764, 102955, 103008, 103176, 103932 |

The first four entries use estimated trip distances. Each candidate matched its agency road within 5 m. Browser checks require a matching route ID, track digest and length within 10 m of the reviewed length. The staged sections use agency reference measures that remain fixed for either travel direction. Ruby Road excludes the gravel continuation to Arivaca. Ratings for that continuation cannot establish the difficulty of the paved lake approach.

### Staged terrain review · December 25, 2026

Rechecked the eight remaining US drafts using the zoom 13 procedure above. Use each roadCache polyline and distanceKm with sampleTrack, retaining the rounded distance of each sample. The 155 distinct tiles yielded two complete profiles within the unchanged 15% screen. Both matched the elevation arrays from build-terrain-fallback.mjs at every sample.

| Draft | Samples | Estimated terrain peak (ft) |
|---|---:|---:|
| [Roosevelt Lake Bridge from US 60](arizona-sr188.json) | 193 | 3,923 |
| [Deer Creek Road](nevada-spring-mountains.json) | 59 | 8,408 |

This supersedes the earlier SR 188 hold. Terrain around the bridge can differ from deck height. The other six US holds remain in effect. Across 65 staged drafts, 50 now have elevation profiles, gain and peak estimates. Twelve more are needed for 95%. Live OSRM and Commons checks passed for all four rides and eight photos in the changed batches. No production records changed.

The nine international holds also failed at zoom 13. Using the same sample positions and 259 tiles, the maximum absolute adjacent terrain changes as percentages of sample spacing were 20.52 for Pusuk Sembalun, 17.25 for Kelok Sembilan, 18.66 for the Strait coast, 65.03 for Loch Cluanie, 39.18 for Alanya, 48.12 for Anamur, 41.86 for Cide, 48.10 for Sinop and 30.79 for Gökova. These values flag terrain data for review. They do not measure road grades. Seek road-specific elevations before adding any of these profiles.

### Arizona direction review · December 25, 2026

[ADOT FacilityType 2025](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/20) supports either direction on the eight staged highway segments below. The [FHWA field manual](https://www.fhwa.dot.gov/policyinformation/hpms/fieldmanual/page04.cfm) defines code 2 as two-way operation during non-peak hours. Code 6 identifies the secondary inventory direction. Exclude it from the primary-road comparison. It cannot establish direction by itself. These records do not guarantee current access or reversible turns at every junction.

Query layer 20 in WGS84 with all fields and geometry. Use RouteId prefixes with two leading spaces, S or U, one space and three digits. For US 89A use UA089. SR 85 uses suffix 1 in position 32. Check the prefixes S 080, 082, 083, 085, 086, 087, 092, 188, 260, 288, 289 and U 089, 163, 191 plus UA089. Retain nearby ramps and other conflicting inventory types for screening. Require code 2 on the matching main highway within 20 m of every sample and no conflicting primary type within 20 m in the extract. Independently reproduce the distances with auditSurface on the listed OBJECTIDs and the decoded roadCache track at 20 m spacing. Maximum distances rounded up to 0.1 m.

| Draft | Samples | Max (m) | ADOT OBJECTIDs |
|---|---:|---:|---|
| Kaibab Plateau descent from Jacob Lake to Fredonia | 2360 | 7.2 | 7587 |
| Sonoita grasslands on SR 83 | 1981 | 5.9 | 4346, 4347 |
| Kayenta to the Utah line | 1861 | 8.9 | 7134, 7135, 7136, 7137 |
| Camp Verde to the Mogollon Rim on SR 260 | 2352 | 7.8 | 4819, 4820, 4821, 4822 |
| Clints Well to Winslow on SR 87 | 4073 | 7.4 | 4499, 4500, 4501 |
| Roosevelt Lake Bridge from US 60 | 2400 | 8.3 | 4765, 4766, 4767, 4768 |
| Ajo to Organ Pipe on SR 85 | 2678 | 4.7 | 4404 |
| Pinetop to Eagar through the White Mountains | 3657 | 10.9 | 4833, 4834, 4835, 4836, 4837 |

Reverse details.waypoints at six decimals and request OSRM driving with overview=full, geometries=polyline and steps=true. Compare against the reversed stored line with the ordered alignment method in scripts/review-route-pins.mjs using all the original stops. Require snaps within 20 m, length within 2%, ordered offsets within 100 m and no U-turns. All eight qualified with offsets below 1 m. Leave SR 80, 289, 86, 92 and Flagstaff to Cameron unset after reverse divergence. Five other single-highway drafts passed the reverse screen but lacked unambiguous inventory coverage. The Copper Corridor loop and existing Cactus Forest one-way record were outside this check.

### Western US direction review · December 25, 2026

[2024 FHWA HPMS](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) reported FACILITY_TYPE 2 throughout the following extracts. Use STATE_ID 8, 32 or 49 for Colorado, Nevada or Utah and RouteNumber equal to the numeric highway number. Intersect the track bounding box expanded by 0.001 degrees in WGS84, order by OBJECTID, require untruncated results and check the returned ROUTE_ID values. Measure every 20 m with auditSurface against the matching roadway. Apply the Arizona reverse routing checks above. Inventory maximums rounded up to 0.1 m, reverse maximums rounded up to whole meters.

| Road | Inventory IDs | Samples | Inventory max (m) | Reverse max (m) |
|---|---|---:|---:|---:|
| CO-72 | 072A | 1501 | 7.9 | 1 |
| CO-67 | 067D | 1858 | 15.4 | 15 |
| CO-165 | 165A | 964 | 7.8 | 0 |
| NV-278 | 56EU, 56EL | 7049 | 9.4 | 0 |
| NV-305 | 64LA | 7054 | 16.1 | 0 |
| NV-266 | 54ES | 3233 | 4.1 | 1 |
| NV-376 | 85NY, 85LA | 8029 | 13.3 | 0 |
| NV-140 | 21HU | 8841 | 7.1 | 0 |
| NV-156 | 25CL | 1365 | 13.4 | 58 |
| NV-158 | 27CL | 715 | 3.8 | 0 |
| NV-159 | 28CL | 1279 | 10.8 | 28 |
| UT-35 | 0035PM | 3381 | 9.7 | 0 |

Hold CO 17 and UT 25 due to gaps over 1 km in the inventory comparison. NV 225 and UT 210 exceeded the 100 m reverse limit. County G16, County J41, South Grade Road and Rim Rock Drive matched in reverse but require separate road authority checks. No direction was inferred from reverse routing alone. Surface values were missing on parts of several highways. No new surface percentages were assigned.

### French divided roads · December 25, 2026

The [IGN BD TOPO](https://www.data.gouv.fr/datasets/bd-topo-r) query described above returned all 214 D290 and 3,058 D559 features. At 20 m spacing the nearest IGN segments included 16 of 1,828 samples on directional features on D290 and 86 of 882 on D559. Examples include the Route des Gorges roundabout near Vallon-Pont-d’Arc (TRONROUT0000000318395367) and Boulevard de la Plage at Agay (TRONROUT0000000075179475). Both drafts now identify these sections. Leave direction unset because simply reversing GPX points can trace the opposing carriageway.

Reversing all six original D559 waypoints in OSRM produced two U-turns around Agay and a 210 m maximum ordered deviation rounded up. Remove only the shaping point at 43.432017, 6.869303. Recalculate both ways with the five remaining coordinates at six decimals, driving, full polyline5 geometry and steps. Both responses used D559 throughout with zero U-turns. The reverse ordered offset was 26.93 m or less. The revised forward line omitted only the snapped vertex at 43.43202, 6.86930. All 1,110 other vertices remained in order and all 90 recomputed elevation samples matched. No endpoint, distance or duration change at catalog precision. Actual navigation apps may choose different roads.

### Dutch direction corrections · December 25, 2026

Compare with the drafts at 5d4736c. Replay each ordered details.waypoints list and its reverse in OSRM driving with six decimals, full geometry, polyline5 and steps. Apply the same ordered checks as the Arizona review. The Google Maps links were checked for coordinate order only.

- N225. Removed the Galakrotonde shaping pin at 52.001851, 5.449241. The reverse maximum ordered offset dropped from 103.1 m to 74.9 m.
- Harlingerweg and N390. Removed the roundabout pin at 53.184365, 5.454253. The reverse offset dropped from 107.2 m to 62.3 m and the length difference from 3.57% to 1.92%. Both routes kept their endpoints and byte-identical forward tracks. Neither revised pair of previews had a U-turn.
- Veluwe. Start on Otterloseweg at 52.16742, 5.90466 on [NWB road segment](https://api.pdok.nl/rws/nationaal-wegenbestand-wegen/ogc/v1/collections/wegvakken) 380328003 (HR, B). This shaping point does not designate parking. The prior Europaweg pin on a divided section forced a reverse U-turn. Retain the exact suffix from vertex 46 through the finish. This supersedes the earlier proposal with 50.29 km and 53 minutes. Recomputed all 203 terrain samples with the zoom 12 procedure above.
- Before the Elspeet correction below, the Veluwe reverse was unsuitable for tracing the saved GPX. Both revised previews avoided U-turns, but southbound OSRM follows Nachtegaalweg near Elspeet. The maximum ordered offset dropped from 1,269 m rounded up to 153 m rounded up. The original draft left direction unset pending review. For reproduction, request NWB wegvakken GeoJSON with bbox 5.774,52.29,5.79,52.30 and inspect Nunspeterweg RB features with rijrichtng H in digitized order north from Stakenbergweg. For the start use bbox 5.894,52.151,5.918,52.182. This does not verify temporary access.

### Reverse detours and Scottish narrow roads · December 25, 2026

Use reviewStagedDirection in [review-route-pins.mjs](../../scripts/review-route-pins.mjs) with the saved precision-5 polyline, original details.waypoints, OSRM driving response and true for reverse. Reverse the request coordinates, retain six decimals and request overview=full, geometries=polyline and steps=true. The check rejects U-turns, requires step evidence per leg and uses the same 20 m snap, 100 m ordered alignment and 2% length limits. It does not establish motorcycle access.

All three Indonesian, four Moroccan and four Scottish drafts passed reverse geometry checks with offsets below 45 m. All seven Turkish drafts at f266b1c failed. The forward catalog validator checks a separate question. Its ready status does not clear the reverse holds below.

| Turkish draft | Original reverse U-turns | Maximum ordered offset (m, rounded up) | Review |
|---|---:|---:|---|
| Alanya–Anamur | 4 | 4,159 | Hold. Endpoints alone still caused a U-turn |
| Anamur–Silifke | 5 | 3,957 | Hold. Endpoints alone still caused a U-turn |
| Cide–Sinop approach | 2 | 1,541 | Corrected geometry below. Access review pending |
| Sinop–Atakum | 4 | 9,146 | Hold. Endpoint-only reverse still diverged by over 1 km |
| Gökova–Fethiye | 6 | 4,659 | Hold. Endpoints alone still caused a U-turn |
| Safranbolu–Kastamonu | 1 | 2,415 | Hold. Endpoints alone still caused a U-turn |
| Urla–Çeşme | 2 | 5,029 | Hold. Endpoint-only forward route also diverged |

Cide–Sinop now ends at 42.01433, 35.05519. Removing the shaping pin at 41.977347, 33.738185 alone removed both reverse U-turns but left a 154 m discrepancy. Ending before the final divided approach kept the first 5,687 points exactly. The revised ride is 239.21 km and 212 minutes, superseding the earlier table. Do not assume a continuous connection to the next draft. Neither preview contained U-turns. The reverse maximum was 52.6 m. Recheck KGM access before publication.

For Scotland query the [trunk road inventory](https://services2.arcgis.com/fq3IIWzrdf1xBoPI/arcgis/rest/services/Trunk_Roads_Network/FeatureServer/2) in WGS84 with ROAD_UID in A86, A87, A85 and A835. The extract returned 187 features. Run auditSurface at 20 m spacing on each road with SECTION_TY as the category. The A86 had 837 of 2,862 samples nearest narrow two-lane sections (FID 2003–2006). The A87 had 1,009 of 3,900 (734–738). Maximum offsets were within 11.5 and 18.7 m respectively. The A85 and A835 samples matched ordinary two-lane sections. No widths or speeds inferred.

### Separate Turkish reverse tracks · December 25, 2026

The six reverse holds above apply to reversing forward pins literally. [Separate return paths](../../src/data/reverseRoads.json) now supply the Route Details direction switch, its planner, map links, offline package and GPX on matching drafts. Original tracks and pins are unchanged. These paths do not verify motorcycle access. Confirm KGM notices before publication. Owner multi-day GPX exports also use these return tracks and their endpoints for connectors. Shared snapshots still contain sparse waypoints.

| Forward draft | Reverse pins | Reverse km | Minutes | Track points | Max ordered offset (m) |
|---|---:|---:|---:|---:|---:|
| Alanya–Anamur | 6 | 108.91 | 97 | 2,265 | 64 |
| Anamur–Silifke | 7 | 119.98 | 90 | 1,531 | 88 |
| Sinop–Atakum | 5 | 137.53 | 98 | 1,339 | 51 |
| Gökova–Fethiye | 5 | 88.07 | 69 | 1,444 | 53 |
| Safranbolu–Kastamonu | 4 | 101.54 | 72 | 1,124 | 62 |
| Urla–Çeşme | 6 | 43.04 | 37 | 478 | 55 |

Source [OSRM](https://project-osrm.org/) driving on © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Initial search used reversed bearings on divided roads. Remove pins that induced turnarounds or side trips. To reproduce final previews, request reverse.waypoints in stored travel order with six decimal coordinates, full geometry, polyline5 and steps, without bearing constraints. Pass the original forward polyline, a reversed copy of reverse.waypoints, that OSRM response and true to reviewStagedDirection. Maximums above rounded up. Every preview passed, with no U-turns. Repeat each Maps leg separately for more than five pins with the last pin shared. Joined tracks exactly reproduced the full lines. Actual Google Maps routing may differ.

The app checks original title, ordered pins and SHA-256 of the encoded forward track before using a separate return path. Imported tracks and one-way routes are excluded. Run [the browser smoke](../../scripts/test-reverse-roads.cjs) with RM_PREVIEW set to a live-configured build. It substitutes staged reads in an isolated browser without creating accounts or publishing rides.

### Separate Arizona reverse tracks · December 25, 2026

Use the same [OSRM procedure and attribution](#separate-turkish-reverse-tracks--december-25-2026) with the [reviewed return pins](../../src/data/reverseRoads.json). Original forward pins and geometry remain intact. These driving previews check geometry only. Leave direction metadata unset pending independent confirmation.

| Draft | Literal reversal U-turns | Revised length | Revised maximum ordered offset | Pin changes in return order |
|---|---:|---:|---:|---|
| [SR 86](arizona-sr86.json) | 2 | 187.28 km | 37 m | Drop pin 7. Joining the two previews at pin 5 reproduces every point. |
| [SR 92](arizona-sr92.json) | 1 | 53.56 km | 31 m | Drop pin 5 and move both endpoints onto SR 92. |
| [US 89](arizona-us89.json) | 2 | 69.34 km | 64 m | Adjust the start and remove original pins 4 and 5. |

Each revised preview stayed on the named highway, with zero reported U-turns and snaps below 6 m. Hold SR 80 and SR 289. Removing reverse pin 2 on SR 80 still sent the preview onto Old Douglas Road (251 m maximum offset rounded up). Removing reverse pin 4 on Ruby Road left 102 m rounded up, above the 100 m limit.

### Nevada and Utah return endpoints · December 25, 2026

Use the [OSRM procedure and attribution](#separate-turkish-reverse-tracks--december-25-2026) for both entries in [reverseRoads.json](../../src/data/reverseRoads.json). Preserve every original forward pin. Only the indicated endpoint changes on return.

- [NV 225](nevadasr225.json) now ends at 40.82745, -115.77659 in Elko on return. This avoids the West Idaho Street detour. All 154.86 km followed Mountain City Highway. The maximum ordered offset fell from 548 to 18 m rounded up.
- [UT 210](utah-little-cottonwood.json) now starts at 40.58927, -111.64205 near Alta on return. This avoids routing east before heading west. All 12.50 km followed Little Cottonwood Canyon. The maximum ordered offset fell from 111 to 29 m rounded up. The previews split at the fifth return pin joined to reproduce all points.

Both previews had snaps below 1 m and no reported U-turns. These endpoints shape the track and do not indicate safe stopping places. Current access, parking and turn restrictions remain unverified.

The [FHWA inventory check](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) now supports either direction on these drafts. Repeat the western inventory query above using RouteNumber 225 and 210 respectively. All 651 records on 43EL and 119 on 0210PM reported FACILITY_TYPE 2. Use auditSurface at 20 m spacing on both lines. NV 225 had 7,747 forward and 7,746 reverse samples, at most 16.7 and 8.4 m from inventory respectively. UT 210 had 627 and 626 samples, at most 5.1 and 7.3 m away. These are inventory directions, subject to temporary restrictions.

### Arizona main highway direction cross-check · December 25, 2026

The earlier proximity screen flagged nearby ramps or incomplete return geometry. Check the actual highway separately. Each nonzero reverse OSRM step stayed on the indicated highway. Each sample in both directions matches the state and federal extracts of main roadway records coded 2. Ramps and secondary inventory lines do not supply coverage.

Use the [Arizona direction review](#arizona-direction-review--december-25-2026) ADOT query with exact trimmed RouteId. Repeat the [FHWA query](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) with STATE_ID 4, the forward bounding box plus 0.001 degrees, RouteNumber 82 or 92, and for the alternate highway use ROUTE_ID LIKE '~~UA089%' instead of RouteNumber. Select mainline FACILITY_TYPE 2 only. Check the original and return geometry every 20 m with auditSurface. SR 92 requires the separate return track. Maximum offsets in metres rounded up to tenths.

| Ride | ADOT ID | FHWA segments | Samples forward / return | ADOT max forward / return | FHWA max forward / return |
|---|---|---:|---:|---:|---:|
| Bitter Springs to Navajo Bridge | UA089 | 185 | 1132 / 1132 | 4.3 / 4.3 | 4.3 / 4.3 |
| Sonoita to the Tombstone junction | S 082 | 393 | 2849 / 2849 | 4.5 / 4.5 | 4.5 / 4.5 |
| Sierra Vista to Bisbee | S 092 | 438 | 2682 / 2679 | 10.0 / 10.1 | 10.0 / 10.1 |

Keep direction unset for Echo Cliffs, SR 288, SR 86, Flagstaff to Cameron and US 191. In at least one direction each lacked mainline type 2 coverage within 20 m. Highway inventory cannot confirm temporary closures, access to stops or permission to turn around.

### Direct USGS terrain review · December 25, 2026

Use [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) one-third arc-second digital elevation models for the six domestic drafts and 47 aligned public tracks held after the zoom 13 review. These are ground estimates. Bridges, cuts and tunnels can differ from the terrain.

1. Decode the saved polyline5 and run sampleTrack at the saved distance. For a point in the contiguous US, take the ceiling of latitude and the absolute floor of longitude (three digits) to form the northwest tile key, for example n35w112.
2. Read the GeoTIFF via byte ranges from `https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/{key}/USGS_13_{key}.tif`. The review used geotiff 2.1.3, NAD83 geographic coordinates and area pixels. Treat WGS84 degree coordinates as approximate at this scale. Use the raster origin and signed resolution including the tile overlap. Floor each coordinate difference divided by its signed resolution to select the containing cell.
3. Withhold missing cells and elevations outside 0–5000 m for this review. Convert metres to feet by dividing by 0.3048 and rounding once. Apply reviewTerrainProfile without smoothing. For public profiles also apply the 15% limit with exact uniform spacing. Stop on the first failure. Keep the original track SHA-256 guard and tag direct samples with `3dep`.

Camp Verde to the Mogollon Rim (190 samples, peak 7090 ft), Rim Rock Drive (147, 6646 ft) and Wolf Creek Pass (272, 9475 ft) passed. Withhold Bitter Springs, Copper Corridor and Coronado Trail after maximum adjacent changes of 45.81%, 47.67% and 16.24%. Of the 47 public profiles, 19 passed with 8,142 samples, 23 failed the change limit and five encountered negative elevations outside this review's bounds. No extrapolation. The app now ships 142 guarded public terrain estimates. Draft elevation coverage is 53/65.

### Cactus Forest Drive technical notes · December 25, 2026

The [National Park Service guide](https://www.nps.gov/sagu/planyourvisit/gettingaround.htm) identifies a steep descent after the entrance station, tight bends, steep hills and a narrow road shared with cyclists. The [draft](arizona-cactus-forest.json) uses these features as landmarks without assigning a grade or speed. The existing one-way and dated closure notes remain in place.

### US 93 southbound · December 25, 2026

[Black Canyon to the Kingman approach](arizona-us93.json) covers the US 93 corridor described in [Motorcycle Mojo](https://motorcyclemojo.com/2010/03/riding-arizona/). That historical report includes a dam crossing outside this draft. The track stays in Arizona, north of SR 68 and south of Hoover Dam. Check [AZ 511](https://www.az511.gov/) before riding. No difficulty rating or current access claim.

Use the [ADOT network](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) in WGS84. Southbound pins use feature 5926, zero-based indices 500, 760, 900, 1000, 1100, 1200 and 1350. Northbound uses 5927 at 1364, 1197, 1100, 1002, 918, 789 and 487. Round to six decimals. Reversing the southbound pins literally caused two U-turns over 132.54 km. The separate northbound pins reduced the maximum ordered offset to 61 m rounded up. Repeat the OSRM procedure above. Splitting at pin 5 reproduced both complete lines. Neither revised track reported a U-turn. All nonzero steps used US 93.

| Direction | km | GPX points | 20 m samples | ADOT maximum offset |
|---|---:|---:|---:|---:|
| South | 89.35 | 287 | 4474 | 6.0 m |
| North | 89.34 | 282 | 4473 | 5.2 m |

All southbound samples matched AC on [ADOT layer 54](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54) with trimmed RouteId U 093. Direct USGS 3DEP supplied 359 terrain samples. The 350 m corridor comparison against 359 public and 65 staged tracks returned no flags. Reviewed Ken Lund’s river view and southbound highway photos, Commons page IDs 70179426 and 70178391. Geotags fell within 3 and 14 m respectively. Both are CC BY-SA 2.0. Photo locations are not designated stops.

### Wikieup and Joshua Forest · December 25, 2026

[Two distinct US 93 segments](arizona-us93-south.json) follow the corridor in [Motorcycle Mojo](https://motorcyclemojo.com/2010/03/riding-arizona/). Check [ADOT work notices](https://azdot.gov/projects/northwest-district-projects/us93-pavement-cholla-canyon-ranch) and AZ 511 before use. Leave the intervening highway out of the drafts. The initial continuous return preview exceeded the ordered offset limit at 144.3 m. No current opening or difficulty claims.

Use the [ADOT centerlines](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) and OSRM procedure above with indices below. All four revised tracks followed US 93 without reported U-turns. Distances to the corresponding carriageway use auditSurface at 20 m spacing, rounded up to tenths.

| Ride | Feature and vertices | km | GPX points | Samples | Max offset (m) |
|---|---|---:|---:|---:|---:|
| Wikieup south | 5926 · 2700, 2800, 3000, 3200, 3450 | 31.34 | 263 | 1570 | 36.9 |
| Burro Creek return | 5927 · 4248, 4057, 3852, 3449 | 31.31 | 259 | 1568 | 9.5 |
| Joshua Forest south | 5926 · 3770, 4000, 4300, 4600, 4800, 4930 | 67.87 | 531 | 3396 | 6.1 |
| Wickenburg return | 5927 · 5771, 5560, 5342, 5042, 4742, then 34.426492, -113.243540 | 67.89 | 549 | 3397 | 14.7 |

Omit return vertex 3574 near Wikieup to avoid a U-turn. The last northbound Joshua Forest pin projects onto segment 4524–4525 to stay within 60 m of the original start. Maximum ordered return offsets were 96 and 56 m rounded up. Joshua Forest split previews joined exactly at pin five both ways. The 350 m corridor screen flagged no duplicates against 359 public and 66 staged routes. Review the 7.5 km of reverse proximity to Wickenburg to Prescott at the Wickenburg end before import.

[ADOT layer 54](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54) on trimmed RouteId U 093 returned paved materials throughout. The 36.9 m offset near Wikieup exceeds the direction screen, so no direction inferred. Direct USGS terrain passed for Joshua Forest with 273 samples. Withhold the Wikieup profile after a 46.57% change. Terrain at a bridge can differ from deck height.

Reviewed Commons pages 54069469 and 53946108 by Chris English (CC BY-SA 3.0), 133756730 by Alexander Hatley (CC BY 2.0) and 149460457 by 5of7 (CC BY-SA 2.0). Geotags were within 7, 536, 21 and 8 m respectively. The bridge view is from the campground off the highway.

Wickenburg overlap review. Sample the southbound track at about 20 m (3,395 samples) and compare to every segment of Wickenburg to Prescott with projectPointToSegment. The first 3,026 samples were more than 350 m away. Only the final 369 were within that buffer, and only the final 337 within 100 m. This is a shared approach in opposite directions. The first 60 km of the Joshua Forest ride are distinct. Retain the endpoint and shared-road disclosure.

## Oesterdam · December 25, 2026

[Netherlands candidate](netherlands-oesterdam.json) follows N659 for 14.46 km between Oude Rijksweg and Postweg. [Road, sign and photo evidence](research/oesterdam.md) includes a separate return track for the roundabout. No corridor match among 359 public and 68 staged rides at 350 m tolerance. The Rijkswaterstaat construction photo shows 1983 conditions. Keep its historic caption. Recheck closures before import.

## Lauwersdam · December 25, 2026

[NL-10 western crossing](netherlands-lauwersmeer.json) follows N361 between the Moarre and Lauwersoog roundabout approaches. [MotoPlus](https://www.motoplus.nl/toeren/roadbook-tour-lauwersmeer/) covers the wider riding area. The [national park](https://www.np-lauwersmeer.nl/hoe-kom-er/bereikbaarheid/) describes N361 access to Lauwersoog. Geometry comes from OSRM driving with © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). No corridor match among 428 public and staged tracks at 350 m.

The proposed lake loop would approach [Kustweg works](https://hinderkaart.nl/p/NDW03_222857_3efa2.html). The [NDW planning feed](https://opendata.ndw.nu/planningsfeed_wegwerkzaamheden_en_evenementen.xml.gz) at 18:00 UTC lists a one-direction closure under 222857 through January 1, 2027 at 16:00 UTC. The ride ends at 6.19381 E, west of the restriction and speed measures. No parsed location bounds intersected 6.090–6.196 E, 53.368–53.414 N in that feed or the 18:23 UTC current snapshot. Check again before publication. Unlocated records and new restrictions may be missing.

Removed a Bantswei pin that produced two U-turns. The final 193-point eastbound and 194-point westbound tracks follow separate roundabout arcs with zero U-turns and maximum ordered separation 31.13 m. Each direction has 457 samples within 17.24 m of the [NWB N361 alignment](https://api.pdok.nl/rws/nationaal-wegenbestand-wegen/ogc/v1/collections/wegvakken/items?bbox=6.025,53.36,6.215,53.418&limit=1000&f=json).

Use scripts/audit-dutch-signs.mjs and scripts/audit-bgt.mjs with the [NDW current signs](https://docs.ndw.nu/en/data-uitwisseling/interface-beschrijvingen/verkeersborden-api/v5/) and [BGT road polygons](https://api.pdok.nl/lv/bgt/ogc/v1/collections/wegdeel). Follow pagination and deduplicate signs by ID and polygons by version. Each box spans 0.024° longitude and 0.018° latitude. Southwest corners in longitude, latitude order follow.

```
6.089000 53.368950
6.111000 53.374470
6.133000 53.381940
6.133000 53.398940
6.155000 53.402810
6.177000 53.407620
```

Of 316 distinct signs, no C sign mapped to the N361 main carriageway. The unassigned C1 near Bantswei was 47 m from the eastbound track and within 5 m of a [private service road](https://www.openstreetmap.org/way/169494168). Stay on N361. In both directions, 8,612 samples matched motor road, 591 regional road and six overlapping functions. Reclassifying by fysiek_voorkomen gave 9,209 of 9,209 closed-pavement samples per direction. Both Baykedevries photographs were visually reviewed and geolocated along the crossing. Retain attribution and the Dutch CC BY-SA 3.0 license.

**Direction evidence.** The initial HR/NRB comparison above omitted Eanjum's TRB arcs. For the direction check include all N361 HR, NRB and TRB features, interpreting [NWB traffic direction](https://docs.ndw.nu/en/handleidingen/wkd/wkd_verkeerstypen/) as H along the stored line, T against it and B either way. Exclude unknowns. Subdivide each decoded OSRM segment into equal steps of at most two metres, including both ends per segment. Scale longitude by cosine of latitude. Compare only edges within 60 degrees of travel and use projectPointToSegment for lateral distance. Maximum offsets were 4.44 m eastbound (4,847 samples) and 3.79 m westbound (4,849 samples). Both routed directions used 11 matched sections each. The direction field applies only to this section west of the Kustweg works.

### Four Dutch return tracks · December 25, 2026

[Three highways](netherlands-highways.json) and [IJssel valley](netherlands-veluwe-ijssel.json) now use separate return paths. Compare with 2ad3c26. The prior reverse previews included partial turns because some pins sat on the roundabouts. Move these to two-way approaches. The N337 draft finishes before the Zwolle roundabout. All pins snapped within 0.31 m. Both OSRM driving previews for each row had no U-turns and every roundabout instruction included an exit. Geometry © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

| Road | Forward / return km | Ordered return offset, max | Roundabouts each way | NWB samples forward / return | Direction-matched maximum, metres |
| --- | ---: | ---: | ---: | ---: | ---: |
| N225 | 24.52 / 24.54 | 31.68 m | 5 | 13,628 / 13,634 | 6.95 / 5.82 |
| N736 | 9.53 / 9.52 | 26.70 m | 1 | 5,163 / 5,148 | See below |
| Franeker to Harlingen | 8.28 / 8.29 | 45.02 m | 4 | 4,641 / 4,633 | 7.73 / 7.73 |
| N337 | 25.40 / 25.38 | 31.58 m | 2 | 13,448 / 13,433 | 7.50 / 7.12 |

Use each candidate's NWB link, following all pages. Select HR, RB, NRB, TRB and GRB sections with a matching highway number or a road name from either OSRM step list. Include roundabout arcs independently of names. Run auditNwb from scripts/audit-nwb.mjs against both decoded tracks. This compares [permitted direction](https://docs.ndw.nu/en/handleidingen/wkd/wkd_verkeerstypen/) and distance every two metres or less, counting both ends of each segment. It cannot confirm current access.

N736 has two unmatched samples per direction on the same 0.68 m precision-5 step at 52.40519 N between 6.89551 and 6.89550 E. The step points across bidirectional Oldenzaalsestraat 600421986. Checking the surrounding heading by omitting only the latter point for a second audit gave zero misses and maxima of 6.11 and 6.13 m. Preserve the original routed geometry in both GPX tracks.

Regenerated 278 forward terrain samples at zoom 12 using the international terrain method above. No new corridor matches at 350 m. The [municipality confirmed the N337 reopening](https://www.olst-wijhe.nl/bestuur/nieuws/nieuwsberichten/n337-tussen-olst-en-den-nul-eerder-open) on December 11. Recheck [dike work](https://www.ijsselwerken.nl/over-het-project/veelgestelde-vragen) before publication. See the separate Elspeet review below.

### Elspeet one-way pair · December 25, 2026

The [Veluwe draft](netherlands-veluwe-ijssel.json) now uses the northbound Nunspeterweg and the southbound Nachtegaalweg. Shift the old roundabout pin to 52.24550 N, 5.74993 E and add a distinct Elspeet pin in each direction. OSRM driving reproduced the original 50.29 km forward track byte for byte. The southbound route measures 50.18 km. Both requests snapped within 0.14 m without a U-turn or unfinished roundabout instruction. Check [Gelderland works](https://www.gelderland.nl/wegwerkzaamheden/n310-uddel-groot-onderhoud-en-verbeteringen-voor-verkeersveiligheid) before publication.

The automatic whole-track comparison still fails at 152.56 m ordered offset. Manual review separates the two legally different paths. Use the [NWB inventory](https://api.pdok.nl/rws/nationaal-wegenbestand-wegen/ogc/v1/collections/wegvakken/items?bbox=5.778,52.293,5.791,52.303&limit=1000&f=json) HR, RB and NRB sections and auditNwb on both tracks inside this box. Forward 595 samples matched within 1.92 m. Return 515 samples matched within 2.23 m, including one-way Nachtegaalweg sections 600380862, 600380868, 600388740, 600388742, 600388743 and 600394989.

Separately request the return legs outside the split, retaining their original pins. End the northern leg at 52.29866 N, 5.78489 E and begin the southern leg at 52.29654 N, 5.78235 E. Both returned precision-5 geometries matched the corresponding return slices exactly. Against the reversed forward slices the maximum ordered offsets were 30.93 and 48.24 m respectively. Keep both routing pins and both geometries distinct. The regression test checks that each track and pin set avoids the other one-way street.

### Public catalog and return tracks · December 25, 2026

[Wikieup to Burro Creek](https://rocketmoto.us/routes/43aa4e03-dee0-4a16-bf65-485041acc789) and [Joshua Forest to Wickenburg](https://rocketmoto.us/routes/0835f493-1411-4474-b35d-21c7c2c6da19) are public. Subsequent batches added the remaining 21 Arizona drafts, nine Nevada, two California and four Colorado rides. The [Organ Pipe closure list](https://www.nps.gov/orpi/planyourvisit/conditions.htm) did not list SR 85. Check current conditions before riding.

For France, compare both OSRM tracks against IGN sens_de_circulation using the [IGN specification](https://geoservices.ign.fr/sites/default/files/2025-08/DC_BDTOPO_3-5.pdf#page=365). D290 had 21,361 outbound and 21,370 return samples within 9.64 m. D559 had 10,452 and 10,465 within 6.56 m. All eleven pins landed on two-way sections. Use independent return geometry for the roundabouts and divided roads.

Lee Canyon, Taliouine, Middle Atlas and the Strait coast use separate OSRM returns. Ordered offsets below 59 m, no reported U-turns. For the Strait coast use original forward vertices 14 and 837 as endpoints to avoid terminating inside roundabouts. Revised forward distance 27.96 km. These routing comparisons do not establish legal access or current road conditions.

### International track estimates · December 25, 2026

The 415-route snapshot provided 119 aligned international road caches without path flags, imported tracks or elevation data. Of these, 50 passed at zoom 12 and another three passed at zoom 13. The 10,404 retained samples cover 15 Dutch, 11 British, nine Moroccan, eight Indonesian, six French, two Chinese and two Turkish rides. Keep the other 66 profiles out. A steep change may reflect terrain below a bridge or above a tunnel.

Use public rows with route_id, polyline and numeric distance_km. Generate the tile manifest using the first command. Save [Terrarium](https://registry.opendata.aws/terrain-tiles/) tiles from elevation-tiles-prod/terrarium/{zoom}/{x}/{y}.png as `tiles/{zoom}/{x}/{y}.png` and the x-amz-meta-x-imagery-sources response header as a JSON string in `tiles/{zoom}/{x}/{y}.json`. Append `.png` to each manifest key and use that same path under the Terrarium base URL and the cache root. This review used 1,129 zoom 12 tiles and 1,454 zoom 13 tiles. Only retry withheld entries at the second zoom.

```sh
node scripts/build-terrain-fallback.mjs rows.json tiles 12 --tile-paths --world --list-tiles
node scripts/build-terrain-fallback.mjs rows.json tiles 12 --tile-paths --world > reviewed12.json
```

The importer of these estimates must preserve the encoded track hash, samples and source tag together. The tag records the union of [attribution sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) reported for every sampled tile. It does not imply a specific source for an individual pixel. The app and audit reject stale geometry and unrecognized source tags. Existing profiles and GPX imports take precedence. Saved packs keep the displayed credit text. Updating an older pack requires downloading it again.

### Arizona centerline bend review · December 25, 2026

Run `findBends` from scripts/catalog-bends.mjs independently on each decoded polyline5 cache and the individual WGS84 paths of the [2025 ADOT All Roads Network](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6). Pair each candidate with the nearest detected centerline bend on the identified road. Below, each match shows distance from the stored start in km, track / agency heading change in degrees, and separation rounded to meters. Only pairs under 12 m appear here. These are selected examples, not a complete hazard inventory. A close match at one bend establishes neither whole-route alignment nor current access.

| Ride | ADOT object | Matched bends (km, degrees, m) |
| --- | ---: | --- |
| [Swift Trail (Mount Graham)](https://rocketmoto.us/routes/2045e686-04fb-4856-97f2-3c8fb12c82ac) | 3364 | 15.7816, 158.5/158.7, 2 · 16.1151, 163.6/161.2, 1 · 16.6377, 160/158.2, 3 · 24.8524, 162.8/160, 5 |
| [Oracle Control Road (Mt. Lemmon Backside)](https://rocketmoto.us/routes/06873e1d-93ec-403f-88dd-22554f357d6a) | 81044 | 53.6622, 157.7/155, 3 · 53.8163, 155/156.9, 9 · 56.6044, 167.9/167.1, 1 |
| [Bloody Basin Road](https://rocketmoto.us/routes/0f5d0981-107a-4db3-8cc1-12a0240caee3) | 120250 | 32.4418, 131.9/128.7, 6 · 37.1266, 154.6/152.4, 2 · 44.2307, 150.3/147.4, 4 · 67.565, 131/134.6, 4 |
| [Pinery Canyon & Onion Saddle (Chiricahua ADV)](https://rocketmoto.us/routes/383e8112-80d7-414b-bd85-e99dcec09cb9) | 17580 | 21.1815, 169.6/169.8, 5 · 23.472, 162.8/164.5, 6 · 26.3563, 153.5/153.4, 2 · 27.1056, 137.6/135.6, 1 |
| [Rim Road (FR 300 — Mogollon Rim Dirt)](https://rocketmoto.us/routes/ddfd0d3c-a0c8-4198-ba24-a791d51122ff) | 25681 | 1.4552, 122.2/126.7, 1 · 6.9154, 97.2/96.9, 4 · 13.3836, 127.6/127.8, 11 · 16.3944, 121.5/123.4, 3 |
| [Montezuma Pass (Coronado National Memorial)](https://rocketmoto.us/routes/6bda0352-863f-4457-99c0-869b3891a655) | 13753 | 2.8527, 117.9/109.5, 6 · 3.2979, 131.1/126.9, 5 · 3.8871, 164.4/163.7, 2 · 5.1799, 159.8/159.8, 2 |
| [Middlemarch Road (Dragoon Mountains)](https://rocketmoto.us/routes/25163671-5f17-4f3f-a18a-27b59b37d491) | 16298 | 23.5364, 79.7/78.7, 3 · 23.7026, 101.7/98.7, 4 · 24.4418, 82.2/78.5, 1 · 31.1052, 74.6/77.1, 2 |
| [South Mountain Summit Road](https://rocketmoto.us/routes/ade28889-53a3-4b2b-b0e5-b21dfd3b1177) | 55734 | 5.2263, 86.1/87.1, 5 · 5.7465, 84.1/82.1, 1 · 6.1621, 107.8/107.7, 1 · 7.347, 108.9/108.7, 1 |
| [Harquahala Peak Scenic Backway](https://rocketmoto.us/routes/1ae124fa-ebea-4daa-9c99-4b7c6e25b3dc) | 600 | 8.7395, 152.2/146.4, 8 · 13.2353, 151.3/150.3, 2 · 13.7752, 142.6/139.7, 4 · 13.9512, 139.9/137.5, 6 |

The Iron Springs candidate failed the independent bend match. The Rucker ride's strongest turns were on Highway 80 or Price Canyon Road. Neither supports a new technical note for the named road. Preserve both tracks for separate geometry review.

### Overijssel access review · December 25, 2026

[NDW signs](https://opendata.ndw.nu/verkeersborden_actueel_beeld.csv.gz) dated December 5, [current events](https://opendata.ndw.nu/actueel_beeld.xml.gz) at 20:17 UTC, [planned works](https://opendata.ndw.nu/planningsfeed_wegwerkzaamheden_en_evenementen.xml.gz) at 20:00 UTC. Sample both stored directions at intervals of 4 m or less. Screen placed C1, C2, C7b, C11 and C12 signs within 25 m and event coordinates within 90 m through December 27. Compare with the [NWB directional review](#four-dutch-return-tracks--december-25-2026) and [BGT road edges](https://api.pdok.nl/lv/bgt/ogc/v1/collections/wegdeel/items). Use active polygon versions only. This is a dated screen, not an assurance that the road is open.

- [N736](https://rocketmoto.us/routes/091bafee-13e6-492b-b201-d50aeadb8908). The two opposed C12 signs at 52.337185, 6.932944 reference Roepenbeltweg 520368005. Their position is 1.1 m from a local roadway edge and 6.2 m from the regional road edge. Both tracks stay on N736 sections 520368001 and 520368002. Neither uses Lomanskampweg 601295805, Grotestraat 600412909 or Keupinkspad 601048097. Only the return uses 601710810, in the permitted direction. No nearby works found. Retain the documented sub-metre heading exception.
- [N337](https://rocketmoto.us/routes/b500a2a7-ca88-43fe-b50e-b9e2ac3cceb1). Both mandatory closure lines for NDW03_643172_1d920_RSC_880458 (AB and BA) follow the Dijkstoel parking area 408370014. Compare the curve through 52.35324, 6.10697 with main road 408370016 through 52.35326, 6.10723. Both GPX tracks use the main road. The closure runs through December 23, 2027 and the emergency exception does not cover riders. Both nearby C1 signs face across the route. At 52.380967, 6.126382 the sign linked to 410376015 is 1 m from the footpath edge and 12.1 m from the tracks. At 52.390779, 6.129186 the other is on the cycle path edge, 22.7 m from the tracks. Keep the dike work warning and follow posted diversions.

Each route passed a separate current-index duplicate check, Commons and OSRM validation, local Chrome checks and a rollback rehearsal after backup. Live Explore, map rendering, attribution, direct links and forward and separately routed return GPX passed at 390 and 1366 px.

### Utrechtse Heuvelrug access review · December 25, 2026

[Rhenen to the Zeist approach](https://rocketmoto.us/routes/b09a70ff-c4b6-4ae5-8422-82e9da5111a9) follows N225. The [municipal order](https://zoek.officielebekendmakingen.nl/gmb-2025-561073.html) restricts motorcycle entry on eight streets in old Amerongen on weekends and public holidays from March 1 to November 1. Use the Overijssel screening method above. Neither direction uses the six nearby C11 sections 600800794, 600800795, 600800202, 600801461, 600800789 and 600801462. The Utrechtsestraatweg steps in the GPX routing evidence are near Rhenen, east of 5.52 E. The Amerongen sign is near 5.44924 E.

The sunset-to-sunrise C1 near 51.979334, 5.519796 is linked to 601167172. BGT places it 1.5 m from a driveway edge, 2.6 m from parking and 14.4 / 17.2 m from the two tracks. Recommend daylight only. At Dorpsstraat the C1 at 52.033646, 5.344972 faces across the route, 0.3 m from a cycle path edge and 8.3 m from the westbound track. Both nearby planning hits are diversions for works on the Lekdijk and de Woerd. Recheck local signage before riding.

Both tracks matched the previously verified directional audit. The updated notice passed 898 tests, typecheck, build, live Commons and routing checks, local and deployed previews, backup and rollback, then Explore, map, attribution, direct link and GPX in both directions at both widths.

### Veluwe sign hold · December 25, 2026

Apply the Overijssel sign screen to the outbound and routed return GPX. The screen identified 44 signs within 25 m. No nearby planning or current event hit in these snapshots. For the closest signs compare the original vertices within 65 m against active BGT polygons using auditBgt, and against nearby NWB HR, NRB, RB, TRB and GRB sections using auditNwb.

- Flevoweg junction at 52.257250, 5.744356. Two C1 signs with a horse-drawn vehicle exception are linked to N302 roundabout section 601063692. The return uses that section within about 4 m of both signs. All 115 outbound and 119 return samples at this junction fall on regional road pavement. Confirm whether signs face a separate crossing before allowing this return.
- Garderen at 52.233037, 5.714481. C12 with a residents exception is associated with Dorpsstraat 354343015. Both tracks match parts of that section. Confirm the precise entrance affected. The [truck order](https://zoek.officielebekendmakingen.nl/gmb-2023-269877.pdf) does not resolve this sign.
- Hogesteeg at 52.226583, 5.708926. Directional matches are within 3.79 m outbound and 4.10 m returning. The common track runs between separated lanes. Of 80 BGT samples per direction, 40 fall on the regional road, three on cycle path polygons and 37 outside the active road polygons. Check the lane split against newer reference geometry before publication.

### Maasduinen access review · December 25, 2026

[Arcen to the Well approach](netherlands-maasduinen.json) follows the N271 on the edge of the park. [Visit Noord-Limburg](https://www.visitnoordlimburg.nl/nl/noord-limburg-op-de-motor-mooie-routes-en-verrassende-tussenstops) recommends this area to motorcyclists. Neither the ferry nor a park trail forms part of the ride.

The original Velden–Gennep probe entered central Arcen, passed two NDW work zones (600836 and 629410) and came within 25 m of a C12 restriction at Gening. Exclude those sections. Moving the start north of the splitter island also removed a fourth-exit return loop. Both final OSRM tracks use N271 throughout, with the second exit at Rooland. Forward and return lengths are 10,130.5 and 10,135.3 m. All five pins snapped exactly each way.

At 5 m spacing, all 2,060 forward and 2,063 return samples were within 3.6 m of registered N271 road segments. No placed C1/C2/C7b/C11/C12 sign within 25 m or current or planned NDW works hit within 90 m through December 27 in the checked feeds. Recheck posted restrictions and [Wellerlooi works](https://www.limburg.nl/onderwerpen/verkeer-vervoer/provinciale-wegen/n271-wellerlooi-werkzaamheden/) before riding. No overlap flag against 428 public tracks at 350 m. Henk Monster’s landscape photo shows Hamert from across the Maas, about 108 m off track.

### Achterhoek access review · December 25, 2026

Keep the Doesburg link on hold. The proposed pin near the N317 junction produced two return U-turns. The sign feed also places C1 signs on Hummeloseweg and multiple C12 signs close to the N317. Their scope needs separate verification.

[Hummelo to Baak](netherlands-achterhoek.json) uses only N314. [Motorrijders](https://motorrijders.nl/stories/pitstop/landgezant-3-achterhoek/) describes riding through Hummelo. [Gelderland](https://www.gelderland.nl/wegwerkzaamheden/n314-zutphen-hummelo) reports reopening after maintenance. Check current signs before riding.

Moving the start beyond the divided approach removed a fourth-exit return loop. Each direction now uses exit two at the Normaalrotonde in Toldijk. All five pins snapped exactly. Independent OSRM lengths were 8,259.6 m and 8,259.7 m. At 5 m intervals the maximum offsets from national N314 segments were 7.2 m and 5.0 m. Neither direction matched a placed C1/C2/C7b/C11/C12 sign within 25 m or current or planned NDW works within 90 m through December 27 in the downloaded feeds. No overlap flag against 429 public tracks at 350 m. Mees Dekker’s landscape image shows farmland near the route, not the road itself.

### North Brabant access review · December 25, 2026

[Two short village links](netherlands-brabant.json) use independent OSRM tracks with five exact pins per direction. Neither flagged against 430 public tracks at 350 m. Both use native encoded polylines because rounding GeoJSON to five decimals displaced nine forward vertices by up to 0.68 m. Elevation samples were unchanged.

- N395 Diessen–Middelbeers follows Beerseweg, Voorteindseweg and Hoogdijk. [Motor.nl](https://www.motor.nl/motorroutes/40-kempen-route/) supplies regional context. Stop before the restricted approach near Hertog Janstraat and exclude the Kempenweg return U-turn. Forward and reverse lengths are 5,136.4 and 5,141.9 m. Samples every 5 m stayed within 3.2 m of registered roads. NDW 560267 describes solar park signs without traffic impact. Rosemoon’s Hoogdijk image is 4 m from the track.
- N639 Baarle-Nassau outskirts–Chaam follows Bredaseweg and Baarleseweg. [Motorroutes](https://motorroutes.nl/routes/dongen-baarle-nassau-f3ff008c) supplies regional context. Avoid the village-centre diversion near Brouwerij. Tracks measure 5,944.6 and 5,922.7 m and stayed within 2.9 m of registered roads. No NDW works hit within 90 m through December 27. AFiermas’s Baarleseweg image is 13 m from the track.

Neither final track matched placed C1/C2/C7b/C11/C12 signs within 25 m in the downloaded feed. Check local signs before riding. Hold Gemert–Boxmeer for N272 return loops, potential C12 and C1 conflicts, three work notices and incomplete register coverage.

### Flevoland access review · December 25, 2026

[Harderbos to the Elburg approach](netherlands-flevoland.json) stays on the N306. The [rider report](https://previews.bestbikingroads.com/motorcycle-roads/netherlands/netherlands/ride/harderwijk-elburg-nunspeet-rondje-elburg) provides regional context. Independent OSRM tracks measure 16,704.7 and 16,706.9 m. Five pins snapped exactly in both directions. Neither track requires a U-turn. No overlap flag against 432 public tracks at 350 m.

- Followed all four pages of the national register query (3,083 segments). All 3,421 forward and 3,418 return samples at 5 m spacing stayed within 5.1 m of N306 geometry.
- Two nearby NDW C1 signs reference unnumbered local roads. At Bijsselseweg 600822849 the sign lies 0.6 m from a driveway and 12.6 m from the regional road edge. At Bremerbergdijk 600824478 it lies 1.5 m from the local road and 5.6 m from the regional road. All 98 samples within 55 m of these signs fall inside regional road polygons in the [BGT](https://api.pdok.nl/kadaster/bgt/ogc/v1/collections/wegdeel). Neither local road forms part of the ride.
- No matching NDW works within 90 m through December 27 in the downloaded feeds. Recheck [Spijkweg works](https://www.flevoland.nl/werkzaamheden/werkzaamheden-spijkweg-n306) for the planned spring 2027 detour. Maarten Sepp’s photo shows the lake about 400 m off route. Withheld the mixed terrain profile because embankment heights cannot be distinguished from nearby water and low ground.

Keep N269 separate and on hold. Revised pins removed return loops, but C2 sign photos at Wellenseind and Kempenbaan lack enough context to distinguish the regional carriageway from adjacent cycle paths.

### Altar Valley review · December 25, 2026

[SR 286](arizona-sr286.json) starts south of Three Points and ends in the Sasabe approach north of the port. [ADOT](https://azdot.gov/adot-blog/historic-highway-286-reaches-ranches-tiny-border-town-sasabe) describes the highway. [Rider Magazine](https://ridermagazine.com/2019-ktm-790-adventure-tour-test-review/) describes the connecting road, which this ride excludes.

- Independent OSRM tracks measured 69,292.6 m and matched exactly in reverse. All five pins snapped exactly and all steps stayed on AZ 286. Each direction had 14,041 samples at 5 m spacing within 9.2 m of the ADOT network. No overlap flag against 433 public tracks.
- ADOT HPMS layers 54 and 20 show eight continuous asphalt or bituminous segments from mile 0.1543 to 45.0387 and a two-way facility. The USGS terrain profile has 279 samples. The peak photo is regional. The Sasabe church photo is off route.
- Neither Sasabe nor SR 286 appeared in the 39 listed [TransView road closures and cautions](https://www.transview.org/Incidents#RoadClosures). Check [AZ 511](https://az511.gov/) and local signs before riding. Hold West Arivaca Road because of two flood cautions near Marley’s Ranch. The separately reviewed 36.1 km Arivaca alignment was clear of overlap but has no publication approval from this review.
- Skip the proposed Nogales–Sonoita addition. The [existing Patagonia Highway ride](https://rocketmoto.us/routes/3ed3b606-fe61-4607-b7b6-133394385be4) has no indexed state, so a state-only search misses it.

### Southern SR 83 review · December 25, 2026

[Sonoita to the Parker Canyon Lake turnoff](arizona-sr83-south.json) follows SR 83 south of SR 82. It excludes the lake access road. The two photos show the destination beyond the reviewed route. [Motorcycle Roads](https://www.motorcycleroads.com/motorcycle-roads/arizona/route-83-to-parker-canyon-lake?s=32) reports rough patches. Historical observations do not establish present pavement condition.

- Independent OSRM runs measured 44,959.5 m each with 1,057 vertices, exact pins and identical coordinates in reverse. All steps used AZ 83. No overlap flag against 434 tracks, including the published northern ride.
- Each direction had 9,507 samples at 5 m spacing within 9.2 m of both the ADOT centerline and the paved HPMS layer 54 lines for S 083. The unrelated county feature marked unknown was excluded. Layer 20 reports a continuous two-way road. USGS terrain yielded 181 samples. The southern 13.7 km of the state surface geometry accumulated about 3,916 degrees of absolute heading change versus 614 degrees over 11.4 km near Sonoita. The briefing calls out the tighter southern bends.
- [AZ 511](https://az511.gov/list/events/traffic) listed an alternating traffic operation January 5–6, 2027 at MP 58, north of this ride. No matching Parker Canyon restriction appeared. Check again before departure.

### SR 90 through Whetstone · December 25, 2026

[Benson outskirts to Sierra Vista](arizona-sr90.json) follows the [Rider Magazine corridor](https://ridermagazine.com/southeast-arizonas-wild-west/) past Kartchner Caverns. The initial median pins produced one southbound and four northbound U-turns. Placing separate pins on the two carriageways removed all five. Independent OSRM tracks measured 39,538.8 and 39,526.8 m with zero pin offset. Both used AZ 90 throughout. No overlap flag against 435 public tracks.

All 8,029 forward and 8,054 return samples were within 12 m of ADOT SR 90 geometry and paved HPMS segments. The USGS terrain profile contains 160 samples. Apache Peak and the Whetstone Mountains photo locations are 369 m and 24 m from the drive. The snow-track image was excluded. [AZ 511](https://az511.gov/list/events/traffic) listed adjacent work on N Skyline Drive, with no matching SR 90 mainline closure. Check current conditions before departure.

### Gabbs Valley Road · December 25, 2026

[SR 361](nevada-sr361.json) follows the state highway from just beyond US 95 near Luning to just before US 50 near Middlegate. [Rider](https://ridermagazine.com/2016-honda-africa-twin-dct-touring-review/) identifies Gabbs on SR 361 in a fuel planning discussion. It does not establish station availability or the full path. Use the [NDOT Luning map](https://www.dot.nv.gov/home/showpublisheddocument/1369/638689984329470000) and the [agency centerline](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) for alignment.

- Query RouteNameFull SR361 in WGS84. Assemble 79MI path 0, 79NY, 79MI path 1 and 79CH in that order. Place endpoints 100 m inside each limit and intermediate pins at fifths of the original line. OSRM driving in both orders returned only SR 361, no U-turns, snaps under 5 m, identical reversed polyline5 points and 100.93 km in about 110 minutes. Endpoints are routing references.
- All 5,052 samples at 20 m spacing fell within 8.4 m of both NDOT and [FHWA](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) mainlines. All 214 federal records for STATE_ID 32 and RouteNumber 361 report FACILITY_TYPE 2. Missing SURFACE_TYPE records preclude a full surface claim. The 405 zoom 12 terrain samples are ground estimates. No technical or difficulty rating assigned.
- The 350 m corridor comparison found no flagged overlap across 436 published tracks. Inspected both Famartin images, Commons 34558264 and 34558257, under CC BY-SA 4.0. The view south shows a flash flood warning. The town panorama illustrates Gabbs and does not identify a stop.

### Secret Pass access hold · December 25, 2026

**Do not publish this draft while the alternate-route advisory remains.** [Nevada 511 traffic events](https://www.nvroads.com/list/events/traffic) filtered by 229 showed bridge work on SR 229 EL 0.35–2.37, both directions, with flaggers, temporary signals and possible 30-minute delays. The notice was updated November 12, 2026 and recommends considering another route. The affected section is on the approach from Halleck. Recheck before release, refresh the access note, repeat live validation and rehearse the exact revised payload. Only the pre-advisory copy was rehearsed with forced rollback. The same traffic list returned no matches for 361, 359 or 206 during this check. Absence from the list does not establish clear roads.

[Halleck to Secret Pass](research/nevada-sr229.json) follows the SR 229 portion of the [Nevada Rider Motorcycle Safety Program ride](https://nevadarider.com/rides-secret-pass/) south of exit 321 to the pass. It excludes the interstate, the return and the extension to US 93. The highway endpoint does not indicate a safe place to stop or turn around.

Use the [Gabbs Valley procedure](#gabbs-valley-road--december-25-2026) with NDOT 47EL vertices 0 through 684 inclusive and FHWA RouteNumber 229. Start 100 m inside the line and retain its endpoint at 40.814458, -115.197825. OSRM reported 33.22 km in 38 minutes, snaps under 3 m, no U-turns, only SR 229 and identical reversed tracks. All 1,661 samples fell within 7 m of both NDOT and FHWA facility type 2. Withhold surface and difficulty. The elevation profile uses 134 zoom 12 terrain estimates. Checked both Famartin photos (Commons 27474183 and 27474189, CC BY-SA 3.0). No corridor flag across 437 published tracks. Chrome and WebKit verified GPX and map handoffs at 390 and 1366 px.

The longer research lead remains separate. OSRM marked a U-turn at 40.628286, -115.267218 outbound and 40.628088, -115.266329 returning. The respective bearings changed from 187 to 142 and 215 to 247 degrees. Neither represents a literal reversal. Inspect the junction and the 35 m maximum displacement independently before considering the extension. Do not ignore U-turn warnings globally.

### Paradise Valley and Jiggs · December 25, 2026

Use the state highway portions of Nevada Rider's [Paradise Valley](https://nevadarider.com/rides-paradise-valley/) and [Jiggs](https://nevadarider.com/rides-jiggs/) itineraries. Omit the connecting roads from Winnemucca and Elko and provide the return through the direction control. Follow the [Gabbs Valley procedure](#gabbs-valley-road--december-25-2026) using NDOT 59HU in stored order and 46EL in reverse. Compare the polylines against both inventories using auditSurface every 20 m. All FHWA records in these two extracts report FACILITY_TYPE 2. Both extracts have surface gaps. Withhold surface and difficulty.

| Ride | OSRM km / min | Samples | Maximum offset to either inventory | FHWA records | Zoom 12 terrain samples | Commons IDs |
|---|---|---:|---:|---:|---:|---|
| [SR 290](nevada-sr290.json) | 28.79 / 43 | 1,441 | 5.2 m | 67 | 117 | 33503519, 33503527 |
| [SR 228](nevada-sr228.json) | 42.95 / 31 | 2,151 | 4.7 m | 109 | 173 | 29115474, 29115462 |

Each driving preview followed only its named highway. Both directions matched point for point after reversal, with no U-turns and snaps below 3 m. Neither ride flagged a corridor overlap at 350 m across 437 published tracks. Visually reviewed the four Famartin photographs under CC BY-SA 3.0. The [Nevada 511 traffic list](https://www.nvroads.com/list/events/traffic) returned no match for 290. It reported flaggers and no passing on SR 228 near Belloak Drive through January 1, 2027. The dated advisory is in the road notes. Recheck before removing it.

The [Genoa itinerary](https://nevadarider.com/rides-lake-tahoe-genoa-loop/) supports only part of SR 206 from Kingsbury Grade to Genoa. Verify the rest separately before including the full state route.

### Pinal Pioneer Parkway · December 25, 2026

[SR 79](arizona-sr79.json) runs south from Florence to just before Oracle Junction. [Rider Magazine](https://ridermagazine.com/arizona-motorcycle-rides-florence-phoenix-tucson/) describes the Florence ride and Tom Mix Memorial. The article also references AZ 77 on the approach from Tucson. Use the agency centerline for the road number and route, not the article's highway numbering.

- Select trimmed RouteId S 079 on [ADOT layer 6](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6) in WGS84. Reverse vertices 0–743 inclusive. Start and finish 100 m inside the limits with intermediate pins at fifths. OSRM returned 67.12 km in 49 minutes, only AZ 79 including its historic US 80 designation, snaps under 2 m and no U-turns. Reversing the return line matched every forward coordinate.
- All 3,360 samples at 20 m spacing fell within 7.8 m of the centerline, [surface inventory](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54) and [two-way records](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/20). The 3,292 asphalt and 68 bonded wearing course matches support paved classification. Terrain estimates use 270 zoom 12 samples. Difficulty remains unknown.
- The [ADOT passing lanes](https://azdot.gov/news/adot-construct-passing-lanes-sr-79-north-florence) start north of Florence, outside this southern segment. Check [AZ511](https://az511.gov/list/events/traffic) for changes. Both endpoint pins are road references. No corridor flags against 439 public rides. Visually checked Commons 73222275 (Philcomanforterie, CC BY-SA 4.0) and 56943107 (cogdogblog, CC0). The latter shows the desert beside the highway.

### Globe to Thatcher · December 25, 2026

[US 70](arizona-us70.json) covers the Globe–Thatcher section of [Motorcyclist's eastbound account](https://www.motorcyclistonline.com/reviews/bmw-k1600gt-vs-kawasaki-concours-14-vs-triumph-trophy-se-vs-yamaha-fjr1300-conquering-divide/). The endpoint is west of Safford. Use the [ADOT corridor description](https://azdot.gov/news/project-spotlight-us-70-passing-lanes-projects-complete) and the Pinal Pioneer Parkway inventory procedure above. No tribal side trips, stops or access claims are included.

- Use U 070 mainline vertices 0–1050 inclusive, retaining fifths of the line and trimming 100 m inside the ends. OSRM driving reported US 70 including the AZ 77 concurrency, snaps under 5 m, no U-turns and 120.40 km in 96 minutes either way. Save the separate return geometry because the lines differ near 33.12626, -110.11550. Verify all 1,197 outbound and 1,187 return points independently.
- All 6,018 samples each way were within 15.8 m of the ADOT centerline, two-way facility records and pavement inventory. Each direction matched 3,104 asphalt concrete, 1,118 bonded wearing course and 1,796 paved blacktop samples. Use 483 zoom 12 terrain estimates. Difficulty is unclassified. No corridor flag against 440 public tracks.
- The December 25 [AZ511](https://az511.gov/list/events/traffic) review identified intermittent flagging and a pilot car near Ashurst Cemetery Road (MP 308–310) and lane closures approaching Reay Lane (MP 330–336). Check again after April 30 and July 1, 2027 respectively. Inspected Commons 51069618 (Pinal Mountains near Globe) and 80316404 (Pima Town Hall), both CC BY-SA 4.0. The images illustrate the corridor and do not designate stops.

### Nevada centerline bend review · December 25, 2026

Ran scripts/catalog-bends.mjs findBends on all 28 decoded Nevada tracks and separately on each [NDOT ALRS](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) WGS84 path for SR 140, 158, 169, 207, 227, 231, 318, 341, 431, 446, 447 and 722. Pair nearest bend centers under 12 m on the named road. The table lists forward km from the cached start, change of heading on track / centerline in degrees, and separation in meters rounded up. The heading comparison uses 60 m on either side. These are selected examples, not a full inventory of turns or an assessment of current access.

| Ride | NDOT RouteID | Matches (km, degrees, m) |
|---|---|---|
| [Kingsbury Grade](https://rocketmoto.us/routes/06b5ef34-6d52-4719-ab95-d4420b136386) | 39DO | 2.6469, 75.3/76, 6 · 4.2524, 79.7/78.8, 1 |
| [Mount Rose Highway](https://rocketmoto.us/routes/328d5741-5528-4473-b268-bf4ca85f995b) | 99WA | 17.7211, 79.1/80.6, 11 · 19.6869, 80.5/82, 10 |
| [Denio Junction](https://rocketmoto.us/routes/7314546c-95c1-4f36-8036-cd88ee51d8e8) | 21HU | 105.3311, 90/90.7, 1 |
| [Deer Creek Road](https://rocketmoto.us/routes/82f7aa1e-7d69-48da-b306-e2d38f21f548) | 27CL | 0.0672, 64.7/62.1, 3 |
| [Angel Lake](https://rocketmoto.us/routes/e31e8961-0ddf-4ef8-ae57-5b87f27bcd70) | 49EL | 14.2665, 102.3/102.2, 3 · 16.913, 82.2/78.1, 9 · 17.0579, 69.4/64.3, 11 · 17.5587, 102.8/106.9, 7 · 17.7212, 84.5/85.1, 4 |

Eleven of twelve matches are included across eight sections. The milder Angel Lake bend at 19.3361 km (62.4/61, 2 m) was omitted. Notes are bound to the exact stored geometry and its reviewed distance. All five resolved against their original tracks and disappeared with a vertex removed or a kilometer added to the stored distance. Use the Mount Rose cache distance of 42.148 km for reverse offsets.

RM-003 follow-up: changes over 175 degrees require separate review on Mount Rose (29.0399 km), Fallon to Austin (44.2016), Wheeler Peak (5.8153) and Ely to Pioche (110.234). Do not treat these as confirmed turns or remove them without checking intent.

### Utah centerline bend review · December 25, 2026

Compared all 14 Utah tracks with [UDOT ALRS](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) positive-direction mainline records for routes 12, 24, 35, 44, 92, 95, 128, 150, 163, 189, 191, 210, 260, 261, 275 and 276. Ran scripts/catalog-bends.mjs independently on decoded tracks and WGS84 centerlines. Kept selected turns within 12 m of a corresponding bend, measuring heading changes over 60 m each side. Each match below lists forward km, track and agency heading changes in degrees, and separation in meters rounded up. The ranges are estimates. They do not establish current road conditions or access.

| Saved ride | UDOT route and object | Section (km) | Matched bends |
|---|---|---|---|
| [Colorado River Scenic Byway](https://rocketmoto.us/routes/239071f0-77ab-4b21-93f4-321e1668c13a) | 0128PM / 1138 | 92–92.3 | 92.1415, 85.4/92.7, 5 |
| [Monument Valley Highway](https://rocketmoto.us/routes/28c099d3-9151-4038-980c-e4322f6c1e58) | 0163PM / 2673 | 39.9–40.2 | 40.0427, 70.5/66, 8 |
| [Scenic Byway 12](https://rocketmoto.us/routes/9c7c3aba-fc63-4d9f-a909-6affd0cdb37f) | 0012PM / 1129 | 120.5–120.9 | 120.6972, 60/62.3, 6 |
| [Flaming Gorge-Uintas Byway](https://rocketmoto.us/routes/d1d4942a-f344-4eeb-8c6a-acf9f3675745) | 0191PM / 2677 | 93.7–94 | 93.8468, 90.8/91.9, 5 |
| [Utah State Route 44 (Sheep Creek)](https://rocketmoto.us/routes/d4b71019-bce6-448f-a459-d7e3d52dd0dd) | 0191PM / 2677 | 1.4–1.7 | 1.5437, 88.1/91.9, 5 |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 0092PM / 2661 | 7.6–8.6 | 7.7659, 111.5/113.6, 3 · 8.4417, 65.3/73.7, 9 |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 0092PM / 2661 | 14.2–16.2 | 14.3338, 115.2/109.4, 3 · 14.5377, 83.2/80.1, 4 · 14.7204, 77.3/79.1, 4 · 15.1219, 67.5/67.5, 5 · 15.6594, 114.4/112.3, 4 · 16.0426, 144.4/143.9, 5 |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 0092PM / 2661 | 17.4–18.5 | 17.5553, 78.9/77.1, 3 · 17.8383, 149.5/150.8, 5 · 18.0219, 77.9/75.5, 1 · 18.3683, 107.3/108.7, 4 |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 0092PM / 2661 | 20.3–21.4 | 20.4327, 154.6/151.8, 5 · 20.6139, 74.3/71.7, 7 · 20.8858, 82.9/81.9, 3 · 21.2754, 91.6/88.4, 3 |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 0092PM / 2661 | 22.1–23.3 | 22.2905, 61.3/63, 1 · 22.5521, 120.8/120, 1 · 22.7225, 112.7/115.8, 3 · 22.8716, 157.5/158.5, 4 · 23.0821, 105.3/102.8, 3 |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 0092PM / 2661 | 25.8–27.5 | 25.974, 117/113.7, 4 · 26.27, 91.7/89.9, 1 · 27.1131, 115/114.3, 3 · 27.3245, 116.5/117.6, 7 |
| [Moki Dugway](https://rocketmoto.us/routes/ed55d92b-6c39-4930-9d28-e45805a50836) | 0261PM / 2360 | 44.3–45.5 | 44.4394, 116.1/115, 6 · 45.0946, 160.3/159.1, 4 · 45.3123, 71.9/75.4, 5 |
| [Moki Dugway](https://rocketmoto.us/routes/ed55d92b-6c39-4930-9d28-e45805a50836) | 0261PM / 2360 | 45.7–46.8 | 45.8648, 160.8/160.9, 4 · 46.2302, 159.7/156.8, 1 · 46.672, 108.6/109.5, 9 |
| [Moki Dugway](https://rocketmoto.us/routes/ed55d92b-6c39-4930-9d28-e45805a50836) | 0261PM / 2360 | 47.3–47.6 | 47.4258, 163.1/162.6, 8 |

The Flaming Gorge and Sheep Creek tracks share the US 191 bend at 40.86425, −109.48288. Sheep Creek reaches it before SR 44. The Colorado River turn is outside the reviewed return leg. Track length and displayed distance differ by less than 80 m on each ride. Reversal uses the displayed route length.

### Airline Highway from Hollister · December 25, 2026

[CA 25](california-ca25.json) follows the [Pashnit motorcycle itinerary](https://www.pashnit.com/ca-highway-25) from Union Road through Tres Pinos to CA 198. The source describes pavement, rural fuel gaps and heat. [Caltrans](https://roads.dot.ca.gov/roadscell.php?roadnumber=25) reported no restrictions at review. Check conditions before departure. The ride stays on CA 25 at CA 146 and Bitterwater Road. No park entrance or unpaved side trip is included.

Both OSRM directions measured 96,669 m. All 2,082 vertices agree after reversal, with no U-turns, off-highway legs or 350 m corridor flags against 441 public rides. The zoom 12 terrain profile has 388 samples and an estimated peak of 1,869 ft. Leave difficulty and surface percentages unset.

The [road photo](https://commons.wikimedia.org/wiki/File:View_of_I-25_-_panoramio.jpg) is titled I-25. Its recorded location (36.647804, −121.236906) is within 4 m of the CA 25 line. The image shows a two-lane ranch road. The [Bear Valley School photograph](https://commons.wikimedia.org/wiki/File:Bear_Valley_School_-_Pinnacles_NP_California.jpg) is approximately 42 m from the line. Measured with 100 subdivisions per decoded segment. Both images passed visual review and Commons metadata checks.

[Maricopa Highway](research/ojai-ca33.json) remains separate and unpublished. Caltrans reported winter equipment requirements on the mountain segment. The research file retains two reviewed highway photographs, the rider source and 365 elevation samples for recheck.

### French road heights · December 25, 2026

Six profiles use 1,000 road elevation estimates from [© IGN BD TOPO](https://www.data.gouv.fr/datasets/bd-topo-r), December 2026, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). These elevations describe the recorded road network. They cannot establish winter access or closures.

| Saved ride | Samples | Maximum offset, rounded up (m) | Maximum adjacent change (%) |
|---|---:|---:|---:|
| Col de la Madeleine | 202 | 5 | 11.11 |
| Corniche des Cevennes | 244 | 6 | 12.08 |
| Gorges de la Bourne | 103 | 3 | 6.49 |
| Combe Laval | 130 | 9 | 10.42 |
| Col de la Bonette | 201 | 18 | 12.74 |
| Col de Peyresourde | 120 | 12 | 12.08 |

1. Select aligned public French road caches without a profile or path warning. Query [IGN WFS](https://data.geopf.fr/wfs) GetFeature 2.0.0 for BDTOPO_V3:troncon_de_route in CRS:84, GeoJSON. Group consecutive vertices into boxes spanning up to 0.025° longitude and 0.02° latitude. Pad each side by 0.001°. Require complete results for every box and deduplicate by cleabs.
2. Keep in-service roads, ramps and roundabouts marked Libre for light vehicles, excluding private features, Pas de Z and segments with negative endpoints. Use sampleTrack from scripts/catalog-terrain.mjs at equal spacing up to 250 m. For each point project to the closest eligible segment, scaling longitude by cosine of latitude. Interpolate endpoint elevations at the projected position and round to feet.
3. Reject offsets above 25 m, missing heights and absolute adjacent changes above 15% of spacing. Retain only complete profiles passing reviewTerrainProfile. Bind the samples to the encoded track hash and tag ign-bdtopo. The app and reconciliation check coordinates against a metropolitan France bounding box, including Corsica. A changed track suppresses the estimate.

Withheld Annecy, Cap Corse, Bavella, Nesque, both Grandes Alpes sections and Aubisque for missing or distant matches. Piana reached 16% and was also withheld.

### French bend and winter review · December 25, 2026

[IGN BD TOPO](https://www.data.gouv.fr/datasets/bd-topo-r) via Géoplateforme WFS BDTOPO_V3:troncon_de_route, December 2026, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). See [matched features](../../src/data/ignBends.ts).

Compare track and named in-service, freely accessible, non-private road bends using headings 60 m either side. Require turns from 85° to under 176°, centers under 10 m apart and turn estimates within 8°. Prioritize seasonal restrictions then larger turns, separating selections by at least 3 km. Round angles to 5° and windows of ±180 m to tenths of a kilometer. Gorges de la Bourne had no qualifying match.

Sample each track every 20 m. Count samples beyond 20 m of an eligible road and nearby matches without Double sens separately. Junctions and roundabouts can affect matches. These flags cannot establish legal travel direction or current access. A dash means no winter record identified in this check.

| Ride | Samples | Beyond 20 m | Other direction codes | Winter inventory |
|---|---:|---:|---:|---|
| Col de la Madeleine (Aigueblanche to La Chambre) | 2511 | 0 | 19 | D213 [{"cycle": "Hiver"}] |
| Lac d'Annecy & Col de la Forclaz | 1717 | 68 | 156 | — |
| Corniche des Cevennes (Saint-Jean-du-Gard to Florac) | 3037 | 2 | 52 | — |
| Gorges de la Bourne (Pont-en-Royans to Villard-de-Lans) | 1271 | 0 | 32 | — |
| Cap Corse (Corsica) | 6165 | 19 | 85 | — |
| Col de Bavella (Corsica) | 1995 | 4 | 8 | — |
| Combe Laval & Vercors Balcony Roads | 1605 | 0 | 1 | — |
| Col de la Bonette (Cime de la Bonette) | 2489 | 0 | 10 | null [{"cycle": "Hiver"}], M2205 [{"cycle": "Hiver"}] |
| Gorges de la Nesque & Mont Ventoux | 3941 | 186 | 29 | D974 [{"fin": "30 avril", "cycle": "annuel", "debut": "15 novembre", "periode": "Fermeture hivernale"}] |
| Route des Grandes Alpes (South: Briancon to Menton) | 13304 | 59 | 355 | D902 [{"cycle": "Hiver"}], null [{"cycle": "Hiver"}], M2205 [{"cycle": "Hiver"}] |
| Calanques de Piana (Corsica West Coast) | 2035 | 1 | 6 | — |
| Col de Peyresourde (Bagneres-de-Luchon to Loudenvielle) | 1488 | 0 | 30 | — |
| Col d'Aubisque & Cirque du Litor | 2542 | 15 | 79 | D918 [{"cycle": "Hiver"}] |
| Route des Grandes Alpes (North: Thonon to Briancon) | 17537 | 3542 | 813 | D1090 [{"cycle": "Hiver"}], D902 [{"cycle": "Hiver"}] |

### Dulzura to Campo · December 25, 2026

[CA 94 catalog entry](california-ca94.json). [MotoWhere](https://www.motowhere.com/maps/route/State-Route-94-ride) and a [local rider account](https://www.socalregion.com/ride-to-campo/) document the ride. [Caltrans](https://dot.ca.gov/caltrans-near-me/district-11/current-projects/sr94sr188-assetmanagement) identifies the communities and Tecate branch. Check [current restrictions](https://roads.dot.ca.gov/roadscell.php?roadnumber=94) before departure.

Move the finish from the initial Moore Road snap to Forest Gate Road. Both OSRM requests now have zero endpoint offset, only CA 94 steps and 874 identical vertices in reverse order. Estimate 35.17 km and 29 minutes. No corridor flags against 442 decoded public tracks at 350 m. Both Potrero photos by RightCowLeftCoast are within 15 m of the line, visually reviewed and licensed CC BY 4.0. Difficulty remains unknown.

### Williams to Tusayan on SR 64 · December 25, 2026

[Catalog entry](arizona-sr64.json). [Rider Magazine](https://ridermagazine.com/arizona-motorcycle-adventure-from-prescott-to-the-grand-canyon/) documents the northbound ride. Review [ADOT pavement work](https://azdot.gov/projects/northcentral-district-projects/sr-64-i-40-to-pipeline-road-pavement-preservation), [wildlife study](https://apps.azdot.gov/files/ADOTLibrary/publications/project_reports/pdf/az626.pdf) and [AZ511](https://az511.gov/) before departure. No park entry or parking assumed.

The first alignment included I-40 and doubled back via Coyote Lane. Pins on SR 64 north of Williams and before the Tusayan airport roundabout keep both OSRM tracks on SR 64. Under 0.1 m endpoint offsets, 341 points in exact reverse order, 78.30 km and about 58 minutes. No flagged matches at 350 m against 443 public tracks. Two visually reviewed photos by APK under CC BY-SA 4.0, both within 12 m of a sampled vertex. Difficulty remains unknown.

### Flagstaff to Valle on US 180 · December 25, 2026

[Catalog entry](arizona-us180.json). The [Motorcycle Roads rider comment](https://www.motorcycleroads.com/motorcycle-roads/arizona/grand-canyon-south-rim?s=52) recommends US 180 as an alternative to Williams. The [ADOT corridor plan](https://azdot.gov/sites/default/files/media/2022/09/US180CMP-FinalReport.pdf) identifies the highway, Fort Valley scenery and winter traffic issues. Check [AZ511](https://az511.gov/) before departure.

Replace Garrett Lane and South Walnut Road snaps with the Hidden Hollow Road and SR 64 junctions. Only US 180 steps, zero offsets and 534 OSRM vertices matching in reverse order. Estimate 73.49 km and 61 minutes. No overlap flags within 350 m against all 444 decoded public tracks. Visually reviewed the San Francisco Peaks photo by Nicholas A. Tonelli (CC BY 2.0) and winter scene by Brady Smith, Coconino National Forest (CC BY-SA 2.0). Both within 25 m of a track vertex. No difficulty rating assumed.

### Chino Valley and Cedar Canyon · December 25, 2026

- [SR 89 to Ash Fork](arizona-sr89.json). [Rider Magazine](https://ridermagazine.com/arizona-motorcycle-adventure-from-prescott-to-the-grand-canyon/) and [ADOT](https://apps.azdot.gov/CNSAWS/planholders/2021008) document the ride and Paulden corridor. Move the first pin north of the Chino Valley roundabout and finish at East Lewis Avenue to eliminate an I-40 detour. Only AZ 89 steps, 51.87 km and 302 vertices. G. Edward Johnson’s Ash Fork welcome sign (CC BY 4.0) and Ken Lund’s aerial of Paulden (CC BY-SA 2.0) show nearby places. Neither pin implies parking.
- [SR 14 from Cedar City](utah-sr14.json). [Rider Magazine](https://ridermagazine.com/scenic-utah-three-backroad-byways-one-harley/) and the [UDOT study](https://maps.udot.utah.gov/wadocuments/Apps/Region4/Storymaps/PIN15223/SR_14-Report_4-24-13.pdf) document the plateau crossing. Use 400 East and the US 89 junction to remove local streets and the Lutherwood Road extension. Crossroad routing confirmed US 89. Only SR 14 steps, 64.52 km and 1,181 vertices. DXR’s highway view (CC BY-SA 4.0) and Ken Lund’s lava flow (CC BY-SA 2.0) are within 18 m of track vertices. Zoom 12 failed terrain checks. Discarded a mismatched tile request and rebuilt from isolated zoom 13 tiles, estimating 5,865–9,908 ft.

Both OSRM tracks reverse exactly, with endpoint offsets under 0.1 m and no flags against 445 public tracks at 350 m. All four photos visually reviewed. Difficulty unknown for both rides.

### Terrain cache verification · December 25, 2026

For new runs, use `--tile-paths` for both listing and reading tiles. Omit `--world` for contiguous US coverage. For legacy flat caches, omit `--tile-paths` and keep separate directories per zoom. The generator withholds all-zero profiles for manual review, including potential sea-level routes.

Replaying Cedar Canyon with mismatched zoom tiles now withholds the profile. Correctly keyed tiles reproduced all 1,221 elevation samples across Cedar Canyon, Chino Valley, Flagstaff to Valle, Williams to Tusayan and Dulzura to Campo. No empty or all-zero profiles found among 201 bundled and 73 public database profiles. These checks do not establish road deck height or detect every possible source mismatch.

### Northern Arizona travel lanes · December 25, 2026

Use [ADOT 2025 TravelSurfaceType](https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54) with WGS84 geometry and [auditSurface](../../scripts/audit-surface.mjs). Match the exact 32-character RouteId with two leading spaces. The U 180 record here has 1 in the last position. The blank suffix missed this corridor by up to 24.3 km. Exclude ramps and unrelated branches.

| Route | RouteId | Samples at approximately 20 m | Maximum offset rounded up |
| --- | --- | ---: | ---: |
| [Williams to Tusayan](arizona-sr64.json) | S 064 | 3,924 | 6.6 m |
| [Chino Valley to Ash Fork](arizona-sr89.json) | S 089 | 2,599 | 5.9 m |
| [Flagstaff to Valle](arizona-us180.json) | U 180 ending in 1 | 3,676 | 10.2 m |

All 10,199 samples matched asphaltic concrete. Report 100% paved for the reviewed tracks. This inventory does not establish present lane conditions or shoulder material. Apply only against matching originals, including title, owner, stage details, pins, encoded track and distance.

### Parowan to Panguitch via Brian Head · December 25, 2026

[SR 143 entry](utah-sr143.json). [Rider Magazine](https://ridermagazine.com/national-parks-alpine-passes-and-the-bard-a-southern-utah-motorcycle-ride/) documents motorcycle travel through Brian Head. [Panguitch City](https://panguitchutah.gov/scenic-drives/) describes the Patchwork Parkway. Review [Cedar Breaks conditions](https://www.nps.gov/cebr/planyourvisit/conditions.htm) and [UDOT Traffic](https://www.udottraffic.utah.gov/) for temporary closures. The ride excludes SR 148.

Pin Center Street at 300 East, remove the Brian Head side road and end at the US 89 junction to avoid 942 m on Main Street. All four pins snapped exactly. Both OSRM directions gave 75.79 km and 1,145 identical vertices in reverse order with only SR 143 steps. No corridor flags at 350 m against 447 decoded public rides. Two public-domain photos by A. E. Crane were visually checked within 25 m of track vertices. The 305 zoom 13 terrain samples peak at an estimated 10,595 ft. Difficulty remains unverified.

#### UDOT follow-up on SR 143 and SR 14

Compare [UDOT ALRS](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) WGS84 records 0143PM (1155) and 0014PM (1151) using scripts/catalog-bends.mjs. On SR 143 the paired bends at 16.5557 and 16.7106 km from Parowan match within 0.6 and 1.7 m respectively. Track and centerline heading changes are 124.1°/124.1° and 132.6°/134.6°. The reviewed section spans 16.4 to 16.9 km from Parowan, mirrored from Panguitch. Exclude the 25.7558 km turn at the SR 148 junction from the pair. SR 14 had no corresponding agency bend with these settings.

### Huntington Canyon to the Wasatch Plateau · December 25, 2026

[Reviewed SR 31 ride](utah-sr31.json). [Best Biking Roads](https://www.bestbikingroads.com/motorcycle-roads/united-states/routes/utah) lists UT31 Huntington Canyon. [Recreation.gov](https://www.recreation.gov/camping/gateways/13704) confirms the corridor and [Visit Utah](https://www.visitutah.com/getmedia/3ff4e10f-f3ac-416a-a2c1-5ed923c17102/Scenic-Byway-ADA.pdf#page=31) identifies the paved plateau crossing.

Hold the Fairview approach. OSRM used an unnamed 421.6 m segment near SR 264, up to 124 m from [UDOT ALRS](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) 0031PM (2465). Adding highway pins introduced a U-turn. The reviewed climb from Huntington stops before the discrepancy. All 3,127 samples matched the agency line within 9.1 m. Three zero-offset pins and 1,450 identical vertices in reverse order, 62.51 km, no off-highway steps or overlap flags against 448 public tracks at 350 m. No parking or turnaround implied.

Checked two Commons photos within 10 m of the track, a public-domain Forest Service canyon view and Braddah n8’s Huntington power plant under CC BY-SA 4.0. Zoom 13 terrain estimates peak at 9,791 ft across 252 samples. Difficulty unverified.

### Central and southern Utah pavement review · December 25, 2026

[Best Biking Roads](https://www.bestbikingroads.com/motorcycle-roads/united-states/routes/utah) lists SR 20 at Burnt Peak and SR 62 through Kingston Canyon. [UDOT](https://zionarea.udot.utah.gov/road-restrictions-2/) describes the I-15 to US 89 connection. The [SR 62 designation](https://le.utah.gov/xcode/Title72/Chapter4/C72-4-S112_1800010118000101.pdf) traces Kingston, Otter Creek and Plateau Junction.

Use [UDOT ALRS](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0) Route_ID and [Pavement Condition 2025](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Pavement_Condition_2025/FeatureServer/0) RoadName with the same positive mainline identifier. Map ObjectID and Pavement_Type to the auditSurface input fields. All samples at approximately 20 m spacing matched asphalt. Maximum offsets rounded up.

| Ride | Mainline | Samples | Pavement offset | Centerline offset |
|---|---|---:|---:|---:|
| [Burnt Peak](utah-sr20.json) | 0020PM | 1,649 | 6.1 m | 6.4 m |
| [Kingston Canyon](utah-sr62.json) | 0062PM | 3,457 | 6.1 m | 7.2 m |
| [Cedar Canyon](utah-sr14.json) | 0014PM | 3,224 | 11.5 m | — |
| [Brian Head](utah-sr143.json) | 0143PM | 3,790 | 10.0 m | — |

For SR 20 and SR 62 remove junction overshoots and the initial unnamed interchange segment on SR 20. Corrected OSRM routes contain only intended highway steps and reverse exactly (463 and 754 points respectively). No overlap flags at 350 m against 449 decoded tracks. Reviewed two western SR 20 views by Famartin (CC BY-SA 3.0) and Kingston Canyon and reservoir images by Ken Lund (CC BY-SA 2.0). Zoom 13 terrain yielded 133 and 278 samples. Difficulty unknown.

Hold SR 72 pending appropriate photos. Its 2,856 samples matched asphalt within 15.8 m but a nearby image title referred to Monroe, leaving its location uncertain. Hold Monte Cristo for [winter closure](https://ogdenvalley.udot.utah.gov/recreation/scenic/) and Eccles Canyon for motorcycle-specific evidence.

### Reviewed pin terrain additions · December 25, 2026

Match the saved track digest, ID and title to [reviewed navigation pins](../../src/data/reviewedRoutePins.ts). Retain the original navigation warnings. Elevation describes the stored path even when external directions diverge. These additions leave the original geometry and pins intact.

For 20 tracks, use the Terrain cache verification procedure above at zoom 13 with [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), including international tile attribution outside the US. Retain five of seven US and five of thirteen international results. Eight failed generation. Hold Atlantic Highway and Zeeland Bridge for road height evidence because terrain dips below sea level.

For three French tracks, use the [IGN BD TOPO](https://www.data.gouv.fr/datasets/bd-topo-r) WFS procedure above and [auditIgnRoad](../../scripts/ign-road-audit.mjs), December 2026, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Require explicit non-private status for this batch. The earlier Gorges de la Bourne estimate used roads marked Libre with unspecified private status near D531. This stricter filter reproduces five of six earlier profiles and leaves the earlier batch unchanged. Dordogne and Vosges stayed within 7 and 12 m and below 11.35% and 11.49% adjacent change respectively. Withhold Gorges du Tarn because four points exceeded 25 m.

| Route | Samples | Source tag |
|---|---:|---|
| [Silver State Highway](https://rocketmoto.us/routes/2dcf2f4a-b723-4857-b4fb-6ea021e5b18b) | 683 | Mapzen / USGS |
| [Wheeler Peak Scenic Drive](https://rocketmoto.us/routes/7ff8e544-a103-467c-89b8-60b2852fe3ae) | 87 | Mapzen / USGS |
| [Lamoille Canyon Scenic Byway](https://rocketmoto.us/routes/a707e261-d698-4249-be4f-fb27e42408c9) | 200 | Mapzen / USGS |
| [Klamath River Highway (CA-96)](https://rocketmoto.us/routes/1ea529c1-61ca-4100-bcd1-45929ca2d16b) | 446 | Mapzen / USGS |
| [Valley of Fire Scenic Drive (Mouse's Tank Rd)](https://rocketmoto.us/routes/35f1a7eb-d977-4d15-967c-0baf0decaf92) | 36 | Mapzen / USGS |
| [Glencoe & Glen Etive (A82)](https://rocketmoto.us/routes/3919db83-9be6-4f19-811b-76c55d828c0b) | 165 | world:eudem,srtm,gmted,etopo |
| [Gallipoli Peninsula (Eceabat to Cape Helles)](https://rocketmoto.us/routes/45c59d6f-51f0-4fdd-8c1e-fa3d3d949bc3) | 172 | world:eudem |
| [Lombok Mandalika & South Coast](https://rocketmoto.us/routes/3b124890-a3ba-43d8-a896-0fe8e2ab3688) | 83 | world:srtm,gmted |
| [El Kelaa M'Gouna Valley of Roses](https://rocketmoto.us/routes/bab2fb09-7c9b-42d0-b4b1-1e0cfb012850) | 300 | world:srtm |
| [Borobudur & Menoreh Hills (Central Java)](https://rocketmoto.us/routes/82dd7d1c-7dec-41b2-90dc-30c55877fd5b) | 164 | world:srtm |
| [Dordogne Valley Scenic Run (Sarlat to Rocamadour)](https://rocketmoto.us/routes/12fd4d65-edff-4113-bb52-ed5403d1fb0b) | 286 | ign-bdtopo |
| [Route des Cretes (Vosges Mountains)](https://rocketmoto.us/routes/7338b7e8-e97d-4eaa-8f8f-9cb0146100c1) | 352 | ign-bdtopo |

2974 samples. Set RM_TERRAIN_IDS to the comma-separated route IDs above and RM_PREVIEW to the site origin for scripts/test-terrain.cjs. Repeat with RM_WEBKIT=1.

### Vosges and Tarn bend review · December 25, 2026

Reuse the three sets of [IGN BD TOPO](https://www.data.gouv.fr/datasets/bd-topo-r) road features from the reviewed pin terrain check, December 2026, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Apply the French bend and winter method above to named carriageways marked non-private and Libre. The Dordogne track had no qualifying pairs. Of eight Vosges and eleven Tarn pairs, retain two per ride, separated by at least 3 km. These positions follow the saved line even when an original pin lies elsewhere.

| Road | IGN feature | Forward km | Track / road angle | Offset |
|---|---|---:|---:|---:|
| D148 | TRONROUT0000000048126717 | 22.9612 | 160.3° / 159.4° | 0.30 m |
| D430 | TRONROUT0000000043531281 | 44.7322 | 92.0° / 94.2° | 1.60 m |
| D986 | TRONROUT0000000353802294 | 32.5662 | 172.0° / 171.5° | 1.69 m |
| D16 | TRONROUT0000000099559162 | 57.4985 | 165.7° / 165.5° | 2.66 m |

D430 lists Hiver in periode_de_fermeture. Keep the warning seasonal without inferring dates, current access or clearance for the reverse trip.

### French legacy track terrain · December 25, 2026

Nine public road caches with French coordinates lack stage metadata, have aligned endpoints and passed the path screen. Recheck the complete encoded path against the live cache. Use the saved road distance in km and the international terrain procedure at zoom 13 with 820 [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). Source headers for all retained profiles identify EU-DEM. Produced using Copernicus data and information funded by the European Union - EU-DEM layers. [Attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

| Saved route | Road km | Samples |
|---|---:|---:|
| [Route des Grandes Écoles](https://rocketmoto.us/routes/08995e74-b920-4c4d-b4aa-7e8a77f93922) | 70.863 | 285 |
| [Route des Crêtes](https://rocketmoto.us/routes/2152b6a0-2988-44e9-9899-fa51fc6836f9) | 21.535 | 88 |
| [Loire Valley Castles](https://rocketmoto.us/routes/50c58d0e-5aa5-415b-88a9-884cb1aabb97) | 233.409 | 935 |
| [Burgundy Wine Route](https://rocketmoto.us/routes/8909f8dc-a33b-4449-aef7-8f71e6703d99) | 316.055 | 1266 |
| [Champagne Route](https://rocketmoto.us/routes/9956ee7f-08db-46d8-8c1c-143971087331) | 168.768 | 677 |
| [Route des Châteaux de la Loire](https://rocketmoto.us/routes/b4392e9b-2277-4bbd-b838-a9d8026f1b1f) | 290.776 | 1165 |
| [Normandy Coastline](https://rocketmoto.us/routes/b8bc5b10-62d0-4ff9-8aa1-e49bdf519077) | 189.275 | 759 |
| [Route des Vins d'Alsace](https://rocketmoto.us/routes/cbb48fd3-dbab-4e0e-ada6-4814eb264da4) | 491.456 | 1967 |

Retained 7142 elevation samples. The 3,732-point Route des Grandes Alpes profile had a 17.68% adjacent change beyond the 15% screen. Withhold pending better evidence. No IGN samples were used here. Four IGN comparisons had coverage gaps and five feature sets were incomplete. These estimates describe terrain along the saved approach. They do not validate route names, bridge deck height, tunnels or current access.

### Alpine and Douglas · December 25, 2026

- [Alpine to the Springerville approach](arizona-alpine-north.json) follows the northern section of [MotoWhere's US 191 ride](https://www.motowhere.com/maps/route/State-Route-191). The Nutrioso segment shares US 180. The endpoint is south of Springerville. The Tal-Wi-Wi Tank photo depicts nearby scenery off the highway.
- [Douglas outskirts to the state line](arizona-douglas-east.json) follows the northeast continuation mentioned by [Motorcycle Roads](https://www.motorcycleroads.com/motorcycle-roads/arizona/nogales-to-douglas?s=32) and [ADOT historic roads](https://azdot.gov/about/historic-and-scenic-roads/list-historic-roads). The welcome sign is at the border near the end of this track.

Run OSRM driving with the three pins in each direction, steps and full polyline5 geometry. The reversed coordinates match exactly, 585 vertices for Alpine and 988 for Douglas. Neither flagged at 350 m against all 451 public tracks. For ADOT use the Topock method above with mainline U 180 (suffix 2) and S 080 (blank suffix). Each route links the exact network, surface and facility inventories. Sample every 20 m. All 2,044 Alpine samples matched asphalt and two-way roadway within 5.58 m. All 3,737 Douglas samples matched two-way roadway within 2.99 m, including 3,735 asphalt and two bituminous surface treatment samples. Check current restrictions before riding. Use zoom 13 terrain tiles and the Commons author and license records in each batch.

Hold the Safford approach. The first US 191 result used East Lone Star Road. Starting beyond the US 70 split removes that connector. From 32.793498, -109.545858 via 32.815457, -109.489663 to 32.854116, -109.295420 the two directions match at 315 vertices over 25,104.5 m. All 1,255 samples matched asphalt and two-way US 191 within 9.62 m. No corridor flag against 451. Verify ride sourcing and two relevant photos before staging.

### India and Brazil legacy elevations · December 25, 2026

From 453 public IDs select 25 aligned legacy caches in India and Brazil with no stage, existing profile or path flag. Exclude the two listing discrepancies from this pass. Require decoded length within 2% of the cached road distance. Use the international terrain procedure, [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) and source headers for USGS SRTM and GMTED2010. Review 564 tiles at zoom 12, then 674 tiles at zoom 13 for the 13 generation failures and Gokarna. Keep the 15% adjacent-change screen at both resolutions. Hold Gokarna and Rio to Teresópolis for coastal review because one resolution includes negative heights. Twelve further candidates failed at both resolutions.

| Track | Profile km | Samples |
|---|---:|---:|
| [Chikmagalur](https://rocketmoto.us/routes/21461085-a7ba-48a3-a2e1-918c80007a4f) | 237.57 | 952 |
| [Hogenakkal Falls](https://rocketmoto.us/routes/384bf0ef-e4b9-46db-afdd-08a741973e8d) | 156.138 | 626 |
| [Vassouras to Volta Redonda (BR-393)](https://rocketmoto.us/routes/549306c1-9cbe-4b31-aba7-74ddaf5ad33f) | 56.21 | 226 |
| [Pondicherry](https://rocketmoto.us/routes/68465fa0-286b-452c-99df-063241c0dcbb) | 333.133 | 1334 |
| [Delhi to Agra via Yamuna Expressway](https://rocketmoto.us/routes/7017cf85-73af-4b99-bbc0-d9841d791e1c) | 207.786 | 833 |
| [Delhi to Rishikesh](https://rocketmoto.us/routes/7f30a076-2d9d-414e-a6e4-17099355af85) | 247.679 | 992 |
| [Delhi to Alwar](https://rocketmoto.us/routes/7fa54d46-0245-4885-bceb-172d0d40be35) | 174.427 | 699 |
| [Delhi to Jaipur](https://rocketmoto.us/routes/bec63210-3c7d-4b83-a688-854f329ee3fd) | 274.24 | 1098 |
| [Coorg (Madikeri)](https://rocketmoto.us/routes/f21d55e8-4384-4234-b16e-9f693f800748) | 259.835 | 1041 |
| [Mysore](https://rocketmoto.us/routes/f594f692-5552-4b24-8b0c-c3a06e24b3e4) | 145.87 | 585 |
| [BR Hills (Biligiriranga Hills)](https://rocketmoto.us/routes/fae2a6a7-ae04-4b37-b724-6eae5ab5fbbc) | 172.476 | 691 |

All 9,077 retained samples come from zoom 12. The graph follows the stored road cache and can differ in length from the listing. No route names, restrictions, road access or bridge heights inferred from terrain.

### Grand Mesa correction · December 25, 2026

Replaced the December 24 draft with [six highway pins](colorado-grand-mesa.json). The [motorcycle account](https://www.motorcycleroads.com/motorcycle-roads/colorado/grand-mesa-colorado-state-route-65) rides the opposite way. The [CDOT byway](https://www.codot.gov/travel/coloradobyways/northwest/grand-mesa) lists 63 miles. This specific track stays on CO 65 from just north of CO 92 to just south of I-70, excluding the Lands End spur. Moving the start onto CO 65 eliminated a 628 m excursion on CO 92.

The [CDOT detailed segments](https://dtdapps.codot.gov/server/rest/services/Webapps/HighwaySegments/MapServer/2/query?where=ROUTE%3D%27065A%27&outFields=ROUTE,REFPT,ENDREFPT,SEG_LENGTH,PRISURF,DESCRIPTION&orderByFields=REFPT&outSR=4326&f=geojson) include 547 asphalt records. Match PRISURF to SurfaceType_Value and LineString coordinates to a single Esri path. All 4,888 samples in each direction were within 15.47 m. OSRM driving returned 97,748.1 m, matching all 2,283 points reversed, with every step referencing CO 65. No corridor flag against 466 complete tracks at 350 m. Reviewed Jeffrey Beall’s highway photo and Tony Webster’s winter pond. Withhold zoom 13 elevation after a 15.24% estimate near km 42. Difficulty unverified.
