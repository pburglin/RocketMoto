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

## Unaweep Canyon and timing review

Keep the US 491 draft on hold. The [new CO 141 section](../colorado-co141.json) starts in western Naturita after the local street detour and ends near Whitewater. It follows the [motorcycle account](https://ridermagazine.com/colorado-route-141-from-whitewater-to-dove-creek/) in reverse on this section only. Gateway pins avoid Casto Lane and Foy Road. CDOT 141A matches all 7,513 asphalt samples within 26.83 m. All 2,193 vertices reverse exactly. No corridor flag against 471 public tracks. Retained 603 terrain samples. Reviewed the mile 133 highway view and Hanging Flume overlook photos.

The OSRM driving profile modeled every leg at 15 km/h for a 600-minute total. [BLM](https://www.blm.gov/visit/unaweep-tabeguache-1) and [CDOT](https://www.codot.gov/travel/coloradobyways/southwest/unaweep-tabeguache) estimate three hours for the longer byway. Use the independently matched Valhalla estimate for the actual saved line. These are driving estimates without stops, not ride observations or current road conditions.

| CO highway | OSRM minutes | Valhalla minutes | Matching vertices | Maximum offset (m, rounded up) |
|---|---:|---:|---:|---:|
| 141 | 600 | 150 | 2193 | 4.30 |
| 134 | 109 | 43 | 766 | 2.10 |
| 139 | 274 | 90 | 1473 | 0.80 |
| 125 | 329 | 94 | 1333 | 0.75 |

For a draft declaring timing.provider as valhalla, retain timing.osrmMinutes. Run scripts/catalog-validate-candidates.mjs with --live-commons --live-osrm --live-valhalla against a complete index before import. The extra lookup sends the same public road pins to the [Valhalla server](https://valhalla.openstreetmap.de/). Use only on individually reviewed paved routes. The original distance, polyline, OSRM minutes and normal checks must still match. Require the same ordered vertices within 10 m, leg ends within 15 m, length within 1%, consistent totals and no time restriction, ferry or toll flags. Reject corrections unless the original model averages below 30 km/h and at least twice the replacement duration. Reject a replacement exceeding 110 km/h average. No automatic timing changes to user routes.

## Follow-up time checks

Screening 472 public rides for paved routes longer than 25 km averaging under 30 km/h left seven. Check the route type, road conditions, urban traffic, duplicate geometry and source before considering any timing change. Slow averages alone do not establish errors.

- Tazekka National Park, Ait Benhaddou and Tanger Med to Fnideq in Morocco
- Evo Triangle and A487 Machynlleth to Dolgellau in Wales
- Bandung to Subang via Lembang in Indonesia
- Highway of Legends in Colorado
