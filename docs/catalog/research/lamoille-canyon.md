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
