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

export function reviewedRoadGuidance(route: Pick<RouteItem, 'id' | 'title'>): RoadGuidance | null {
  return route.id === 'ed55d92b-6c39-4930-9d28-e45805a50836' && route.title === 'Moki Dugway'
    ? mokiDugway
    : null;
}
