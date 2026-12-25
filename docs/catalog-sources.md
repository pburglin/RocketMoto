# RocketMoto Catalog Source Research — RM-001 (AZ) & RM-002 (NL)

- **Date:** 2026-12-24
- **Scope:** Research only — missing **Netherlands (NL, target 11)** and **Arizona (AZ, target 10)** motorcycle route candidates prepared for local comparison, deduplication, coordinate/OSRM verification, and Commons API QA by Codex.
- **Constraints honored:** Built-in file/search tools only; zero shell commands, zero git, zero deployments, zero database writes, zero `.env`/credentials/private rider data, zero reads outside the repository, zero writes outside `docs/catalog-sources.md`. `docs/TASKS.md` untouched.

## Verification Legend (Strict Separation of Verified vs Provisional)

- **Verified (via `search_web` in this session):** Real named roads/refs, endpoints, general mileage/surface facts, rider-domain listings/ref IDs, official access agency rules/closures/seasonality, and Wikimedia Commons `File:` titles/URLs and licenses *as returned in search summaries*.
- **Provisional / Pending Local Verification:**
  1. **Live catalog deduplication:** `/tmp/rm151.csv`, `/tmp/rm24-live2.json`, and local SQL batches are outside this repository and were NOT read. Compare every candidate below against live titles + 100 m endpoints before importing.
  2. **Canonical deep rider-source URLs:** `search_web` emits HTTP redirect wrappers; this document **never** records redirect URLs. Only exact verbatim canonical URLs returned by `search_web` are pasted; all other rider/access references record the **verified domain + ref ID / title** and are marked `canonical deep URL pending local resolution`.
  3. **Commons asset QA (`scripts/catalog-validate-candidates.mjs --live-commons`):** Exact pixel dimensions (`width >= 800`), landscape orientation (`width > height`), MIME type (`image/jpeg|png|webp`), final `extmetadata.LicenseShortName` (allowlist: CC0 / PD / CC-BY / CC-BY-SA; no NC/ND), author attribution string, and visual relevance check MUST be verified against Wikimedia Commons API before publishing.
  4. **Geometry / routing QA (`--live-osrm`):** No coordinates or polylines are fabricated here. Pin `start`/`via`/`end` locally and run `--live-osrm` (`snap <= 500 m`, highway-ref share, no U-turns/detours).

## Validator Allowlist Reference (`scripts/catalog-validate-candidates.mjs`)

- **Photo minimums:** `>= 1` licensed landscape Commons photo for **NL (RM-002)**; `>= 2` for **AZ (RM-001)**.
- **Allowlisted rider-source domains:** `motorcycleroads.com`, `pashnit.com`, `ridermagazine.com`, `greatmotorcycleroads.com`, `ridebdr.com`, `butlermaps.com`, `bestbikingroads.com`, `advrider.com`, `motowhere.com`, `motorcycle.com`, `revzilla.com`, `dangerousroads.org`, `twistyroad.com`, `roadrunner.travel`, `motorcyclistonline.com`. (Hard blocker if missing for AZ; warning if missing for NL.)

## Excluded / Already-Known Routes (Avoided from `docs/catalog-review.md` & `docs/TASKS.md`)

- **NL excluded:** `Afsluitdijk Crossing (North Holland to Friesland)` (`7cef962a-...`, live).
- **AZ excluded:** `Oracle Control Road`, `Bloody Basin Road`, `Madera Canyon Road`, `Harquahala Peak Scenic Backway`, `Sunset Crater to Wupatki Road`, `Swift Trail (Mount Graham / AZ-366)`, `Middlemarch Road (Dragoon Mountains)`, `Pinery Canyon & Onion Saddle`, `Apache Pass & Fort Bowie Road`, `Chiricahua Approach (AZ-186 / AZ-181)`, `Canyon de Chelly South Rim Drive (Spider Rock)`, `Navajo National Monument Spur (AZ-564)`, `Rucker Canyon & Leslie Canyon (FR 74)`, `Mogollon Rim – Payson to Show Low (AZ-260)`, `Rim Road (FR 300 / Old Rim Road)`, `Three Forks Road (FR 249)`, `Bagdad to Iron Springs (AZ-96 / Skull Valley)`, `Bagdad Rollercoaster (AZ-97)` (selected in `/tmp/rm24-selected.json`), `Coronado Trail Scenic Byway (US-191)` (held for detour), `Montezuma Pass / Coronado National Memorial`, `Geronimo Trail (FR 63)`, `Cherry Road (FR 372)`, `Cibola National Wildlife Refuge Loop`, `Perkinsville Road (CR 73 / CR 70)`, `Imperial Dam & Martinez Lake Rd`, `Kitt Peak (AZ-386)`.
- **Note on AZ classic highways:** `AZ-89A Oak Creek Canyon`, `Catalina Highway (Mt. Lemmon)`, `Apache Trail (SR 88 / Tortilla Flat)`, `Oatman Highway (Sitgreaves Pass)`, and `AZ-89 (Wickenburg–Prescott)` were intentionally avoided as likely existing baseline entries.

---

## RM-002 · Netherlands (NL) — 11 Primary Route Candidates

Live baseline from `docs/catalog-review.md`: **14 / 25** (`11` remaining). Note: 19 NL rows exist in local SQL (`intl175` + `remainingIntl`), so Codex must reconcile titles/endpoints locally.

### NL-01 · Mergellandroute (South Limburg)
- **Region / Province:** Limburg (southernmost NL)
- **Named roads / refs:** ANWB brown-signed tourist loop including `Camerig`, `Epenerbaan`, `Loorberg`, `Viergrenzenweg` (Vaalserberg)
- **Endpoints / shape:** Loop (~110 km for motorists) passing Maastricht, Valkenburg, Gulpen, Slenaken, Epen, and Vaals
- **Surface (verified):** Paved
- **Rider references:**
  - `bestbikingroads.com` — *Mergellandroute* (allowlisted; canonical deep URL pending local resolution)
  - `dangerousroads.org` — *Vaalserberg / Viergrenzenweg* (allowlisted; elevation 322.7 m / 1,059 ft tripoint; canonical deep URL pending local resolution)
  - Supplementary (non-allowlisted): `myrouteapp.com`, `wikipedia.org` (*Mergellandroute*)
- **Official access source & rules:**
  - Verified via `knmv.nl` / `motorfreaks.nl` reports on Gemeente Vaals / *Team Heuvelland*: the 2021 weekend motorcycle-ban pilot on `Epenerbaan` was **dropped** (not made permanent). No permanent/weekend motorcycle ban on `Epenerbaan` or `Camerig`; open to motorcycles with strict speed/noise enforcement and permit/notification focus on large organized groups. Confirm current local signage before publishing.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Epen,_dorpspanorama_vanaf_Camerig_IMG_2439_2022-06-12_12.56.jpg` — Reported license: `CC BY-SA 4.0`
  2. *(Alt)* `https://commons.wikimedia.org/wiki/File:Viergrenzenweg,_Vaals_-_Mapillary_(Sewd31kYnoYytb4yB72bPg).jpg` — Reported license: `CC BY-SA 4.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Drielandenpunt_-_Vaals_-_20336871_-_RCE.jpg` — Reported license: `CC BY-SA 4.0`
- **Local comparison note:** Check against live 14 NL entries for any existing South Limburg / Vaalserberg / Camerig route.

### NL-02 · Posbank & Veluwezoom (Gelderland)
- **Region / Province:** Gelderland (Rheden, Rozendaal, Velp — Nationaal Park Veluwezoom)
- **Named roads / refs:** `Schietbergseweg`, `Beekhuizenseweg`, `Bovenallee`, `Diepesteeg` (do NOT route via `Signaal Imbosch`)
- **Endpoints / shape:** Loop/spur linking Rheden, Rozendaal, and Paviljoen De Posbank (~100 m heathland crest)
- **Surface (verified):** Paved
- **Rider references:**
  - `bestbikingroads.com` — *Veluwe & Posbank region* (allowlisted; canonical deep URL pending local resolution)
  - Supplementary (non-allowlisted): `wheelswork.com`, `motarva.com`, `veluwe.nl`
- **Access review, December 25, 2026.** Hold the through loop. [Rheden traffic order 2024-237517](https://zoek.officielebekendmakingen.nl/gmb-2024-237517.html), decisions 1–5, closes parts of Diepesteeg, Beekhuizenseweg and Bovenallee to ordinary motorcycle traffic on weekends, national holidays and throughout July and August. Check the mapped boundaries before considering a weekday ride.
  - [Natuurmonumenten](https://www.natuurmonumenten.nl/bezoekerscentrum-veluwezoom/vanaf-1-juli-posbank-deels-dicht-voor-auto-s-en-motoren) identifies Schietbergseweg as the pavilion parking approach even during partial closures. Exclude the permanently closed Signaal Imbosch tower road.
  - Decisions 7–10 remove the previous one-way rule on the Schietbergseweg approach, specify sunset-to-sunrise closures and provide for dynamic parking controls. [The works bulletin](https://posbank-parkeren.nl/werkzaamheden/) lists an October 5–November 17, 2026 closure and more work planned for March 2027. Recheck before import.
- **Wikimedia Commons photos (license/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Posbank.jpg` — License: `provisional — pending local --live-commons check`
- **December 25 routing check.** The 6.28 km driving preview from the lower road traversed Heuvenseweg twice and repeated parking aisles. Reject that geometry. OSRM driving from 52.016281 N, 6.028079 E via 52.029351 N, 6.024072 E back to the start produced 3,753.6 m without a U-turn. [NWB](https://api.pdok.nl/rws/nationaal-wegenbestand-wegen/ogc/v1/collections/wegvakken/items?bbox=6.011,52.004,6.035,52.037&limit=1000&f=json) designates section 397298004 bidirectional. The [upper road](https://www.openstreetmap.org/way/122664595) is daylight only. The [parking entrance](https://www.openstreetmap.org/way/840096432) and [return aisle](https://www.openstreetmap.org/way/1312601635) are one-way. Hold the short spur pending verification of parking controls, a usable starting location, and an export that preserves aisle directions even when reversed. Do not count as staged.

### NL-03 · Houtribdijk / Markerwaarddijk (N307)
- **Region / Province:** Flevoland ↔ North Holland
- **Named roads / refs:** `N307` (historic signage also referenced `N302`), `Houtribdijk` / `Markerwaarddijk`
- **Endpoints / shape:** Point-to-point causeway, **Lelystad** (Bataviastad / Houtribsluizen) to **Enkhuizen**, ~26–27.6 km (17.14 mi) separating IJsselmeer and Markermeer
- **Surface (verified):** Paved
- **Rider references:**
  - `dangerousroads.org` — *Houtribdijk Causeway (N307)* (allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **Rijkswaterstaat** (dam owner/manager; `rijkswaterstaat.nl`): Open to motorcycles; exposed open-water crosswinds. Note Houtribsluizen bridge weight/axle limits (`15 t` / `7.3 t` axle) apply only to heavy vehicles, not motorcycles. Canonical `rijkswaterstaat.nl` URL pending local resolution.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Lelystad_-_Houtribdijk_-_View_WSW_on_Markermeer_II.jpg` — Author: `Txllxt TxllxT`; Reported license: `CC BY-SA 4.0`
  2. *(Alt)* `https://commons.wikimedia.org/wiki/File:Lelystad_-_Markerwaarddijk_-_View_SE_towards_Bataviastad.jpg` — Author: `Txllxt TxllxT`; Reported license: `CC BY-SA 4.0`
- **Local comparison note:** Distinct causeway from live `Afsluitdijk` (`A7`). Verify not already in live 14 NL or 19 local SQL rows.

### NL-04 · Lekdijk (Schoonhoven to Amerongen / Wijk bij Duurstede)
- **Region / Province:** South Holland / Utrecht (Lek River corridor)
- **Named roads / refs:** `Lekdijk Oost`, `Lekdijk West`, connecting `N226` / `N227` (*Utrechtse Lekdijkroute*)
- **Endpoints / shape:** River-dike corridor running Schoonhoven – Lopik – Nieuwegein / Vianen – Wijk bij Duurstede – Amerongen (exact segment endpoints provisional pending local routing around active bans/works)
- **Surface (verified):** Paved (narrow river dike)
- **Rider references:**
  - `bestbikingroads.com` — *Utrechtse Lekdijkroute (Lekdijk / N227 / N226)* (allowlisted; rated 5 stars; canonical deep URL pending local resolution)
- **Official access source & rules (CRITICAL RESTRICTION — verified):**
  - **Active seasonal weekend motorcycle ban (C11, upheld in court):** `officielebekendmakingen.nl`, `rechtspraak.nl`.
    - **Period:** Annually **March 1 – October 31**, **Friday 18:00 to Monday 07:00**.
    - **Closed segments:** `Lekdijk West` (Gemeente Lopik, from Krimpenerwaard border to Zijdeweg-Zuid) and `Lekdijk Oost` (Gemeente Krimpenerwaard, from Stadscamping Schoonhoven to Lopik border); destination traffic exemptions apply per local signs.
  - **Vijfheerenlanden (`vijfheerenlanden.nl`):** Weekday rush-hour ban (Mon–Fri 15:00–19:00, e.g., Achthoven) **explicitly exempts motorcycles**.
  - **Wijk bij Duurstede / Utrechtse Heuvelrug (`wijkbijduurstede.nl`, `heuvelrug.nl`):** Extended traffic closures occur during *Sterke Lekdijk* dike-reinforcement works between Wijk bij Duurstede and Amerongen. Verify live closure status before routing.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Vanaf_de_Lekdijk_in_het_buurtschap_Achthoven_in_de_gemeente_Zederik_zien_we_de_rivier_De_Lek.jpg` — Reported license: `CC BY-SA 4.0`
  2. *(Alt)* `https://commons.wikimedia.org/wiki/File:Boerderij_Lekdijk_13.jpg` — Reported license: `CC BY-SA 3.0 NL`
- **Local comparison note:** Must show weekday/seasonal ban warning clearly. Check against live 14 NL entries.

### NL-05 · Sallandse Heuvelrug — Toeristenweg (Overijssel)
- **Region / Province:** Overijssel (Nationaal Park De Sallandse Heuvelrug)
- **Named roads / refs:** `Toeristenweg` (`Nijverdalsebergweg` + `Holterbergweg`)
- **Endpoints / shape:** Point-to-point ridge road, **Holten** to **Nijverdal** (exact km provisional pending OSRM)
- **Surface (verified):** Paved
- **Rider references:**
  - *Gap flagged:* No allowlisted-domain deep page returned in this session (non-blocker warning for RM-002). Supplementary non-allowlisted references: `wheelswork.com`, `hierinhellendoorn.nl`. Check `bestbikingroads.com` locally if an allowlisted ref is desired.
- **Official access source & rules (VERIFIED GATE HOURS):**
  - **Staatsbosbeheer** (`staatsbosbeheer.nl`) & **Nationaal Park Sallandse Heuvelrug** (`sallandseheuvelrug.nl`):
    - **Mar 16 – Oct 31:** Open to motorized traffic **09:00–21:00** (closed overnight).
    - **Nov 1 – Mar 15:** Open to motorized traffic **09:00–17:00** (closed overnight).
- **Wikimedia Commons photos (license/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Sallandse_Heuvelrug_Heerle_2009.JPG` — License: `provisional — pending local --live-commons check` (verify depicts dry heathland landscape, not unrelated town).
- **Local comparison note:** Strong province diversity (Overijssel). Check against live 14 NL entries.

### NL-06 · Oesterdam / Oyster Dam (N659)
- **Region / Province:** Zeeland / North Brabant border (Tholen ↔ Zuid-Beveland)
- **Named roads / refs:** `N659` (`Oesterdam`)
- **Endpoints / shape:** Coastal Delta Works dam road, **Tholen** to **Zuid-Beveland / near Bergen op Zoom** (~10.5 km dam; ~14.5 km / 9 mi road corridor per DangerousRoads)
- **Surface (verified):** Paved
- **Rider references:**
  - `dangerousroads.org` — *N659 Oyster Dam Road (Oesterdam)* (allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - Dam managed as primary water defense by **Rijkswaterstaat**; road `N659` managed as provincial road by **Provincie Zeeland** (`zeeland.nl`, `wegenwiki.nl`, `officielebekendmakingen.nl`). No general motorcycle ban reported; verify no temporary maintenance closures before publishing.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Oosterschelde_panorama_near_Sint_Maartensdijk.jpg` — Reported license: `CC BY-SA 3.0 Unported / GFDL` (panoramic Oosterschelde landscape on Tholen)
  2. *(Alt — check visual relevance)* `https://commons.wikimedia.org/wiki/File:Oesterdam-01.jpg` — License: `provisional`; may show signage rather than scenic road — inspect before using. (Avoid `Oesterdam-Markiezaatskade.jpg`, which is a map.)
- **Local comparison note:** Check against any existing Zeeland / Delta Works / N57 route in the live 14 NL rows.

### NL-07 · Zeelandbrug (N256, Zeeland)
- **Region / Province:** Zeeland (Schouwen-Duiveland ↔ Noord-Beveland)
- **Named roads / refs:** `N256` (`Zeelandbrug`)
- **Endpoints / shape:** ~5 km open-water bridge crossing Oosterschelde between **Zierikzee** and **Colijnsplaat** (Noord-Beveland)
- **Surface (verified):** Paved (two-lane regional road; `gebiedsontsluitingsweg`)
- **Rider references:**
  - *Gap flagged:* No allowlisted-domain deep page returned in this session (non-blocker warning for RM-002). Supplementary non-allowlisted references: `scenic.app` (*Zeeland Delta*), `wheelswork.com`.
- **Official access source & rules (verified):**
  - **Provincie Zeeland** / **Openbaar Ministerie (`om.nl`)**: Motorcycles fully permitted on roadway (prohibited on cycle/pedestrian path). **Maximum speed 80 km/h with active 24/7 average-speed enforcement (`trajectcontrole`)** between Zierikzee and Colijnsplaat. Heavy-vehicle weight limit (>50 tonnes, `officielebekendmakingen.nl`) does not affect motorcycles.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:De_Zeelandbrug.jpg` — Reported license: `CC BY-SA 4.0`
  2. *(Alt)* `https://commons.wikimedia.org/wiki/File:Zeelandbrug_(245723033).jpeg` — Reported license: `CC BY-SA 3.0`
- **Local comparison note:** Distinct bridge crossing vs `Oosterscheldekering` / `Brouwersdam` (`N57`) and `Oesterdam` (`N659`); check live 14 NL for Zeeland overlap.

### NL-08 · Bollenstreek Flower Route (South Holland / North Holland)
- **Region / Province:** South Holland / North Holland (Dune & Bulb Region)
- **Named roads / refs:** Scenic bulb-field network around **Lisse**, **Hillegom**, and **Noordwijkerhout** (e.g., `Zwartelaan` and surrounding local/provincial roads; exact road refs provisional pending OSRM)
- **Endpoints / shape:** Regional scenic loop/corridor (km provisional pending OSRM; peak spring bloom roughly April–early May)
- **Surface (verified):** Paved
- **Rider references:**
  - `dangerousroads.org` — *Bollenstreek Route (The Flower Route)* (allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **Provisional:** Specific municipal/provincial decree page not retrieved in this session; public paved Dutch roads normally permit motorcycles, but heavy spring bloom traffic and seasonal local restrictions/parking closures occur around Keukenhof/Lisse. Verify South Holland / local municipality access notices before publishing.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Pink-Tulip-Fields_Bollenstreek_Hillegom.jpg` — Reported license: `CC BY` (exact version pending local API check)
  2. *(Alt)* `https://commons.wikimedia.org/wiki/File:Tulip_fields_Lisse_(13983881641).jpg` — Reported license: `CC` (exact version pending local API check)
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Lisse,_veld_met_tulpen_bij_de_Zwartelaan_IMG_8946_2021-04-27_11.19.jpg` — License: `provisional`
- **Local comparison note:** Unique spring/coastal-polder character; check against live 14 NL entries.

### NL-09 · 11 Cities Tour Friesland / Elfstedentocht
- **Region / Province:** Friesland (Fryslân)
- **Named roads / refs:** Road-accessible Elfstedentocht loop linking rural provincial roads, polders, and dikes across all 11 historic Frisian cities (exact street/N-road list provisional pending OSRM)
- **Endpoints / shape:** Full loop (~200–250 km typical motorcycle loop; ~4–5 hr pure riding) starting/ending **Leeuwarden**, via Sneek, IJlst, Sloten, Stavoren, Hindeloopen, Workum, Bolsward, Harlingen, Franeker, Dokkum (and Bartlehiem)
- **Surface (verified):** Paved (flat dikes & countryside roads; low corner factor)
- **Rider references:**
  - `motorcycleroads.com` — ***11 Cities Tour Friesland*, Route Ref. `#65618`** (allowlisted; canonical deep URL pending local resolution)
  - Supplementary (non-allowlisted): `friesland.nl`, `visitleeuwarden.com`, `routeyou.com`
- **Official access source & rules:**
  - **Provisional:** Public paved provincial/municipal road loop (`friesland.nl` / `provincie Fryslân` official traffic notice URL pending local check). Organized annual *Motor Elfstedentocht* runs on these public roads (`visitleeuwarden.com`); check for occasional bridge/road works or village-center restrictions.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Hindeloopen,_de_haven_IMG_2367_2018-04-18_14.31.jpg` — Reported license: `CC BY-SA 4.0` (modern landscape harbor photo)
  2. *(Alt)* `https://commons.wikimedia.org/wiki/File:Stavoren._Haveningang._31-05-2021_(actm.)_01.jpg` — Reported license: `CC BY-SA 4.0`
- **Local comparison note:** Strong **allowlisted `motorcycleroads.com` hit**. Check if live 14 NL already includes Elfstedentocht / 11 Cities Tour.

### NL-10 · Lauwersmeer & Waddenkust (Groningen / Friesland)
- **Region / Province:** Groningen / Friesland border (Nationaal Park Lauwersmeer)
- **Named roads / refs:** `Lauwerslandroute` coastal/lake roads looping past **Zoutkamp**, **Lauwersoog**, and Wadden Sea dikes (exact N-road refs provisional pending OSRM)
- **Endpoints / shape:** Loop around Lauwersmeer National Park (~Zoutkamp – Lauwersoog – Anjum / Dokkum region; exact km provisional pending OSRM)
- **Surface (verified):** Paved (exposed coastal dikes; crosswinds)
- **Rider references:**
  - *Gap flagged:* No allowlisted-domain deep page returned in this session (non-blocker warning for RM-002). Supplementary non-allowlisted references: `myrouteapp.com` (*Lauwerslandroute*), `scenic.app`, `visitgroningen.nl`, `nationaleparken.nl`.
- **Official access source & rules (verified):**
  - **Staatsbosbeheer** (`staatsbosbeheer.nl`), **Nationaal Park Lauwersmeer** (`np-lauwersmeer.nl`), **Provincie Groningen** (`provinciegroningen.nl`): No structural motorcycle ban reported on public paved perimeter roads; unpaved nature paths/ecological zones strictly restricted to protect fauna, and temporary closures occur during dike reinforcement (Waterschap Noorderzijlvest) or wildlife-passage works.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Haven_Zoutkamp_Lauwersmeer_Groningen_15_26_03_812000.jpeg` — Reported license: `CC BY 4.0`
  2. *(Alt)* `https://commons.wikimedia.org/wiki/File:Zoutkamp_-_Hunzegat.jpg` — Reported license: `CC BY-SA 3.0`
- **Local comparison note:** Far-north coastal diversity; distinct from `Afsluitdijk` (`A7`). Check live 14 NL entries.

### NL-11 · Drentsche Aa & Hunebed Highway (Drenthe)
- **Region / Province:** Drenthe (Northeast NL — Hondsrug & Nationaal Park Drentsche Aa)
- **Named roads / refs:** `N34` (*Hunebed Highway* expressway backbone, passing 47 of Drenthe's 53 dolmens) paired with paved parallel backroads through *brinkdorpen* (**Zeegse**, **Gasteren**, **Balloo**, **Balloërveld**)
- **Endpoints / shape:** Regional corridor/loop linking `N34` Hondsrug corridor and Drentsche Aa villages (exact start/end & km provisional pending OSRM)
- **Surface (verified):** Paved asphalt/brick secondary village lanes & `N34` provincial highway (**do NOT route onto unpaved Staatsbosbeheer trails**)
- **Rider references:**
  - *Gap flagged:* No allowlisted-domain deep page returned in this session (non-blocker warning for RM-002). Supplementary non-allowlisted references: `myrouteapp.com`, `motorrijders.nl`, `megalithicroutes.eu`.
- **Official access source & rules (verified):**
  - **Provincie Drenthe** (`drenthe.nl`): `N34` is an official provincial road branded *Hunebed Highway* (July 2018), open to motorcycles.
  - **Staatsbosbeheer** (`staatsbosbeheer.nl`) & `offroadpilot.com`: Off-road/recreational motorcycling is **strictly prohibited** on unpaved paths, forest tracks, and service roads inside Drentsche Aa Natura 2000 reserve. Keep OSRM strictly on public paved roads.
- **Wikimedia Commons photos (license reported; dimensions/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Oudemolensche_Diep_-_Nationaal_Park_Drentsche_Aa.jpg` — Reported license: `CC BY-SA 3.0 NL`
- **Local comparison note:** Northeast forest/prehistoric diversity. Check live 14 NL entries.

### NL Reserve / Fallback Lead (NOT counted in the 11 above)
- **NL-R1 · IJsseldijk (Gelderland / Overijssel — Deventer, Olst-Wijhe, Veessen, Heerde, Hattem, Zalk):** Winding Gelderse IJssel river dike (`bestbikingroads.com` regional highlight; no structural inter-municipal motorcycle ban found across Olst-Wijhe/Heerde/Hattem — watch temporary *IJsselwerken* dike-reinforcement decrees on `officielebekendmakingen.nl` / `ijsselwerken.nl`). Photo lead: `https://commons.wikimedia.org/wiki/File:Gemaal_Antlia_aan_de_Gelderse_Kolk_tussen_Hattem_en_Zalk_-_in_landschap.jpg` (license provisional). *Warning: do NOT use `IJsseldijk134.jpg`, `IJsseldijk_West_35.jpg`, or `IJsseldijk208.jpg` — those depict the Hollandse IJssel in South Holland.*

---

## RM-001 · Arizona (AZ) — 10 Primary Route Candidates

Live baseline from `docs/catalog-review.md`: **28 net additions / 30 total tagged AZ** (target 100). Every candidate below carries an **allowlisted motorcycle rider domain** and **`>= 2` Wikimedia Commons photo links**.

### AZ-01 · Superior – Winkelman – Globe Triangle (`AZ-177` / `AZ-77` / `US-60`)
- **County / Region:** Pinal & Gila Counties (east-central AZ — Copper Corridor)
- **Named roads / refs:** `AZ-177` (Superior → Winkelman via Kearny/Hayden/Gila River), `AZ-77` (Winkelman → Globe over El Capitan Pass), `US-60` (Globe → Superior via Top of the World / Queen Creek Tunnel / Apache Leap)
- **Endpoints / shape:** Paved triangle loop, **~90 miles**, elevation ~2,500–5,000 ft *(note: `AZ-177` leg alone is ~33 mi)*
- **Surface (verified):** Paved
- **Rider references:**
  - `motorcycleroads.com` — ***Superior, Winkelman, Globe Triangle*, Route Ref. `#34759`** (allowlisted; *explicitly cited as a lead in `docs/catalog-review.md`*; canonical deep URL pending local resolution)
  - Supplementary (non-allowlisted): `webbikeworld.com`
- **Official access source & rules:**
  - **ADOT** (`azdot.gov`): Year-round public paved state/US highways; open to motorcycles. Caution: extreme summer heat and heavy mine/commercial traffic near Ray Copper Mine/Kearny/Globe. Canonical `azdot.gov` page pending local check.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Superior-Apache_Leap_Mountain.jpg` — Reported license: `CC BY-SA 4.0`
  2. `https://commons.wikimedia.org/wiki/File:Superior-Old_Highway_Route-60-1921-0.jpg` — Reported license: `CC BY-SA 4.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Apacheleap.jpg` — License: `provisional`
- **Local comparison note:** Check live AZ routes for any overlap on `US-60` Superior–Globe (Salt River Canyon is northeast of Globe, distinct).

### AZ-02 · AZ-83 Scenic Corridor (I-10 to Sonoita & Parker Canyon Lake)
- **County / Region:** Pima, Santa Cruz & Cochise Counties (southeastern AZ)
- **Named roads / refs:** `AZ-83` (*Sonoita Mountain View Highway* / part of *Patagonia–Sonoita Scenic Road*)
- **Endpoints / shape:** Point-to-point, **~53.6 miles (86.3 km)** from **I-10 Exit 281** (near Vail / Sahuarita Rd, SE of Tucson) south through **Sonoita** to **Parker Canyon Lake** (Coronado NF)
- **Surface (verified):** Paved
- **Rider references:**
  - `motorcycleroads.com` — *AZ-83 (Sonoita northward to Sahuarita Rd / I-10)* (allowlisted; *explicitly cited as a lead in `docs/catalog-review.md`*; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **ADOT** (highway) + **BLM** (`blm.gov` — Las Cienegas National Conservation Area / Empire Ranch access near MP 40) + **USFS Coronado National Forest** (southern terminus at Parker Canyon Lake). Year-round paved access; verify no fire closures at southern forest terminus.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Empire_Ranch_(Arizona)_(27791726811).jpg` — Reported license: `CC BY 2.0`
  2. `https://commons.wikimedia.org/wiki/File:Las_Cienegas_National_Conservation_Area_(9320751737).jpg` — Author: BLM; Reported license: `CC BY 2.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Las_Cienegas_National_Conservation_Area_(27833191946).jpg` — Author: BLM; Reported license: `CC BY 2.0`
- **Local comparison note:** Distinct from `Madera Canyon` (west side of Santa Ritas). Note overlap check at Sonoita if `AZ-82` is later added.

### AZ-03 · Benson – Tombstone – Bisbee (`AZ-80`)
- **County / Region:** Cochise County (southeastern AZ)
- **Named roads / refs:** `AZ-80` (Historic US-80)
- **Endpoints / shape:** Point-to-point corridor connecting **Benson** → **Tombstone** → **Bisbee** (Lavender Pit / Mule Pass Tunnel; exact km provisional pending OSRM)
- **Surface (verified):** Paved
- **Rider references:**
  - `motorcycleroads.com` — *Benson to Bisbee on Route 80* (allowlisted; also paired with *Nogales to Douglas* `#35375`; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **ADOT** (`azdot.gov`): Year-round public paved state highway; open to motorcycles. Canonical `azdot.gov` page pending local check.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:The_Lavender_Pit,_Bisbee,_AZ.jpg` — Reported license: `CC BY-SA 2.5`
  2. `https://commons.wikimedia.org/wiki/File:Tombstone,_Arizona_(18).jpg` — Reported license: `CC BY-SA 2.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Lavender_Pit_Bisbee_AZ.jpg` — Reported license: `CC BY-SA` (version pending API check)
- **Local comparison note:** **High check priority** — confirm `AZ-80` / Bisbee / Tombstone is NOT already inside `rm151.csv` or the 28 live AZ additions (`Middlemarch Rd` branches near Tombstone, verify endpoints differ by >100 m).

### AZ-04 · Theodore Roosevelt Lake Highway (`AZ-188`)
- **County / Region:** Gila County (central AZ — Tonto National Forest)
- **Named roads / refs:** `AZ-188` (including Roosevelt Lake Bridge)
- **Endpoints / shape:** Point-to-point, **60.85 miles (97.93 km)** from **US-60** (near Globe/Miami) northwest past Theodore Roosevelt Dam/Lake & Tonto Basin to **AZ-87** (south of Rye / near Jakes Corner)
- **Surface (verified):** Paved
- **Rider references:**
  - `greatmotorcycleroads.com` — *AZ-188 to Mesa* (~131-mi loop incorporating AZ-188; allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **ADOT** (highway) + **USFS Tonto National Forest** (`usda.gov`) + **NPS Tonto National Monument** (`nps.gov`, access off AZ-188). Year-round paved state highway; open to motorcycles.
- **Wikimedia Commons photos (`>= 2`; license/API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Roosevelt_Lake_Bridge20120106-OC-AMW-0722.jpg` — Source: USDA (USGov/PD status pending local API check)
  2. `https://commons.wikimedia.org/wiki/File:Roosevelt_Lake_Bridge.jpg` — License: `provisional — pending local --live-commons check`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Theodore_Roosevelt_Dam.jpg` — License: `provisional`
  4. *(Alt)* `https://commons.wikimedia.org/wiki/File:Theodore_Roosevelt_Lake_aerial.jpg` — Reported license: `CC` (version pending API check)
- **Local comparison note:** Distinct from `Apache Trail (SR 88)` (which meets AZ-188 near Roosevelt Dam). Confirm not already inside `rm151.csv` / live AZ 28.

### AZ-05 · Young Highway / Desert to Tall Pines Scenic Road (`AZ-288`)
- **County / Region:** Gila County (central AZ — Tonto National Forest / Sierra Ancha)
- **Named roads / refs:** `AZ-288` (*Globe–Young Highway* / *Desert to Tall Pines Scenic Road*); continues north of Young as `FR 512` (stop at Young to stay cleanly on `AZ-288`)
- **Endpoints / shape:** Point-to-point, **52.56 miles (84.59 km)** from **AZ-188** (near head of Roosevelt Lake / historic Salt River truss bridge MP 262) north to **Chamberlain Trail, Young, AZ**
- **Surface (verified — IMPORTANT):** **Mixed / predominantly unpaved (gravel & dirt)** with occasional paved/improved stretches — **do NOT label as paved**. High-clearance / ADV / dual-sport motorcycles recommended.
- **Rider references:**
  - `ridebdr.com` — *AZBDR official bypass route (SR 288 into Young)* (allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **ADOT** (state highway) + **USFS Tonto National Forest** (`usda.gov` — *Desert to Tall Pines Scenic Road* byway). Open to street-legal motorcycles; check weather/snow/monsoon washout conditions in Sierra Ancha before riding.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Salt-river-bridge-az-state-route-288.jpg` — Reported license: `CC BY-SA 3.0 / GFDL`
  2. `https://commons.wikimedia.org/wiki/File:Gateway,_Sierra_Ancha,_Tonto_National_Forest,_April_2016_-_panoramio.jpg` — Reported license: `CC BY-SA 3.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Sierra_Ancha_dwellings.jpg` — Reported license: `PD / CC0`
- **Local comparison note:** Distinct from `FR 300 (Rim Road)` and `AZ-260`. Verify exact OSRM surface/geometry (`trailVerified` workflow per RM-003).

### AZ-06 · Grand Canyon North Rim Parkway (`AZ-67`)
- **County / Region:** Coconino County (northern AZ — Kaibab NF / Grand Canyon NP)
- **Named roads / refs:** `AZ-67` (with optional park paved spurs `Point Imperial Rd` & `Cape Royal Rd`)
- **Endpoints / shape:** Out-and-back / spur south from **Jacob Lake** (`US-89A` jct) through Kaibab Plateau (~8,000 ft) to **Grand Canyon North Rim** (exact km provisional pending OSRM)
- **Surface (verified):** Paved
- **Rider references:**
  - `motorcycleroads.com` — ***Grand Canyon North Rim Parkway*, Route Ref. `#34758`** (allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules (SEASONAL CLOSURE — verified):**
  - **ADOT (`azdot.gov`)** + **NPS Grand Canyon North Rim (`nps.gov`)** + **USFS Kaibab NF (`usda.gov`)**:
    - **Open season:** Typically **May 15 – November 30** (weather permitting).
    - **Winter closure:** Gates close **December 1** through ~**May 15** (no winter snowplowing inside park). National Park entry fee applies beyond entrance station.
    - Check live NPS North Rim status page for emergency/fire closures before travel.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Arizona_State_Route_67_7.jpg` — Author: `Ken Lund`; Reported license: `CC` (exact version pending local API check)
  2. `https://commons.wikimedia.org/wiki/File:Point_Imperial,_North_Rim,_Grand_Canyon_National_Park_(1).jpg` — Reported license: `CC BY-SA 2.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Point_Imperial,_North_Rim,_Grand_Canyon.jpg` — License: `provisional`
- **Local comparison note:** Check live AZ routes for any existing North Rim / AZ-67 route.

### AZ-07 · US-89A Vermilion Cliffs & Navajo Bridge
- **County / Region:** Coconino County (northern AZ — Arizona Strip / Marble Canyon)
- **Named roads / refs:** `US-89A` (*Fredonia–Vermilion Cliffs Scenic Road*)
- **Endpoints / shape:** Scenic core **~41 miles** from **Bitter Springs / Navajo Bridge (Marble Canyon)** west beneath Vermilion Cliffs to **Jacob Lake** *(full `US-89A` spans 91.74 mi to Kanab, UT)*
- **Surface (verified):** Paved
- **Rider references:**
  - `motorcycleroads.com` — ***Southern Utah–Northern Arizona Hwy 89 Loop*, Route Ref. `#35443`** (allowlisted; explicitly highlights Fredonia, Jacob Lake & Navajo Bridge; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **ADOT** (`azdot.gov` — *Fredonia–Vermilion Cliffs Scenic Road*) + **BLM Arizona Strip Field Office** (adjacent 280,000-acre Vermilion Cliffs National Monument). Year-round paved US highway; open to motorcycles. Watch wind and rare winter snow near Jacob Lake climb (~7,900 ft).
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Marble_Canyon,_Colorado_River,_and_Vermillion_Cliffs.jpeg` — Reported license: `CC BY-SA 4.0 / GFDL`
  2. `https://commons.wikimedia.org/wiki/File:0360_Navajo_Bridge,_Marble_Canyon,_AZ.jpg` — Author: `Mark Averitt`; Reported license: `CC BY-SA 4.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Navajo_Bridge,_Coconino_County,_AZ,_US.jpg` — Author: `Bubba73 (Jud McCranie)`; Reported license: `CC BY-SA 4.0`
- **Local comparison note:** **Completely distinct** from Sedona/Flagstaff **Oak Creek Canyon (`AZ-89A`)** — keep `US-89A` and *Vermilion Cliffs / Navajo Bridge* in title to prevent collision.

### AZ-08 · Ruby Road (`AZ-289` / `FR 39`)
- **County / Region:** Santa Cruz & Pima Counties (southern AZ borderlands — Coronado NF)
- **Named roads / refs:** `AZ-289` (I-19 to Peña Blanca Lake) + `FR 39` (Ruby Road past Ruby ghost town to Arivaca)
- **Endpoints / shape:** Point-to-point, **~37 miles** from **I-19 (near Rio Rico / north of Nogales)** west via **Peña Blanca Lake** and **Ruby** to **Arivaca**
- **Surface (verified):** **Mixed** — paved `AZ-289` to Peña Blanca Lake, then **graded/sometimes rough dirt (`FR 39`)** with water crossings (high-clearance / ADV / dual-sport recommended).
- **Rider references:**
  - `dangerousroads.org` — *Ruby Road (SR 289 / FR 39)* (allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **USFS Coronado National Forest** (`usda.gov` — `FR 39` / `FR 289` access) + **ADOT** (`AZ-289` paved east leg). Open to street-legal motorcycles; slick/rutted after rain and monsoon flash-flood hazard at washes. Note proximity to international border / CBP activity.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:PENA_BLANCA_LAKE_(11-2-10)_west_of_nogales,_scc,_az_-11_(5140435503).jpg` — Reported license: `CC0 Public Domain`
  2. `https://commons.wikimedia.org/wiki/File:Ruby_AZ.jpg` — Reported license: `CC BY 2.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:RubyAZ_2007.jpg` — Reported license: `CC BY-SA 3.0`
  4. *(Alt)* `https://commons.wikimedia.org/wiki/File:Arivaca_Arizona_Mercantile.jpg` — Reported license: `CC BY-SA 4.0`
- **Local comparison note:** Classic southern AZ ADV route; note Ruby ghost town itself is private property (stay on public `FR 39`).

### AZ-09 · Senator Highway (`FR 52`, Prescott to Crown King)
- **County / Region:** Yavapai County (central AZ — Bradshaw Mountains, Prescott NF)
- **Named roads / refs:** `Senator Highway` / **`FR 52`** (1866 historic toll road)
- **Endpoints / shape:** Point-to-point, **~37 miles** Prescott to Crown King *(up to ~60 mi if extended south to I-17/Bumble Bee; verify exact clipped segment in OSRM)*
- **Surface (verified):** **Mixed / predominantly rugged unpaved dirt & rocky shelf road** (paved out of Prescott, transitioning to rough/rutted dirt in Bradshaw Mountains; ADV / dual-sport / high-clearance required).
- **Rider references:**
  - `dangerousroads.org` — *Senator Highway / Crown King Road* (allowlisted; canonical deep URL pending local resolution)
- **Official access source & rules:**
  - **USFS Prescott National Forest** (`usda.gov`): Open to street-legal motorized vehicles on designated route (`FR 52` MVUM); seasonal winter snow/ice and monsoon washouts can make sections impassable. Verify Prescott NF alerts/MVUM before publishing.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Bradshaw_Mountains_during_monsoon_season.jpg` — Reported license: `CC BY 3.0`
  2. `https://commons.wikimedia.org/wiki/File:Crown_King.jpg` — Reported license: `CC BY 4.0`
  3. *(Alt)* `https://commons.wikimedia.org/wiki/File:Coming_up_on_Crown_King_(16636175300).jpg` — Reported license: `CC BY` (version pending API check)
  4. *(Alt)* `https://commons.wikimedia.org/wiki/File:Bradshaw_Mountains,_Arizona_(101309692).jpg` — Author: `Ken Lund`; Reported license: `CC BY-SA` (version pending API check)
- **Local comparison note:** Distinct from `Perkinsville Rd (CR 73/70)` and `Bagdad (AZ-96/AZ-97)`. Verify geometry closely per RM-003 (OSRM may detour around rough shelf sections).

### AZ-10 · Box Canyon Trail (Florence to Kelvin)
- **County / Region:** Pinal County (south-central AZ — southeast of Florence)
- **Named roads / refs:** `Box Canyon Trail` (steep-walled desert canyon route connecting toward Florence–Kelvin corridor / Gila River)
- **Endpoints / shape:** Canyon trail segment linking **Florence** area toward **Kelvin / Florence–Kelvin Bridge** (exact start/end & km provisional pending track/OSRM check)
- **Surface (verified):** **Dirt / rocky canyon floor** (moderate to technical after flash floods — ADV / dual-sport / high-clearance only; avoid low-clearance bikes/cars).
- **Rider references:**
  - **`https://www.dangerousroads.org/north-america/usa/box-canyon-trail-arizona.html`** (allowlisted; **exact verbatim canonical URL returned in this session**)
- **Official access source & rules (PERMIT NOTE — verified):**
  - **BLM** (`blm.gov` — canyon core) + **Arizona State Trust Land** (**recreation permit required** on State Trust Land approaches per `truckcamperadventure.com` / confirm exact parcel boundary with AZ State Land Dept before publishing). Flash-flood hazard during monsoon/storms.
- **Wikimedia Commons photos (`>= 2`; license reported; API check provisional):**
  1. `https://commons.wikimedia.org/wiki/File:Gila_River_%40_Florence-Kelvin_Bridge,_A_View_from_the_Bridge_-_panoramio.jpg` — Reported license: `CC BY 3.0`
  2. `https://commons.wikimedia.org/wiki/File:Gila_River_%40_Florence-Kelvin_Bridge,_A_View_from_Under_the_Bridge_-_panoramio.jpg` — Reported license: `CC BY 3.0`
  - *(Note: inspect visually — these depict the adjacent Gila River / Florence–Kelvin Bridge corridor rather than the narrow canyon walls themselves; swap if closer CC-licensed Box Canyon walls photo is found locally.)*
- **Local comparison note:** Distinct desert-canyon ADV option. **Important:** verify track geometry directly (OSRM often fails or detours on rocky canyon washes — RM-003 / RM-101).

### AZ Reserve / Fallback Leads (NOT counted in the 10 above)
- **AZ-R1 · Redington Pass / Redington Road (`FR 371`, Tucson / Tanque Verde to Redington):** ~28 mi **mixed** (paved start, unpaved gravel/dirt climb to 4,311 ft), Coronado NF (`dangerousroads.org`). Photo found: `File:Snow_in_the_Rincon_Mountains_(3728716076).jpg` (needs 2nd landscape Commons photo & license check).
- **AZ-R2 · Big Lake / White Mountain Scenic Road (`AZ-261` & `AZ-273`, Eagar ↔ Big Lake ↔ Sunrise Park ↔ `AZ-260`):** Paved high-elevation (~9,000+ ft) summer route with verified ADOT winter closure (~Dec 31 to mid-April, `azdot.gov`). Currently lacks an allowlisted-domain deep page (`webbikeworld.com` / `aznate.tech` / `carve.run` are non-allowlisted) and needs 2 Commons photos.
- **AZ-R3 · AZ-82 (Nogales → Patagonia → Sonoita → Whetstone):** Paved Santa Cruz County wine/grassland corridor (`motorcycleroads.com` Ref. `#35375` *Nogales to Douglas* covers part; pairs with `AZ-83` at Sonoita). Commons photos ready: `File:Patagonia_Lake.jpg` (`CC BY-SA 4.0`), `File:Patagonia_Lake_Arizona1.jpg` (`CC BY-SA 4.0`), `File:PATAGONIA_LAKE_STATE_PARK,_east_end_(12-12-2015)_santa_cruz_co,_az_-01_(23844632111).jpg` (`CC0`).

---

## Codex Local Handoff Checklist

1. **Deduplicate locally** against `/tmp/rm24-live2.json` (or fresh `scripts/catalog-public.mjs` output), `/tmp/rm151.csv`, and all 7 SQL batches (title + 100 m endpoints) — pay special attention to **AZ-03 (`AZ-80` Bisbee/Tombstone)**, **AZ-04 (`AZ-188`)**, **NL-01 (`Mergellandroute`)**, **NL-02 (`Posbank`)**, **NL-04 (`Lekdijk`)**, and **NL-09 (`Elfstedentocht`)**.
2. **Resolve canonical deep URLs** for rider references and official access pages (this file contains zero redirect URLs).
3. **Add real `start` / `via` / `end` coordinates** and validate in a candidate JSON file with:
   ```bash
   node scripts/catalog-validate-candidates.mjs \
     --input /tmp/rm24-nl-az-sources.json \
     --reconcile /tmp/rm24-live3.json \
     --live-commons --live-osrm \
     --out /tmp/rm24-nl-az-validated.json
   ```
4. **Verify hard gates before any import:**
   - Commons API confirms MIME, `width >= 800`, `width > height`, CC/PD license (no NC/ND), author attribution, and visual relevance (especially **NL-05**, **NL-06**, and **AZ-10**).
   - OSRM confirms `snap <= 500 m`, expected highway refs, no U-turns/detours, and accurate `surface` (`AZ-05`, `AZ-08`, `AZ-09`, `AZ-10` are **NOT** paved).
   - Seasonal/weekend closures clearly preserved in descriptions (`NL-02`, `NL-04`, `NL-05`, `AZ-06`, `AZ-10` State Trust Land permit).
   - Close NL allowlisted rider-source gaps (`NL-05`, `NL-07`, `NL-10`, `NL-11`) if stronger sourcing is desired.
