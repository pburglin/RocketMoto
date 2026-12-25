# Nevada surface review · December 25, 2026

The [NDOT route layer](https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1) establishes alignment. NDOT's [PavementSampleExtent](https://gis.dot.nv.gov/arcgis/rest/services/AgileAssets/PMS/MapServer/15) identifies sampling limits. Neither publishes pavement type. Used the [FHWA 2024 HPMS National Full Join](https://www.arcgis.com/home/item.html?id=d903901ec1604ab5a37932b6dbbc2f3a) for surface evidence. The [FHWA field manual](https://www.fhwa.dot.gov/policyinformation/hpms/fieldmanual/page06.cfm) classifies code 2 as bituminous and 6 as asphalt over asphalt. Nulls leave the surface unknown.

Query the [feature layer](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0/query) with STATE_ID = 32 and RouteNumber equal to each highway number, outSR = 4326. Retain OBJECTID, ROUTE_ID, BEGIN_POINT, END_POINT and SURFACE_TYPE. Check for transfer limits and inspect measure continuity before comparing geometry. Use scripts/compare-agency-path.mjs on the decoded roadCache polyline and only features with a known surface. Sample each line every 100 m including endpoints. Counts below show track samples within 100 m of coded inventory. They measure proximity, never pavement percentages.

| Route | Matched samples | Inventory and decision |
| --- | ---: | --- |
| SR 156 | 207/274 | Hold. 25CL code 6 stops at mile 12.772. Miles 12.772–16.939 lack a value. |
| SR 158 | No coded line | Hold. Both 27CL records covering miles 0–8.8528 lack a value. |
| SR 159 | 182/257 | Hold. 28CL has missing values at miles 10–12.514 and 13.6103–15.8735. Detached urban sections cannot fill those gaps. |
| SR 278 | 164/1,411 | Hold. Only 56EU miles 39.518–49.512 have code 6. 56EL lacks values. |
| SR 305 | 10/1,412 | Hold. Only 64LA miles 86.4498–86.9244 have code 2. |
| SR 266 | No coded line | Hold. 54ES miles 0–40.3112 lack a value. |
| SR 376 | 1,607/1,607 | 100% paved in the 2024 inventory. See continuity check below. |
| SR 140 | 161/1,769 | Hold. 21HU has code 6 only on the first ten miles. |
| SR 225 | 1,000/1,551 | Hold. 43EL has codes 2 and 6 alongside ten missing records spanning 34.7909 miles in aggregate. |

## SR 376 · Nye and Lander counties

[All 1,006 sections](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/HPMS_National_2024_FullJoin_FHWA/FeatureServer/0/query?where=STATE_ID%3D32%20AND%20RouteNumber%3D376%20AND%20DATA_YEAR%3D2024%20AND%20SURFACE_TYPE%3D6&returnCountOnly=true&f=json) carry code 6. Sorted by beginning measure, every section ends at the next beginning within each county. Nye 85NY has 824 sections covering miles 0–81.6799. Lander 85LA has 182 covering miles 0–18.0478. Maximum track offset was 12.21 m. All 3,060 reverse samples matched within 100 m, with maximum offset 90.61 m. The inventory describes the recorded surface in 2024. Verify current conditions separately.
