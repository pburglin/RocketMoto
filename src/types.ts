export type DistanceUnit = 'mi' | 'km';
export type ThemeMode = 'dark' | 'light';

export type RouteTag =
  | 'scenic'
  | 'curves'
  | 'mountain'
  | 'desert'
  | 'forest'
  | 'street'
  | 'dirt'
  | 'touring'
  | 'water';

export type SurfaceType = 'unknown' | 'paved' | 'mixed' | 'gravel';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RiderProfile {
  id: string;
  username: string;
  displayName: string;
  homeBase: string;
  homeCoords: LatLng | null;
  bike: string;
  bio: string;
  avatarInitials: string;
  accentColor: string;
  distanceUnit: DistanceUnit;
  theme: ThemeMode;
  createdAt: string;
}

export interface RoutePhoto {
  id: string;
  routeId: string;
  url: string;
  caption: string;
  uploadedBy: string;
  createdAt: string;
}

export interface RouteComment {
  id: string;
  routeId: string;
  userId: string;
  content: string;
  createdAt: string;
}

export interface RouteReport {
  id: string;
  routeId: string;
  userId: string;
  reason: 'closure' | 'surface' | 'inaccurate' | 'safety' | 'other';
  details: string;
  createdAt: string;
}

export interface RouteRating {
  routeId: string;
  userId: string;
  value: 1 | -1;
}

export interface RouteCompletion {
  id: string;
  routeId: string;
  userId: string;
  completedAt: string;
  note?: string;
}

export interface RouteItem {
  id: string;
  stageNumber: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  region: string;
  description: string;
  roadNotes: string;
  surface: SurfaceType;
  difficulty: 'Moderate' | 'Technical' | 'Backcountry' | 'Unknown';
  elevationGainFt: number;
  peakElevationFt: number;
  distanceKm: number;
  durationMinutes: number;
  waypoints: LatLng[];
  startPoint: LatLng;
  endPoint: LatLng;
  heroImage: string;
  heroObjectPosition: string;
  tags: RouteTag[];
  createdBy: string;
  createdAt: string;
  baseUpvotes: number;
  baseDownvotes: number;
  featured?: boolean;
}

export interface AppState {
  stageSupport?: boolean;
  version: number;
  activeUserId: string | null;
  users: RiderProfile[];
  routes: RouteItem[];
  photos: RoutePhoto[];
  comments: RouteComment[];
  reports: RouteReport[];
  ratings: RouteRating[];
  bookmarks: Record<string, string[]>; // userId -> routeIds[]
  completions: RouteCompletion[];
  manualLocation: {
    label: string;
    coords: LatLng;
  } | null;
}

export interface ComputedRouteStats {
  upvotes: number;
  downvotes: number;
  score: number;
  userVote: 1 | -1 | 0;
  bookmarkCount: number;
  isBookmarked: boolean;
  completionCount: number;
  isCompleted: boolean;
  distanceFromUserKm: number | null;
}
