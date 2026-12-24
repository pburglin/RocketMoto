import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canonicalYouTubeUrl,
  extractYouTubeVideoId,
  isYouTubeUrl,
  normalizeMediaSource,
  youTubeEmbedUrl,
  youTubeThumbnailUrl,
} from '../src/lib/video.ts';
import { coverPhotoFor, photosFor } from '../src/lib/repository.ts';

const VALID_ID = 'dQw4w9WgXcQ';

test('extractYouTubeVideoId enforces strict HTTPS allowlist and exact 11-char IDs', () => {
  // Valid forms
  assert.equal(extractYouTubeVideoId(`https://www.youtube.com/watch?v=${VALID_ID}`), VALID_ID);
  assert.equal(extractYouTubeVideoId(`https://youtube.com/watch?v=${VALID_ID}&t=42s`), VALID_ID);
  assert.equal(extractYouTubeVideoId(`https://m.youtube.com/watch?v=${VALID_ID}`), VALID_ID);
  assert.equal(extractYouTubeVideoId(`https://www.youtube.com/shorts/${VALID_ID}`), VALID_ID);
  assert.equal(extractYouTubeVideoId(`https://www.youtube.com/embed/${VALID_ID}`), VALID_ID);
  assert.equal(extractYouTubeVideoId(`https://www.youtube-nocookie.com/embed/${VALID_ID}`), VALID_ID);
  assert.equal(extractYouTubeVideoId(`https://youtu.be/${VALID_ID}?si=abc`), VALID_ID);

  // Rejected forms
  assert.equal(extractYouTubeVideoId(`http://www.youtube.com/watch?v=${VALID_ID}`), null);
  assert.equal(extractYouTubeVideoId(`https://user:pass@www.youtube.com/watch?v=${VALID_ID}`), null);
  assert.equal(extractYouTubeVideoId(`https://youtube.com.evil.com/watch?v=${VALID_ID}`), null);
  assert.equal(extractYouTubeVideoId(`https://notyoutube.com/watch?v=${VALID_ID}`), null);
  assert.equal(extractYouTubeVideoId(`https://youtu.be/${VALID_ID}/extra`), null);
  assert.equal(extractYouTubeVideoId(`https://www.youtube-nocookie.com/watch?v=${VALID_ID}`), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=short'), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=tooLongVideoId123'), null);
  assert.equal(extractYouTubeVideoId('javascript:alert(1)'), null);

  assert.equal(canonicalYouTubeUrl(VALID_ID), `https://www.youtube.com/watch?v=${VALID_ID}`);
  assert.equal(isYouTubeUrl(`https://youtu.be/${VALID_ID}`), true);
  assert.equal(isYouTubeUrl('https://example.com/photo.jpg'), false);

  const embed = youTubeEmbedUrl(VALID_ID);
  assert.match(embed, /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.doesNotMatch(embed, /autoplay=1/i);
  assert.equal(youTubeThumbnailUrl(VALID_ID), `https://i.ytimg.com/vi/${VALID_ID}/hqdefault.jpg`);

  assert.deepEqual(normalizeMediaSource(`https://youtu.be/${VALID_ID}`), {
    kind: 'youtube',
    url: `https://www.youtube.com/watch?v=${VALID_ID}`,
    videoId: VALID_ID,
  });
  assert.deepEqual(normalizeMediaSource('https://example.com/ride.jpg'), {
    kind: 'photo',
    url: 'https://example.com/ride.jpg',
  });
});

test('coverPhotoFor skips YouTube videos and photosFor retains canonical video URLs', async () => {
  const rows = [
    { id: 'v1', photo_blob: null, photo_url: `https://youtu.be/${VALID_ID}`, caption: 'POV ride', created_at: '2025-01-01T00:00:00Z', order: 0 },
    { id: 'p1', photo_blob: null, photo_url: 'https://example.com/real.jpg', caption: 'Overlook', created_at: '2025-01-01T00:01:00Z', order: 1 },
  ];

  const makeClient = (data: typeof rows) => ({
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        limit() { return Promise.resolve({ data, error: null }); },
        range() { return Promise.resolve({ data, count: data.length, error: null }); },
      };
    },
  });

  const cover = await coverPhotoFor(makeClient(rows) as never, 'r1');
  assert.ok(cover);
  assert.equal(cover.url, 'https://example.com/real.jpg');
  assert.deepEqual(cover.candidates, ['https://example.com/real.jpg']);

  // Video-only route returns null so fallback illustration is used
  const videoOnlyCover = await coverPhotoFor(makeClient([rows[0]]) as never, 'r1');
  assert.equal(videoOnlyCover, null);

  // Gallery retains canonical YouTube URL
  const gallery = await photosFor(makeClient(rows) as never, 'r1');
  assert.equal(gallery.length, 2);
  assert.equal(gallery[0].url, `https://www.youtube.com/watch?v=${VALID_ID}`);
  assert.equal(gallery[1].url, 'https://example.com/real.jpg');
});

test('RouteImage, AppStore, PhotoLightbox, and RouteDetails wire YouTube safely with click-to-play nocookie embed', () => {
  const routeImage = readFileSync('src/components/RouteImage.tsx', 'utf8');
  assert.match(routeImage, /!isYouTubeUrl\(p\.url\)/);

  const store = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.match(store, /!isYouTubeUrl\(p\.url\)/);
  assert.match(store, /normalizeMediaSource\(url\)/);

  const lightbox = readFileSync('src/components/PhotoLightbox.tsx', 'utf8');
  assert.match(lightbox, /youTubeEmbedUrl\(videoId\)/);
  assert.match(lightbox, /setPlayingId\(null\)/);
  assert.match(lightbox, /Play YouTube video/);
  assert.doesNotMatch(lightbox, /autoplay=1/i);

  const details = readFileSync('src/pages/RouteDetails.tsx', 'utf8');
  assert.match(details, /gallery-video-badge/);
  assert.match(details, /Video unavailable/);
  assert.match(details, /Photos & Videos/);
});

test('RouteMap prevents _leaflet_pos unmount race during rapid navigation', () => {
  const map = readFileSync('src/components/RouteMap.tsx', 'utf8');
  assert.match(map, /fadeAnimation:\s*false/);
  assert.match(map, /zoomAnimation:\s*false/);
  assert.match(map, /markerZoomAnimation:\s*false/);
  assert.match(map, /animate:\s*false/);
  assert.match(map, /map\.stop\(\)/);
  // Refs cleared before map.remove()
  const refClearIdx = map.indexOf('mapRef.current = null;');
  const removeIdx = map.indexOf('map.remove();');
  assert.ok(refClearIdx > 0 && removeIdx > refClearIdx);
});

test('index.html and netlify.toml do not impose CSP blocking youtube-nocookie embeds', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.doesNotMatch(html, /Content-Security-Policy/i);
  const netlify = readFileSync('netlify.toml', 'utf8');
  assert.doesNotMatch(netlify, /Content-Security-Policy/i);
});
