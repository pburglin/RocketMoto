import type { DistanceUnit, LatLng } from '../types.ts';
import { formatDistance } from './geo.ts';
import { longestTrackReturn } from './trackReturn.ts';

export function trackReturnNotice(points: readonly LatLng[], guidance = '', unit?: DistanceUnit): string {
  // Keep specific reviewed instructions when they already explain the return.
  if (/returns to the same junction|doubles back|retraces/i.test(guidance)) return '';
  const section = longestTrackReturn(points);
  if (!section) return '';
  const location = unit
    ? ` The repeated section runs from ${formatDistance(section.startKm, unit)} to ${formatDistance(section.endKm, unit)} along the track. The turnaround is near ${formatDistance(section.turnKm, unit)}.`
    : '';
  return `This track doubles back.${location} Check access and allow fuel for both legs.`;
}
