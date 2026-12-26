const COMMONS_UPLOAD_HOST = 'upload.wikimedia.org';
const COMMONS_THUMB_HOST = 'thumb.wikimedia.org';
const COMMONS_SITE_HOST = 'commons.wikimedia.org';
const CC_HOST = 'creativecommons.org';
const CC_PATH_PREFIXES = ['/licenses/', '/publicdomain/'];

export const COMMONS_CREDITS_URL = '/commons-credits.json';

const NON_AUTHOR_CREDIT_VALUES = new Set([
  'own work',
  'self-made',
  'self made',
  'original work',
]);

const NON_FREE_LICENSE_RE = /\b(fair\s*use|non-?free|copyrighted|all\s*rights\s*reserved)\b/i;
const CONTROL_CHARS_STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
const CONTROL_CHARS_TEST_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

export interface CommonsUploadInfo {
  fileKey: string;
  sourceUrl: string;
  isThumb: boolean;
}

export interface CommonsCreditRecord {
  author: string | null;
  license: string;
  licenseUrl: string | null;
  sourceUrl: string;
}

export type CommonsCreditsMap = Record<string, unknown>;

export interface ResolvedCommonsCredit {
  status: 'credited' | 'fallback';
  fileKey: string;
  author: string | null;
  license: string | null;
  licenseUrl: string | null;
  sourceUrl: string;
}

function isValidHexBucket(h1: string, h2: string): boolean {
  return /^[0-9a-f]$/.test(h1) && /^[0-9a-f]{2}$/.test(h2) && h2[0] === h1;
}

function isSafeDecodedFilename(decoded: string): boolean {
  if (!decoded || decoded.length > 512) return false;
  if (decoded === '.' || decoded === '..') return false;
  if (decoded.includes('/') || decoded.includes('\\')) return false;
  if (CONTROL_CHARS_TEST_RE.test(decoded)) return false;
  if (decoded.trim() === '') return false;
  return true;
}

function normalizeFileKey(decodedName: string): string {
  return decodedName.trim().replace(/\s+/g, '_');
}

export function buildCanonicalFilePageUrl(fileKey: string): string {
  return `https://${COMMONS_SITE_HOST}/wiki/File:${encodeURIComponent(fileKey)}`;
}

/**
 * Parses Commons uploads and thumbnails on the exact upload and thumbnail hosts
 * using the same filename-key normalization as scripts/commons-credits.mjs.
 * Returns null for YouTube, private, data/blob, http, lookalike, or malformed URLs.
 */
export function parseCommonsUploadUrl(rawUrl: unknown): CommonsUploadInfo | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  // Check raw authority before URL normalizes :443. Skip unrelated data URLs cheaply.
  if (!/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//i.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password || parsed.port) return null;
  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname !== COMMONS_UPLOAD_HOST && parsed.hostname !== COMMONS_THUMB_HOST) return null;

  const segments = parsed.pathname.split('/');
  if (
    segments.length < 6 ||
    segments[0] !== '' ||
    segments[1] === undefined ||
    segments[1] !== 'wikipedia' ||
    segments[2] !== 'commons'
  ) {
    return null;
  }

  const rest = segments.slice(3);
  if (rest.some((seg) => !seg)) return null;

  let isThumb = false;
  let h1: string;
  let h2: string;
  let rawFilename: string;

  if (rest[0] === 'thumb') {
    isThumb = true;
    if (rest.length !== 5) return null;
    [, h1, h2, rawFilename] = rest;
    let decodedThumb: string;
    try {
      decodedThumb = decodeURIComponent(rest[4]);
    } catch {
      return null;
    }
    if (!isSafeDecodedFilename(decodedThumb)) return null;
  } else if (parsed.hostname === COMMONS_UPLOAD_HOST && rest.length === 3) {
    [h1, h2, rawFilename] = rest;
  } else {
    return null;
  }

  if (!isValidHexBucket(h1, h2)) return null;

  let decodedFilename: string;
  try {
    decodedFilename = decodeURIComponent(rawFilename);
  } catch {
    return null;
  }

  if (!isSafeDecodedFilename(decodedFilename)) return null;

  const fileKey = normalizeFileKey(decodedFilename);
  return {
    fileKey,
    sourceUrl: buildCanonicalFilePageUrl(fileKey),
    isThumb,
  };
}

/**
 * Strictly validates an external Wikimedia Commons file page URL.
 * Falls back to the canonical File: page for fallbackFileKey when omitted or invalid.
 */
export function sanitizeWikimediaFileUrl(rawUrl: unknown, fallbackFileKey?: string): string | null {
  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    const trimmed = rawUrl.trim();
    if (!CONTROL_CHARS_TEST_RE.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (
          parsed.protocol === 'https:' &&
          parsed.hostname === COMMONS_SITE_HOST &&
          !parsed.username &&
          !parsed.password &&
          !parsed.port &&
          !parsed.search &&
          parsed.pathname.startsWith('/wiki/File:')
        ) {
          const rawTitle = parsed.pathname.slice('/wiki/File:'.length);
          const decoded = decodeURIComponent(rawTitle);
          if (isSafeDecodedFilename(decoded)) {
            return buildCanonicalFilePageUrl(normalizeFileKey(decoded));
          }
        }
      } catch {
        // Fall through to canonical fallback if provided.
      }
    }
  }

  if (typeof fallbackFileKey === 'string' && isSafeDecodedFilename(fallbackFileKey)) {
    return buildCanonicalFilePageUrl(normalizeFileKey(fallbackFileKey));
  }
  return null;
}

/**
 * Strictly validates a Creative Commons license URL.
 * Only https://creativecommons.org/licenses/... and /publicdomain/... without
 * credentials, custom ports, query strings, fragments, or traversal are allowed.
 */
export function sanitizeLicenseUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHARS_TEST_RE.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname !== CC_HOST) return null;
  if (parsed.username || parsed.password || parsed.port || parsed.search) return null;
  if (!CC_PATH_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix))) return null;
  if (parsed.pathname.includes('..') || parsed.pathname.includes('\\')) return null;

  parsed.hash = '';
  return parsed.toString();
}

export function sanitizePlainText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(CONTROL_CHARS_STRIP_RE, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validates a single credit entry from /commons-credits.json.
 * Returns null if the entry is missing, malformed, or declares a non-free license.
 */
export function validateCreditRecord(raw: unknown, fallbackFileKey: string): CommonsCreditRecord | null {
  if (!isPlainObject(raw)) return null;

  const sourceUrl = sanitizeWikimediaFileUrl(raw.sourceUrl, fallbackFileKey);
  if (!sourceUrl) return null;

  const license = sanitizePlainText(raw.license);
  if (!license || NON_FREE_LICENSE_RE.test(license)) return null;

  const rawAuthor = sanitizePlainText(raw.author)?.replace(/^Unknown authorUnknown author\b/, 'Unknown author');
  const author =
    rawAuthor && !NON_AUTHOR_CREDIT_VALUES.has(rawAuthor.toLowerCase())
      ? rawAuthor
      : null;

  const licenseUrl = sanitizeLicenseUrl(raw.licenseUrl);

  return {
    author,
    license,
    licenseUrl,
    sourceUrl,
  };
}

/**
 * Resolves attribution for a media URL against loaded credits.
 * Returns null for non-Wikimedia URLs (YouTube, private, or unrelated hosts).
 * Never fakes author or license when a Wikimedia record is missing or invalid.
 */
export function resolveCommonsCredit(
  rawUrl: unknown,
  credits: CommonsCreditsMap | null | undefined,
): ResolvedCommonsCredit | null {
  const parsed = parseCommonsUploadUrl(rawUrl);
  if (!parsed) return null;

  if (credits && isPlainObject(credits) && Object.prototype.hasOwnProperty.call(credits, parsed.fileKey)) {
    const valid = validateCreditRecord(credits[parsed.fileKey], parsed.fileKey);
    if (valid) {
      return {
        status: 'credited',
        fileKey: parsed.fileKey,
        ...valid,
      };
    }
  }

  return {
    status: 'fallback',
    fileKey: parsed.fileKey,
    author: null,
    license: null,
    licenseUrl: null,
    sourceUrl: parsed.sourceUrl,
  };
}

/** Keep legacy attribution until the same author, license and link are displayed. */
export function commonsCaption(caption: string, credit: ResolvedCommonsCredit | null): string {
  // Previously imported captions may contain the duplicated Commons placeholder.
  caption = caption.replace(/ — Unknown authorUnknown author(?=(?: or not provided)?, Wikimedia Commons • )/, ' — Unknown author');
  if (credit?.status !== 'credited' || !credit.author || !credit.license) {
    return caption;
  }

  // Legacy captions and the catalog differ on the final slash of Creative Commons links.
  const displayedLink = credit.licenseUrl ?? (credit.license === 'Public domain' ? credit.sourceUrl : null);
  if (!displayedLink) return caption;
  const link = displayedLink.replace(/\/$/, '');
  const suffix = ` — ${credit.author}, Wikimedia Commons • ${credit.license} ${link}`;
  if (caption.endsWith(suffix)) return caption.slice(0, -suffix.length);
  if (caption.endsWith(suffix + '/')) return caption.slice(0, -suffix.length - 1);
  return caption;
}

function isSameOriginRelativePath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') && !CONTROL_CHARS_TEST_RE.test(path);
}

export interface CommonsCreditsLoader {
  load: () => Promise<CommonsCreditsMap | null>;
  getCached: () => CommonsCreditsMap | null | undefined;
  reset: () => void;
}

/**
 * Creates a lazy single-fetch loader for a same-origin credits JSON file.
 * Concurrent and subsequent callers reuse the same promise and never reject.
 */
export function createCommonsCreditsLoader(
  url: string = COMMONS_CREDITS_URL,
  fetchFn?: typeof fetch,
): CommonsCreditsLoader {
  let inflight: Promise<CommonsCreditsMap | null> | null = null;
  let hasResolved = false;
  let cached: CommonsCreditsMap | null = null;

  const load = (): Promise<CommonsCreditsMap | null> => {
    if (inflight) return inflight;

    inflight = (async () => {
      if (!isSameOriginRelativePath(url)) {
        hasResolved = true;
        cached = null;
        return null;
      }

      const impl = fetchFn ?? globalThis.fetch;
      if (typeof impl !== 'function') {
        hasResolved = true;
        cached = null;
        return null;
      }

      try {
        const response = await impl(url, { credentials: 'same-origin' });
        if (!response || !response.ok) {
          hasResolved = true;
          cached = null;
          return null;
        }
        const json: unknown = await response.json();
        if (!isPlainObject(json)) {
          hasResolved = true;
          cached = null;
          return null;
        }
        const safeMap: CommonsCreditsMap = Object.create(null);
        for (const key of Object.keys(json)) {
          if (isPlainObject(json[key])) {
            safeMap[key] = json[key];
          }
        }
        hasResolved = true;
        cached = safeMap;
        return safeMap;
      } catch {
        hasResolved = true;
        cached = null;
        return null;
      }
    })();

    return inflight;
  };

  return {
    load,
    getCached: () => (hasResolved ? cached : undefined),
    reset: () => {
      inflight = null;
      hasResolved = false;
      cached = null;
    },
  };
}

const defaultLoader = createCommonsCreditsLoader(COMMONS_CREDITS_URL);

export function loadCommonsCredits(): Promise<CommonsCreditsMap | null> {
  return defaultLoader.load();
}

export function getCachedCommonsCredits(): CommonsCreditsMap | null | undefined {
  return defaultLoader.getCached();
}

export function resetCommonsCreditsCache(): void {
  defaultLoader.reset();
}
