# Lamoille Canyon Scenic Byway Research

- **Route ID:** `a707e261-d698-4249-be4f-fb27e42408c9` (Nevada)
- **Status:** Research only. No coordinate edits, track copying, or publication.

## USFS Road and Access

- **USFS MVUM record:** [EDW_MVUM_01 MapServer/1](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_01/MapServer/1), Object ID `23121372`, Route ID `57660` (`LAMOILLE CANYON`).
- **Designation:** Highway-legal vehicles only, yearlong designation. This is a motorized-use designation, **not live closure info**.
- **Live closures:** Current gate status, seasonal closure orders, and active road restrictions are **unverified** without a dated USFS order. Check [HTNF Alerts](https://www.fs.usda.gov/alerts/htnf/alerts-notices) and [HTNF Recreation](https://www.fs.usda.gov/recmain/htnf/recreation) before staging.

## Middle Stop Investigation

- Live middle stop `40.665, -115.424` misses the nearest stored track vertex (`40.65784, -115.42771`) by **855.2 m**.
- Against the USFS MVUM centerline (`57660` / `LAMOILLE CANYON`):
  - Middle stop `40.665, -115.424` is **853.4 m** off USFS.
  - Nearest stored vertex `40.65784, -115.42771` is **1.11 m** from USFS.
- **Conclusion:** Stop intent is **unverified**. **Preserve** the stored stop and track; do not relocate or snap it.

## Alignment & Unresolved Checks

1. Full track polyline, destination, and stop label were not inspected in this pass (file-only access).
2. Confirm whether the SR 227 approach from Elko (`40.83251, -115.76296`) is intended alongside `LAMOILLE CANYON` (`57660`).
3. Verify the full stored polyline against USFS MVUM (`57660`), beyond the single vertex check (`1.11 m` offset).
4. Confirm live road status and any active closures or restrictions via dated USFS orders before staging.

## Full track check · December 25

The public cache and stage both contained the three original coordinates. Compare the 880-vertex public track with [NDOT](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) objects 62615 (SR 227) and 50823 (Lamoille Road) plus Forest Service 23121372 using compareAgencyPath at 100 m intervals. All 498 track samples lay within 18.1 m of those roads. The federal feature alone covered 177 of 498 within 100 m. In the opposite comparison 176 of 184 federal samples were within 100 m, with the remaining road extending beyond the stored ride.

Two extra approach pins led to a large reverse detour. Retaining only track vertices 0, 683 and 879 gave ordered offsets below 51 m both ways. The alternate link omits the original displaced stop. Verify intended destination and current access separately.
