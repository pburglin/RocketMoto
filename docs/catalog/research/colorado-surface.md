# Colorado travel surfaces · December 25, 2026

The Colorado Department of Transportation records asphalt at all 7,201 sampled locations on four staged tracks. Their 100% paved estimates use the [CDOT Highways in Colorado inventory](https://data.colorado.gov/Transportation/Highways-in-Colorado/phvc-rwei), [updated December 4, 2026](https://data.colorado.gov/api/views/phvc-rwei). The inventory describes surface material. It cannot establish current road condition or motorcycle access.

| Staged ride | CDOT route | Samples | Maximum offset, rounded up |
| --- | --- | ---: | ---: |
| [Deckers to Woodland Park](../colorado-foothills.json) | 067D | 1,858 | 15.4 m |
| [Rye to San Isabel](../colorado-foothills.json) | 165A | 964 | 7.8 m |
| [Coal Creek Canyon Drive](../colorado-coal-creek.json) | 072A | 1,501 | 7.9 m |
| [Antonito to Cumbres Pass](../colorado-cumbres.json) | 285A then 017A | 68 + 2,810 | 4.5 m |

The Antonito track starts on Main Street (US 285). Comparing CO 17 alone left a 1,219.7 m offset at the start. Including US 285 in Conejos County accounted for all 68 approach samples.

## Reproducing the comparison

Query the [public segment feed](https://data.colorado.gov/resource/phvc-rwei.json) with the following parameters.

```text
$select=objectid,the_geom,route,refpt,endrefpt,prisurf,alias
$where=route in ('067D','165A','072A','017A') OR (route='285A' AND county='Conejos Co')
$limit=50000
```

The respective route counts were 234, 348, 376, 308 and 222 segments. Within each route, consecutive reference measures met without gaps. Each segment's primary surface field, `prisurf`, contained code 1 (asphalt).

Decode each saved polyline with [decodePolyline5](../../../scripts/catalog-corridors.mjs). Select only the CDOT routes in the corresponding row above. Map each segment’s `the_geom.coordinates` to `geometry.paths`, `objectid` to `attributes.OBJECTID`, and `route` plus `prisurf` to `attributes.SurfaceType_Value`. Run [auditSurface](../../../scripts/audit-surface.mjs) at its default spacing of approximately 20 m, including endpoints.

## Remaining checks

[Rim Rock Drive](../colorado-highways.json) retains its existing [National Park Service pavement evidence](https://www.nps.gov/places/rim-rock-drive-colorado-national-monument.htm). No Colorado surface percentage remains on hold. Recheck [COtrip](https://www.cotrip.org/) before release, particularly [Coal Creek Canyon bridge work](https://www.codot.gov/news/2026/december2026news/co72-closure-near-arvada-to-continue-through-the-weekend-for-railroad-bridge-repairs) and seasonal restrictions on CO 17. Regenerate paired validation reports for the three changed files before any import.
