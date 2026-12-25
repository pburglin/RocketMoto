# NL-06 · Oesterdam, Netherlands · December 25, 2026

**Historical hold.** The [reviewed candidate](../netherlands-oesterdam.json) supersedes this research snapshot. The [N659 road account](https://www.dangerousroads.org/europe/netherlands/3523-n659.html) describes a paved crossing. [Route Index](https://www.routeindex.nl/routes/motorroutes/motorrijden/tholen-oesterdam-boerenweggetjes-c76df2ca) lists a longer motorcycle ride. Its 83 km distance must not be used for this segment. The [held draft](oesterdam.json) begins at Oude Rijksweg and ends at Postweg.

The original OSRM driving steps covered 14,454 m entirely on N659, including the roundabout and the northern section named Reimerswaalseweg. A second public request using all four pins reproduced the 211-point polyline, 14.45 km and estimated 11 minutes. Geometry © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). No segment bounding box from the 359 public and 65 staged tracks intersected the wider search window (51.30–51.65 N, 4.00–4.40 E). This screen includes the Zeeland Bridge ride and all five staged Dutch tracks.

The public validator returned needs_review with only publication_hold. The importer independently rejected the held record. Neither a driving calculation nor an old motorcycle itinerary establishes current access. Three Overpass queries returned gateway errors. Confirm motorcycle access and any restrictions via [Provincie Zeeland](https://www.zeeland.nl/actueel/verkeersinfo-en-wegwerkzaamheden) and [Zeeland Bereikbaar](https://zeelandbereikbaar.nl/). Both pages responded, but current access remains unverified.

## Photo review

The held draft uses the historical Molenplaat file. The Commons API verified the title, Rijkswaterstaat attribution and license. Visual review confirmed construction machinery and earthworks. Retain the dated caption.

- [Bergsediepsluis](https://commons.wikimedia.org/wiki/File:20140519-Bergsediepsluis-2-026.JPG) carries [CC BY-SA 3.0 NL](https://creativecommons.org/licenses/by-sa/3.0/nl/). Exclude this underwater image. It does not show the crossing.
- [Oesterdam work](https://commons.wikimedia.org/wiki/File:Oesterdam_work.jpg) covers construction in 1983 under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Use only with historical context. [Tholense Gat](https://commons.wikimedia.org/wiki/File:Zandsluiting_Tholense_Gat.jpg) is another historical view credited to Rijkswaterstaat DWW under [CC BY 3.0 NL](https://creativecommons.org/licenses/by/3.0/nl/).
- The [Commons category](https://commons.wikimedia.org/wiki/Category:Oesterdam) returned only Attribution and no license URL for Oesterdam-01 through -04. Hold all four. The Sint Maartensdijk panorama depicts a different location.

## December 25 follow-up

Moving the Postweg pin 7.6 m to the junction removed the southbound U-turn. OSRM returned 14,461.5 m northbound and 14,459.2 m southbound without U-turns. Maximum ordered offset was 30.73 m rounded up. Each direction had 724 samples within 3.78 m of N659 HR or NRB geometry in the [NWB road inventory](https://api.pdok.nl/rws/nationaal-wegenbestand-wegen/ogc/v1/collections/wegvakken/items?bbox=4.16,51.424,4.25,51.54&limit=1000&f=json).

Combine both NWB pages into an array of 1,109 features. Supply [NDW current sign GeoJSON](https://docs.ndw.nu/en/data-uitwisseling/interface-beschrijvingen/verkeersborden-api/v5/) covering the track in overlapping tiles.

```sh
node scripts/audit-dutch-signs.mjs docs/catalog/research/oesterdam.json 0 roads.json signs-*.json
```

The eight tiles returned 301 signs, 286 distinct and 35 flagged for review. G12A signs on NRB sections 601067153 and 601067145 lie within five metres of the track. See the subsequent pavement review below. Nearby C12 and C1 signs also require care on adjoining roads. Proximity alone cannot establish access.

The [NDW feeds](https://opendata.ndw.nu/) at 18:23 UTC (current) and 18:00 UTC (planned) had zero and 18 records respectively with parsed coordinate bounds intersecting 4.16–4.23 E, 51.425–51.54 N. None of those 18 had overall dates covering December 25. This check can miss records without readable coordinates. Recheck provincial notices before publication.

## Path review and staging

At the resort, [cycleway 7260673](https://www.openstreetmap.org/way/7260673) carries the G12a tag. The N659 arcs [613120947](https://www.openstreetmap.org/way/613120947), [1161671041](https://www.openstreetmap.org/way/1161671041), [1161671042](https://www.openstreetmap.org/way/1161671042) and [1161671043](https://www.openstreetmap.org/way/1161671043) form a separate road roundabout. Both NDW signs were registered before the [2020 roundabout plan](https://zoek.officielebekendmakingen.nl/stcrt-2020-52627.pdf). Their associations alone cannot establish current lane placement.

Use auditBgt in scripts/audit-bgt.mjs with each decoded OSRM track and the [BGT wegdeel polygons](https://api.pdok.nl/lv/bgt/ogc/v1/collections/wegdeel/items?bbox=4.184,51.4994,4.186,51.501&limit=1000&f=json). Restrict track vertices to the linked bounding box for the roundabout check. At intervals of at most one metre, all 146 northbound and 135 southbound samples fall on regional roadway. A separate southbound track follows the other arc. This supports staying on the signed N659 through the junction.

For the full corridor, combine the eight NDW tile extents with BGT wegdeel and deduplicate by version. Of 14,551 northbound and 14,544 southbound samples, 14,520 and 14,513 respectively matched regional pavement alone. Each direction had three cycleway samples at the [Oude Rijksweg crossing](https://www.openstreetmap.org/node/994686233), where N659 crosses the cycleway. Each had 23 unmapped samples near that crossing and 51.5101 N, plus five overlapping classifications near 51.5172 N. The NWB mainline check covers those positions. No claim of current unobstructed access. Recheck posted restrictions and temporary works before publication.

## Direction evidence

Use the [Lauwersdam direction method](../README.md#lauwersdam--december-25-2026) with the N659 main carriageways and roundabout plus the Postweg junction crossing. The first southbound movement crosses between the two carriageways on NWB 143189005, a bidirectional Postweg link from the end of 600100624 to the start of 143189008 when followed west. Restrict the side-road match to that connector. Omitting it leaves a heading mismatch at the initial pin. Including it gives maximum direction-matched offsets of 3.84 m northbound (7,547 samples, 18 sections) and 5.57 m southbound (7,543 samples, 19 sections). Keep the dedicated southbound geometry.
