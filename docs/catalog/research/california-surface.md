# California surface review · RM-107

Only South Grade Road has full inventory coverage. The percentages describe the recorded surface, not pavement condition, closures or current access. Holds below apply only to adding a numeric breakdown.

## South Grade Road on Palomar Mountain · 11.00 km · 100% paved

[San Diego County’s Road Surface inventory, updated 2015](https://gis-public.sandiegocounty.gov/arcgis/rest/services/DPW/TRANSPORTATION/MapServer/29) defines `VALCHAR=AC` as asphalt concrete. Query layer 29 for `ROADNO IN ('H35-0-353','H35-1-353')`. Both lines carry AC across their full recorded intervals.

| Road | Object ID | Inventory interval (ft) | Staged portion |
| --- | ---: | ---: | --- |
| South Grade Road | 20428 | 0–35,820 | SR 76 to East Grade Road |
| Canfield Road | 17584 | 0–24,060 | First ~90 m north from East Grade Road to State Park Road |

The junction is at 33.313052, −116.865150. South Grade alone misses the finish. The two lines together cover all 569 stored vertices and all 1,949 sample checks, including repeated segment endpoints. Maximum offset was 5.11 m rounded up. The first and last vertices were within 1.2 m and 0.5 m respectively.

## Carmel Valley Village to Greenfield · 65.85 km · hold

[Monterey County Road Centerline](https://maps.co.monterey.ca.us/server/rest/services/Transportation/Road_Centerline/MapServer/0) has a coded `SURFACE` field. Query `UPPER(NAME) IN ('CARMEL VALLEY','ARROYO SECO','ELM','EAST CARMEL VALLEY')` within the longitude/latitude envelope `-121.74,36.19,-121.23,36.49`. Paved records follow the route to Elm Avenue segment 44187 at 36.31307, −121.24938. The remaining ~0.93 km to El Camino Real crosses city segments 44185, 41933, 29648, 43012, 40128, 39601, 36766, 36734, 31271 and 43375 with null surface. A city pavement inventory for those blocks is still needed. The [Carmel Valley resurfacing project](https://ceqanet.lci.ca.gov/2026020847) covers a different stretch near Carmel-by-the-Sea.

## Nine Mile Canyon to Kennedy Meadows · 36.93 km · hold

[Inyo County’s COI_INF Roads](https://services.arcgis.com/0jRlQ17Qmni5zEMr/arcgis/rest/services/COI_INF_Roads/FeatureServer/0) has surface fields but returned no intersecting features in the approach envelope `-118.018,35.83,-117.90,35.89`. [Tulare County RoadCenterLine](https://services2.arcgis.com/bYBANhmQGwSSLC0l/arcgis/rest/services/Road_and_Street_Network_V2/FeatureServer/6) returned both paved and unknown values for Kennedy Meadows in `-118.13,35.94,-118.05,36.03`. Those rows cite OpenStreetMap. Obtain end-to-end county road logs on both sides of the pass before quantifying.

## Reproduction

[Caltrans All Roads](https://gisdata.dot.ca.gov/arcgis/rest/services/CHhighway/All_Roads/FeatureServer/0) provides linear referencing geometry without a segment surface field. The [Caltrans HPMS public reports](https://dot.ca.gov/programs/research-innovation-system-information/highway-performance-monitoring-system) provide summary statistics. Neither establishes these individual county-road splits.

Use the county layer query endpoints with WGS84 input and output, envelope intersection where indicated, and geometry returned. Decode each staged `roadCache.polyline` at precision 5. For Palomar and G16, subdivide every segment into equal intervals at most 10 m long and compare both endpoints and interior samples to the nearest segment of the selected paved records. Approximate local metres per degree using 111,000 northward and 93,100 eastward for Palomar or 90,000 eastward for G16. Inspect changes of road name and missing attributes separately.
