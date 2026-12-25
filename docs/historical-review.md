# Historical SQL review · RM-001 and RM-002

**No imports, merges or count changes.** The 17 endpoint matches split into nine likely title edits and eight conflicting place labels. Of 45 unmatched drafts, ten need corridor review, two need endpoint repair checks and 33 remain research leads.

## Direct comparison with public tracks

A second pass supersedes the proxy screen below. Read only route_id and polyline from route_road_cache, join by ID with the snapshot and require 359 complete geometries. For each of the 62 drafts compare the encoded roadCache.polyline directly with its endpoint match, then run evaluateCorridorPair across all 359 live profiles. All 17 endpoint matches have identical encoded paths. Exclude them from new imports. Resolve conflicting place names separately.

Five unmatched drafts shared at least 2 km by the 350 m buffer screen. Draft 1 shared 8.50 km with 9f130c1e, 8 shared 4.75 km with f27cc5b5, 28 shared 2.75 km with 21d06f60, 40 shared 11 km with 9ea28c3a and 78 shared 2.26 km with 7d768675. None exceeded 24% coverage in either direction. These are proximity estimates and may include parallel roads. Absence of overlap does not establish legal access, photo rights or accuracy.

## Reproduction and limits

1. Use the 2026-12-25 01:30:36 UTC snapshot `/tmp/rm40-public.json`. Read `liveSummary.ledgerReconciliation.localSqlVsLive.rows` and retain rows where `matchType !== "title_exact"`. IDs below are zero-based `rowIndex` values. Parse the seven local `/tmp` SQL payloads in `localBaseline.sqlBatchCounts` order using `extractSqlPayload` from [catalog-reconcile.mjs](../scripts/catalog-reconcile.mjs). Confirm all 148 titles line up. Never execute the SQL.

2. Compare each draft with all 359 `liveIndex.routes`, including untagged routes. For each orientation take the larger of the two endpoint haversine distances (Earth radius 6,371 km). Keep the smallest result across orientations and routes. The nearest pair need not share a road. Live IDs use unique eight-character prefixes.

3. Use [catalog-corridors.mjs](../scripts/catalog-corridors.mjs) with default settings (350 m buffer, 2 km minimum). Call `buildRouteProfile` with the draft title, start, end, `details.subtitle` before “ — ” as highway and `roadCache.polyline` as polyline. Compare with every live profile using `evaluateCorridorPair`. Exclude each row’s own matched ID. Review title, highway and shared-segment results, including suppressed hits.

4. The index contains endpoints and cache flags but no live tracks. For 101 live IDs only, attach a historical polyline as a proxy when exactly one candidate matches at 0 m with identical distance. For all 359, check each live endpoint against decoded draft vertices within 2 km. Flag draft start or end offsets over 250 m against the respective first or last vertex. These screens can miss shared roads. The local snapshot and SQL batches are required to repeat this review.

## Endpoint matches

All 17 match forward at 0 m with identical reported length. **Alias** means suppress as a likely duplicate. **Label** means hold both names for endpoint verification. Neither permits changing live metadata without checking the actual track.

| Row | Draft and road | Live title and ID | km | Disposition and evidence |
|---:|---|---|---:|---|
| 2 | AZ · Gates Pass & Saguaro West Loop · Gates Pass Rd / Kinney Rd | Gates Pass & Saguaro West (Kinney Rd) (47cfc41d) | 25.63 | Alias · Kinney Rd replaces Loop. |
| 31 | CO · Squaw Pass Road · CO-103 | Squaw Pass Road (Mount Blue Sky Byway) (6a2bf043) | 39.39 | Alias · Byway qualifier added. Mount Evans start also within 20 m. |
| 54 | FR · Cap Corse Loop (Corsica) · D80 | Cap Corse (Corsica) (3030a588) | 123.27 | Alias · Loop removed. |
| 76 | NL · Achterhoek Castles Loop (Zutphen to Winterswijk) · N319 / Country Lanes | Achterhoek Castles Run (Zutphen to Winterswijk) (32d27047) | 46.81 | Alias · Loop becomes Run. |
| 81 | NL · Krimpenerwaard Polder Loop (Gouda to Kinderdijk) · Lekdijk / Polder | Krimpenerwaard Polder Run (Gouda to Kinderdijk) (0e86d2b1) | 22.97 | Alias · Loop becomes Run. |
| 83 | NL · Drenthe–Overijssel Weerribben (Giethoorn to Steenwijk) · Weerribben-Wieden | Weerribben via Giethoorn (Zwartsluis to Steenwijk) (22698715) | 20.87 | Label · Giethoorn versus Zwartsluis start. |
| 84 | MA · Tizi n'Test Pass (Marrakech to Taroudant) · R203 | Tizi n'Test Pass (Asni to Taroudant) (db47b0ca) | 182.62 | Label · Marrakech versus Asni start. Agadir–Taroudant proxy shares 0.50 km. |
| 89 | MA · Bin el Ouidane & Ouzoud Falls Loop · R304 / R306 | Bin el Ouidane & Ouzoud Falls (55e06c8d) | 93.56 | Alias · Loop removed. |
| 93 | MA · Tazekka National Park Loop (Taza) · R507 | Tazekka National Park (Taza) (35e6a3e6) | 54.78 | Alias · Loop removed. |
| 94 | MA · Volubilis & Moulay Idriss Circuit · N13 / R701 | Volubilis & Moulay Idriss (95a0862a) | 30.36 | Alias · Circuit removed. |
| 96 | TR · Cappadocia Valleys Loop (Urgup to Avanos) · D300 / Local | Cappadocia Valleys (Urgup to Avanos) (ebfe9b83) | 18.38 | Alias · Loop removed. |
| 99 | TR · Marmaris to Akyaka (Sakar Pass) · D550 | Mugla to Akyaka (Sakar Pass) (40a1e46b) | 33.84 | Label · Marmaris versus Mugla start. |
| 104 | TR · Kaz Mountains (Mount Ida: Edremit to Ayvacik) · D550 | Edremit to Assos (Behramkale) (7119b3b3) | 73.38 | Label · Ayvacik versus Assos destination. |
| 112 | ID · Nusa Penida West Coast (Broken Beach Approach) · Penida Rd | Nusa Penida (Toyapakeh to Kelingking Cliff) (c020fa04) | 14.4 | Label · Broken Beach versus Kelingking destination. |
| 132 | MA · Marrakech to Essaouira (Argan Corridor) · R207 / N8 | Chichaoua to Essaouira (Argan Corridor) (04474a57) | 114.71 | Label · Marrakech versus Chichaoua start. Safi–Essaouira proxy shares 8.62 km. |
| 141 | CN · Lijiang to Shaxi Ancient Town · G214 / S311 | Jianchuan to Shaxi Ancient Town (e0b17067) | 28.77 | Label · Lijiang versus Jianchuan start. |
| 146 | ID · Bandung to Kawah Putih (Ciwidey) · Jl. Raya Ciwidey | Soreang to Kawah Putih (Ciwidey) (0e48b4c8) | 28.37 | Label · Bandung versus Soreang start. Cached end differs by 320 m (rounded). |

## Unmatched drafts

**Corridor** requires direct track comparison. **Offset** requires checking the snapped endpoint against the claimed start or destination. **Lead** means the screen found no strong match. All 45 still require actual live geometry comparison, independent road and motorcycle access evidence, and photo rights review.

| Row | Draft and road | Nearest live pair and ID | Gap km | Disposition and evidence |
|---:|---|---|---:|---|
| 1 | AZ · Bagdad Rollercoaster (AZ-97) · AZ-97 | Bagdad to Iron Springs (AZ-96 / Skull Valley) (9f130c1e) | 62.72 | Corridor · Bagdad–Iron Springs proxy shares 8.50 km in reverse at the end. Check AZ-97 versus AZ-96. |
| 6 | CA · June Lake Loop · CA-158 | Sonora Pass on CA 108 — Strawberry to Sonora Junction (4f37833f) | 85.60 | Lead |
| 7 | CA · Palomar Mountain South Grade · County S6 / S7 | Julian and Banner Grade – SR 78 (3beec4e6) | 46.21 | Lead |
| 8 | CA · Generals Highway · CA-198 | Mineral King Road (Sequoia NP) (f27cc5b5) | 31.66 | Corridor · Kings Canyon start within 10 m, Mineral King start within 340 m of draft vertices. |
| 9 | CA · Nine Mile Canyon Road · County J41 | Mineral King Road (Sequoia NP) (f27cc5b5) | 88.10 | Corridor · Nine Mile Canyon Backway is in UT. Compare J41 against the Utah track. |
| 10 | CA · Sherman Pass Road · FR 22S05 | Mineral King Road (Sequoia NP) (f27cc5b5) | 82.86 | Lead |
| 11 | CA · Carmel Valley Road · County G16 | Half Moon Bay to Santa Cruz (34328f67) | 157.47 | Lead |
| 16 | UT · Cedar Breaks Scenic Byway · UT-148 | AZ-389 Arizona Strip Highway (1b0ebe23) | 77.16 | Lead |
| 23 | UT · Little Cottonwood Canyon · UT-210 | Big Cottonwood Canyon – SR 190 (690328b8) | 4.75 | Corridor · Big Cottonwood uses SR 190. Check separate canyon approaches. |
| 24 | UT · Wolf Creek Pass (UT-35) · UT-35 | Mirror Lake Highway (b35f57e9) | 58.08 | Corridor · Wolf Creek Pass on US 160 shares the name. Check UT-35 separately. |
| 25 | UT · Fishlake Scenic Byway · UT-25 | Capitol Reef Corridor (UT-24) (511008da) | 88.38 | Lead |
| 28 | CO · Coal Creek Canyon · CO-72 | Golden Gate Canyon Road (d8d81c91) | 12.44 | Corridor · Peak to Peak Highway proximity |
| 34 | CO · Cottonwood Pass · CR 306 / CR 209 | Monarch Pass – US 50 (195676bc) | 47.39 | Lead |
| 35 | CO · Rim Rock Drive · Rim Rock Dr | Colorado River Scenic Byway (239071f0) | 93.93 | Lead |
| 36 | CO · Cumbres Pass · CO-17 | Wolf Creek Pass – US 160 (3437300e) | 86.15 | Lead |
| 37 | CO · Frontier Pathways (Bishop Castle) · CO-165 | Royal Gorge Arkansas River Run (27ce0282) | 65.51 | Lead |
| 38 | CO · Deckers Run (CO-67) · CO-67 | Guanella Pass (a0d5a360) | 73.50 | Lead |
| 39 | CO · Boreas Pass Road · CR 33 / FR 404 | Hoosier Pass (26403596) | 14.39 | Corridor · Hoosier Pass end within 10 m of a draft vertex. |
| 40 | CO · Kebler Pass · County Road 12 | McClure Pass (West Elk Loop) (9ea28c3a) | 62.26 | Corridor · McClure Pass proximity |
| 42 | UT · Energy Loop (Huntington Canyon) · UT-31 | Nine Mile Canyon Backway (6d0d6955) | 84.70 | Lead |
| 50 | FR · Gorges du Verdon Loop (Castellane to Moustiers) · D952 / D23 / D71 | Col de la Bonette (Cime de la Bonette) (577e28e0) | 72.35 | Lead |
| 65 | GB · Porlock Hill & Exmoor Coast (A39) · A39 | Atlantic Highway (A39, Barnstaple to Bude) (623ed368) | 66.84 | Corridor · A39 also appears on Atlantic Highway. Check segment limits. |
| 67 | GB · Cotswolds Loop (Broadway to Bourton-on-the-Water) · A44 / B4077 | Wye Valley Run (Monmouth to Chepstow) (d419bffe) | 68.67 | Lead |
| 69 | NL · Mergellandroute (South Limburg) · Mergellandroute | Lekdijk West (Vianen to Schoonhoven) (55100636) | 135.42 | Lead |
| 71 | NL · IJsseldijk (Deventer to Zwolle) · IJsseldijk | Sallandse Heuvelrug (Holten to Nijverdal) (e578af56) | 30.86 | Lead |
| 72 | NL · Waaldijk (Nijmegen to Tiel) · Waaldijk | Lekdijk West (Vianen to Schoonhoven) (55100636) | 54.82 | Lead |
| 74 | NL · Utrechtse Heuvelrug (Rhenen to Zeist) · N225 / N226 | Lekdijk West (Vianen to Schoonhoven) (55100636) | 32.99 | Lead |
| 75 | NL · Biesbosch & Willemstad Run · N217 / Dijk | Krimpenerwaard Polder Run (Gouda to Kinderdijk) (0e86d2b1) | 25.23 | Lead |
| 77 | NL · Twente Bocage Route (Oldenzaal to Ootmarsum) · N342 / N349 | Sallandse Heuvelrug (Holten to Nijverdal) (e578af56) | 34.66 | Lead |
| 78 | NL · Westfriese Omringdijk (Hoorn to Enkhuizen) · Omringdijk | Markermeer Causeway (Lelystad to Enkhuizen) (7d768675) | 23.84 | Corridor · Markermeer Causeway end within 30 m of a draft vertex. |
| 80 | NL · Gooi & Vecht River Run (Weesp to Utrecht) · Vechtdijk | Naardermeer & Muiden Castle Run (7f8fae2f) | 22.95 | Lead |
| 82 | NL · Brabant Heidelands (Tilburg to Valkenswaard) · N269 / N395 | Lekdijk West (Vianen to Schoonhoven) (55100636) | 75.67 | Lead |
| 91 | MA · Paradise Valley (Imouzzer des Ida Outanane) · P1001 | Agadir to Taroudant (Souss Valley) (8da321b9) | 61.84 | Lead |
| 92 | MA · Imilchil High Plateau (Agoudal to Midelt) · R704 / N13 | Todra Gorge (Tinghir to Tamtattouchte) (d3f2ea28) | 54.16 | Lead |
| 103 | TR · Safranbolu to Kastamonu (Ilgaz Foothills) · D030 | Amasra Black Sea Coast (Bartin to Cide) (b2523737) | 85.52 | Lead |
| 107 | CN · Anhui Southern Sichuan–Tibet Line (Ningguo to Jingxian) · S322 / X061 | Huangshan Foothills & Hongcun (07182a11) | 118.16 | Lead |
| 109 | CN · Wulingyuan to Fenghuang Ancient Town · G209 | Yangshuo Li River & Ten-Mile Gallery (fc10304c) | 427.79 | Offset · Cached end differs by 270 m (rounded). |
| 113 | ID · Lombok Sembalun & Mount Rinjani Ring · Jl. Raya Sembalun | Lombok Mandalika & South Coast (3b124890) | 58.15 | Lead |
| 117 | ID · Kelok 9 Viaduct (Payakumbuh, West Sumatra) · Trans-Sumatra | Kelok 44 (Maninjau Lake, West Sumatra) (78745795) | 46.88 | Lead |
| 120 | ID · Bintan Coastal Loop (Tanjung Pinang to Lagoi) · Jl. Raya Bintan | Kelok 44 (Maninjau Lake, West Sumatra) (78745795) | 485.54 | Lead |
| 128 | NL · Thorn & Maasplassen (Central Limburg) · N273 / Maasweg | Achterhoek Castles Run (Zutphen to Winterswijk) (32d27047) | 104.31 | Lead |
| 130 | NL · Franeker to Harlingen (Friesland Canals) · N384 / A31 | Friesland Eleven Cities South (Sneek to Hindeloopen) (50c0afb2) | 25.81 | Lead |
| 131 | MA · Rabat to Casablanca Coastal Highway (N1) · N1 | Volubilis & Moulay Idriss (95a0862a) | 149.36 | Lead |
| 137 | TR · Izmir to Cesme Peninsula (D300) · D300 | Edremit to Assos (Behramkale) (7119b3b3) | 143.36 | Lead |
| 140 | CN · West Lake & Longjing Tea Hills (Hangzhou) · Longjing Rd | Qiandao Lake Scenic (Thousand Island Lake) (83be07f0) | 165.02 | Offset · Cached start differs by 330 m (rounded). |

## Endpoint and access decisions · 2026-12-24

Rechecked the original draft polyline endpoints against declared start and finish by haversine distance. Neither draft qualifies for import.

- **109, Wulingyuan to Fenghuang.** Start 23 m away, finish 270 m away. Hold for a verified public-road arrival outside any restricted streets and a segment-by-segment road check. [Hunan's published guidance](https://www.hunan.gov.cn/hnszf/hdjl/wxszsjh/xjgs/202505/t20250529_1110094103.html) describes motorcycle prohibitions on expressways. The G209 subtitle alone cannot establish which roads the saved path takes. The December 24 step audit below confirms two expressway sections.
- **140, Hangzhou.** Start 328 m away, finish 195 m away. Reject this itinerary. [Hangzhou's municipal notice](https://zfgb.hangzhou.gov.cn/10/105220253/t121220253054/519491.shtml) describes urban motorcycle restrictions with limited exceptions. The draft provides no basis for general visitor access. Moving a waypoint would leave the access issue unresolved.

Three previously matched Indonesian drafts also failed the 250 m screen. Live public tracks independently reproduced the finish offsets for Lombok Mandalika (114, 333 m), Borobudur (144, 261 m) and Soreang to Kawah Putih (146, 325 m). Preserve all three pending verification of the intended parking or access point.

## Turkey corrections · December 24, 2026

[Replacement waypoints for drafts 103 and 137](catalog/research/turkey.json) are research inputs only. Both original cached paths reproduced exactly with OSRM driving. Neither is suitable for import.

- 103. The middle stop snapped 341.5 m away and sent the route onto unnamed roads. The replacement starts on D030 outside Safranbolu and finishes at the Kastamonu approach. All 101.51 km follow D030. The original photo shows coffee.
- 137. The original starts near Urla and spends 37.56 of 53.56 km on O-32 despite the D300 label. OSRM supplied no motorway intersection class on that step. Route via six points on D300 instead. The 43.10 km replacement avoids O-32 and starts west of Urla.

Fresh OSRM checks found no U-turns and zero reported snap distance at all ten points. Comparing against 359 public tracks, 22 proposed additions and each other found no corridor matches. Driving estimates use OpenStreetMap data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Verify motorcycle access, rider references and relevant licensed photographs before moving either proposal into the import set.

## Netherlands road audit · December 24, 2026

All eleven unmatched Dutch drafts reproduced their cached polylines using the original ordered stops and OSRM driving with full geometry and steps. Reproduction alone misses unsuitable detours. Distances below use [OpenStreetMap contributors’ data](https://www.openstreetmap.org/copyright). Offsets are the largest waypoint snap rounded up to metres.

| Draft | km | Offset | Review |
| --- | ---: | ---: | --- |
| 69 | 45.2 | 208 | Check Bommerigerweg signs. A [2022 request for a trial closure](https://gulpenwittem.bestuurlijkeinformatie.nl/Document/View/f7ad2eba-ba9c-4ee4-b4db-d7f9a61ff7b6#page=1) does not establish a current ban. |
| 71 | 36.4 | 203 | Mostly N337 with 1.5 km A28. Check the [IJsseldijk diversion notice](https://zoek.officielebekendmakingen.nl/prb-2026-4691.html) and actual alignment. |
| 72 | 41.3 | 79 | A73 and A15, U-turn on Prinses Beatrixlaan. |
| 74 | 33.1 | 27 | A12 for 9.6 km. Replace with N225. |
| 75 | 42.7 | 132 | A29 for 9.1 km. Verify intended dike and crossing. |
| 77 | 16.5 | 303 | Scholten Lindeweg snap exceeds tolerance. N736 dominates instead of advertised N342. |
| 78 | 22.4 | 39 | N506 and N307 account for 12.6 km. Check actual dike coverage. |
| 80 | 43.9 | 103 | A27 for 12 km and a Bergseweg U-turn. |
| 82 | 48.5 | 330 | Off-road waypoint and 16 km of A58. |
| 128 | 32.9 | 51 | A2 for 7.3 km and an Emmasingel U-turn. |
| 130 | 15.0 | 210 | Replace unnamed intermediate stop. Use actual street names toward the harbour. |

[Three replacement stop sequences](catalog/research/netherlands.json) avoid the motorway segments and erroneous stops. Draft 74 now follows N225 for 24.85 km. Draft 77 covers 10.05 km including 8.48 km of N736. Draft 130 follows Harlingerweg, Rijksweg and N390 toward Zuiderhaven over 8.46 km. No U-turns, reported snap offsets or corridor matches surfaced against 359 public tracks, 24 proposals or each other. These short rides still need rider reports, current access verification and relevant licensed photos. Keep them outside the import set.

## China road audit · December 24, 2026

Replaying the original ordered stops through OSRM driving reproduced all three saved paths. [Replacement research segments](catalog/research/china.json) use [OpenStreetMap contributors’ data](https://www.openstreetmap.org/copyright).

- **107.** The original S322 label conflicts with the mapped S345 references. [Ningguo’s project description](https://www.ningguo.gov.cn/News/show/1683428.html) identifies the S345 section to Banqiao. The replacement follows 103.74 km of Ningjing Road with X061, X076 and X074 co-designations. The municipal project covers only part of this alignment. A [September holiday notice](https://www.ningguo.gov.cn/OpennessContent/show/3826718.html) illustrates temporary controls and cannot verify access today.
- **109.** Hold the original. OSRM identified 11.90 km on S10 张花高速 and 53.32 km on S99 龙吉高速, a U-turn and a 271 m finish snap. The validator now detects the motorway names even without intersection classes. [Hunan’s May 2026 discussion](https://jtt.hunan.gov.cn/xxgk/gzdt/mtkjt/202605/t20260525_33985953.html) describes draft legislation. It cannot establish permission on these roads. The separate 44.68 km G209 proposal omits the entire northern approach and ends outside the original destination. Do not describe it as starting at Wulingyuan.
- **140.** Reject. The validator flagged the start offset, and the middle stop also snapped nearly 277 m. The urban access issue remains.

Both replacements had zero reported snap distances and no U-turns. No corridor matches surfaced against 359 public paths, 27 staged proposals or each other. Both lack verified motorcycle access, rider references and destination photographs.

## Bagdad highway correction · December 24, 2026

Draft 1 reached Manzanita Court in Bagdad. Just 17.525 km of its 35.495 km driving path followed AZ 97. The [rider report](https://www.motorcycleroads.com/motorcycle-roads/arizona/bagdad-rollercoaster) and [road guide](https://www.aaroads.com/guides/az-097) describe a ride from US 93 to AZ 96, ending before town.

[Five corrected stops](catalog/research/bagdad.json) yielded 287 vertices and 100% AZ 97 step distance with no U-turns and at most 1 m reported snap distance. OSRM driving geometry uses [OpenStreetMap contributors’ data](https://www.openstreetmap.org/copyright). Comparing with 359 public tracks and 27 proposals flagged only the Bagdad to Iron Springs title and 0.27 km of buffered proximity. The sole identical decoded vertex was the AZ 96 junction at 34.52669, −113.13316. Keep the public ride unchanged.

Hold for two relevant licensed ground photographs. Geotag searches near the corrected highway returned space imagery or no results. Do not use the older town and wilderness images as evidence of the ride.

## California road audit · December 24, 2026

[Six new stop sequences](catalog/research/california.json) derived from the named steps of the California research drafts. OSRM driving data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Each has six stops with at most 1 m of reported snap and no marked U-turns. No corridor hits against 359 public and 29 staged paths or one another. The initial validator run rejected all six for missing rider references. [G16 has since passed in a separate batch](catalog/README.md#california--december-24-2026). Verify access and obtain two licensed photos per ride before staging.

| Historical lead | Revised km | Findings |
| --- | ---: | --- |
| 6 · June Lake | 18.27 | Removed Parker Lake and Farrington Siphon roads. [Caltrans](https://roads.dot.ca.gov/roadscell.php?roadnumber=158) reports a winter closure on the northern portion. Hold for reopening. |
| 7 · Palomar | 11.00 | Starts at CA 76 on South Grade Road. Omits Tribal Access Lane and the Canfield Road extension. |
| 8 · Generals Highway | 73.15 | Removed Sierra Drive and the CA 180 extension. Check [park winter restrictions](https://www.nps.gov/seki/planyourvisit/road-information.htm) before planning a through ride. |
| 9 · Nine Mile Canyon | 36.93 | Kept J41 and removed the unnamed approach and Scodie Meadow Road. |
| 10 · Sherman Pass | 70.17 | Isolated FR 22S05 from the M99 approach. Confirm seasonal forest access. |
| 11 · Carmel Valley | 65.85 | Kept G16 through Arroyo Seco Road and Elm Avenue. Confirm [county road status](https://www.countyofmonterey.gov/Home/Components/News/News/12197/14263?widgetId=11989). |

The original Carmel Valley stop at 36.40982, −121.57695 generated two reversed 1,083.1 m steps with no U-turn modifier. Replay confirmed the new manual review warning. The replacement finishes at the precise Elm Avenue junction to avoid another reversal on El Camino Real.

## Colorado road audit · December 24, 2026

[Seven research paths](catalog/research/colorado.json) use six stops each. OSRM driving data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). All had at most 1 m of waypoint offset and no marked U-turns after correction. The validator rejects these research inputs for missing motorcycle sources. [Cumbres Pass has since passed separately](catalog/README.md#cumbres-pass--december-24-2026). Each still needs access verification and two licensed photographs. Rim Rock Drive is [separately staged](catalog/README.md#colorado--december-24-2026).

| Lead | Revised km | Decision |
| --- | ---: | --- |
| 28 | 25.14 | Keep CO 72 through Coal Creek Canyon. Remove the reversal and CR 11 extension. |
| 34 | 45.96 | Stop before the Taylor Park service roads. Omit CR 742. [Gunnison County](https://www.gunnisoncounty.org/AlertCenter.aspx?CID=6%2C7) announced a November 2 closure of Cottonwood Pass. Hold for confirmed reopening. |
| 36 | 57.56 | Follow CO 17 from Antonito without the FR 118 and FR 119.1A detour. The new finish lies about 14 m from the [Cumbres marker](https://www.hmdb.org/m.asp?m=125500). |
| 37 | 19.25 | Shortened to the Colorado City approach on CO 165. Omit the Bishop Castle claim and the Ophir Creek diversion. |
| 38 | 37.11 | Keep only the southern CO 67 section between Deckers and Woodland Park. Omit the county road connectors and original reversal. |
| 39 | 26.45 | Follow Boreas Pass Road from Como on CR 33 and CR 10. Stop before CR 530. Verify seasonal gates with the [Dillon Ranger District](https://www.fs.usda.gov/media/243971). |
| 40 | 49.79 | End CR 12 at CO 133. Omit the 10 km continuation on CO 133. Verify current Kebler Pass gates with Gunnison County. |

Compared with 359 public and 30 proposed paths and one another. The 350 m buffer screen showed 0.25 km of proximity to Peak to Peak Highway for lead 28 and 0.80 km to McClure Pass for lead 40. Neither reached the 2 km corridor threshold. Inspect the junctions before import.
