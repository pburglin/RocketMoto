import type { RouteItem } from '../types.ts';

export interface RoadGuidance {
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
  text: 'Reviewed December 25, 2026 (UTC). ADOT scheduled a winter closure on SR 366 for November 15, 2026. The closure covers only the unpaved section beyond the end of pavement, half a mile past Shannon Campground. Recheck AZ511 for current restrictions along the entire route before travel.',
  sources: arizonaWinterSources,
};

const peakToPeak: RoadGuidance = {
  reviewedAt: '2026-12-25T07:37:09Z',
  text: 'Reviewed December 25, 2026 (UTC). This saved track starts in southern Colorado (37.6781, -106.5861), far beyond the 55-mile Peak to Peak Highway byway. Check the start point and full track before navigating or downloading offline maps.',
  sources: [
    {
      label: 'Colorado DOT Peak to Peak',
      url: 'https://www.codot.gov/travel/coloradobyways/north-central/peak-to-peak/peak-to-peak',
    },
  ],
};

export function reviewedRoadGuidance(route: Pick<RouteItem, 'id' | 'title'>): RoadGuidance | null {
  if (route.id === 'ed55d92b-6c39-4930-9d28-e45805a50836' && route.title === 'Moki Dugway') return mokiDugway;
  if (route.id === '4f2af487-c445-41b5-9c79-90ba19aa19e1' && route.title === 'Grand Canyon North Rim (AZ-67)') return northRim;
  if (route.id === '2045e686-04fb-4856-97f2-3c8fb12c82ac' && route.title === 'Swift Trail (Mount Graham)') return swiftTrail;
  if (route.id === '21d06f60-6266-42ab-b9a7-8e223efc6568' && route.title === 'Peak to Peak Highway') return peakToPeak;
  return null;
}
