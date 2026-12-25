export type DistanceUnit = 'mi' | 'km';
export type ThemeMode = 'dark' | 'light';

export type RouteTag =
  | 'scenic'
  | 'curves'
  | 'mountain'
  | 'coastal'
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

export type RouteActivityKind =
  | 'completed'
  | 'comment'
  | 'save'
  | 'vote'
  | 'photo'
  | 'updated'
  | 'created';

export interface RouteActivityInfo {
  lastActivityAt: string | null;
  kind?: RouteActivityKind;
  hasPhotos?: boolean;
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
  useCurrentLocation: boolean;
  autoRoadRouting: boolean;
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
  createdAt?: string;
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
  difficulty: 'Easy' | 'Moderate' | 'Technical' | 'Backcountry' | 'Unknown';
  elevationGainFt: number;
  peakElevationFt: number;
  distanceKm: number;
  durationMinutes: number;
  waypoints: LatLng[];
  startPoint: LatLng;
  endPoint: LatLng;
  heroImage: string;
  heroObjectPosition: string;
  hasCustomArtwork?: boolean;
  tags: RouteTag[];
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
  baseUpvotes: number;
  baseDownvotes: number;
  featured?: boolean;
  direction?: 'one_way' | 'out_and_back' | 'loop' | 'either';
  trailVerified?: boolean;
  verifiedAt?: string;
  importedFromGpx?: boolean;
  roadCache?: {
    waypoints: LatLng[];
    polyline: string;
    distanceKm: number;
    durationMinutes: number;
  } | null;
}

export interface AppState {
  stageSupport?: boolean;
  activitySupport?: boolean;
  version: number;
  activeUserId: string | null;
  users: RiderProfile[];
  routes: RouteItem[];
  photos: RoutePhoto[];
  comments: RouteComment[];
  reports: RouteReport[];
  ratings: RouteRating[];
  bookmarks: Record<string, string[]>; // userId -> routeIds[]
  bookmarkTimestamps?: Record<string, string>; // routeId -> latest save ISO
  serverActivity?: Record<string, RouteActivityInfo>;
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
