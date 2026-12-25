# Long track segments · December 25, 2026

The public catalog has nine adjacent point pairs over 5 km on eight routes. The Zion and Valley of Fire tracks share one pair. Routing each distinct pair with OSRM driving, full GeoJSON and steps returned two coordinates, endpoint snaps under 0.6 m and the road references below. This checks reproducibility with [OpenStreetMap data](https://www.openstreetmap.org/copyright), not motorcycle access. The original tracks remain unchanged.

## China

- G318 from 30.05646, 101.38533 to 30.06088, 101.32666. The 5,677.8 m driving step names 高尔寺隧道. [Yajiang County](https://www.yajiang.gov.cn/yajiang/c103099/202012/b218afb75a274908870172d25fbdedb5.shtml) identifies the tunnel on G318. The line is consistent with a tunnel. Independent portal coordinates and motorcycle restrictions remain unchecked.
- G314 from 39.32260, 75.68026 to 39.32465, 75.60994. OSRM returned 6,067.9 m on 喀喇昆仑公路. No tunnel label. Leave the cause of this sparse segment unresolved pending independent road geometry.

## United States

Queried [FHWA 2024 HPMS](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) in WGS84 using each endpoint envelope expanded by 0.002 degrees. No transfer limits hit. Compare only the numbered highway features below with [compareAgencyPath](../../../scripts/compare-agency-path.mjs), track to inventory at 20 m spacing including endpoints. Indices are zero-based, identifying the second point of the pair. Maximum offset rounded up to the next tenth.

| Saved route | Index | Road | ROUTE_ID | Samples | Max m |
| --- | ---: | --- | --- | ---: | ---: |
| Extraterrestrial Highway | 106 | SR 375 | 84NY | 283 | 1.8 |
| Loneliest Road West | 294 | US 50 | 7CH | 276 | 1.3 |
| Loneliest Road West | 375 | US 50 | 7CH | 284 | 1.2 |
| Zion and Valley of Fire | 373 | I-15 | 1CL | 349 | 3.7 |
| Route 66 to Oatman | 547 | US 95 | 12CL | 308 | 40.0 |
| The Tamiami Trail | 1710 | I-75 | 17075000 | 272 | 1.5 |

## Tamiami Trail mismatch

[The public ride](https://rocketmoto.us/routes/c1f286df-c67b-4397-9029-55e8361d6580) has only two waypoints. [Replaying both endpoints](https://router.project-osrm.org/route/v1/driving/-80.19362,25.7741728;-82.458444,27.9477595?overview=full&steps=true&geometries=polyline) reproduced the entire cache byte for byte. Of 449,527.8 m, 379,795 m follows I-75. The route includes Florida’s Turnpike and SR 618 Toll. Only a short US 41 Business step appears near Tampa. The [National Park Service](https://www.nps.gov/bicy/planyourvisit/directions.htm) distinguishes the historic Tamiami Trail corridor from I-75. The segment matches a real highway but bypasses the named crossing.

Retain the original. Warn on the reviewed endpoint pair in either direction. Before replacing the line, review a US 41 alternative through Big Cypress, confirm the intended northern alignment and compare maps and GPX.

### US 41 alternative · December 25, 2026

The original stays available with its I-75 warning. The preview is a separate calculated US 41 option, including US 41 Business into Tampa, for the reviewed public endpoint pair only. It does not change account records, offline packs, route statistics or the saved planner path. The [National Park Service directions](https://www.nps.gov/bicy/planyourvisit/directions.htm) distinguish US 41 through Big Cypress from I-75. Neither option is field verified.

[Separate directional data](../../../src/data/tamiami.json) uses [OSRM](https://project-osrm.org/) driving on © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Reproduce with the ordered longitude,latitude pairs to six decimals and overview=full, steps=true, geometries=polyline. Reject turnarounds, freeway shortcuts, toll diversions or changes to pin order. Neither returned itinerary reported U-turns, interstate references or toll references. This does not guarantee toll-free travel. The northern route uses the Venice bypass, Sarasota bayfront, US 41 through Bradenton and the business route into downtown Tampa.

- Miami to Tampa follows 18 pins and 6,756 track points. OSRM estimated 431.76 km and 414 minutes. The Miami approach reaches US 41 on Southwest 7th Street. Starting at zero-based point 57, all 21,566 samples were within 32.3 m of the inventory.
- Tampa to Miami follows 19 pins and 6,918 points. OSRM estimated 432.23 km and 415 minutes. Reversing the same pins introduced U-turns on divided roads. The separate southbound line uses East Jackson and East Twiggs streets, then Southwest 8th Street approaching Miami. Through point 6841 inclusive, 21,568 samples had a maximum offset of 191 m on East Twiggs Street. From Channelside Drive to point 6841, the maximum was 113.2 m near the US 301 ramps in Palmetto. Review these links before any replacement. Downtown Miami connectors fall outside the comparisons.

Use [FHWA HPMS](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0) with STATE_ID=12 AND RouteNumber=41, WGS84 intersecting envelope -82.7,25.6,-80.1,28. Page in OBJECTID order (4,056 features). Compare decoded lines with [auditSurface](../../../scripts/audit-surface.mjs) at its default 20 m spacing, using ROUTE_ID for the nearest-feature label. This checks proximity to the highway network, including branches, without establishing surface type, legal direction or current access.

[Chrome test](../../../scripts/test-tamiami.cjs) checks route preview, both GPX tracks and all five Google Maps links per direction with external tiles blocked. Links preserve all pins. Google may recalculate roads. The GPX tracks exceed RocketMoto’s 5,000-point upload limit and are intended for external viewers that support the full point counts.
