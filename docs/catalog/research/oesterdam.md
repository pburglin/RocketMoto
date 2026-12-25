# NL-06 · Oesterdam, Netherlands · December 25, 2026

**Research only.** The [N659 road account](https://www.dangerousroads.org/europe/netherlands/3523-n659.html) describes a paved crossing. [Route Index](https://www.routeindex.nl/routes/motorroutes/motorrijden/tholen-oesterdam-boerenweggetjes-c76df2ca) lists a longer motorcycle ride. Its 83 km distance must not be used for this segment. The [held draft](oesterdam.json) begins at Oude Rijksweg and ends at Postweg.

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

The eight tiles returned 301 signs, 286 distinct and 35 flagged for review. G12A signs on NRB sections 601067153 and 601067145 lie within five metres of the track. Confirm which paths they govern before promotion. Nearby C12 and C1 signs also require care on adjoining roads. Proximity alone cannot establish access.

The [NDW feeds](https://opendata.ndw.nu/) at 18:23 UTC (current) and 18:00 UTC (planned) had zero and 18 records respectively with parsed coordinate bounds intersecting 4.16–4.23 E, 51.425–51.54 N. None of those 18 had overall dates covering December 25. This check can miss records without readable coordinates. Recheck provincial notices before publication.
