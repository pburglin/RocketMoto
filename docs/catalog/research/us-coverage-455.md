# US ride coverage · 455 public rides · December 25, 2026 (Arizona)

Fix the starting cohort at 30 states with no intersecting public track. Add 15 distinct rides per state, 450 total. Do not remove a state from this cohort after the first import. Count each new ride in one state. Choose a mix of scenic roads and motorcycle trails, ranked by riding interest, scenery, regional variety and evidence. Treat the ranking as editorial.

## Unrepresented states

AK, AL, AR, CT, HI, ID, IL, IN, KS, KY, LA, MA, ME, MI, MO, MS, MT, ND, NE, NH, OH, OK, OR, PA, RI, SC, TX, VT, WA, WI.

Use US-XX in new catalog entries. ID and MA alone already identify Indonesia and Morocco. The five legacy domestic codes remain valid. Require two licensed corridor images for each addition. For off-road rides require a current agency motorcycle designation covering all segments, including connections, and verify gates, seasonal limits, permits and legal entry points. A driving route or shared OHV label alone is insufficient.

## Coverage method

Match all 455 public IDs to the complete decoded road caches. Intersect each track with the [Census 2024 state polygons at 1:500,000](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_500k.zip) using Shapely 2.0.7. Exclude DC and territories. Count a crossing in every state it touches and count starts by containment of the first track point. The counts overlap. Generalized boundaries are unsuitable for proving right of access.

Nine states have crossings but no starts. Iowa, New Jersey and New Mexico have only short crossings. Wyoming includes the disputed Poudre Canyon alignment. Revisit these cases separately.

| State | Tracks intersecting | Starts | Example |
|---|---:|---:|---|
| AZ | 92 | 89 | [Ajo Highway from Tucson to Why](https://rocketmoto.us/routes/93d389e3-f0fe-423e-82ff-eca8478a0b8c) |
| CA | 42 | 39 | [San Francisco to Yosemite](https://rocketmoto.us/routes/65e210d3-c5e6-4b4c-9116-9d193a6db393) |
| CO | 28 | 28 | [Peak to Peak Highway](https://rocketmoto.us/routes/21d06f60-6266-42ab-b9a7-8e223efc6568) |
| DE | 1 | 0 | [Route 50](https://rocketmoto.us/routes/815003c0-4860-4a88-95a5-56dcb66b590a) |
| FL | 7 | 7 | [The Tamiami Trail](https://rocketmoto.us/routes/c1f286df-c67b-4397-9029-55e8361d6580) |
| GA | 6 | 6 | [Tennga to Elijay](https://rocketmoto.us/routes/3f61baf4-0908-4737-8fec-9336f31bff10) |
| IA | 1 | 0 | [Sioux City Route](https://rocketmoto.us/routes/dca6fcf3-7ffb-4396-810d-49a92cc60433) |
| MD | 1 | 0 | [Route 50](https://rocketmoto.us/routes/815003c0-4860-4a88-95a5-56dcb66b590a) |
| MN | 1 | 0 | [SW Minnesota Loop](https://rocketmoto.us/routes/a58a4011-c911-458a-a7fb-4ccfd594bbd6) |
| NC | 1 | 0 | [Blue Ridge Parkway](https://rocketmoto.us/routes/3bbc5e1a-f59c-4077-90bc-b84e64aed72b) |
| NJ | 2 | 0 | [Hudson River Bridge Tour](https://rocketmoto.us/routes/15a485c2-a49c-4b2f-85eb-ce97cbee16a0) |
| NM | 1 | 0 | [US-160 Kayenta to Four Corners Monument](https://rocketmoto.us/routes/b9a432b8-b530-497b-998c-9ac95389035d) |
| NV | 37 | 37 | [Loneliest Road (Austin to Ely)](https://rocketmoto.us/routes/bc400ea4-99b2-4b98-a1cc-f1c4917cca4f) |
| NY | 7 | 7 | [Malone to Otter Lake](https://rocketmoto.us/routes/5b95271f-5555-4834-9c89-c7bdbb413164) |
| SD | 10 | 10 | [DeSmet Route](https://rocketmoto.us/routes/20accb3f-6fb3-4300-a698-1598c8598353) |
| TN | 1 | 0 | [Blue Ridge Parkway](https://rocketmoto.us/routes/3bbc5e1a-f59c-4077-90bc-b84e64aed72b) |
| UT | 22 | 21 | [Bicentennial Highway](https://rocketmoto.us/routes/8c064d58-5bcd-4953-b438-d6d5c4347a86) |
| VA | 10 | 9 | [Appalachian Mountain Routes](https://rocketmoto.us/routes/40975a13-cc56-46ca-8de8-d16f8c99bd10) |
| WV | 1 | 1 | [Appalachian Mountain Routes](https://rocketmoto.us/routes/40975a13-cc56-46ca-8de8-d16f8c99bd10) |
| WY | 2 | 0 | [Poudre Canyon](https://rocketmoto.us/routes/09c58c63-8d4c-41d5-8320-5f1bdec02255) |

## Oregon · US 101

[Waldport to Florence](../oregon-us101.json) follows the [Rider Magazine itinerary](https://ridermagazine.com/a-whilrwind-motorcycle-tour-in-oregon/) south through Yachats. [ODOT](https://www.oregon.gov/odot/projects/pages/project-details.aspx?project=23126) identifies the Cummins Creek crossing. Check TripCheck before departure. Three exact OSRM pins eliminate Marine Drive, Ocean View Drive and a residential detour at Florence. Both directions cover 52,485.1 m on US 101 with identical 1,406 vertices in reverse order. No overlap flag at 350 m against 455 tracks.

Verified the Waldport motorcycle photo by Visitor7 and Heceta Head lighthouse photo by John Fowler within 8 m of the track. Withheld zoom 13 terrain because three of 211 samples exceeded the grade screen. No difficulty rating or measured surface breakdown assigned.

## Pacific Northwest · second review

- [Chuckanut Drive](../washington-sr11.json) starts at Cook Road. The first endpoint-only calculation used I-5. Pin SR 11 at Rock Point Road to avoid both the freeway and a side-road turnaround. Finish at 14th Street in Fairhaven. Both directions match in reverse order over 509 vertices. The [motorcycle itinerary](https://www.motorcycleroads.com/motorcycle-roads/washington/chuckanut-drive) covers the corridor. Check [WSDOT speed changes](https://apps.wsdot.wa.gov/about/news/2026/permanent-speed-limit-reductions-now-active-sr-11-chuckanut-drive-south-bellingham).
- [Columbia River Gorge](../washington-sr14.json) starts east of the divided junction near Carson. End on SR 14 before entering Maryhill Ranch Road. Preserve the separate return geometry at [Bingen’s roundabout](https://wsdot.wa.gov/about/news/2026/new-sr-14-connection-bingen-puts-train-delays-rearview-mirror). Both tracks show only SR 14, 1,069 points eastbound and 1,072 westbound. [Rider Magazine](https://ridermagazine.com/gorgeous-columbia-seattle-to-the-columbia-river-gorge-and-back/) describes this section and distinguishes private Maryhill Loops Road. Hold the terrain profile. Moving the starting pin by about 210 m changed the maximum sampled terrain slope from 24% to 8% along the shared corridor.
- [Alsea River](../oregon-or34.json) uses OR 34 throughout, ending at John Street in Waldport. The [ride report](https://ridermagazine.com/oregon-coast-motorcycle-ride-from-eugene-to-the-sea/) continues along the coast. Keep that separate. Both directions match across 1,400 points. Hayden Bridge and Alsea Bay Bridge photos show nearby landmarks off the main road.

All pins snapped exactly. No 350 m corridor flags against 457 public rides or within the batch. Inspected six Commons photos, each within 250 m of its track. Zoom 13 terrain retained 116 samples for Chuckanut and 257 for Alsea. No field verification, difficulty rating or quantified pavement percentage inferred.
