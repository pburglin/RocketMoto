import { ignBends } from '../data/ignBends.ts';
import { reviewedRoutePins } from '../data/reviewedRoutePins.ts';
import type { LatLng, RouteItem } from '../types.ts';
import { waypointsMatchExact } from './polyline.ts';

export interface RoadGuidance {
  hideReviewedPins?: boolean;
  alternative?: 'tamiami' | 'poudre' | 'burrTrail' | 'evoTriangle';
  reviewedAt: string;
  text: string;
  sources: readonly { label: string; url: string }[];
}

const mokiDugway: RoadGuidance = {
  reviewedAt: '2026-12-25T03:47:54Z',
  text: 'Utah Roads lists SR 261 as paved on both sides of the section marked “improved” from mile 6.97 to 9.68. The saved route notes describe gravel switchbacks. UDOT prohibits oversize or overweight vehicles or loads between reference posts 7 and 10. Check current restrictions before riding. Follow BLM’s Visit with Respect guidance and stay on designated roads.',
  sources: [
    {
      label: 'Utah Roads surface data',
      url: 'https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0',
    },
    {
      label: 'UDOT highway restrictions (PDF)',
      url: 'https://connect.udot.utah.gov/wp-content/uploads/2019/11/Secondary-Highway-Restriction-map-NEW-1-1.pdf#page=2',
    },
    {
      label: 'BLM Cedar Mesa trip planner (PDF)',
      url: 'https://www.blm.gov/sites/blm.gov/files/Utah_Cedar_Mesa_Trip_Planner.pdf',
    },
  ],
};

const arizonaWinterSources = [
  {
    label: 'ADOT seasonal closure schedule',
    url: 'https://azdot.gov/news/seasonal-closures-arizona-high-country-highways-begin-soon',
  },
  { label: 'AZ511 road conditions', url: 'https://www.az511.gov/' },
] as const;

const northRim: RoadGuidance = {
  reviewedAt: '2026-12-25T04:29:49Z',
  text: 'Reviewed December 25, 2026 (UTC). The National Park Service reported the North Rim closed to vehicles for winter 2026–27, with no visitor services. ADOT scheduled the SR 67 closure south of US 89A for December 7, 2026. The tentative May 15, 2027 reopening depends on weather and infrastructure. Recheck park access and AZ511 before travel.',
  sources: [
    {
      label: 'National Park Service North Rim access',
      url: 'https://www.nps.gov/grca/planyourvisit/directions_n_rim.htm',
    },
    ...arizonaWinterSources,
  ],
};

const swiftTrail: RoadGuidance = {
  reviewedAt: '2026-12-25T04:29:49Z',
  text: 'Reviewed December 25, 2026 (UTC). ADOT scheduled a winter closure on SR 366 for November 15, 2026. The closure covers only the unpaved section beyond the end of pavement past Shannon Campground. Recheck AZ511 for current restrictions along the entire route before travel.',
  sources: arizonaWinterSources,
};

const peakToPeak: RoadGuidance = {
  reviewedAt: '2026-12-25T07:37:09Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved track starts in southern Colorado (37.6781, -106.5861), far beyond the Peak to Peak Highway scenic byway corridor. Check the start point and full track before navigating or downloading offline maps.',
  sources: [
    {
      label: 'Colorado DOT Peak to Peak',
      url: 'https://www.codot.gov/travel/coloradobyways/north-central/peak-to-peak/peak-to-peak',
    },
  ],
};

const wheelerPeak: RoadGuidance = {
  reviewedAt: '2026-12-25T08:10:45Z',
  text: 'Reviewed December 25, 2026 (UTC). A National Park Service alert posted October 8, 2026 reported a winter closure at Upper Lehman Creek Campground. Recheck current road conditions before riding. The saved middle waypoint is off track, so verify it before starting external navigation.',
  sources: [
    {
      label: 'National Park Service road conditions',
      url: 'https://www.nps.gov/grba/planyourvisit/conditions.htm?fullweb=1',
    },
  ],
};

const trailRidgeRoad: RoadGuidance = {
  reviewedAt: '2026-12-25T08:12:27Z',
  text: 'Reviewed December 25, 2026 (UTC). NPS reports a seasonal closure to through travel between Many Parks Curve and Colorado River Trailhead. Please confirm distance, fuel, and current access before riding.',
  sources: [
    {
      label: 'NPS Rocky Mountain road status',
      url: 'https://www.nps.gov/romo/planyourvisit/road_status.htm',
    },
  ],
};

const angelesCrestHighway: RoadGuidance = {
  reviewedAt: '2026-12-25T08:12:27Z',
  text: 'Reviewed December 25, 2026 (UTC). Caltrans reported on December 23, 2026 an SR 2 emergency repair closure east of Newcomb’s Ranch to Islip Saddle. Please confirm distance, fuel, and current access before riding.',
  sources: [
    {
      label: 'Caltrans SR 2 road conditions',
      url: 'https://roads.dot.ca.gov/roadscell.php?roadnumber=SR-2',
    },
  ],
};

const nevadaDotSource = [
  {
    label: 'Nevada DOT route layer',
    url: 'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1',
  },
] as const;

const geigerGrade: RoadGuidance = {
  reviewedAt: '2026-12-25T08:30:00Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved route’s waypoints go via Toll Road and Bain Springs Road off SR 341. Verify the intended road, surface, and current access before following the map or GPX.',
  sources: nevadaDotSource,
};

const carrollSummit: RoadGuidance = {
  reviewedAt: '2026-12-25T08:30:00Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved route’s waypoints go via Smith Creek Road off SR 722. Verify the intended road, surface, and current access before following the map or GPX.',
  sources: nevadaDotSource,
};

const tamiamiTrail: RoadGuidance = {
  alternative: 'tamiami',
  reviewedAt: '2026-12-25T15:38:00Z',
  text: 'Reviewed December 25, 2026 (UTC). The saved route takes I-75 across the Everglades and includes toll roads. It bypasses historic US 41. Check the map and GPX before riding and verify tolls.',
  sources: [
    {
      label: 'National Park Service Big Cypress directions',
      url: 'https://www.nps.gov/bicy/planyourvisit/directions.htm',
    },
  ],
};

const poudreCanyon: RoadGuidance = {
  alternative: 'poudre',
  reviewedAt: '2026-12-25T19:44:00Z',
  text: 'Reviewed December 25, 2026 (UTC). The original saved track detours through Wyoming and bypasses the CO 14 canyon. The original map, planner, and offline downloads remain unchanged and use that detour. Check COtrip, weather, and winter restrictions before riding.',
  sources: [
    {
      label: 'Colorado DOT Cache la Poudre–North Park',
      url: 'https://www.codot.gov/travel/coloradobyways/north-central/cache-la-poudre',
    },
    {
      label: 'COtrip road conditions',
      url: 'https://www.cotrip.org/',
    },
  ],
};

const burrTrail: RoadGuidance = {
  alternative: 'burrTrail',
  reviewedAt: '2026-12-25T22:36:00Z',
  text: 'The saved ride doubles back on remote Wolverine Loop Road. The main map, planner and offline downloads include that detour. Use the separate Burr Trail GPX to stay on the main road. Expect a mixed surface with unpaved sections. Do not stop on the switchbacks. The National Park Service reported high-clearance conditions on December 20, 2026. Check current road conditions before riding.',
  sources: [
    {
      label: 'National Park Service Driving the Burr Trail',
      url: 'https://www.nps.gov/thingstodo/driving-the-burr-trail.htm',
    },
    {
      label: 'Capitol Reef road conditions',
      url: 'https://www.nps.gov/care/planyourvisit/conditions.htm',
    },
  ],
};

const ruckerCanyonLeslieCanyon: RoadGuidance = {
  reviewedAt: '2026-12-25T16:30:00Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved track follows East Rucker Canyon Road, FR 74 Tex Canyon, AZ 80, and FR 317 Price Canyon, skipping most of FR 74 E. The Price Canyon endpoint pin misses the saved track. Confirm the intended destination and access before riding.',
  sources: [
    {
      label: 'Forest Service MVUM road layer',
      url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer/1',
    },
    {
      label: 'ADOT 2025 All Roads Network',
      url: 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6',
    },
  ],
};

const walkerLakeHighway: RoadGuidance = {
  reviewedAt: '2026-12-25T16:30:00Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved route’s middle pin is off US 95 and the saved track. Verify the intended stop and access before following the map or GPX.',
  sources: nevadaDotSource,
};

const newCastleBufordRoad: RoadGuidance = {
  reviewedAt: '2026-12-25T16:30:00Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved route’s middle pin is off the saved track, and only part of the track matches documented Forest Road 245.1. Verify county approaches, seasonal access, and the intended stop before riding.',
  sources: [
    {
      label: 'Forest Service road inventory layer',
      url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer/0',
    },
  ],
};

const greatBasinHighway: RoadGuidance = {
  reviewedAt: '2026-12-25T22:30:34Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved track leaves US 93 and doubles back on an unnamed spur near the middle pin. Surface and access are unverified. Check the spur before navigation.',
  sources: nevadaDotSource,
};

const loneliestRoadWest: RoadGuidance = {
  reviewedAt: '2026-12-25T22:30:34Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved track leaves US 50 on Sand Mountain Road and doubles back. Verify access and whether this detour is intended before navigation.',
  sources: [
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/#map=15/39.28433/-118.40909',
    },
  ],
};

const squawPass: RoadGuidance = {
  reviewedAt: '2026-12-26T05:43:00Z',
  text: 'The saved track doubles back on CR 422 and returns to the same junction. It skips Echo Lake and the Mount Blue Sky summit. Check access and surface conditions on the county roads and plan fuel for both legs.',
  sources: [
    { label: 'OpenStreetMap', url: 'https://www.openstreetmap.org/?mlat=39.67994&mlon=-105.47388#map=16/39.67994/-105.47388' },
    { label: 'CDOT Mount Blue Sky byway', url: 'https://www.codot.gov/travel/coloradobyways/north-central/mount-evans' },
  ],
};

const machynlleth: RoadGuidance = {
  reviewedAt: '2026-12-26T05:43:00Z',
  text: 'The middle waypoint takes you off the A487 onto unnamed roads. The track returns to the same junction and also uses the B4405. Check access to the side roads and plan fuel for the return leg.',
  sources: [
    { label: 'OpenStreetMap', url: 'https://www.openstreetmap.org/?mlat=52.66805&mlon=-3.86818#map=16/52.66805/-3.86818' },
  ],
};

const tazekkaNationalPark: RoadGuidance = {
  reviewedAt: '2026-12-25T22:42:00Z',
  text: 'The mountain detour returns to the same junction. Check access to the middle waypoint and allow fuel for both legs.',
  sources: [
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/?mlat=34.07277&mlon=-4.12438#map=16/34.07277/-4.12438',
    },
  ],
};

const evoTriangle: RoadGuidance = {
  alternative: 'evoTriangle',
  reviewedAt: '2026-12-25T22:42:00Z',
  text: 'This ride is not a closed loop. It doubles back on B4501 and returns to the same junction. Check road access and plan fuel through to the separate finish.',
  sources: [
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/?mlat=53.0262&mlon=-3.56137#map=16/53.0262/-3.56137',
    },
  ],
};

const aitBenhaddouOunilaValley: RoadGuidance = {
  reviewedAt: '2026-12-25T22:42:00Z',
  text: 'The side trip off RP1506 returns to the same junction. Check valley road access and allow fuel for the return leg.',
  sources: [
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/?mlat=31.1129&mlon=-7.13709#map=16/31.1129/-7.13709',
    },
  ],
};

const utahRoadSources = [
  {
    label: 'Utah Roads surface data',
    url: 'https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0',
  },
  {
    label: 'UDOT ALRS routes',
    url: 'https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0',
  },
] as const;

const coloradoRiverScenicByway: RoadGuidance = {
  reviewedAt: '2026-12-26T01:20:00Z',
  text: 'The SR 128 side trip via Triangle and Shura returns to the same junction. Utah Roads lists Triangle as dirt. Continuous pavement is unconfirmed. Navigation apps may take a different path. Compare with the saved track and check access and fuel before leaving the highway.',
  sources: [
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/?mlat=38.81093&mlon=-109.30518#map=16/38.81093/-109.30518',
    },
    ...utahRoadSources,
  ],
};

const flamingGorgeUintasByway: RoadGuidance = {
  reviewedAt: '2026-12-26T01:20:00Z',
  text: 'This saved track leaves US 191 and includes 10020 and East Park to RCL Road. Continuous pavement is unconfirmed. Check seasonal access and gates before riding.',
  sources: utahRoadSources,
};

const utahStateRoute44SheepCreek: RoadGuidance = {
  reviewedAt: '2026-12-26T01:20:00Z',
  text: 'This saved track includes a side trip near Swett Ranch Road off SR 44. Continuous pavement is unconfirmed. Compare directions with the saved track and check access before leaving the highway.',
  sources: utahRoadSources,
};

const routeDesVinsDAlsace: RoadGuidance = {
  reviewedAt: '2026-12-26T01:43:00Z',
  text: 'Saved track is a long approach between Versailles and Colmar. Do not assume it follows the Alsace Wine Route. Compare the track with planned stops and check fuel before departure.',
  sources: [],
};

const geigerGradeWaypoints: readonly LatLng[] = [
  { lat: 39.40631, lng: -119.7402 },
  { lat: 39.3571, lng: -119.6694 },
  { lat: 39.30971, lng: -119.64992 },
];

const carrollSummitWaypoints: readonly LatLng[] = [
  { lat: 39.2994, lng: -117.8781 },
  { lat: 39.2564, lng: -117.6197 },
  { lat: 39.4933, lng: -117.0695 },
];

const tamiamiTrailWaypoints: readonly LatLng[] = [
  { lat: 25.7741728, lng: -80.19362 },
  { lat: 27.9477595, lng: -82.458444 },
];

const poudreCanyonWaypoints: readonly LatLng[] = [
  { lat: 40.5871782, lng: -105.0770113 },
  { lat: 40.730123, lng: -106.2821135 },
];

const burrTrailWaypoints: readonly LatLng[] = [
  { lat: 37.9094, lng: -111.424278 },
  { lat: 37.843956, lng: -111.116018 },
  { lat: 37.85071, lng: -111.027172 },
  { lat: 37.851141, lng: -111.019631 },
];

const ruckerCanyonLeslieCanyonWaypoints: readonly LatLng[] = [
  { lat: 31.5998, lng: -109.6648 },
  { lat: 31.589, lng: -109.512 },
  { lat: 31.751, lng: -109.409 },
  { lat: 31.766, lng: -109.26 },
];

const walkerLakeHighwayWaypoints: readonly LatLng[] = [
  { lat: 38.9503, lng: -118.80803 },
  { lat: 38.716, lng: -118.738 },
  { lat: 38.5247, lng: -118.62462 },
];

const newCastleBufordRoadWaypoints: readonly LatLng[] = [
  { lat: 39.5728, lng: -107.5364 },
  { lat: 39.7764, lng: -107.5236 },
  { lat: 39.9886, lng: -107.6186 },
];

const greatBasinHighwayWaypoints: readonly LatLng[] = [
  { lat: 39.24748, lng: -114.88866 },
  { lat: 38.491, lng: -114.663 },
  { lat: 37.92965, lng: -114.45182 },
];

const loneliestRoadWestWaypoints: readonly LatLng[] = [
  { lat: 39.4735, lng: -118.77712 },
  { lat: 39.28943, lng: -118.40671 },
  { lat: 39.49332, lng: -117.06953 },
];

const tazekkaNationalParkWaypoints: readonly LatLng[] = [
  { lat: 34.213, lng: -4.0103 },
  { lat: 34.091, lng: -4.161 },
  { lat: 34.0695, lng: -4.1225 },
];

const evoTriangleWaypoints: readonly LatLng[] = [
  { lat: 53.0258, lng: -3.5535 },
  { lat: 53.058, lng: -3.4892 },
  { lat: 53.095, lng: -3.5504 },
  { lat: 53.0472, lng: -3.6584 },
];

const aitBenhaddouOunilaValleyWaypoints: readonly LatLng[] = [
  { lat: 31.2896, lng: -7.2356 },
  { lat: 31.129762, lng: -7.180893 },
  { lat: 31.047, lng: -7.1319 },
];

const coloradoRiverScenicBywayWaypoints: readonly LatLng[] = [
  { lat: 38.605039, lng: -109.5737 },
  { lat: 38.684, lng: -109.422128 },
  { lat: 38.807345, lng: -109.2672 },
  { lat: 38.969293, lng: -109.3201 },
];

const flamingGorgeUintasBywayWaypoints: readonly LatLng[] = [
  { lat: 40.4555, lng: -109.528532 },
  { lat: 40.819084, lng: -109.542549 },
  { lat: 40.991877, lng: -109.4556 },
];

const utahStateRoute44SheepCreekWaypoints: readonly LatLng[] = [
  { lat: 40.8691, lng: -109.4829 },
  { lat: 40.9189, lng: -109.6872 },
  { lat: 40.988, lng: -109.7226 },
];

const routeDesVinsDAlsaceWaypoints: readonly LatLng[] = [
  { lat: 48.8087476, lng: 2.124404 },
  { lat: 48.0771075, lng: 7.3576262 },
];

function matchesReviewedWaypoints(
  waypoints: readonly LatLng[] | undefined,
  reviewed: readonly LatLng[],
): boolean {
  if (!waypoints) return false;
  const expected = reviewed.map((p) => ({ lat: p.lat, lng: p.lng }));
  return (
    waypointsMatchExact(waypoints, expected) ||
    waypointsMatchExact(waypoints, [...expected].reverse())
  );
}

const REVIEWED_ROUTE_PINS_AT = '2026-12-25T16:36:00Z';

function existingReviewedRoadGuidance(
  route: Pick<RouteItem, 'id' | 'title'> & { waypoints?: readonly LatLng[] },
): RoadGuidance | null {
  if (route.id === 'ed55d92b-6c39-4930-9d28-e45805a50836' && route.title === 'Moki Dugway') return mokiDugway;
  if (route.id === '4f2af487-c445-41b5-9c79-90ba19aa19e1' && route.title === 'Grand Canyon North Rim (AZ-67)') return northRim;
  if (route.id === '2045e686-04fb-4856-97f2-3c8fb12c82ac' && route.title === 'Swift Trail (Mount Graham)') return swiftTrail;
  if (route.id === '21d06f60-6266-42ab-b9a7-8e223efc6568' && route.title === 'Peak to Peak Highway') return peakToPeak;
  if (route.id === '7ff8e544-a103-467c-89b8-60b2852fe3ae' && route.title === 'Wheeler Peak Scenic Drive') return wheelerPeak;
  if (route.id === 'c05f9639-5b52-41e2-950d-e4f54573359a' && route.title === 'Trail Ridge Road') return trailRidgeRoad;
  if (route.id === '5ccc3c8a-aabe-486f-b328-c85568d77df2' && route.title === 'Angeles Crest Highway') return angelesCrestHighway;
  if (route.id === '6061844f-82e1-4ad3-b67b-af32f10c3855' && route.title === 'Geiger Grade') {
    return matchesReviewedWaypoints(route.waypoints, geigerGradeWaypoints) ? geigerGrade : null;
  }
  if (route.id === '8edec430-a892-460b-abbe-6ddacf19a1c8' && route.title === 'Carroll Summit (NV-722)') {
    return matchesReviewedWaypoints(route.waypoints, carrollSummitWaypoints) ? carrollSummit : null;
  }
  if (route.id === 'c1f286df-c67b-4397-9029-55e8361d6580' && route.title === 'The Tamiami Trail') {
    return matchesReviewedWaypoints(route.waypoints, tamiamiTrailWaypoints) ? tamiamiTrail : null;
  }
  if (route.id === '09c58c63-8d4c-41d5-8320-5f1bdec02255' && route.title === 'Poudre Canyon') {
    return matchesReviewedWaypoints(route.waypoints, poudreCanyonWaypoints) ? poudreCanyon : null;
  }
  if (route.id === '55dbbe93-8d1d-4efb-9fe9-4d32afd37768' && route.title === 'Burr Trail Scenic Backway') {
    return matchesReviewedWaypoints(route.waypoints, burrTrailWaypoints) ? burrTrail : null;
  }
  if (route.id === 'faefa0a0-4de3-4d1a-875a-3e5e5652add2' && route.title === 'Rucker Canyon & Leslie Canyon (FR 74)') {
    return matchesReviewedWaypoints(route.waypoints, ruckerCanyonLeslieCanyonWaypoints) ? ruckerCanyonLeslieCanyon : null;
  }
  if (route.id === '5b6ee717-b444-4fa3-8f52-ac7cc63f9fa0' && route.title === 'Walker Lake Highway') {
    return matchesReviewedWaypoints(route.waypoints, walkerLakeHighwayWaypoints) ? walkerLakeHighway : null;
  }
  if (route.id === 'f6ffc1a9-918d-4cfa-8b84-70430e39105e' && route.title === 'New Castle-Buford Road') {
    return matchesReviewedWaypoints(route.waypoints, newCastleBufordRoadWaypoints) ? newCastleBufordRoad : null;
  }
  if (route.id === 'd0f61c59-e2a3-4d9e-ad70-3287b5e384cc' && route.title === 'Great Basin Highway (Ely to Pioche)') {
    return matchesReviewedWaypoints(route.waypoints, greatBasinHighwayWaypoints) ? greatBasinHighway : null;
  }
  if (route.id === '354a14f1-b459-436e-b044-3d0ce9a7dd54' && route.title === 'Loneliest Road West (Fallon to Austin)') {
    return matchesReviewedWaypoints(route.waypoints, loneliestRoadWestWaypoints) ? loneliestRoadWest : null;
  }
  if (route.id === '6a2bf043-3c24-45f1-9712-0f6b3aab5411' && route.title === 'Squaw Pass Road (Mount Blue Sky Byway)') {
    return matchesReviewedWaypoints(route.waypoints, [
      { lat: 39.633392, lng: -105.317281 },
      { lat: 39.678515, lng: -105.488082 },
      { lat: 39.742512, lng: -105.513602 },
    ]) ? squawPass : null;
  }
  if (route.id === 'cc03dd1c-c946-44cc-a714-758421619b03' && route.title === 'A487 Machynlleth to Dolgellau (Cader Idris)') {
    return matchesReviewedWaypoints(route.waypoints, [
      { lat: 52.59, lng: -3.8511 },
      { lat: 52.6688, lng: -3.8473 },
      { lat: 52.7429, lng: -3.8842 },
    ]) ? machynlleth : null;
  }
  if (route.id === '35e6a3e6-7d83-49b9-be37-e8d71a62a9b9' && route.title === 'Tazekka National Park (Taza)') {
    return matchesReviewedWaypoints(route.waypoints, tazekkaNationalParkWaypoints) ? tazekkaNationalPark : null;
  }
  if (route.id === '3bb578be-2d0b-4d08-8584-5638469af958' && route.title === 'Evo Triangle (North Wales)') {
    return matchesReviewedWaypoints(route.waypoints, evoTriangleWaypoints) ? evoTriangle : null;
  }
  if (route.id === '4c41c983-3d18-4d47-813a-ca491193d7de' && route.title === 'Ait Benhaddou & Ounila Valley') {
    return matchesReviewedWaypoints(route.waypoints, aitBenhaddouOunilaValleyWaypoints) ? aitBenhaddouOunilaValley : null;
  }
  if (route.id === '239071f0-77ab-4b21-93f4-321e1668c13a' && route.title === 'Colorado River Scenic Byway') {
    return matchesReviewedWaypoints(route.waypoints, coloradoRiverScenicBywayWaypoints) ? coloradoRiverScenicByway : null;
  }
  if (route.id === 'd1d4942a-f344-4eeb-8c6a-acf9f3675745' && route.title === 'Flaming Gorge-Uintas Byway') {
    return matchesReviewedWaypoints(route.waypoints, flamingGorgeUintasBywayWaypoints) ? flamingGorgeUintasByway : null;
  }
  if (route.id === 'd4b71019-bce6-448f-a459-d7e3d52dd0dd' && route.title === 'Utah State Route 44 (Sheep Creek)') {
    return matchesReviewedWaypoints(route.waypoints, utahStateRoute44SheepCreekWaypoints) ? utahStateRoute44SheepCreek : null;
  }
  if (route.id === 'cbb48fd3-dbab-4e0e-ada6-4814eb264da4' && route.title === "Route des Vins d'Alsace") {
    return matchesReviewedWaypoints(route.waypoints, routeDesVinsDAlsaceWaypoints) ? routeDesVinsDAlsace : null;
  }
  const ride = ignBends.find(({ id, title }) => id === route.id && title === route.title);
  if (ride?.winter.length && 'pins' in ride && matchesReviewedWaypoints(route.waypoints, ride.pins)) {
    const dates = ride.winter[0] === 'D974' ? ' from November 15 to April 30 each year' : '';
    return {
      reviewedAt: ride.id === '7338b7e8-e97d-4eaa-8f8f-9cb0146100c1' ? '2026-12-26T01:39:00Z' : '2026-12-26T00:16:00Z',
      text: `IGN records a winter closure on parts of ${ride.winter.join(' and ')}${dates}. Check local restrictions before riding. Do not assume the road is open or bypass closures.`,
      sources: [{ label: 'IGN BD TOPO', url: 'https://www.data.gouv.fr/datasets/bd-topo-r' }],
    };
  }
  return null;
}

export function reviewedRoadGuidance(
  route: Pick<RouteItem, 'id' | 'title'> & { waypoints?: readonly LatLng[] },
): RoadGuidance | null {
  if (Object.prototype.hasOwnProperty.call(reviewedRoutePins, route.id)) {
    const entry = reviewedRoutePins[route.id];
    if (route.title !== entry.title) return null;
    const expected = entry.waypoints.map((p) => ({ lat: p.lat, lng: p.lng }));
    const matchesForward = Boolean(route.waypoints && waypointsMatchExact(route.waypoints, expected));
    const matchesReversed = Boolean(route.waypoints && waypointsMatchExact(route.waypoints, [...expected].reverse()));
    if (!matchesForward && !matchesReversed) {
      // A saved-pin edit must not suppress the broader NPS seasonal alert.
      const prior = existingReviewedRoadGuidance(route);
      return prior ? { ...prior, hideReviewedPins: true } : null;
    }
    const hideReviewedPins = Boolean(entry.forwardOnly && !matchesForward && matchesReversed);
    const existing = existingReviewedRoadGuidance(route);
    const base: RoadGuidance = existing
      ? {
          ...existing,
          text: existing.text.includes(entry.notice) ? existing.text : `${existing.text} ${entry.notice}`,
        }
      : {
          reviewedAt: REVIEWED_ROUTE_PINS_AT,
          text: entry.notice,
          sources: [],
        };
    return hideReviewedPins ? { ...base, hideReviewedPins: true } : base;
  }
  return existingReviewedRoadGuidance(route);
}
