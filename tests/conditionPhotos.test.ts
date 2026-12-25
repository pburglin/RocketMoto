import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const CONDITION_PHOTOS_PATH = path.join(ROOT, 'src', 'components', 'ConditionPhotos.tsx');
const PANEL_PATH = path.join(ROOT, 'src', 'components', 'RouteConditionsPanel.tsx');
const MODERATION_PATH = path.join(ROOT, 'src', 'pages', 'Moderation.tsx');
const MIGRATION_PATH = path.join(ROOT, 'supabase', 'migrations', '20261224000300_route_conditions.sql');

const conditionPhotosSrc = fs.readFileSync(CONDITION_PHOTOS_PATH, 'utf8');
const panelSrc = fs.readFileSync(PANEL_PATH, 'utf8');
const moderationSrc = fs.readFileSync(MODERATION_PATH, 'utf8');
const migrationSrc = fs.readFileSync(MIGRATION_PATH, 'utf8');

function extractRegex(source: string, constName: string): RegExp {
  const m = source.match(new RegExp(`export\\s+const\\s+${constName}\\s*=\\s*\\/(.+)\\/([gimsuy]*);`));
  assert.ok(m, `Expected exported regex constant ${constName}`);
  return new RegExp(m[1], m[2]);
}

const httpsPhotoRe = extractRegex(conditionPhotosSrc, 'CONDITION_HTTPS_PHOTO_RE');
const dataImageRe = extractRegex(conditionPhotosSrc, 'CONDITION_DATA_IMAGE_RE');

function isValidConditionPhoto(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return httpsPhotoRe.test(trimmed) || dataImageRe.test(trimmed);
}

test('ConditionPhotos validation regexes match database migration route_conditions_photos_valid', () => {
  assert.match(migrationSrc, /v_url ~\* '\^https:\/\/\\S\+\$'/);
  assert.match(
    migrationSrc,
    /v_url ~\* '\^data:image\/\(png\|jpe\?g\|gif\|webp\|avif\);base64,\[a-z0-9\+\/=\\s\]\+\$'/,
  );

  // Valid HTTPS URLs
  assert.equal(isValidConditionPhoto('https://example.com/photo.jpg'), true);
  assert.equal(isValidConditionPhoto('https://cdn.example.org/r/1.webp?w=800&q=80'), true);
  assert.equal(isValidConditionPhoto('  https://example.com/trimmed.png  '), true);

  // Valid base64 data:image URLs (all 5 DB-accepted formats)
  for (const mime of ['png', 'jpeg', 'jpg', 'gif', 'webp', 'avif']) {
    assert.equal(isValidConditionPhoto(`data:image/${mime};base64,iVBORw0KGgo=`), true, `expected ${mime} accepted`);
  }

  // Rejected URLs (must match DB constraints strictly)
  const rejected = [
    '',
    '   ',
    'http://example.com/insecure.jpg',
    'https://example.com/has space.jpg',
    'blob:https://rocketmoto.us/1234-5678',
    'javascript:alert(1)',
    '/yarnell.webp',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:text/html;base64,PGh0bWw+',
    'data:image/png;base64,',
    '/9j/' + 'A'.repeat(40),
    null,
    undefined,
    42,
  ];
  for (const bad of rejected) {
    assert.equal(isValidConditionPhoto(bad), false, `expected rejected: ${String(bad)}`);
  }
});

test('ConditionPhotos preserves up to five images and rejects failed/oversized encoding', () => {
  assert.match(conditionPhotosSrc, /MAX_CONDITION_PHOTOS/);
  assert.match(conditionPhotosSrc, /export const MAX_CONDITION_PHOTO_FILE_BYTES = 6 \* 1024 \* 1024;/);
  assert.match(conditionPhotosSrc, /export const MAX_CONDITION_ENCODED_DATA_URL_BYTES = 2 \* 1024 \* 1024;/);
  assert.match(conditionPhotosSrc, /export function filterConditionPhotoUrls/);
  assert.match(conditionPhotosSrc, /export function validateEncodedConditionPhotoDataUrl/);
  assert.match(conditionPhotosSrc, /if \(trimmed\.length > maxBytes\)/);
  assert.match(conditionPhotosSrc, /if \(!isConditionDataPhotoUrl\(trimmed\)\)/);
});

test('ConditionPhotos opens accessible in-page dialog with Close, Escape, focus return, and no referrer', () => {
  assert.match(conditionPhotosSrc, /<dialog\b/);
  assert.match(conditionPhotosSrc, /dialog\.showModal\(\)/);
  assert.match(conditionPhotosSrc, /onCancel=\{\(e\) => \{\s*e\.preventDefault\(\);\s*closeDialog\(\);/);
  assert.match(conditionPhotosSrc, /if \(e\.target === e\.currentTarget\) closeDialog\(\);/);
  assert.match(conditionPhotosSrc, /aria-label="Close enlarged photo"/);
  assert.match(conditionPhotosSrc, /aria-labelledby=\{headingId\}/);
  assert.match(conditionPhotosSrc, /dialog\.close\(\)/);
  assert.match(conditionPhotosSrc, /opener\.focus\(\)/);

  // Every img and external anchor must set referrerPolicy="no-referrer"
  const imgTags = conditionPhotosSrc.match(/<img[\s\S]*?\/>/g) ?? [];
  assert.ok(imgTags.length >= 2, 'Expected thumbnail and enlarged img tags');
  for (const tag of imgTags) {
    assert.match(tag, /referrerPolicy="no-referrer"/);
  }

  // Only HTTPS URLs may have an external open-original anchor (never data: URLs)
  assert.match(
    conditionPhotosSrc,
    /isConditionHttpsPhotoUrl\(activeItem\.url\)\s*&&\s*\([\s\S]*?<a[\s\S]*?rel="noopener noreferrer"[\s\S]*?referrerPolicy="no-referrer"/,
  );
  // Thumbnail trigger is a button, not a top-level anchor
  assert.doesNotMatch(conditionPhotosSrc, /<a[^>]*href=\{item\.url\}/);
  // Moderation opt-in support for remote HTTPS photos
  assert.match(conditionPhotosSrc, /requireOptIn && isExternal && !loadedUrls\[item\.url\]/);
});

test('RouteConditionsPanel fixes stuck file input, rejects raw fallback, validates photos, and leaves clock wiring untouched', () => {
  assert.match(panelSrc, /ConditionPhotoGallery/);
  assert.doesNotMatch(panelSrc, /<a[^>]*href=\{url\}/);

  // File input resets immediately so the same file can be reselected
  assert.match(panelSrc, /const input = e\.currentTarget;\s*const file = input\.files\?\.\[0\];\s*input\.value = '';/);

  // Failed canvas context rejects instead of falling back to raw uncompressed reader.result
  assert.doesNotMatch(panelSrc, /reader\.result as string/);
  assert.match(panelSrc, /if \(!ctx\)\s*\{\s*setFormError\(/);
  assert.match(panelSrc, /validateEncodedConditionPhotoDataUrl\(compressed\)/);
  assert.match(panelSrc, /reader\.onerror/);

  // Draft submission validates against DB-aligned HTTPS/data URL rules
  assert.match(panelSrc, /filterConditionPhotoUrls\(photoUrls, MAX_CONDITION_PHOTOS\)/);

  // Clock wiring unchanged
  assert.match(panelSrc, /const nowMs = Date\.now\(\);/);
});

test('Moderation uses shared ConditionPhotoGallery with opt-in HTTPS preview and no top-level data URL links', () => {
  assert.match(moderationSrc, /ConditionPhotoGallery/);
  assert.match(moderationSrc, /requireOptIn/);
  assert.doesNotMatch(moderationSrc, /function ConditionPhotoPreview/);
  assert.doesNotMatch(moderationSrc, /<a[^>]*href=\{url\}/);
});
