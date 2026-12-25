# RM-107 · Arizona Draft Briefing Inventory

This inventory covers repository drafts. Live coverage is measured separately.

## Verified Draft Counts

- **Arizona draft files:** 22
- **Routes (including SR 90 in `arizona-sr90.json`):** 30
- **Complete for both `details.surfaceBreakdown` and `details.direction`:** 18
- **Missing `details.surfaceBreakdown`:** 0 (`arizona-sr188.json` already populated as `{ "paved": 100 }` with Layer 54 `surfaceSourceUrl`)
- **Missing `details.direction`:** 12

## Routes Missing `details.direction` (12 Drafts)

| Route | Draft File |
| --- | --- |
| Echo Cliffs | `docs/catalog/arizona-echo-cliffs.json` |
| Copper Corridor Triangle | `docs/catalog/arizona-highways.json` |
| Bisbee to Douglas | `docs/catalog/arizona-southeast.json` |
| Sierra Ancha | `docs/catalog/arizona-sr288.json` |
| Ruby Road | `docs/catalog/arizona-sr289.json` |
| Ajo Highway | `docs/catalog/arizona-sr86.json` |
| Brenda to Wickenburg | `docs/catalog/arizona-us60-west.json` |
| Flagstaff to Cameron | `docs/catalog/arizona-us89.json` |
| Wikieup to Burro Creek (US 93 south) | `docs/catalog/arizona-us93-south.json` |
| Joshua Forest to Wickenburg (US 93 south) | `docs/catalog/arizona-us93-south.json` |
| Black Canyon | `docs/catalog/arizona-us93.json` |
| Coronado Trail | `docs/catalog/arizona-white-mountains.json` |

## Direction review · December 25, 2026

The 12 missing draft fields do not represent 12 missing rider labels. Copper Corridor Triangle returns to Superior by a different road and qualifies as a loop from geometry. Cactus Forest is also closed but its documented one-way restriction takes precedence. Both labels passed Chrome and WebKit on the local production build. The revised check for retraced tracks preserved both closed tracks among 436 decoded public rides.

Keep Joshua Forest to Wickenburg unclassified. Apply the [main highway check](../README.md#arizona-main-highway-direction-cross-check--december-25-2026) to US 93 in the WGS84 envelope (-113.25, 33.98, -112.74, 34.44). Use ADOT layer 20 with trimmed RouteId U 093 and FacilityType 2, and FHWA state 4, RouteNumber 93 and FACILITY_TYPE 2. Compare the [saved southbound line](../arizona-us93-south.json) and [separate northbound line](../../../src/data/reverseRoads.json) with auditSurface every 20 m.

| Inventory | Features | Southbound samples | Northbound samples | Maximum offsets south / north |
|---|---:|---:|---:|---:|
| ADOT | 5 | 3,396 | 3,397 | 5,202.2 m / 5,237.4 m |
| FHWA | 590 | 3,396 | 3,397 | 48.9 m / 47.1 m |

Both inventories have gaps beyond the 20 m threshold after filtering for type 2. This measures distance to qualifying records. It does not establish a detour or a one-way restriction. Review divided carriageways separately before assigning either direction.
