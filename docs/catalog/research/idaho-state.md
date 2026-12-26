# RM-001 · Idaho motorcycle shortlist

Ranked for scenery, riding interest, variety and source quality. Proposed endpoints isolate sections of longer motorcycle journeys. Three dirt candidates carry different levels of route evidence. No current opening or exported track has been verified.

| Rank | Ride and proposed endpoints | Appeal and evidence | Unresolved checks |
|---|---|---|---|
| 1 | Sawtooth Scenic Byway · Stanley to Ketchum on ID 75 | Sawtooth skyline and Galena Summit. [Rider][alps] | Verify summit conditions and legal overlook pin. |
| 2 | Lochsa River · Kooskia to Lolo Pass visitor center on US 12 | Long chain of forested river bends. [Rider][three] | Check fuel, pass conditions and end pin before Montana. |
| 3 | Elk City · ID 13 junction near Harpster to Elk City on ID 14 | Continuous South Fork Clearwater corners. [Rider][elk] | Confirm junction, debris advisories and fuel for return. |
| 4 | Diamond Basin Corrals · Owyhee Front Motorcycle Trail back to the same trailhead | BLM maps a complete directional dirt circuit. [Motorcycle map][diamond] | Match arrows and segment IDs against current orders, including road connectors. |
| 5 | Ponderosa Pine · Lowman to Stanley via ID 21 | River canyon and high forest approach. [Rider][alps] | Check avalanche closures and fire impacts. |
| 6 | Salmon River · Challis area US 93 junction to Stanley on ID 75 | Canyon narrows and mining country. [Rider][alps] | Verify Yankee Fork junction and exclude unsigned mine spurs. |
| 7 | Bullion Connector · Croy Trailhead to Bullion Gulch Road | Banked singletrack, saddle and exposed ridge. [BCRD motorcycle listing][bullion] and [BLM][croy] | Verify crossings of motocross track and return direction. Road access needs separate review. |
| 8 | Banks–Lowman Road · Banks to Lowman along the South Fork Payette | River bends between ID 55 and ID 21. [Rider][three] | Verify county road alignment and slide repairs. |
| 9 | White Bird Grade · Grangeville to White Bird via US 95 | Sweeping descent off the plateau. [Rider][elk] | Keep modern grade. Reporter turned back on the historic alignment. |
| 10 | Lost Trail · Salmon to the Idaho side of Lost Trail Pass via US 93 | Climb from river valley to the state line. [Rider][three] | Verify safe summit stop and winter conditions. |
| 11 | Elk River · Bovill to Elk River via ID 8 | Forest corners into a small mountain town. [Rider][elk] | Check terminal pavement and turnaround. |
| 12 | Fossil Creek · OHV trailhead to a signed motorcycle junction and back | Owyhee sand washes and rocky singletrack. [BLM][fossil] | System evidence only. Select numbered two-way trail, verify access and rule out Diamond Basin overlap. |
| 13 | Sacagawea Memorial Highway · ID 22 junction near Lone Pine to Salmon via ID 28 | Open basin and long mountain views. [Rider][alps] | Confirm south junction, fuel spacing and road work. |
| 14 | Clearwater ascent · Kooskia to Grangeville via ID 13 | River valley climbs to wheatfields. [Rider][elk] | Keep plateau approach and check overlap near ID 14. |
| 15 | Craters of the Moon · Picabo to Arco via US 20 | Lava fields contrast with open desert. [Rider][alps] | Keep highway separate from the park loop. Verify viewpoint access. |

## Release checks

For ranks 4, 7 and 12, [Idaho Parks and Recreation](https://parksandrecreation.idaho.gov/wp-content/uploads/requirements-1.pdf) lists an IDPR OHV recreational permit sticker for resident and visiting trail riders. Check equipment, rider requirements and separate road rules for each connector. Reconcile map dates, closures and posted directions before publishing any dirt line.

Compare each proposed path with catalog geometry in both directions. Check [Idaho 511](https://511.idaho.gov/) and local orders. Verify map, GPX and navigation against the intended route and clear two relevant photo licenses per ride.

[alps]: https://ridermagazine.com/riding-the-alps-of-idaho/
[three]: https://ridermagazine.com/three-state-motorcycle-ride-montana-idaho-washington/
[elk]: https://ridermagazine.com/an-elky-summer-journey-from-elk-city-to-elk-river-in-idaho/
[diamond]: https://www.blm.gov/sites/default/files/docs/2021-11/Owyhee-Front-motorcycle-trail_508.pdf
[bullion]: https://summertrailink2.bcrd.org/bullionconnector.php
[croy]: https://www.blm.gov/visit/croy-creek-recreation-area-and-trailhead
[fossil]: https://www.blm.gov/visit/fossil-creek-ohv-trail

## Diamond Basin Corrals · December 26, 2026

The [BLM motorcycle map][diamond] gives the staging point and directional arrows. The 2021 PDF contains a 623 by 751 pixel map image. Use it for direction review only. Do not draw a GPS line from it.

Queried BLM GTLF in the WGS84 envelope west -116.88, south 43.00, east -116.35, north 43.36. None of the three responses reported truncation. All S-prefixed ROUTE_PLAN_ID records in this window identify TMP - Murphy in COORD_SRC2. These are inventory counts, not an itinerary.

| BLM layer | Features in window | S-series features | Implication |
| --- | ---: | ---: | --- |
| [Managed trails](https://services1.arcgis.com/KbxwQRRfWyEYLgp4/arcgis/rest/services/BLM_Natl_GTLF_Public_Managed_Trails/FeatureServer/2) | 701 | 16 | Motorcycle shared and motorcycle/ATV/UTV shared designations. S100 includes trail object 29740 (3.56 mi). |
| [Public motorized roads](https://services1.arcgis.com/KbxwQRRfWyEYLgp4/arcgis/rest/services/BLM_Natl_GTLF_Public_Motorized_Roads/FeatureServer/3) | 1,737 | 72 | S100 also includes road object 160712 (0.53 mi). S200 spans seven records, S310 spans 17 and S400 spans 22. |
| [Limited public motorized roads](https://services1.arcgis.com/KbxwQRRfWyEYLgp4/arcgis/rest/services/BLM_Natl_GTLF_Limited_Public_Motorized_Roads/FeatureServer/0) | 41 | 2 | S440 and S441 each list a March 1 to June 15 closure. Check current orders before considering either connector. |

Use layer and feature ID together. A join on route number alone drops or merges distinct road and trail sections. Hold publication until each mapped turn is matched to connected geometry in arrow order, the staging point and return are verified, and applicable road use and closure rules are confirmed. Do not enable reverse routing from a directional map.

## Stanley byways · December 26, 2026

Used the [ITD primary network](https://gisp.itd.idaho.gov/server/rest/services/GDWarehouse/RoadNetwork_Primary/FeatureServer/6) and [HPMS surface events](https://gisp.itd.idaho.gov/server/rest/services/GDWarehouse/HPMS/FeatureServer/21) for routes 02230ASH075 and 02140ASH021. Active events have continuous measures across the three corridors. Code 2 denotes bituminous pavement and 6 denotes asphalt over asphalt. Both are paved. These classifications describe road construction, not snow cover or present access.

All three meet at the same Stanley junction (-114.930008,44.216458). Each OSRM return reversed exactly, with no U-turns or forward overlap flags against 527 public rides. Approximately 20 m sampling produced the same results both ways. No qualifying bends matched the independent surface geometry and both route directions. No technical markers added.

| Byway | km | Max offset (m) | Code 2 / 6 samples per direction | Terrain samples |
| --- | ---: | ---: | ---: | ---: |
| Sawtooth, Stanley to Ketchum | 98.18 | 8.34 | 3,301 / 1,607 | 394 |
| Salmon River, US 93 to Stanley | 88.41 | 13.71 | 4,417 / 0 | 355 |
| Ponderosa Pine, Lowman to Stanley | 94.09 | 7.39 | 4,670 / 32 | 378 |

The [motorcycle guide][alps] supports these corridors. The tracks stay on the byways at Galena Summit and Yankee Fork, without inferred pullouts or mine access. Check [Idaho 511](https://511.idaho.gov/) for summit and avalanche closures.

## Idaho highway geometry review · December 26, 2026

Reused the ITD primary and HPMS layers above with active surface events only. Both directions sampled approximately every 20 m. Only paved codes 2 and 6 occurred. No forward overlap flags against 530 public rides. No remaining OSRM U-turns. Independent return tracks are required where the line differs.

| Ride | Forward km | Maximum ITD offset out / back (m) | Return | ITD route suffix |
| --- | ---: | ---: | --- | --- |
| Kooskia to Grangeville | 42.42 | 17.65 / 17.70 | Separate | SH013 |
| ID 13 junction to Elk City | 79.76 | 19.00 / 19.00 | Exact | SH014 |
| Bovill to Elk River | 27.71 | 5.91 / 5.91 | Exact | SH008 |
| Kooskia to Lolo Pass | 161.90 | 11.72 / 11.72 | Exact | US012 |
| Grangeville to White Bird area | 25.26 | 9.76 / 9.82 | Separate | US095 |
| Salmon to Lost Trail Pass | 74.22 | 21.41 / 8.19 | Separate | US093 |
| Picabo to Arco | 82.29 | 5.93 / 5.93 | Exact | US020 and US093 |
| ID 22 junction to Salmon | 168.75 | 8.90 / 8.90 | Exact | SH028 |

- Start White Bird at the US 95 junction (-116.130656,45.926846). The original ID 13 pin caused a U-turn after 3.8 m. Keep the modern highway.
- US 20 surface events alone leave km 10.98–82.01 uncovered. OSRM identifies the shared US 93, 20 and 26 alignment. ITD US 93 fills this interval. No detour through the monument.
- ID 3 and 8 share a Bovill junction vertex. ID 22 and 28 share a vertex at -112.731491,43.987951. Keep the actual crossings instead of town approximations.
- Bend candidates matched in both directions and ITD geometry. ID 13 km 25.7927 out / 16.5939 back (63.5° vs 64.9°, junction 438 m away), ID 14 km 76.019 / 3.617 (64.8° vs 65°, 642 m), US 93 km 66.7794 / 7.4125 (60.6° vs 63.7°, 949 m). Exclude Elk River and Arco matches within 1 m of intersections. No other matched bends. These are heading changes only.

Published Elk River, Lolo Pass, White Bird, Picabo to Arco and ID 28 on main e21fc32. Terrain retained for Elk River (112 samples), Lolo Pass (649), Picabo to Arco (331) and ID 28 (676). Withheld White Bird after five steep samples including a 27.82% estimate near km 16.34. ID 8 uses the mapped Elk River Road name because OSRM steps omit the numeric reference for much of the line. ITD SH008 confirms the full track.

Harpster Grade and Lost Trail Pass released on ad2eb6c with 171 and 298 terrain samples. Both use separate return tracks. Two Grangeville landmark photos identify the ID 13 finish. Reviewed bend windows on 880e77a span km 25.64–25.94 and 66.63–66.93 respectively. Each includes the corresponding measured center when reversed. Chrome and WebKit verified online, offline library and Ride Mode GPX exports in both directions at 390 and 1366 px locally and live. Point counts out / back were 1,192 / 1,193 and 1,264 / 1,267.

Banks–Lowman release 1ecfef3. [Idaho tourism](https://visitidaho.org/things-to-do/road-trips/wildlife-canyon-scenic-byway/) confirms the ID 55 and ID 21 junctions. Compared the 53.62 km ride with [ITD local roads](https://gisp.itd.idaho.gov/server/rest/services/GDWarehouse/LocalRoadInventory/FeatureServer/0) 03760AOH000 and 03770AOH000. Both directions match within 16.71 m over 2,679 samples each. Exact reverse, no U-turn or overlap flags against 537 public tracks, 216 terrain samples and no independently matched technical bends. The [travel account](https://idaho.for91days.com/the-wildlife-canyon-scenic-byway/) describes pavement. Omit percentages because the local layer reports G-2 and independent HPMS covers only the first 7.32 miles.

Elk City release 421d187. ID 14 retained 321 terrain samples and reverses exactly. Gold mill photo is regional and the 2022 prescribed burn photo is archival. Declined postcard scans due to uncertain underlying rights. Bend release 6718b7c covers km 75.85–76.25 outbound and 3.51–3.91 reverse, including both measured bend centers. Both directions have 1,930 points. Chromium and WebKit verified GPX in the live page, offline library and Ride Mode.

## Motorcycle access review · December 26, 2026

**Bullion Connector — hold for conflicting designations.** [BCRD][bullion] lists motorcycles, two motocross crossings and 2.7 miles. Its [249-point download](https://summertrailink2.bcrd.org/gpx/bullionconnector.gpx) measures only about 3.69 km (2.29 miles). [BLM managed trails](https://services1.arcgis.com/KbxwQRRfWyEYLgp4/arcgis/rest/services/BLM_Natl_GTLF_Public_Managed_Trails/FeatureServer/2) shows both planned and observed use as non-motorized on Bullion Connector objects 26753 and 26450. Splitting each GPX leg into equal intervals of at most 5 m and testing midpoints within 15 m of each line gives approximately 1.93 km and 0.46 km respectively. Buffers overlap near the junction. Confirm the controlling designation with Shoshone Field Office and reconcile endpoints before routing either direction. The district’s reverse display control does not establish permission.

**Fossil Creek — candidate F200 to F235.** [BLM][fossil] limits travel to designated routes here. Murphy plan object 29534 identifies F200 as motorcycle-only natural singletrack. Its first path runs 133 points and about 2.93 km from the F400 junction (43.093007, -116.449514) to F235 (object 29408 at 43.086340, -116.481183). The second path begins about 40 m away. Do not bridge the gap or use the full asset’s 4.605 miles for this segment. The [north travel map](https://www.blm.gov/sites/blm.gov/files/documents/files/MediaCenter_PublicRoom_Idaho_MurphySubregionTravelMap_North_GeoPDF.pdf) requires signed routes. Verify the staging connection, present signs and two-way use through F235 before accepting an out-and-back. Check against Diamond Basin once its alignment is confirmed.
