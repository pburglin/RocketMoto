# Four Colorado passes · December 25, 2026

Use [CDOT detailed segments](https://dtdapps.codot.gov/server/rest/services/Webapps/HighwaySegments/MapServer/2) filtered by ROUTE in REFPT order. Request PRISURF and WGS84 geometry. Compare against decoded OSRM driving paths with auditSurface at roughly 20 m intervals. Maximum offsets rounded up below. Every sample matched asphalt. Each full reverse run yielded the exact outbound vertices reversed. No 350 m corridor flag against 467 public tracks.

| Draft | ROUTE | Vertices | Samples | Max m | Zoom 13 elevations |
|---|---|---:|---:|---:|---:|
| [Gore](../colorado-co134.json) | 134A | 766 | 2141 | 12.32 | 173 |
| [Douglas](../colorado-co139.json) | 139A | 1473 | 5764 | 7.79 | withheld |
| [North](../colorado-co114.json) | 114A | 1466 | 4940 | 6.81 | 397 |
| [Willow Creek](../colorado-co125.json) | 125A | 1333 | 6044 | 5.65 | 485 |

- [CO 134](https://www.motorcycleroads.com/motorcycle-roads/colorado/gore-pass-hwy-134) starts east of the Toponas junction. Rejected local streets and a 7.83 km FR 206.1 shortcut. Added a highway pin near MP 12. The winter photo shows Toponas near the start.
- [CO 139](https://www.motorcycleroads.com/motorcycle-roads/colorado/loma-to-rangely-on-rt-139) keeps the shared CR 13 alignment. Removed a northern detour. End before CO 64. Withheld terrain after a 15.62% estimate near km 51.7.
- [CO 114](https://motorcyclecolorado.com/blog/reconsidering-north-cochetopa-pass/) covers the highway from just south of US 50 to Saguache, excluding the Gunnison approach.
- [CO 125](https://motorcyclecolorado.com/blog/a-blast-to-home/) keeps the signed CO 14 overlap. A Walden pin avoids Grant and 5th streets. Stop the track before Wyoming.

OSRM models some legs near 15 km/h on 134, 139 and 125. Preserve the reported driving estimates and disclose the slow model in the road notes. These times do not establish current restrictions. See [COtrip](https://www.cotrip.org/). Difficulty unverified.

Hold CO 141. Both initial and denser routing attempts departed the highway on county roads. Reject both for publication.
