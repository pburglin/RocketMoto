# Alaska · 15 motorcycle ride candidates

Research only · December 25, 2026 (Alaska). Ranked for scenery, riding quality, distinct terrain and access evidence. Twelve road rides include remote gravel highways. Two summer trail proposals need motorcycle confirmation. One managed motocross circuit has explicit dirt-bike evidence. These are proposed endpoints, without checked tracks or live opening claims.

| Rank | Route and endpoints | Appeal and constraints | Evidence |
| --- | --- | --- | --- |
| 1 | Seward Highway · Anchorage to Seward | Turnagain Arm, mountains and Resurrection Bay. Check avalanche notices and traffic at Beluga Point. | [Rider, Kenai][kenai] |
| 2 | Richardson Highway · Glennallen to Valdez | Thompson Pass into Keystone Canyon. Check visibility, ice and pass status. | [MotoQuest, day 8][tour] |
| 3 | Denali Highway · Cantwell to Paxson | Long gravel traverse beneath the Alaska Range. Regular maintenance ended October 1. Wait for spring condition reports. | [Rider, Denali][brit] · [DOT notice](https://dot.alaska.gov/comm/pressbox/arch2026/PR26-0028.shtml) |
| 4 | Glenn Highway · Palmer to Glennallen | Matanuska Valley and glacier views via Glacier View. Verify public pullouts and exclude private glacier access. | [MotoQuest, Glenn Highway][tour] |
| 5 | Sterling Highway · Cooper Landing to Homer | River bends and Cook Inlet cliffs via Soldotna. Check traffic, wildlife and coastal weather. | [Rider, Sterling][kenai] |
| 6 | Dalton Highway · Elliott Highway junction to Deadhorse | Mixed surfaces over Atigun Pass. Advanced expedition only. Verify fuel range, freight traffic and recovery options. Stop in town before controlled oilfield access. | [Rider, Haul Road](https://ridermagazine.com/beating-the-haul-road-alaskas-dalton-highway/) |
| 7 | Off-road · Quartz Creek Trailhead on Nome Creek Road to Quartz Creek | Alpine ridges, steep grades and stream crossings. Summer OHV designation, no site fee. Hold for two-wheel confirmation. | [BLM trail](https://www.blm.gov/visit/quartz-creek-trail) · [season and limits][blm] |
| 8 | Parks Highway · Wasilla to Fairbanks via Cantwell | Denali country on the main highway. Keep the route outside the park road and verify service gaps. | [Motorcycle Roads, Anchorage to Fairbanks](https://www.motorcycleroads.com/motorcycle-roads/alaska/anchorage-to-fairbanks) |
| 9 | Taylor Highway · Tetlin Junction to Chicken | Rolling forest and mining history. Check seasonal road access and loose surfaces. No border crossing. | [Rider, Taylor][brit] |
| 10 | Elliott Highway · Fox to Manley Hot Springs | Remote mixed-surface ride into hot springs country. Rain can turn dirt to mud. Verify fuel and public turnaround in town. | [Rider, Elliott][brit] |
| 11 | Off-road · Wickersham Dome Trailhead to Lee’s Cabin spur on Wickersham Creek Trail | Forest ridge with Alaska Range views. Summer OHV segment only, no site fee. Stop before the restricted descent beyond Trail Creek junction. Hold for two-wheel and spur checks. | [BLM trail](https://www.blm.gov/visit/wickersham-creek-trail) · [BLM cabin limit][blm] |
| 12 | Eklutna Lake Road · Glenn Highway Eklutna exit to Eklutna Lake day-use area | Short winding lake approach. End on the public road. Chugach ORV access excludes motorcycles. Verify parking fees. | [Motorcycle Roads](https://www.motorcycleroads.com/motorcycle-roads/alaska/eklutna-lake-road?s=32) · [State Parks](https://dnr.alaska.gov/parks/aspunits/chugach/recops.htm) |
| 13 | Richardson Highway · Delta Junction to Fairbanks | Tanana Valley touring with mountain horizons. Check construction and wildlife. | [Motorcycle Roads, Route 2](https://www.motorcycleroads.com/motorcycle-roads/alaska/richardsonalaska-highway-route-2-delta-junction-to-fairbanks) |
| 14 | Off-road · Kincaid Park motocross track entrance to track exit, Anchorage | Managed dirt-bike laps. April 1–October 31, Wednesday–Sunday 10 a.m.–8:30 p.m., conditions permitting. Event closures apply. Confirm club admission, fees and class schedule. | [Municipality of Anchorage](https://www.muni.org/departments/parks_and_recreation/motorcross_track.php) |
| 15 | Alaska Highway · Tok to Delta Junction | Interior forest and long sightlines. Check frost heaves and fuel. Stop at the Richardson junction. | [Rider, Tok approach][brit] |

## Access review

For ranks 7 and 11, [BLM’s White Mountains rules][blm] list both segments for summer OHVs up to 1,500 lb curb weight and 64 inches wide. Typical season May 1–October 14, subject to changes. Wheeled OHVs are barred from trails in winter. The [federal vehicle definition](https://www.law.cornell.edu/cfr/text/43/8340.0-5) is broad. The route pages do not explicitly name motorcycles. Confirm two-wheel eligibility, permit requirements, boundaries and return logistics with Eastern Interior Field Office before import. A fee listing alone cannot establish riding permission.

Exclude Trail Creek, Lost Creek and Soda Lake in the Nabesna District. [NPS prohibits motorcycles and dirt bikes there](https://home.nps.gov/wrst/learn/management/off-road-vehicle-rules.htm) even on routes listed for other recreational ORVs. Check [Alaska 511](https://511.alaska.gov/) before road review. Confirm public endpoints, surface changes, fuel, catalog overlap, legal tracks and image rights before publication.

[kenai]: https://ridermagazine.com/alaska-motorcycle-ride-discovering-americas-last-frontier/
[brit]: https://ridermagazine.com/the-final-frontier-how-alaska-stole-this-british-riders-heart/
[tour]: https://motoquest.com/motorcycle-tours/best-of-alaska-motorcycle-tour/
[blm]: https://www.blm.gov/visit/white-mountains/trail-update

## Highway alignment review · December 26

Compared full OSRM driving polyline5 routes in both directions to [Alaska DOT&PF Road_Surface](https://services.arcgis.com/r4A0V7UzH9fcLVvv/ArcGIS/rest/services/AKDOTPF_Route_Data/FeatureServer/22) using the named highway, WGS84 GeoJSON, Pavement_Desc and scripts/audit-surface.mjs. Each sample matched asphalt within 20 m. No forward corridor flagged against 484 complete public tracks at 350 m tolerance. These checks establish alignment, not current road conditions.

| Highway and DOT route | Snapped start → end (longitude, latitude) | Forward / return km | Samples each way | Max separation m, forward / return | Forward SHA-256 prefix |
|---|---|---|---:|---|---|
| Glenn 1060000I000 | -149.120574,61.628272 → -145.475455,62.107834 | 221.553 / 221.553 | 11041 | 11.68 / 11.68 | 4feb91aa61379320 |
| Richardson 1100000I000 | -145.475467,62.107855 → -146.343904,61.131296 | 188.9523 / 188.9523 | 9423 | 12.99 / 12.99 | 22689f93efab4c7f |
| Seward 1020000X000 | -149.825606,61.070477 → -149.441200,60.120117 | 183.7725 / 183.7728 | 9165 | 17.17 / 17.17 | 82b478f2a8b10a8c |
| Sterling 1000000X000 | -149.819990,60.490145 → -151.520574,59.639867 | 195.8028 / 195.7956 | 9763 | 11.94 / 12.48 | 9ca2b1036ed06aa9 |

Reject the Glenn start at -149.118342,61.609696. The return passed it on the divided section and turned twice via West Bogard Road. The replacement at the northern Palmer junction removes that detour and ends exactly at the Richardson junction. Glenn and Richardson now reverse exactly. Seward and Sterling need separately stored returns. Confirm endpoints, alerts and motorcycle evidence before import.

Visually reviewed Commons candidates, in route order. Retain attribution and license URLs at import. Scenic subjects do not imply a public stop.

- Glenn. Eric Kilby, [Matanuska River](https://commons.wikimedia.org/?curid=136462581) and [Lion Head](https://commons.wikimedia.org/?curid=136432969), both CC BY-SA 2.0.
- Richardson. OKJaguar, [Worthington Glacier](https://commons.wikimedia.org/?curid=178358333), CC BY 4.0. QuizzicalEyebrow, [Kaden Lake](https://commons.wikimedia.org/?curid=154320219), CC BY-SA 4.0.
- Seward. Enrico Blasutto, [Turnagain Arm](https://commons.wikimedia.org/?curid=75247813), CC BY-SA 4.0. Craig Talbert, [Trail Creek](https://commons.wikimedia.org/?curid=78492486), CC BY 2.0.
- Sterling. Boyd Dwyer, [Ninilchik church](https://commons.wikimedia.org/?curid=54497431), CC BY-SA 2.0. guppy18, [Homer](https://commons.wikimedia.org/?curid=48508706), CC BY-SA 3.0.

### Publication checks

Published the four measured tracks above. Seward uses a shared AK 9 shaping point at 60.479450, -149.370490. Both directions retain every original track point. Rejected test points at the Sterling junction and a side road because they introduced detours. Sterling and Seward include verified return paths.

The [state alert list](https://511.alaska.gov/List/Alerts) showed no alerts during review. [Traffic events](https://511.alaska.gov/List/Events/All) included winter shutdown work on Sterling near Cooper Landing. This is a planning catalog, not confirmation of open roads. Recheck pass and avalanche conditions before departure. Omitted elevations because the contiguous-US terrain workflow excludes these latitudes.

### Terrain review · December 26

Used the world mode of scripts/build-terrain-fallback.mjs with zoom 13 Terrarium PNGs and imagery source metadata for all 396 tiles on the four published tracks. Mapped ned and ned13 to USGS 3DEP and pgdc_5m to ArcticDEM. Preserve all contributing tile credits even where a sample may draw from just one layer. The catalog stores estimates of nearby terrain, which may differ from road height.

| Highway | Samples | Largest absolute sample grade | Decision |
|---|---:|---:|---|
| Glenn | 888 | 15.62% | Withheld, one interval exceeds 15% |
| Richardson | 757 | 13.66% | Retained, 14–2,743 ft |
| Seward | 737 | 91.67% | Withheld, 24 intervals exceed 15% |
| Sterling | 785 | 7.44% | Retained, 21–796 ft |

[Mapzen Terrain Tiles sources](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md) and [credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). ArcticDEM by Porter et al., Polar Geospatial Center, via Mapzen, accessed December 26, 2026. [ArcticDEM collection](https://www.pgc.umn.edu/data/arcticdem/) and [acknowledgment guidance](https://www.pgc.umn.edu/guides/user-services/acknowledgement-policy/). NSF-OPP awards 1043681, 1559691, 1542736, 1810976 and 2129685 supported these elevation models.

### Eklutna and Tanana Valley · December 26

Both forward routes cleared the 488-track overlap screen. Checked [DOT surface geometry](https://services.arcgis.com/r4A0V7UzH9fcLVvv/ArcGIS/rest/services/AKDOTPF_Route_Data/FeatureServer/22) against both directions. The revised surface audit groups consecutive segments by 64 and uses the previous nearest segment to bound the next search. Its full output matched the earlier scan on the Tok, Richardson and Parks test alignments.

- [Eklutna Lake Road](https://www.motorcycleroads.com/motorcycle-roads/alaska/eklutna-lake-road?s=32) starts at Old Glenn Highway. Removed the 3.2 m cross-road spur. Both tracks follow the named road to the [park approach](https://dnr.alaska.gov/parks/aspunits/chugach/eklutnalkcamp.htm), with separate return geometry. All 763 samples per direction matched asphalt within 6.32 m. [Chugach rules](https://dnr.alaska.gov/parks/aspunits/chugach/recops.htm) exclude motorcycles from the park ORV trails. The winter lake photo illustrates scenery only.
- [Richardson Highway](https://www.motorcycleroads.com/motorcycle-roads/alaska/richardsonalaska-highway-route-2-delta-junction-to-fairbanks) covers the Tanana Valley portion from north of Delta Junction through Salcha. Excluded the divided Fairbanks approach and the Delta intersection after return tests routed onto AK 3 and the Alaska Highway. The retained 116.41 km reverses exactly. All 5,804 samples each way matched asphalt within 15.05 m. No base roads or parking areas included.
- Terrain metadata and screening followed the preceding review. Eklutna has 63 ArcticDEM samples and Tanana Valley has 467 samples from tiles listing ArcticDEM, NED and GMTED2010. Maximum interval grades were 13.86% and 10.86% respectively.
- Hold Tok to Delta Junction. The revised route reverses exactly but deviates up to 36.2 m at 63.68488, -144.54774. Hold Parks Highway pending review near 64.69843, -148.76300 where the offset reaches 185.8 m. Neither is included in the count.

### George Parks Highway to Nenana · December 26

The [DOT mileposts](https://services.arcgis.com/r4A0V7UzH9fcLVvv/ArcGIS/rest/services/AKDOTPF_Route_Data/FeatureServer/9) place the 185.8 m discrepancy between 321 and 322, inside the [MP 319–325 reconstruction project](https://dot.alaska.gov/nreg/parks319to325/). Plans for a realignment do not establish which lanes are in use. Keep the Fairbanks continuation on hold. At the Alaska Highway MP 1376–1378 discrepancy the [bridge inventory](https://services.arcgis.com/r4A0V7UzH9fcLVvv/ArcGIS/rest/services/AKDOTPF_Route_Data/FeatureServer/18) puts Dry Creek bridge 0517 west of the mismatch. Layers 20 and 22 share the same geometry at both sites and cannot independently resolve the conflicts.

The [Parks Highway motorcycle ride](https://ridermagazine.com/the-final-frontier-how-alaska-stole-this-british-riders-heart/) now ends in Nenana. From west of Wasilla to Nenana, the 3,883-point AK 3 track reverses exactly with no turns onto other roads. Both directions matched asphalt on DOT route 1140000I000 within 16.58 m at 20,116 samples each. No overlap flag against 490 public tracks. The park road is excluded. No inference about current conditions or fuel availability.

The 1,615-sample profile uses 224 Mapzen tiles with NED and ArcticDEM credits. Maximum interval grade was 10.25%. Reviewed both Arthur Chapman photos, Hurricane Gulch Bridge and the Nenana River, under CC BY 2.0.

### Remaining surface checks

The DOT Road_Surface layer lists about 64.7 miles with null Pavement_Desc on Elliott Highway and 0.5 miles of Other on Dalton Highway. Resolve these before describing full-route percentages. The Denali inventory has 110.1 gravel and 23.9 asphalt miles. Taylor's full inventory includes wood and concrete as well as gravel and asphalt. Clip to Chicken before evaluating the selected portion. Inventory lengths are not navigation distances or proof of seasonal access.

### White Mountains summer inventory · December 26

Run `node scripts/catalog-white-mountains.mjs` to recheck nine [BLM Alaska GTLF records](https://gis.blm.gov/akarcgis/rest/services/transportation/BLM_AK_Ground_Transportation_Linear_Features_GTLF/MapServer/0) under plan DOI-BLM-AK-F020-2019-0015-EA. The [BLM allowed-mode legend](https://gis.blm.gov/coarcgis/rest/services/transportation/BLM_CO_GTLF/MapServer/0) supplies context for MTC_ATV_UTV_SHARED. Alaska records and local orders determine use. The report lists distances and discrepancies only. It never authorizes publication or produces a route.

- **Quartz Creek.** Mainline IDs 201 and 201.1 explicitly list MTC_ATV_UTV_SHARED, seasonal limitations and the same 1,500 lb curb weight and 64 inch summer limits. The 167 and 699 vertices meet exactly. Their combined 26.42 km is consistent with the [BLM trail description](https://www.blm.gov/visit/quartz-creek-trail). Exclude spurs and the 201.7 fragment. Winter use is marked N/A. The remote endpoint is not a verified through connection. Confirm trailhead access, return direction, temporary orders and photo rights before publication.
- **Wickersham Creek.** The candidate sequence is 011, 016, 023, 023.1, 023.2, Trail Creek 027 and Lee’s Cabin spur 029. It measures 10.28 km excluding joins. The largest join gap is 0.010 m. The allowed mode remains UNK on 011, 023, 023.1 and 029 despite the general summer OHV limit. Do not follow Wickersham 031 beyond the junction. Its summer designation excludes motor vehicles. Do not continue along Trail Creek 056 beyond the spur.
- **Both withheld.** The [seasonal update](https://www.blm.gov/visit/white-mountains/trail-update) gives a typical May 1–October 14 summer window subject to changes. [Thaw restrictions](https://edit.blm.gov/announcement/blm-announces-temporary-seasonal-travel-limitations-white-mountains-national) can supersede the dates. Recheck with the Eastern Interior Field Office at 907-474-2200 before releasing either. No contact made.

### Kincaid practice access · December 26

[Anchorage Racing Lions](https://www.anchorageracinglions.com/about-us.html) confirms free public practice during regular non-race hours. Race registration is separate. The [operator schedule](https://www.anchorageracinglions.com/contact-us.html) closes the track on race days and the preceding maintenance day. The [municipal season](https://www.muni.org/departments/parks_and_recreation/motorcross_track.php) runs April 1–October 31, conditions permitting, Wednesday–Sunday 10 a.m.–8:30 p.m. Winter hold. No verified current lap layout, direction, entrance and exit path or licensed photo pair. Do not use adjoining park paths as motorcycle connectors.
