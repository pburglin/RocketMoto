#!/usr/bin/env node
/**
 * Wikimedia Commons photo attribution utility for RM-001 and RM-002.
 *
 * Offline by default (zero network requests). Pass --live to query the public
 * Wikimedia Commons API for imageinfo extmetadata in throttled batches.
 *
 * CLI contract:
 *   node scripts/commons-credits.mjs \
 *     --input <urls.json> \
 *     --out <credits.json> \
 *     [--issues <issues.json>] \
 *     [--live]
 *   node scripts/commons-credits.mjs --help
 *
 * Inputs:
 *   --input   Required. Path to a JSON file containing a JSON array of public
 *             Commons upload or thumb.wikimedia.org thumbnail URLs. No other
 *             input source (stdin, env, credentials) is accepted.
 *   --out     Required. Path to write deterministic compact JSON keyed by
 *             decoded file name (spaces normalized to underscores) with values:
 *             { author, license, licenseUrl, sourceUrl }.
 *   --issues  Optional. Path to write deterministic compact JSON listing
 *             unsupported, missing, malformed, or offline items. Defaults to
 *             "<out>.issues.json" when omitted.
 *   --live    Optional. Opt-in flag enabling requests to
 *             https://commons.wikimedia.org/w/api.php (action=query,
 *             prop=imageinfo, iiprop=extmetadata|url) in batches <= 25 with a
 *             1000 ms throttle between requests and User-Agent:
 *             RocketMoto/2.0 (https://rocketmoto.us) catalog-review
 */

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMONS_API_ENDPOINT = 'https://commons.wikimedia.org/w/api.php';
const COMMONS_UPLOAD_HOST = 'upload.wikimedia.org';
const COMMONS_THUMB_HOST = 'thumb.wikimedia.org';
const COMMONS_SITE_HOST = 'commons.wikimedia.org';
const CC_HOST = 'creativecommons.org';
const USER_AGENT = 'RocketMoto/2.0 (https://rocketmoto.us) catalog-review';
const MAX_BATCH_SIZE = 25;
const MIN_THROTTLE_MS = 1000;
const MAX_INPUT_PREVIEW = 300;

const DROP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'svg',
  'iframe',
  'object',
  'embed',
  'template',
]);

const BREAK_TAGS = new Set([
  'br',
  'p',
  'div',
  'li',
  'tr',
  'td',
  'th',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

const NAMED_ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
  ['copy', '\u00a9'],
  ['reg', '\u00ae'],
  ['trade', '\u2122'],
  ['ndash', '\u2013'],
  ['mdash', '\u2014'],
  ['times', '\u00d7'],
]);

const CC_PATH_PREFIXES = ['/licenses/', '/publicdomain/'];

const NON_AUTHOR_CREDIT_VALUES = new Set([
  'own work',
  'self-made',
  'self made',
  'original work',
]);

const NON_FREE_LICENSE_RE = /\b(fair\s*use|non-?free|copyrighted|all\s*rights\s*reserved)\b/i;
const CC0_RE = /\bcc0\b|\bcc-?zero\b|creative\s+commons\s+zero/i;
const PUBLIC_DOMAIN_RE = /\bpublic\s+domain\b|^pd(?:m|-[a-z0-9-]+)?$|\bcc-pd\b/i;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

const USAGE_TEXT = [
  'Usage:',
  '  node scripts/commons-credits.mjs --input <urls.json> --out <credits.json> [--issues <issues.json>] [--live]',
  '',
  'Options:',
  '  --input <path>   Required. JSON file containing an array of public Wikimedia upload URLs.',
  '  --out <path>     Required. Output path for deterministic compact attribution JSON.',
  '  --issues <path>  Optional. Output path for issues JSON (default: <out>.issues.json).',
  '  --live           Optional. Enable live commons.wikimedia.org/w/api.php requests (batches <= 25, 1s throttle).',
  '  --help, -h       Show this help text and exit.',
].join('\n');

function compareCodeUnits(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function cleanPreview(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(CONTROL_CHARS_RE, ' ').trim();
  if (!text) return '';
  return text.length > MAX_INPUT_PREVIEW ? `${text.slice(0, MAX_INPUT_PREVIEW)}...` : text;
}

function decodeHtmlEntitiesOnce(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const numStr = isHex ? body.slice(2) : body.slice(1);
      const cp = Number.parseInt(numStr, isHex ? 16 : 10);
      if (
        !Number.isFinite(cp) ||
        cp < 0x20 ||
        cp > 0x10ffff ||
        (cp >= 0x7f && cp <= 0x9f) ||
        (cp >= 0xd800 && cp <= 0xdfff)
      ) {
        return '';
      }
      return String.fromCodePoint(cp);
    }
    const lower = body.toLowerCase();
    return NAMED_ENTITIES.has(lower) ? NAMED_ENTITIES.get(lower) : match;
  });
}

function stripHtmlToPlainText(input) {
  if (typeof input !== 'string' || !input) return '';

  const len = input.length;
  let out = '';
  let i = 0;
  let skipTagName = null;

  while (i < len) {
    if (skipTagName !== null) {
      if (input[i] === '<' && input[i + 1] === '/') {
        let j = i + 2;
        while (j < len && /[a-zA-Z0-9:-]/.test(input[j])) j += 1;
        const closeName = input.slice(i + 2, j).toLowerCase();
        if (closeName === skipTagName) {
          while (j < len && /\s/.test(input[j])) j += 1;
          if (j < len && input[j] === '>') {
            skipTagName = null;
            out += ' ';
            i = j + 1;
            continue;
          }
        }
      }
      i += 1;
      continue;
    }

    if (input[i] === '<') {
      if (input.startsWith('<!--', i)) {
        const endComment = input.indexOf('-->', i + 4);
        if (endComment === -1) break;
        i = endComment + 3;
        continue;
      }

      let j = i + 1;
      const isClosing = input[j] === '/';
      if (isClosing) j += 1;

      const nameStart = j;
      while (j < len && /[a-zA-Z0-9:-]/.test(input[j])) j += 1;
      const tagName = input.slice(nameStart, j).toLowerCase();

      if (!tagName) {
        // Unrecognized/stray '<': drop until next '>' or end to prevent raw markup leaks.
        const endBracket = input.indexOf('>', i + 1);
        if (endBracket === -1) break;
        i = endBracket + 1;
        continue;
      }

      let quote = null;
      while (j < len) {
        const ch = input[j];
        if (quote !== null) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          break;
        }
        j += 1;
      }

      if (j >= len) {
        // Unclosed tag at EOF: drop remainder safely.
        break;
      }

      let k = j - 1;
      while (k > nameStart && /\s/.test(input[k])) k -= 1;
      const isSelfClosing = !isClosing && input[k] === '/';

      if (!isClosing && !isSelfClosing && DROP_CONTENT_TAGS.has(tagName)) {
        skipTagName = tagName;
      } else if (BREAK_TAGS.has(tagName)) {
        out += ' ';
      }

      i = j + 1;
      continue;
    }

    out += input[i];
    i += 1;
  }

  const decoded = decodeHtmlEntitiesOnce(out);
  return decoded
    .replace(/\u00a0/g, ' ')
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidHexBucket(h1, h2) {
  return (
    /^[0-9a-f]$/.test(h1) &&
    /^[0-9a-f]{2}$/.test(h2) &&
    h2[0] === h1
  );
}

function isSafeDecodedFilename(decoded) {
  if (!decoded || decoded.length > 512) return false;
  if (decoded === '.' || decoded === '..') return false;
  if (decoded.includes('/') || decoded.includes('\\')) return false;
  if (CONTROL_CHARS_RE.test(decoded)) return false;
  CONTROL_CHARS_RE.lastIndex = 0;
  if (decoded.trim() === '') return false;
  return true;
}

function normalizeFileKey(decodedName) {
  return decodedName.trim().replace(/\s+/g, '_');
}

function buildCanonicalFilePageUrl(fileKey) {
  return `https://${COMMONS_SITE_HOST}/wiki/File:${encodeURIComponent(fileKey)}`;
}

function parseCommonsUploadUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return { ok: false, code: 'malformed_url', message: 'URL entry must be a string.' };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, code: 'malformed_url', message: 'URL entry is empty.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: 'malformed_url', message: 'Invalid URL syntax.' };
  }

  if (parsed.username || parsed.password || parsed.port) {
    return {
      ok: false,
      code: 'malformed_url',
      message: 'URL must not include credentials or a custom port.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'unsupported_url',
      message: 'Only https:// Wikimedia Commons upload URLs are supported.',
    };
  }

  if (parsed.hostname !== COMMONS_UPLOAD_HOST && parsed.hostname !== COMMONS_THUMB_HOST) {
    return {
      ok: false,
      code: 'unsupported_url',
      message: `Unsupported host "${parsed.hostname}"; expected ${COMMONS_UPLOAD_HOST} or ${COMMONS_THUMB_HOST}.`,
    };
  }

  // URL normalizes an explicit :443 away. Check the original authority too.
  if (!trimmed.toLowerCase().startsWith(`https://${parsed.hostname}/`)) {
    return { ok: false, code: 'malformed_url', message: 'Expected the exact HTTPS authority without a port.' };
  }

  const segments = parsed.pathname.split('/');
  // Expected leading empty segment + ['wikipedia', 'commons', ...]
  if (segments.length < 6 || segments[0] !== '' || segments[1] !== 'wikipedia' || segments[2] !== 'commons') {
    return {
      ok: false,
      code: 'unsupported_url',
      message: 'URL path is not under /wikipedia/commons/.',
    };
  }

  const rest = segments.slice(3);
  if (rest.some((seg) => !seg)) {
    return {
      ok: false,
      code: 'malformed_url',
      message: 'URL path contains empty segments.',
    };
  }

  let isThumb = false;
  let h1;
  let h2;
  let rawFilename;

  if (rest[0] === 'thumb') {
    isThumb = true;
    if (rest.length !== 5) {
      return {
        ok: false,
        code: 'malformed_url',
        message: 'Malformed Wikimedia Commons thumbnail path.',
      };
    }
    [, h1, h2, rawFilename] = rest;
    let decodedThumb;
    try {
      decodedThumb = decodeURIComponent(rest[4]);
    } catch {
      return {
        ok: false,
        code: 'malformed_url',
        message: 'Thumbnail segment contains invalid percent-encoding.',
      };
    }
    if (!isSafeDecodedFilename(decodedThumb)) {
      return {
        ok: false,
        code: 'malformed_url',
        message: 'Thumbnail segment contains unsafe characters.',
      };
    }
  } else if (parsed.hostname === COMMONS_UPLOAD_HOST && rest.length === 3) {
    [h1, h2, rawFilename] = rest;
  } else {
    return {
      ok: false,
      code: 'unsupported_url',
      message: 'Unsupported Wikimedia Commons path layout (only canonical files and thumbs are supported).',
    };
  }

  if (!isValidHexBucket(h1, h2)) {
    return {
      ok: false,
      code: 'malformed_url',
      message: 'Invalid Wikimedia Commons hash directory prefix.',
    };
  }

  let decodedFilename;
  try {
    decodedFilename = decodeURIComponent(rawFilename);
  } catch {
    return {
      ok: false,
      code: 'malformed_url',
      message: 'Filename contains invalid percent-encoding.',
    };
  }

  if (!isSafeDecodedFilename(decodedFilename)) {
    return {
      ok: false,
      code: 'malformed_url',
      message: 'Decoded filename contains unsafe characters or traversal.',
    };
  }

  const fileKey = normalizeFileKey(decodedFilename);
  return {
    ok: true,
    fileKey,
    title: `File:${fileKey}`,
    sourceUrl: buildCanonicalFilePageUrl(fileKey),
    isThumb,
  };
}

function sanitizeWikimediaFileUrl(rawUrl, fallbackFileKey) {
  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    let candidate = rawUrl.trim();
    if (candidate.startsWith('//')) {
      candidate = `https:${candidate}`;
    }
    try {
      const parsed = new URL(candidate);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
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

  if (typeof fallbackFileKey === 'string' && fallbackFileKey) {
    return buildCanonicalFilePageUrl(fallbackFileKey);
  }
  return null;
}

function sanitizeLicenseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;

  let candidate = rawUrl.trim();
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.hostname !== CC_HOST) return null;
  if (parsed.username || parsed.password || parsed.port || parsed.search) return null;
  if (!CC_PATH_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix))) return null;
  if (parsed.pathname.includes('..') || parsed.pathname.includes('\\')) return null;

  parsed.protocol = 'https:';
  parsed.hash = '';
  return parsed.toString();
}

// Imported Wikipedia credits can end with paired account controls. Require
// both labels and the same Wikimedia host and username before removing them.
const ARTIST_ACTIONS = /\(<a\s+href=["']((?:https:)?\/\/(?:[a-z0-9-]+\.wikipedia\.org|commons\.wikimedia\.org)\/wiki\/)User_talk:([^"'<>/?#]+)["'][^<>]*>talk<\/a>\)\s*\(<a\s+href=["']\1Special:ListFiles\/\2["'][^<>]*>Uploads<\/a>\)\s*$/;

function extractMetaText(extmetadata, field) {
  const raw = extmetadata?.[field]?.value;
  if (typeof raw !== 'string') return '';
  return stripHtmlToPlainText(field === 'Artist' ? raw.replace(ARTIST_ACTIONS, '') : raw);
}

function isCc0License(licenseText, licenseCode, licenseUrl) {
  if (CC0_RE.test(licenseText) || CC0_RE.test(licenseCode)) return true;
  if (typeof licenseUrl === 'string' && licenseUrl.includes('/publicdomain/zero/')) return true;
  return false;
}

function isPublicDomainLicense(licenseText, licenseCode, licenseUrl) {
  if (PUBLIC_DOMAIN_RE.test(licenseText) || PUBLIC_DOMAIN_RE.test(licenseCode)) return true;
  if (typeof licenseUrl === 'string' && licenseUrl.includes('/publicdomain/mark/')) return true;
  return false;
}

function normalizeExtMetadata(fileKey, imageInfo, sourceFallbackUrl) {
  const issues = [];
  if (!imageInfo || typeof imageInfo !== 'object') {
    return {
      ok: false,
      credit: null,
      issues: [{ code: 'missing_file', fileKey, message: 'No imageinfo returned by Commons API.' }],
    };
  }

  const ext = imageInfo.extmetadata && typeof imageInfo.extmetadata === 'object'
    ? imageInfo.extmetadata
    : {};

  const sourceUrl = sanitizeWikimediaFileUrl(imageInfo.descriptionurl, fileKey) || sourceFallbackUrl;
  if (!sourceUrl) {
    return {
      ok: false,
      credit: null,
      issues: [{ code: 'unsafe_source_url', fileKey, message: 'No safe Wikimedia Commons file page URL.' }],
    };
  }

  const artistText = extractMetaText(ext, 'Artist');
  const attributionText = extractMetaText(ext, 'Attribution');
  // Commons sometimes emits the same translated placeholder twice.
  const rawAuthor = (artistText || attributionText)?.replace(/^Unknown authorUnknown author\b/, 'Unknown author');
  const author =
    rawAuthor && !NON_AUTHOR_CREDIT_VALUES.has(rawAuthor.toLowerCase())
      ? rawAuthor
      : null;

  const shortLicense = extractMetaText(ext, 'LicenseShortName');
  const usageTerms = extractMetaText(ext, 'UsageTerms');
  const licenseCode = extractMetaText(ext, 'License');
  const license = shortLicense || usageTerms || '';

  if (!license) {
    return {
      ok: false,
      credit: null,
      issues: [{ code: 'missing_license', fileKey, message: 'Missing LicenseShortName and UsageTerms metadata.' }],
    };
  }

  if (NON_FREE_LICENSE_RE.test(license)) {
    return {
      ok: false,
      credit: null,
      issues: [{ code: 'unsupported_license', fileKey, message: `Unsupported non-free license: "${license}".` }],
    };
  }

  const rawLicenseUrl = extractMetaText(ext, 'LicenseUrl');
  const licenseUrl = sanitizeLicenseUrl(rawLicenseUrl);
  const cc0 = isCc0License(license, licenseCode, licenseUrl);
  const pd = isPublicDomainLicense(license, licenseCode, licenseUrl);

  if (rawLicenseUrl && !licenseUrl) {
    issues.push({
      code: 'unsafe_license_url',
      fileKey,
      message: 'Dropped non-Creative Commons or unsafe LicenseUrl.',
    });
  }

  if (!cc0 && !pd) {
    if (!licenseUrl) {
      return {
        ok: false,
        credit: null,
        issues: [
          ...issues,
          {
            code: 'missing_license_url',
            fileKey,
            message: 'Missing or unsafe Creative Commons license URL for attribution-required license.',
          },
        ],
      };
    }
    if (!author) {
      return {
        ok: false,
        credit: null,
        issues: [
          ...issues,
          {
            code: 'missing_author',
            fileKey,
            message: 'Missing author metadata for attribution-required license.',
          },
        ],
      };
    }
  }

  return {
    ok: true,
    credit: {
      author,
      license,
      licenseUrl,
      sourceUrl,
    },
    issues,
  };
}

function chunkArray(items, maxSize = MAX_BATCH_SIZE) {
  const size = Math.max(1, Math.min(maxSize, MAX_BATCH_SIZE));
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function buildCommonsApiUrl(titles) {
  const url = new URL(COMMONS_API_ENDPOINT);
  url.searchParams.set('action', 'query');
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');
  url.searchParams.set('prop', 'imageinfo');
  url.searchParams.set('iiprop', 'extmetadata|url');
  url.searchParams.set(
    'iiextmetadatafilter',
    'Artist|Attribution|Credit|LicenseShortName|UsageTerms|LicenseUrl|License',
  );
  url.searchParams.set('titles', titles.join('|'));
  return url.toString();
}

function sortRecordKeys(record) {
  const sorted = {};
  for (const key of Object.keys(record).sort(compareCodeUnits)) {
    sorted[key] = record[key];
  }
  return sorted;
}

function sortIssues(issues) {
  return [...issues].sort((a, b) => {
    const keyCmp = compareCodeUnits(a.fileKey ?? '', b.fileKey ?? '');
    if (keyCmp !== 0) return keyCmp;
    const idxCmp = (a.index ?? -1) - (b.index ?? -1);
    if (idxCmp !== 0) return idxCmp;
    const codeCmp = compareCodeUnits(a.code ?? '', b.code ?? '');
    if (codeCmp !== 0) return codeCmp;
    return compareCodeUnits(a.message ?? '', b.message ?? '');
  });
}

function toDeterministicCompactJson(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return `${JSON.stringify(sortRecordKeys(value))}\n`;
  }
  return `${JSON.stringify(value)}\n`;
}

function defaultSleep(ms) {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

async function buildCreditsReport(urls, options = {}) {
  if (!Array.isArray(urls)) {
    throw new TypeError('Input must be a JSON array of Wikimedia Commons upload URLs.');
  }

  const live = Boolean(options.live);
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const throttleMs = typeof options.throttleMs === 'number' && options.throttleMs >= MIN_THROTTLE_MS
    ? options.throttleMs
    : MIN_THROTTLE_MS;
  const batchSize = typeof options.batchSize === 'number'
    ? Math.max(1, Math.min(Math.floor(options.batchSize), MAX_BATCH_SIZE))
    : MAX_BATCH_SIZE;

  const issues = [];
  const entriesByKey = new Map();

  for (let index = 0; index < urls.length; index += 1) {
    const raw = urls[index];
    const parsed = parseCommonsUploadUrl(raw);
    if (!parsed.ok) {
      issues.push({
        code: parsed.code,
        fileKey: null,
        index,
        input: cleanPreview(raw),
        message: parsed.message,
      });
      continue;
    }

    if (!entriesByKey.has(parsed.fileKey)) {
      entriesByKey.set(parsed.fileKey, {
        ...parsed,
        index,
        input: cleanPreview(raw),
      });
    }
  }

  const uniqueEntries = [...entriesByKey.values()];
  const creditsUnsorted = {};

  if (!live) {
    for (const entry of uniqueEntries) {
      issues.push({
        code: 'offline_metadata_unavailable',
        fileKey: entry.fileKey,
        index: entry.index,
        input: entry.input,
        message: 'Metadata fetch skipped in offline mode; pass --live to query Commons API.',
      });
    }
  } else {
    if (typeof fetchFn !== 'function') {
      throw new Error('Live mode requires a fetch implementation.');
    }

    const batches = chunkArray(uniqueEntries, batchSize);
    for (let batchIdx = 0; batchIdx < batches.length; batchIdx += 1) {
      if (batchIdx > 0) {
        await sleepFn(throttleMs);
      }

      const batch = batches[batchIdx];
      const apiUrl = buildCommonsApiUrl(batch.map((entry) => entry.title));

      let payload;
      try {
        const response = await fetchFn(apiUrl, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
          },
        });
        if (!response || !response.ok) {
          const status = response ? response.status : 'unknown';
          for (const entry of batch) {
            issues.push({
              code: 'api_error',
              fileKey: entry.fileKey,
              index: entry.index,
              input: entry.input,
              message: `Commons API request failed with HTTP status ${status}.`,
            });
          }
          continue;
        }
        payload = await response.json();
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'network error';
        for (const entry of batch) {
          issues.push({
            code: 'api_error',
            fileKey: entry.fileKey,
            index: entry.index,
            input: entry.input,
            message: `Commons API request failed: ${cleanPreview(reason)}.`,
          });
        }
        continue;
      }

      const normalizedMap = new Map();
      const normalizedList = Array.isArray(payload?.query?.normalized)
        ? payload.query.normalized
        : [];
      for (const pair of normalizedList) {
        if (typeof pair?.from === 'string' && typeof pair?.to === 'string') {
          normalizedMap.set(pair.from, pair.to);
        }
      }

      const pagesByTitle = new Map();
      const pages = Array.isArray(payload?.query?.pages) ? payload.query.pages : [];
      for (const page of pages) {
        if (typeof page?.title === 'string') {
          pagesByTitle.set(page.title, page);
          pagesByTitle.set(page.title.replace(/\s+/g, '_'), page);
        }
      }

      for (const entry of batch) {
        const normalizedTitle = normalizedMap.get(entry.title) ?? entry.title;
        const page =
          pagesByTitle.get(normalizedTitle) ||
          pagesByTitle.get(normalizedTitle.replace(/\s+/g, '_')) ||
          pagesByTitle.get(entry.title) ||
          pagesByTitle.get(entry.title.replace(/\s+/g, '_'));

        if (!page || page.missing) {
          issues.push({
            code: 'missing_file',
            fileKey: entry.fileKey,
            index: entry.index,
            input: entry.input,
            message: 'File was not found on Wikimedia Commons.',
          });
          continue;
        }

        const imageInfo = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
        const result = normalizeExtMetadata(entry.fileKey, imageInfo, entry.sourceUrl);
        for (const subIssue of result.issues) {
          issues.push({
            ...subIssue,
            index: entry.index,
            input: entry.input,
          });
        }
        if (result.ok && result.credit) {
          creditsUnsorted[entry.fileKey] = result.credit;
        }
      }
    }
  }

  const credits = sortRecordKeys(creditsUnsorted);
  const sortedIssues = sortIssues(issues);

  return {
    credits,
    issuesReport: {
      mode: live ? 'live' : 'offline',
      totalInputs: urls.length,
      uniqueFiles: uniqueEntries.length,
      resolvedCount: Object.keys(credits).length,
      issueCount: sortedIssues.length,
      issues: sortedIssues,
    },
  };
}

function parseArgs(argv) {
  const args = {
    input: null,
    out: null,
    issues: null,
    live: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--live') {
      args.live = true;
    } else if (token === '--input') {
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        throw new Error('Missing value for --input.');
      }
      args.input = val;
      i += 1;
    } else if (token === '--out') {
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        throw new Error('Missing value for --out.');
      }
      args.out = val;
      i += 1;
    } else if (token === '--issues') {
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        throw new Error('Missing value for --issues.');
      }
      args.issues = val;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  if (!args.help) {
    if (!args.input) {
      throw new Error('Missing required argument: --input <urls.json>');
    }
    if (!args.out) {
      throw new Error('Missing required argument: --out <credits.json>');
    }
    if (!args.issues) {
      args.issues = `${args.out}.issues.json`;
    }
  }

  return args;
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(USAGE_TEXT);
    return;
  }

  if (!existsSync(args.input)) {
    throw new Error(`Input file not found: ${args.input}`);
  }

  const rawText = readFileSync(args.input, 'utf8');
  let parsedInput;
  try {
    parsedInput = JSON.parse(rawText);
  } catch {
    throw new Error(`Input file is not valid JSON: ${args.input}`);
  }

  if (!Array.isArray(parsedInput)) {
    throw new Error('Input JSON must be an array of public Wikimedia upload URLs.');
  }

  const { credits, issuesReport } = await buildCreditsReport(parsedInput, {
    live: args.live,
  });

  writeFileSync(args.out, toDeterministicCompactJson(credits), 'utf8');
  writeFileSync(args.issues, `${JSON.stringify(issuesReport)}\n`, 'utf8');

  console.log(
    `Wrote ${args.out} and ${args.issues} (mode=${issuesReport.mode}, inputs=${issuesReport.totalInputs}, unique=${issuesReport.uniqueFiles}, resolved=${issuesReport.resolvedCount}, issues=${issuesReport.issueCount})`,
  );
}

function isDirectExecution(metaUrl) {
  if (typeof process.argv[1] !== 'string' || !process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(metaUrl);
  }
}

export {
  COMMONS_API_ENDPOINT,
  MAX_BATCH_SIZE,
  MIN_THROTTLE_MS,
  USER_AGENT,
  buildCommonsApiUrl,
  buildCreditsReport,
  chunkArray,
  normalizeExtMetadata,
  parseArgs,
  parseCommonsUploadUrl,
  sanitizeLicenseUrl,
  sanitizeWikimediaFileUrl,
  stripHtmlToPlainText,
  toDeterministicCompactJson,
};

if (isDirectExecution(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
