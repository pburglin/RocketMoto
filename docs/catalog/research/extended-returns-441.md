# Extended returns · 441 public rides · December 25, 2026

The scan identified 50 possible returns on 49 rides. Five turnarounds lie within 15 m of a saved pin and 39 lie over 100 m away. A distant pin may reflect snapping to a different road. Check rider intent, source roads, stop access, the map, GPX and navigation handoff before changing geometry.

Run findBends from scripts/catalog-bends.mjs on each decoded cache. For tracks with a heading change above 175 degrees, run detectTrackSpikes from scripts/catalog-track-turns.mjs with maxLoopDistanceMeters set to 12000 and other defaults. Keep spans above 1,500 m containing at least one such turn. This targeted screen can miss other returns. The [short scan](retraces-435.md) can also identify a shorter portion of the same return. Do not sum these counts. See the [Nevada review](../../road-evidence.md#nevada-returns--december-25-2026).

Distances follow the stored forward track. Span includes both legs. The pin column measures straight-line distance from the farthest vertex to the nearest saved waypoint. Links locate that vertex.

| Ride | Start (km) | Span (m) | Nearest pin (m) | Map |
|---|---:|---:|---:|---|
| [Tafraoute & Anti-Atlas Granite Road](https://rocketmoto.us/routes/2f44e2ba-9381-467d-9d05-720951e38bb6) | 34.24 | 11954 | 170 | [Map](https://www.openstreetmap.org/?mlat=29.88414&mlon=-9.04257#map=16/29.88414/-9.04257) |
| [Bandung to Subang via Lembang](https://rocketmoto.us/routes/72e68b53-c19a-4952-8e2c-3ea46e0dd7ba) | 21.79 | 11902 | 26 | [Map](https://www.openstreetmap.org/?mlat=-6.76634&mlon=107.61022#map=16/-6.76634/107.61022) |
| [Tazekka National Park (Taza)](https://rocketmoto.us/routes/35e6a3e6-7d83-49b9-be37-e8d71a62a9b9) | 36.07 | 11869 | 2715 | [Map](https://www.openstreetmap.org/?mlat=34.11533&mlon=-4.16343#map=16/34.11533/-4.16343) |
| [SW Minnesota Loop](https://rocketmoto.us/routes/a58a4011-c911-458a-a7fb-4ccfd594bbd6) | 54.00 | 11768 | 0 | [Map](https://www.openstreetmap.org/?mlat=43.70319&mlon=-96.19684#map=16/43.70319/-96.19684) |
| [Burr Trail Scenic Backway](https://rocketmoto.us/routes/55dbbe93-8d1d-4efb-9fe9-4d32afd37768) | 55.98 | 11364 | 7979 | [Map](https://www.openstreetmap.org/?mlat=37.78702&mlon=-111.17131#map=16/37.78702/-111.17131) |
| [Zhangye Danxia & Qilian Mountains (G227)](https://rocketmoto.us/routes/d7bb8e5e-1b10-4701-bd8f-3f07ed87044e) | 81.74 | 11196 | 352 | [Map](https://www.openstreetmap.org/?mlat=38.30779&mlon=100.84655#map=16/38.30779/100.84655) |
| [Great Basin Highway (Ely to Pioche)](https://rocketmoto.us/routes/d0f61c59-e2a3-4d9e-ad70-3287b5e384cc) | 104.81 | 10843 | 619 | [Map](https://www.openstreetmap.org/?mlat=38.48745&mlon=-114.66848#map=16/38.48745/-114.66848) |
| [Calanques de Piana (Corsica West Coast)](https://rocketmoto.us/routes/e1136515-6d78-4d1a-af85-8819ba5f174a) | 18.74 | 10027 | 1187 | [Map](https://www.openstreetmap.org/?mlat=42.25013&mlon=8.62423#map=16/42.25013/8.62423) |
| [Berastagi to Parapat (Simarjarunjung Ridge)](https://rocketmoto.us/routes/fced82a3-098f-4503-b58b-597a05624f2e) | 64.24 | 8703 | 473 | [Map](https://www.openstreetmap.org/?mlat=2.84811&mlon=98.76209#map=16/2.84811/98.76209) |
| [Squaw Pass Road (Mount Blue Sky Byway)](https://rocketmoto.us/routes/6a2bf043-3c24-45f1-9712-0f6b3aab5411) | 18.80 | 8569 | 300 | [Map](https://www.openstreetmap.org/?mlat=39.67584&mlon=-105.48852#map=16/39.67584/-105.48852) |
| [Bali Amed & East Coast (Candidasa to Tulamben)](https://rocketmoto.us/routes/76f31f37-9033-4b41-8fcb-5918c58e299f) | 29.37 | 8453 | 28 | [Map](https://www.openstreetmap.org/?mlat=-8.33482&mlon=115.64742#map=16/-8.33482/115.64742) |
| [Kelok 44 (Maninjau Lake, West Sumatra)](https://rocketmoto.us/routes/78745795-ba9d-4152-ba0e-aa5f990899a9) | 31.52 | 8447 | 449 | [Map](https://www.openstreetmap.org/?mlat=-0.32399&mlon=100.23938#map=16/-0.32399/100.23938) |
| [Rist Canyon Road](https://rocketmoto.us/routes/cd070915-8155-4a48-89bd-0fb3c9ec7dd2) | 10.52 | 7826 | 419 | [Map](https://www.openstreetmap.org/?mlat=40.62746&mlon=-105.29501#map=16/40.62746/-105.29501) |
| [Tizi n'Test Pass (Asni to Taroudant)](https://rocketmoto.us/routes/db47b0ca-23d1-4ad6-9ab6-916f521aa829) | 85.54 | 7819 | 2828 | [Map](https://www.openstreetmap.org/?mlat=30.86890&mlon=-8.40871#map=16/30.86890/-8.40871) |
| [US-160 Kayenta to Four Corners Monument](https://rocketmoto.us/routes/b9a432b8-b530-497b-998c-9ac95389035d) | 68.61 | 7498 | 1666 | [Map](https://www.openstreetmap.org/?mlat=36.89869&mlon=-109.58549#map=16/36.89869/-109.58549) |
| [Corniche des Cevennes (Saint-Jean-du-Gard to Florac)](https://rocketmoto.us/routes/285ac939-3939-41d2-a08f-3f67ca7d7467) | 24.68 | 6778 | 365 | [Map](https://www.openstreetmap.org/?mlat=44.19996&mlon=3.74703#map=16/44.19996/3.74703) |
| [Cap Corse (Corsica)](https://rocketmoto.us/routes/3030a588-b48c-49bf-baae-19199e1aebc7) | 86.51 | 6385 | 108 | [Map](https://www.openstreetmap.org/?mlat=42.84455&mlon=9.33606#map=16/42.84455/9.33606) |
| [D400 (Kas to Fethiye)](https://rocketmoto.us/routes/2ffa6099-5d14-475e-90a7-9e1b1d3923d5) | 22.64 | 6379 | 1308 | [Map](https://www.openstreetmap.org/?mlat=36.24242&mlon=29.40835#map=16/36.24242/29.40835) |
| [Golden Gate Canyon Road](https://rocketmoto.us/routes/d8d81c91-f1fa-4b5a-b1e6-574ac80fa220) | 17.23 | 6103 | 1001 | [Map](https://www.openstreetmap.org/?mlat=39.82812&mlon=-105.37608#map=16/39.82812/-105.37608) |
| [A487 Machynlleth to Dolgellau (Cader Idris)](https://rocketmoto.us/routes/cc03dd1c-c946-44cc-a714-758421619b03) | 13.33 | 5572 | 561 | [Map](https://www.openstreetmap.org/?mlat=52.66561&mlon=-3.85374#map=16/52.66561/-3.85374) |
| [Mugla to Akyaka (Sakar Pass)](https://rocketmoto.us/routes/40a1e46b-425f-41b3-b02f-6dba8f70690a) | 18.86 | 5538 | 928 | [Map](https://www.openstreetmap.org/?mlat=37.06982&mlon=28.33900#map=16/37.06982/28.33900) |
| [Yangshuo Li River & Ten-Mile Gallery](https://rocketmoto.us/routes/fc10304c-ad0b-47cb-a5a2-ea8904535c6d) | 61.39 | 5499 | 268 | [Map](https://www.openstreetmap.org/?mlat=24.84833&mlon=110.45191#map=16/24.84833/110.45191) |
| [Edremit to Assos (Behramkale)](https://rocketmoto.us/routes/7119b3b3-7657-4101-9898-8fd4d7e6e7b2) | 33.04 | 5462 | 1064 | [Map](https://www.openstreetmap.org/?mlat=39.57618&mlon=26.69159#map=16/39.57618/26.69159) |
| [Atlantic Highway (A39, Barnstaple to Bude)](https://rocketmoto.us/routes/623ed368-27b8-4f07-b4ad-fcd314213c8b) | 32.74 | 5043 | 395 | [Map](https://www.openstreetmap.org/?mlat=50.99551&mlon=-4.43330#map=16/50.99551/-4.43330) |
| [Loneliest Road West (Fallon to Austin)](https://rocketmoto.us/routes/354a14f1-b459-436e-b044-3d0ce9a7dd54) | 41.93 | 4536 | 536 | [Map](https://www.openstreetmap.org/?mlat=39.29401&mlon=-118.40476#map=16/39.29401/-118.40476) |
| [Gorges du Tarn (Florac to Millau)](https://rocketmoto.us/routes/9597968c-e170-42d9-b0a5-002e553542b4) | 49.86 | 4351 | 473 | [Map](https://www.openstreetmap.org/?mlat=44.29011&mlon=3.24858#map=16/44.29011/3.24858) |
| [Cheddar Gorge (B3135, Somerset)](https://rocketmoto.us/routes/a08db85f-f35c-42ea-bb7b-4724d1abe910) | 4.61 | 4104 | 562 | [Map](https://www.openstreetmap.org/?mlat=51.28340&mlon=-2.75976#map=16/51.28340/-2.75976) |
| [Col d'Aubisque & Cirque du Litor](https://rocketmoto.us/routes/f2734df6-0215-4df9-9757-225e94a40bab) | 26.72 | 4097 | 391 | [Map](https://www.openstreetmap.org/?mlat=42.97010&mlon=-0.27096#map=16/42.97010/-0.27096) |
| [Mount Emei Foothill Run (Leshan to Emeishan)](https://rocketmoto.us/routes/b6e054fb-8258-40ea-acac-509d64b62c84) | 27.23 | 3688 | 502 | [Map](https://www.openstreetmap.org/?mlat=29.57052&mlon=103.54937#map=16/29.57052/103.54937) |
| [Royal Gorge Arkansas River Run](https://rocketmoto.us/routes/27ce0282-6405-43c1-9b3c-a47d0ca15ff4) | 19.88 | 3594 | 0 | [Map](https://www.openstreetmap.org/?mlat=38.49462&mlon=-105.41152#map=16/38.49462/-105.41152) |
| [Isle of Skye Quiraing](https://rocketmoto.us/routes/a2813c13-c007-48cf-a26b-fa36688a3f5a) | 29.59 | 3507 | 0 | [Map](https://www.openstreetmap.org/?mlat=57.64333&mlon=-6.24824#map=16/57.64333/-6.24824) |
| [Sichuan–Tibet Highway (G318: Kangding to Litang)](https://rocketmoto.us/routes/121fe135-dc2c-4d72-ad28-1a502171bc06) | 273.67 | 3151 | 234 | [Map](https://www.openstreetmap.org/?mlat=30.00422&mlon=100.27183#map=16/30.00422/100.27183) |
| [Evo Triangle (North Wales)](https://rocketmoto.us/routes/3bb578be-2d0b-4d08-8584-5638469af958) | 30.09 | 2982 | 58 | [Map](https://www.openstreetmap.org/?mlat=53.09552&mlon=-3.55039#map=16/53.09552/-3.55039) |
| [Alpine Loop Scenic Byway](https://rocketmoto.us/routes/dd57e43a-0fca-4b2c-b675-59ccd49cdd98) | 27.54 | 2957 | 327 | [Map](https://www.openstreetmap.org/?mlat=40.38995&mlon=-111.59157#map=16/40.38995/-111.59157) |
| [Rif Coast Road (Tetouan to Al Hoceima)](https://rocketmoto.us/routes/deb993df-beeb-41f2-9a4e-88bead36ec8c) | 86.38 | 2883 | 234 | [Map](https://www.openstreetmap.org/?mlat=35.25186&mlon=-4.90061#map=16/35.25186/-4.90061) |
| [Qiandao Lake Scenic (Thousand Island Lake)](https://rocketmoto.us/routes/83be07f0-4cfa-4d25-95dc-84255277ccc1) | 27.46 | 2848 | 0 | [Map](https://www.openstreetmap.org/?mlat=29.56628&mlon=118.86879#map=16/29.56628/118.86879) |
| [Sichuan–Tibet Highway (G318: Kangding to Litang)](https://rocketmoto.us/routes/121fe135-dc2c-4d72-ad28-1a502171bc06) | 75.80 | 2829 | 0 | [Map](https://www.openstreetmap.org/?mlat=30.04000&mlon=101.47977#map=16/30.04000/101.47977) |
| [Atlantic Coast (Essaouira to Agadir)](https://rocketmoto.us/routes/36687b02-1846-43cf-be97-b63a48e96c57) | 92.45 | 2727 | 872 | [Map](https://www.openstreetmap.org/?mlat=30.89383&mlon=-9.80644#map=16/30.89383/-9.80644) |
| [Ait Benhaddou & Ounila Valley](https://rocketmoto.us/routes/4c41c983-3d18-4d47-813a-ca491193d7de) | 47.88 | 2633 | 1806 | [Map](https://www.openstreetmap.org/?mlat=31.13749&mlon=-7.19758#map=16/31.13749/-7.19758) |
| [El Kelaa M'Gouna Valley of Roses](https://rocketmoto.us/routes/bab2fb09-7c9b-42d0-b4b1-1e0cfb012850) | 49.64 | 2517 | 487 | [Map](https://www.openstreetmap.org/?mlat=31.24653&mlon=-6.13020#map=16/31.24653/-6.13020) |
| [Ihlara Valley & Hasan Dagi (Aksaray)](https://rocketmoto.us/routes/f54c2189-7026-4338-a6e1-5f849006a475) | 34.98 | 2299 | 166 | [Map](https://www.openstreetmap.org/?mlat=38.25141&mlon=34.29939#map=16/38.25141/34.29939) |
| [Trinity Highway (CA-299)](https://rocketmoto.us/routes/d55b06cd-eece-410c-8d61-af80bcbc184e) | 63.28 | 2296 | 77 | [Map](https://www.openstreetmap.org/?mlat=40.94726&mlon=-123.62788#map=16/40.94726/-123.62788) |
| [Horseshoe Pass (A542, Llangollen)](https://rocketmoto.us/routes/66e9d36e-9445-4920-a2ce-43a3f79a2ca6) | 4.95 | 2067 | 219 | [Map](https://www.openstreetmap.org/?mlat=53.01185&mlon=-3.17575#map=16/53.01185/-3.17575) |
| [Karakoram Highway (Kashgar to Tashkurgan)](https://rocketmoto.us/routes/85f0e088-33cc-404e-bce6-d85f8809a784) | 191.58 | 2019 | 561 | [Map](https://www.openstreetmap.org/?mlat=38.43772&mlon=75.03907#map=16/38.43772/75.03907) |
| [Causeway Coastal Route (Antrim, Northern Ireland)](https://rocketmoto.us/routes/d8bedf86-ea84-4b73-96ee-20fdaf08baef) | 38.37 | 2009 | 18 | [Map](https://www.openstreetmap.org/?mlat=55.08706&mlon=-6.05445#map=16/55.08706/-6.05445) |
| [Dieng Plateau (Wonosobo to Dieng)](https://rocketmoto.us/routes/30edda26-6bf9-4bc4-a55a-848766173c9b) | 24.88 | 1909 | 257 | [Map](https://www.openstreetmap.org/?mlat=-7.20443&mlon=109.90814#map=16/-7.20443/109.90814) |
| [Colorado River Scenic Byway](https://rocketmoto.us/routes/239071f0-77ab-4b21-93f4-321e1668c13a) | 60.54 | 1746 | 3819 | [Map](https://www.openstreetmap.org/?mlat=38.83677&mlon=-109.24446#map=16/38.83677/-109.24446) |
| [Wheeler Peak Scenic Drive](https://rocketmoto.us/routes/7ff8e544-a103-467c-89b8-60b2852fe3ae) | 4.99 | 1653 | 787 | [Map](https://www.openstreetmap.org/?mlat=39.01250&mlon=-114.25555#map=16/39.01250/-114.25555) |
| [Mutianyu Great Wall Run (Huairou, Beijing)](https://rocketmoto.us/routes/d021c3ce-9ce6-46c9-aac5-563c26f44d43) | 20.31 | 1634 | 418 | [Map](https://www.openstreetmap.org/?mlat=40.42908&mlon=116.56357#map=16/40.42908/116.56357) |
| [Wickenburg to Prescott](https://rocketmoto.us/routes/bcaea0c6-8a5c-4d1f-ac91-4259731839cb) | 41.52 | 1593 | 87 | [Map](https://www.openstreetmap.org/?mlat=34.22721&mlon=-112.74916#map=16/34.22721/-112.74916) |

## Longer sections around the flagged turns

For each flagged apex, look for the first and last occurrences of each identical decoded coordinate on opposite sides of that apex. Choose the pair with the largest vertex index gap. Sum the track distance between those vertices. These 15 sections exceed the original detection by more than 1 km. They may contain a deliberate loop, overlapping roads or multiple stops. The distance column measures the entire section, not the amount a rider should skip. Check road names and original pins first.

| Ride | Detected (km) | Enclosing section (km) | Vertex indexes | Shared coordinate |
|---|---:|---:|---:|---|
| [Burr Trail Scenic Backway](https://rocketmoto.us/routes/55dbbe93-8d1d-4efb-9fe9-4d32afd37768) | 11.36 | 28.58 | 517–1056 | [Map](https://www.openstreetmap.org/?mlat=37.8657&mlon=-111.10403#map=16/37.8657/-111.10403) |
| [Ait Benhaddou & Ounila Valley](https://rocketmoto.us/routes/4c41c983-3d18-4d47-813a-ca491193d7de) | 2.63 | 24.72 | 1647–2589 | [Map](https://www.openstreetmap.org/?mlat=31.1129&mlon=-7.13709#map=16/31.1129/-7.13709) |
| [Tazekka National Park (Taza)](https://rocketmoto.us/routes/35e6a3e6-7d83-49b9-be37-e8d71a62a9b9) | 11.87 | 24.05 | 1397–3429 | [Map](https://www.openstreetmap.org/?mlat=34.07277&mlon=-4.12438#map=16/34.07277/-4.12438) |
| [Colorado River Scenic Byway](https://rocketmoto.us/routes/239071f0-77ab-4b21-93f4-321e1668c13a) | 1.75 | 23.61 | 753–1344 | [Map](https://www.openstreetmap.org/?mlat=38.81093&mlon=-109.30518#map=16/38.81093/-109.30518) |
| [Evo Triangle (North Wales)](https://rocketmoto.us/routes/3bb578be-2d0b-4d08-8584-5638469af958) | 2.98 | 21.50 | 946–1696 | [Map](https://www.openstreetmap.org/?mlat=53.0262&mlon=-3.56137#map=16/53.0262/-3.56137) |
| [Bandung to Subang via Lembang](https://rocketmoto.us/routes/72e68b53-c19a-4952-8e2c-3ea46e0dd7ba) | 11.90 | 20.76 | 650–2058 | [Map](https://www.openstreetmap.org/?mlat=-6.80463&mlon=107.58856#map=16/-6.80463/107.58856) |
| [Atlantic Coast (Essaouira to Agadir)](https://rocketmoto.us/routes/36687b02-1846-43cf-be97-b63a48e96c57) | 2.73 | 20.62 | 2314–3290 | [Map](https://www.openstreetmap.org/?mlat=30.89107&mlon=-9.73757#map=16/30.89107/-9.73757) |
| [Yangshuo Li River & Ten-Mile Gallery](https://rocketmoto.us/routes/fc10304c-ad0b-47cb-a5a2-ea8904535c6d) | 5.50 | 17.11 | 573–1147 | [Map](https://www.openstreetmap.org/?mlat=24.81785&mlon=110.41051#map=16/24.81785/110.41051) |
| [Tafraoute & Anti-Atlas Granite Road](https://rocketmoto.us/routes/2f44e2ba-9381-467d-9d05-720951e38bb6) | 11.95 | 14.61 | 1836–3110 | [Map](https://www.openstreetmap.org/?mlat=29.91316&mlon=-9.02791#map=16/29.91316/-9.02791) |
| [SW Minnesota Loop](https://rocketmoto.us/routes/a58a4011-c911-458a-a7fb-4ccfd594bbd6) | 11.77 | 13.46 | 490–601 | [Map](https://www.openstreetmap.org/?mlat=43.65433&mlon=-96.21289#map=16/43.65433/-96.21289) |
| [Great Basin Highway (Ely to Pioche)](https://rocketmoto.us/routes/d0f61c59-e2a3-4d9e-ad70-3287b5e384cc) | 10.84 | 12.63 | 895–1231 | [Map](https://www.openstreetmap.org/?mlat=38.5339&mlon=-114.65084#map=16/38.5339/-114.65084) |
| [Edremit to Assos (Behramkale)](https://rocketmoto.us/routes/7119b3b3-7657-4101-9898-8fd4d7e6e7b2) | 5.46 | 8.86 | 522–864 | [Map](https://www.openstreetmap.org/?mlat=39.55899&mlon=26.68074#map=16/39.55899/26.68074) |
| [A487 Machynlleth to Dolgellau (Cader Idris)](https://rocketmoto.us/routes/cc03dd1c-c946-44cc-a714-758421619b03) | 5.57 | 8.62 | 340–722 | [Map](https://www.openstreetmap.org/?mlat=52.66805&mlon=-3.86818#map=16/52.66805/-3.86818) |
| [Cap Corse (Corsica)](https://rocketmoto.us/routes/3030a588-b48c-49bf-baae-19199e1aebc7) | 6.39 | 8.57 | 4332–4784 | [Map](https://www.openstreetmap.org/?mlat=42.83791&mlon=9.32009#map=16/42.83791/9.32009) |
| [Trinity Highway (CA-299)](https://rocketmoto.us/routes/d55b06cd-eece-410c-8d61-af80bcbc184e) | 2.30 | 3.59 | 1676–1819 | [Map](https://www.openstreetmap.org/?mlat=40.93896&mlon=-123.6298#map=16/40.93896/-123.6298) |
