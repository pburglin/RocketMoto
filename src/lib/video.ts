import { normalizePhotoSource } from './artwork.ts';

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export interface NormalizedMediaSource {
  kind: 'photo' | 'youtube';
  url: string;
  videoId?: string;
}

/**
 * Strict allowlist parser for HTTPS YouTube URLs.
 * Supports watch, shorts, embed, and youtu.be with exact 11-character IDs only.
 * Rejects http:, embedded credentials, lookalike domains, and extra malformed paths.
 */
export function extractYouTubeVideoId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;

  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const segments = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    if (segments.length !== 1) return null;
    return YOUTUBE_ID_RE.test(segments[0]) ? segments[0] : null;
  }

  if (url.pathname === '/watch') {
    if (host === 'youtube-nocookie.com' || host === 'www.youtube-nocookie.com') {
      return null;
    }
    const v = url.searchParams.get('v')?.trim() ?? '';
    return YOUTUBE_ID_RE.test(v) ? v : null;
  }

  if (
    segments.length === 2 &&
    (segments[0] === 'shorts' || segments[0] === 'embed')
  ) {
    // Allow youtube-nocookie.com only for /embed/<ID>
    if (
      (host === 'youtube-nocookie.com' || host === 'www.youtube-nocookie.com') &&
      segments[0] !== 'embed'
    ) {
      return null;
    }
    return YOUTUBE_ID_RE.test(segments[1]) ? segments[1] : null;
  }

  return null;
}

export function isYouTubeUrl(raw: unknown): boolean {
  return extractYouTubeVideoId(raw) !== null;
}

export function canonicalYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function youTubeEmbedUrl(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
}

export function youTubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function normalizeMediaSource(raw: unknown): NormalizedMediaSource | null {
  const videoId = extractYouTubeVideoId(raw);
  if (videoId) {
    return {
      kind: 'youtube',
      url: canonicalYouTubeUrl(videoId),
      videoId,
    };
  }
  const photo = normalizePhotoSource(raw);
  if (photo) {
    return {
      kind: 'photo',
      url: photo,
    };
  }
  return null;
}
