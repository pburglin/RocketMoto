#!/usr/bin/env node
/**
 * Read-only live catalog reconciliation wrapper for RM-001.
 *
 * Fetches public same-origin JS bundles from https://rocketmoto.us, extracts
 * the public Supabase origin and public anon/publishable key strictly in
 * memory, validates the host and public role, and executes
 * scripts/catalog-reconcile.mjs via Node with read-only public GET access.
 *
 * Guarantees:
 * - Only GET requests to https://rocketmoto.us (HTML + same-origin JS) and the
 *   validated https://<project-ref>.supabase.co origin (inside child process).
 * - redirect: 'error' and 15s timeout on every HTTP request; bounded body sizes.
 * - Rejects sb_secret_ keys, non-anon JWT roles, mismatched project refs, and
 *   expired JWTs.
 * - Never writes keys to disk or passes them via CLI args.
 * - Redacts extracted key material and token-like patterns from all output.
 * - Never touches .env, rider records, or authenticated/write endpoints.
 *
 * Usage:
 *   node scripts/catalog-public.mjs [--out /tmp/rm24-catalog-reconcile-live.json] [--check-only]
 */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP_ORIGIN = 'https://rocketmoto.us';
const DEFAULT_OUT = '/tmp/rm24-catalog-reconcile-live.json';
const RECONCILE_SCRIPT = fileURLToPath(new URL('./catalog-reconcile.mjs', import.meta.url));

const MAX_HTML_BYTES = 512 * 1024;
const MAX_JS_BYTES = 5 * 1024 * 1024;
const MAX_JS_FILES = 12;
const REQUEST_TIMEOUT_MS = 15_000;

const SUPABASE_URL_RE = /https:\/\/[a-z0-9][a-z0-9-]{1,62}\.supabase\.co\b/gi;
const SUPABASE_HOST_RE = /^[a-z0-9][a-z0-9-]{1,62}\.supabase\.co$/i;
const PUBLISHABLE_KEY_RE = /\bsb_publishable_[A-Za-z0-9_-]{16,256}\b/g;
const PUBLISHABLE_KEY_EXACT_RE = /^sb_publishable_[A-Za-z0-9_-]{16,256}$/;
const SECRET_KEY_TEST_RE = /\bsb_secret_[A-Za-z0-9_-]{8,256}\b/;
const SECRET_KEY_RE = /\bsb_secret_[A-Za-z0-9_-]{8,256}\b/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const PROXY_URL_ENV_KEYS = [
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'https_proxy',
  'http_proxy',
];
const PROXY_ENV_KEYS = [
  ...PROXY_URL_ENV_KEYS,
  'NO_PROXY',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
];
const SAFE_ERROR_CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const PROXY_AUTH_URL_RE = /\b(https?:\/\/)([^\s/@]+@)/gi;

function parseArgs(argv) {
  const args = { out: DEFAULT_OUT, checkOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check-only') {
      args.checkOnly = true;
    } else if (arg === '--out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('Flag --out requires a file path.');
      }
      args.out = next;
      i += 1;
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }
  return args;
}

function getProxyRedactionValues(env = process.env) {
  const values = new Set();
  const add = (candidate, minLen = 4) => {
    if (typeof candidate === 'string' && candidate.length >= minLen) {
      values.add(candidate);
    }
  };

  for (const key of PROXY_ENV_KEYS) {
    if (!Object.hasOwn(env, key)) continue;
    const raw = env[key];
    if (typeof raw !== 'string' || raw.trim().length === 0) continue;
    add(raw);
    add(raw.trim());

    if (PROXY_URL_ENV_KEYS.includes(key)) {
      try {
        const parsed = new URL(raw.trim());
        add(parsed.href);
        add(parsed.origin);
        add(parsed.host);
        add(parsed.hostname);
        if (parsed.username && parsed.password) {
          add(`${parsed.username}:${parsed.password}`);
          try {
            add(decodeURIComponent(`${parsed.username}:${parsed.password}`));
          } catch {
            // ignore malformed percent-encoding
          }
        }
        if (parsed.password) {
          add(parsed.password, 6);
          try {
            add(decodeURIComponent(parsed.password), 6);
          } catch {
            // ignore malformed percent-encoding
          }
        }
      } catch {
        // Not a full URL; raw value was already added above.
      }
    }
  }

  return [...values].sort((a, b) => b.length - a.length);
}

function redactSecrets(text, exactSecrets = []) {
  let out = String(text ?? '');
  const sortedSecrets = [...new Set(exactSecrets.filter((s) => typeof s === 'string' && s.length > 0))]
    .sort((a, b) => b.length - a.length);
  for (const secret of sortedSecrets) {
    out = out.split(secret).join('[REDACTED]');
  }
  out = out.replace(PROXY_AUTH_URL_RE, '$1[REDACTED]@');
  out = out.replace(SECRET_KEY_RE, '[REDACTED_SECRET]');
  out = out.replace(PUBLISHABLE_KEY_RE, '[REDACTED_PUBLISHABLE]');
  out = out.replace(JWT_RE, '[REDACTED_JWT]');
  return out;
}

function extractSanitizedErrorCodes(err) {
  const codes = new Set();
  const seen = new Set();
  const queue = [err];
  let visited = 0;

  while (queue.length > 0 && visited < 16 && codes.size < 8) {
    const current = queue.shift();
    if (!current || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);
    visited += 1;

    if (typeof current.code === 'string' && SAFE_ERROR_CODE_RE.test(current.code)) {
      codes.add(current.code);
    } else if (
      typeof current.name === 'string' &&
      (current.name === 'TimeoutError' || current.name === 'AbortError')
    ) {
      codes.add(current.name);
    }

    if (current.cause && typeof current.cause === 'object') {
      queue.push(current.cause);
    }
    if (Array.isArray(current.errors)) {
      for (const nested of current.errors) {
        if (nested && typeof nested === 'object') {
          queue.push(nested);
        }
      }
    }
  }

  return [...codes];
}

function formatError(err, exactSecrets = []) {
  const message = err?.message ? String(err.message) : String(err ?? 'Unknown error');
  const codes = extractSanitizedErrorCodes(err);
  const text = codes.length > 0 ? `${message} (codes=${codes.join(',')})` : message;
  return redactSecrets(text, exactSecrets);
}

async function readTextBounded(response, maxBytes, label) {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error(`${label} exceeded max allowed size (${maxBytes} bytes).`);
    }
  }
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`${label} exceeded max allowed size (${maxBytes} bytes).`);
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`${label} exceeded max allowed size (${maxBytes} bytes).`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total).toString('utf8');
}

async function fetchSameOriginText(urlString, accept, expectedTypes, maxBytes, label) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    throw new Error(`Invalid URL for ${label}.`);
  }
  if (parsed.protocol !== 'https:' || parsed.origin !== APP_ORIGIN) {
    throw new Error(`Blocked cross-origin request for ${label}.`);
  }

  let res;
  try {
    res = await fetch(parsed, {
      method: 'GET',
      headers: { Accept: accept },
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err?.message ? String(err.message) : String(err ?? 'Unknown error');
    throw new Error(`GET ${label} failed: ${message}`, { cause: err });
  }
  if (!res.ok) {
    throw new Error(`GET ${label} failed: HTTP ${res.status}`);
  }
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!expectedTypes.some((t) => contentType.includes(t))) {
    throw new Error(`Unexpected content-type for ${label}: ${contentType || 'missing'}`);
  }
  return readTextBounded(res, maxBytes, label);
}

function toSameOriginJsUrl(rawRef, baseUrl = `${APP_ORIGIN}/`) {
  if (!rawRef) return null;
  const trimmed = rawRef.trim();
  if (!trimmed || /^data:|^javascript:|^blob:/i.test(trimmed)) return null;
  let resolved;
  try {
    resolved = new URL(trimmed, baseUrl);
  } catch {
    return null;
  }
  if (resolved.protocol !== 'https:' || resolved.origin !== APP_ORIGIN) return null;
  if (!/\.m?js$/i.test(resolved.pathname)) return null;
  resolved.search = '';
  resolved.hash = '';
  return resolved.toString();
}

function extractSameOriginJsRefs(html) {
  const ordered = [];
  const seen = new Set();
  const add = (raw) => {
    const normalized = toSameOriginJsUrl(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      ordered.push(normalized);
    }
  };

  // Prioritize <script ... src="..."> tags (Vite entry bundle lives here).
  const scriptTagRe = /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))[^>]*>/gi;
  let match;
  while ((match = scriptTagRe.exec(html)) !== null) {
    add(match[1] ?? match[2] ?? match[3]);
  }

  // Also include <link rel="modulepreload" ... href="..."> chunks.
  const linkTagRe = /<link\b[^>]*>/gi;
  while ((match = linkTagRe.exec(html)) !== null) {
    const tag = match[0];
    if (!/\brel\s*=\s*(?:"[^"]*\bmodulepreload\b[^"]*"|'[^']*\bmodulepreload\b[^']*'|modulepreload\b)/i.test(tag)) {
      continue;
    }
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))/i);
    if (hrefMatch) add(hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3]);
  }

  return ordered;
}

function extractChunkJsRefs(jsText, currentUrl) {
  const refs = [];
  const seen = new Set();
  const patterns = [
    /["'](\/assets\/[A-Za-z0-9_.-]+\.m?js)["']/g,
    /["'](\.\/[A-Za-z0-9_.-]+\.m?js)["']/g,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(jsText)) !== null) {
      const url = toSameOriginJsUrl(match[1], currentUrl);
      if (url && !seen.has(url)) {
        seen.add(url);
        refs.push(url);
      }
    }
  }
  return refs;
}

function validateSupabaseOrigin(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== 'https:' ||
    !SUPABASE_HOST_RE.test(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    (parsed.pathname && parsed.pathname !== '/') ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }
  return parsed.origin;
}

function validateAnonJwt(token, allowedOrigins) {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) return { ok: false, reason: 'malformed_jwt' };
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'invalid_jwt_payload' };
  }
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'invalid_jwt_payload' };
  if (payload.role === 'service_role' || payload.role === 'supabase_admin') {
    throw new Error('Refusing privileged Supabase JWT role found in same-origin JS.');
  }
  if (payload.role !== 'anon') return { ok: false, reason: 'non_anon_role' };

  const validIss =
    payload.iss === 'supabase' ||
    (typeof payload.iss === 'string' &&
      allowedOrigins.some((origin) => payload.iss === `${origin}/auth/v1`));
  if (!validIss) return { ok: false, reason: 'unexpected_issuer' };

  if (typeof payload.ref === 'string') {
    const matchedOrigin = allowedOrigins.find(
      (origin) => new URL(origin).hostname.split('.')[0].toLowerCase() === payload.ref.toLowerCase(),
    );
    if (!matchedOrigin) return { ok: false, reason: 'ref_host_mismatch' };
  }

  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
    return { ok: false, reason: 'expired_jwt' };
  }

  return { ok: true, keyType: 'anon_jwt' };
}

function extractPublicConfigFromBundles(bundles) {
  const origins = new Set();
  const publishableKeys = new Set();
  const anonJwtKeys = new Set();

  for (const text of bundles) {
    if (SECRET_KEY_TEST_RE.test(text)) {
      throw new Error('Refusing Supabase secret key material found in same-origin JS.');
    }
    const urlMatches = text.match(SUPABASE_URL_RE) ?? [];
    for (const candidate of urlMatches) {
      const origin = validateSupabaseOrigin(candidate);
      if (origin) origins.add(origin);
    }
  }

  if (origins.size === 0) {
    throw new Error('No validated https://<project-ref>.supabase.co origin found in same-origin JS.');
  }
  if (origins.size > 1) {
    throw new Error(`Ambiguous Supabase origins found in same-origin JS (count=${origins.size}).`);
  }

  const supabaseOrigin = [...origins][0];

  for (const text of bundles) {
    const pubMatches = text.match(PUBLISHABLE_KEY_RE) ?? [];
    for (const candidate of pubMatches) {
      if (PUBLISHABLE_KEY_EXACT_RE.test(candidate)) {
        publishableKeys.add(candidate);
      }
    }

    const jwtMatches = text.match(JWT_RE) ?? [];
    for (const candidate of jwtMatches) {
      const check = validateAnonJwt(candidate, [supabaseOrigin]);
      if (check.ok) {
        anonJwtKeys.add(candidate);
      }
    }
  }

  const validKeys = [
    ...[...publishableKeys].map((key) => ({ key, keyType: 'publishable' })),
    ...[...anonJwtKeys].map((key) => ({ key, keyType: 'anon_jwt' })),
  ];

  if (validKeys.length === 0) {
    throw new Error('No validated public anon or publishable Supabase key found in same-origin JS.');
  }
  if (validKeys.length > 1) {
    throw new Error(`Ambiguous public Supabase keys found in same-origin JS (count=${validKeys.length}).`);
  }

  return {
    supabaseOrigin,
    anonKey: validKeys[0].key,
    keyType: validKeys[0].keyType,
  };
}

async function discoverPublicConfig() {
  const html = await fetchSameOriginText(
    `${APP_ORIGIN}/`,
    'text/html',
    ['text/html'],
    MAX_HTML_BYTES,
    `${APP_ORIGIN}/`,
  );

  const queue = extractSameOriginJsRefs(html);
  if (queue.length === 0) {
    throw new Error('No same-origin JS script references found on https://rocketmoto.us/.');
  }

  const visited = new Set();
  const fetchedBundles = [];
  let config = null;

  while (queue.length > 0 && visited.size < MAX_JS_FILES) {
    const jsUrl = queue.shift();
    if (!jsUrl || visited.has(jsUrl)) continue;
    visited.add(jsUrl);

    const pathname = new URL(jsUrl).pathname;
    const jsText = await fetchSameOriginText(
      jsUrl,
      'application/javascript,text/javascript,*/*;q=0.1',
      ['javascript', 'ecmascript'],
      MAX_JS_BYTES,
      pathname,
    );
    fetchedBundles.push(jsText);

    try {
      config = extractPublicConfigFromBundles(fetchedBundles);
      break;
    } catch (err) {
      // Only continue crawling if config has not been uniquely found yet.
      if (/^(Ambiguous|Refusing) /.test(err.message)) {
        throw err;
      }
    }

    for (const nextRef of extractChunkJsRefs(jsText, jsUrl)) {
      if (!visited.has(nextRef) && !queue.includes(nextRef) && visited.size + queue.length < MAX_JS_FILES * 2) {
        queue.push(nextRef);
      }
    }
  }

  if (!config) {
    config = extractPublicConfigFromBundles(fetchedBundles);
  }

  return { ...config, scriptsInspected: visited.size };
}

function buildChildEnv(config, parentEnv = process.env) {
  const childEnv = {
    PATH: parentEnv.PATH ?? '',
    HOME: parentEnv.HOME ?? '',
    TMPDIR: parentEnv.TMPDIR ?? '/tmp',
    VITE_SUPABASE_URL: config.supabaseOrigin,
    VITE_SUPABASE_ANON_KEY: config.anonKey,
  };

  for (const key of PROXY_ENV_KEYS) {
    if (!Object.hasOwn(parentEnv, key)) continue;
    const value = parentEnv[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      childEnv[key] = value;
    }
  }

  const hasProxyUrl = PROXY_URL_ENV_KEYS.some(
    (key) => typeof childEnv[key] === 'string' && childEnv[key].length > 0,
  );
  if (
    parentEnv.NODE_USE_ENV_PROXY === '1' ||
    (hasProxyUrl && parentEnv.NODE_USE_ENV_PROXY === undefined)
  ) {
    childEnv.NODE_USE_ENV_PROXY = '1';
  }

  return childEnv;
}

function runReconcileChild(config, outPath) {
  return new Promise((resolve) => {
    const childEnv = buildChildEnv(config, process.env);

    const child = spawn(
      process.execPath,
      [RECONCILE_SCRIPT, '--out', outPath],
      {
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    const secrets = [config.anonKey, ...getProxyRedactionValues(process.env)];
    let stdoutBuf = '';
    let stderrBuf = '';

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      process.stderr.write(`${formatError(err, secrets)}\n`);
      resolve(1);
    });

    child.on('close', (code, signal) => {
      if (stdoutBuf) process.stdout.write(redactSecrets(stdoutBuf, secrets));
      if (stderrBuf) process.stderr.write(redactSecrets(stderrBuf, secrets));
      if (code === null && signal && SAFE_ERROR_CODE_RE.test(signal)) {
        process.stderr.write(`Child process terminated (signal=${signal})\n`);
      }
      resolve(code ?? 1);
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = await discoverPublicConfig();
  const host = new URL(config.supabaseOrigin).hostname;
  console.log(
    `Validated public config from ${APP_ORIGIN} (scriptsInspected=${config.scriptsInspected}, supabaseHost=${host}, keyType=${config.keyType}, key=[REDACTED])`,
  );

  if (args.checkOnly) {
    return;
  }

  const exitCode = await runReconcileChild(config, args.out);
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.error(formatError(err, getProxyRedactionValues(process.env)));
  process.exit(1);
});
