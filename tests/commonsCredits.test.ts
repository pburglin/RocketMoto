import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMONS_API_ENDPOINT,
  MAX_BATCH_SIZE,
  MIN_THROTTLE_MS,
  USER_AGENT,
  buildCreditsReport,
  chunkArray,
  normalizeExtMetadata,
  parseArgs,
  parseCommonsUploadUrl,
  sanitizeLicenseUrl,
  sanitizeWikimediaFileUrl,
  stripHtmlToPlainText,
  toDeterministicCompactJson,
} from '../scripts/commons-credits.mjs';

test('parseCommonsUploadUrl parses canonical and thumbnail URLs with escaped titles', () => {
  const canonical = parseCommonsUploadUrl(
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/Sedona_Red_Rock.jpg',
  );
  assert.deepEqual(canonical, {
    ok: true,
    fileKey: 'Sedona_Red_Rock.jpg',
    title: 'File:Sedona_Red_Rock.jpg',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Sedona_Red_Rock.jpg',
    isThumb: false,
  });

  const thumb = parseCommonsUploadUrl(
    'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3c/Caf%C3%A9_%282024%29%20Pass.jpg/1280px-Caf%C3%A9_%282024%29%20Pass.jpg',
  );
  assert.deepEqual(thumb, {
    ok: true,
    fileKey: 'Café_(2024)_Pass.jpg',
    title: 'File:Café_(2024)_Pass.jpg',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Caf%C3%A9_(2024)_Pass.jpg',
    isThumb: true,
  });
});

test('parseCommonsUploadUrl rejects unsupported, non-https, and malformed URLs', () => {
  assert.equal(
    parseCommonsUploadUrl('http://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg').code,
    'unsupported_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://upload.wikimedia.org/wikipedia/en/a/ab/Test.jpg').code,
    'unsupported_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://example.com/wikipedia/commons/a/ab/Test.jpg').code,
    'unsupported_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://upload.wikimedia.org/wikipedia/commons/archive/a/ab/Test.jpg').code,
    'unsupported_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://upload.wikimedia.org/wikipedia/commons/a/bc/Test.jpg').code,
    'malformed_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Bad%ZZ.jpg').code,
    'malformed_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/..%2Fsecret.jpg').code,
    'malformed_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://user:pass@upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg').code,
    'malformed_url',
  );
  assert.equal(
    parseCommonsUploadUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Test.jpg/800px-Test.jpg/extra').code,
    'malformed_url',
  );
  assert.equal(parseCommonsUploadUrl(42).code, 'malformed_url');
});

test('stripHtmlToPlainText removes markup, dangerous blocks, and single-decodes entities', () => {
  assert.equal(
    stripHtmlToPlainText('<a href="https://commons.wikimedia.org/wiki/User:Rider">Jane Doe</a>'),
    'Jane Doe',
  );
  assert.equal(
    stripHtmlToPlainText('Alice<script>alert(1)</script>Bob<style>.a{color:red}</style>'),
    'Alice Bob',
  );
  assert.equal(
    stripHtmlToPlainText('<!-- hidden --><span title="a>b">John &amp; Jane</span><br/>2025'),
    'John & Jane 2025',
  );
  assert.equal(
    stripHtmlToPlainText('&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;'),
    '&lt;script&gt;alert(1)&lt;/script&gt;',
  );
  assert.equal(
    stripHtmlToPlainText('Author <unclosed tag'),
    'Author',
  );
});

test('sanitizeWikimediaFileUrl and sanitizeLicenseUrl only allow safe Wikimedia and CC links', () => {
  assert.equal(
    sanitizeWikimediaFileUrl(
      'http://commons.wikimedia.org/wiki/File:Road_View.jpg',
      'Road_View.jpg',
    ),
    'https://commons.wikimedia.org/wiki/File:Road_View.jpg',
  );
  assert.equal(
    sanitizeWikimediaFileUrl('https://evil.example/wiki/File:Road_View.jpg', 'Road_View.jpg'),
    'https://commons.wikimedia.org/wiki/File:Road_View.jpg',
  );
  assert.equal(
    sanitizeLicenseUrl('http://creativecommons.org/licenses/by-sa/4.0/'),
    'https://creativecommons.org/licenses/by-sa/4.0/',
  );
  assert.equal(
    sanitizeLicenseUrl('https://creativecommons.org/publicdomain/zero/1.0/'),
    'https://creativecommons.org/publicdomain/zero/1.0/',
  );
  assert.equal(
    sanitizeLicenseUrl('https://creativecommons.org.evil.example/licenses/by/4.0/'),
    null,
  );
  assert.equal(
    sanitizeLicenseUrl('https://creativecommons.org/licenses/by/4.0/?redirect=evil'),
    null,
  );
  assert.equal(sanitizeLicenseUrl('javascript:alert(1)'), null);
});

test('normalizeExtMetadata handles CC-BY-SA, CC0/PD special cases, and rejects missing/invented credits', () => {
  const ccBySa = normalizeExtMetadata(
    'Pass_Photo.jpg',
    {
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Pass_Photo.jpg',
      extmetadata: {
        Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Rider">Alex Rider</a>' },
        LicenseShortName: { value: 'CC BY-SA 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' },
      },
    },
    'https://commons.wikimedia.org/wiki/File:Pass_Photo.jpg',
  );
  assert.equal(ccBySa.ok, true);
  assert.deepEqual(ccBySa.credit, {
    author: 'Alex Rider',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Pass_Photo.jpg',
  });

  const cc0NoAuthor = normalizeExtMetadata(
    'Open_Road.jpg',
    {
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Open_Road.jpg',
      extmetadata: {
        LicenseShortName: { value: 'CC0' },
        LicenseUrl: { value: 'https://creativecommons.org/publicdomain/zero/1.0/' },
      },
    },
    'https://commons.wikimedia.org/wiki/File:Open_Road.jpg',
  );
  assert.equal(cc0NoAuthor.ok, true);
  assert.deepEqual(cc0NoAuthor.credit, {
    author: null,
    license: 'CC0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Open_Road.jpg',
  });

  const pdNoUrl = normalizeExtMetadata(
    'Historic_Map.jpg',
    {
      extmetadata: {
        Artist: { value: 'Own work' },
        LicenseShortName: { value: 'Public domain' },
      },
    },
    'https://commons.wikimedia.org/wiki/File:Historic_Map.jpg',
  );
  assert.equal(pdNoUrl.ok, true);
  assert.deepEqual(pdNoUrl.credit, {
    author: null,
    license: 'Public domain',
    licenseUrl: null,
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Historic_Map.jpg',
  });

  const missingAuthor = normalizeExtMetadata(
    'Needs_Author.jpg',
    {
      extmetadata: {
        Artist: { value: 'Own work' },
        LicenseShortName: { value: 'CC BY 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' },
      },
    },
    'https://commons.wikimedia.org/wiki/File:Needs_Author.jpg',
  );
  assert.equal(missingAuthor.ok, false);
  assert.equal(missingAuthor.issues[0].code, 'missing_author');

  const unsafeLicenseUrl = normalizeExtMetadata(
    'Unsafe_License.jpg',
    {
      extmetadata: {
        Artist: { value: 'Jane Doe' },
        LicenseShortName: { value: 'CC BY 4.0' },
        LicenseUrl: { value: 'https://evil.example/by/4.0' },
      },
    },
    'https://commons.wikimedia.org/wiki/File:Unsafe_License.jpg',
  );
  assert.equal(unsafeLicenseUrl.ok, false);
  assert.ok(unsafeLicenseUrl.issues.some((i) => i.code === 'unsafe_license_url'));
  assert.ok(unsafeLicenseUrl.issues.some((i) => i.code === 'missing_license_url'));

  const nonFree = normalizeExtMetadata(
    'Fair_Use.jpg',
    {
      extmetadata: {
        Artist: { value: 'Jane Doe' },
        LicenseShortName: { value: 'Fair use' },
      },
    },
    'https://commons.wikimedia.org/wiki/File:Fair_Use.jpg',
  );
  assert.equal(nonFree.ok, false);
  assert.equal(nonFree.issues[0].code, 'unsupported_license');
});

test('buildCreditsReport is offline by default and never performs network calls', async () => {
  let called = false;
  const { credits, issuesReport } = await buildCreditsReport(
    [
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/Alpha.jpg',
      'https://example.com/not-commons.jpg',
    ],
    {
      fetchFn: async () => {
        called = true;
        throw new Error('Must not fetch in offline mode');
      },
    },
  );

  assert.equal(called, false);
  assert.deepEqual(credits, {});
  assert.equal(issuesReport.mode, 'offline');
  assert.equal(issuesReport.totalInputs, 2);
  assert.equal(issuesReport.uniqueFiles, 1);
  assert.equal(issuesReport.resolvedCount, 0);
  assert.equal(issuesReport.issueCount, 2);
  assert.ok(issuesReport.issues.some((i) => i.code === 'offline_metadata_unavailable'));
  assert.ok(issuesReport.issues.some((i) => i.code === 'unsupported_url'));
});

test('buildCreditsReport --live batches <=25, throttles 1s, sends required UA, and emits deterministic compact JSON', async () => {
  assert.equal(MAX_BATCH_SIZE, 25);
  assert.equal(MIN_THROTTLE_MS, 1000);
  assert.equal(chunkArray(Array.from({ length: 27 }, (_, i) => i)).map((c) => c.length).join(','), '25,2');

  const urls = Array.from({ length: 27 }, (_, i) => {
    const id = String(27 - i).padStart(2, '0');
    return `https://upload.wikimedia.org/wikipedia/commons/a/ab/Photo_${id}.jpg`;
  });
  // Add a duplicate thumb URL for Photo_01.jpg to confirm deduplication before batching.
  urls.push('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Photo_01.jpg/800px-Photo_01.jpg');

  const requests = [];
  const sleeps = [];

  const { credits, issuesReport } = await buildCreditsReport(urls, {
    live: true,
    sleepFn: async (ms) => {
      sleeps.push(ms);
    },
    fetchFn: async (url, init) => {
      requests.push({ url, headers: init?.headers });
      const parsed = new URL(url);
      assert.equal(`${parsed.origin}${parsed.pathname}`, COMMONS_API_ENDPOINT);
      assert.equal(init?.headers?.['User-Agent'], USER_AGENT);
      const titles = (parsed.searchParams.get('titles') ?? '').split('|');
      assert.ok(titles.length <= 25);

      const pages = titles.map((title) => {
        if (title === 'File:Photo_27.jpg') {
          return { title: 'File:Photo 27.jpg', missing: true };
        }
        return {
          title: title.replace(/_/g, ' '),
          imageinfo: [
            {
              descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`.replace('%3A', ':'),
              extmetadata: {
                Artist: { value: '<b>Commons Photographer</b>' },
                LicenseShortName: { value: 'CC BY 4.0' },
                LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' },
              },
            },
          ],
        };
      });

      return {
        ok: true,
        status: 200,
        json: async () => ({ query: { pages } }),
      };
    },
  });

  assert.equal(requests.length, 2);
  assert.deepEqual(sleeps, [1000]);
  assert.equal(issuesReport.mode, 'live');
  assert.equal(issuesReport.totalInputs, 28);
  assert.equal(issuesReport.uniqueFiles, 27);
  assert.equal(issuesReport.resolvedCount, 26);
  assert.equal(issuesReport.issueCount, 1);
  assert.equal(issuesReport.issues[0].code, 'missing_file');
  assert.equal(issuesReport.issues[0].fileKey, 'Photo_27.jpg');

  const compact = toDeterministicCompactJson(credits);
  assert.equal(compact.includes('\n  '), false);
  const keys = Object.keys(JSON.parse(compact));
  assert.equal(keys[0], 'Photo_01.jpg');
  assert.equal(keys[keys.length - 1], 'Photo_26.jpg');
});

test('parseArgs enforces CLI contract and defaults issues path', () => {
  const parsed = parseArgs(['--input', 'urls.json', '--out', 'credits.json', '--live']);
  assert.deepEqual(parsed, {
    input: 'urls.json',
    out: 'credits.json',
    issues: 'credits.json.issues.json',
    live: true,
    help: false,
  });

  assert.throws(() => parseArgs(['--input', 'urls.json']), /--out/);
  assert.throws(() => parseArgs(['--out', 'credits.json']), /--input/);
  assert.throws(() => parseArgs(['--input', 'urls.json', '--out', 'credits.json', '--extra']), /Unknown/);
});

test('Artist removes only the paired trailing Wikimedia talk and uploads controls', () => {
  const wiki = 'https://en.wikipedia.org/wiki/';
  const name = `<a href="${wiki}User:TransporterMan" class="extiw" title="w:User:TransporterMan">TransporterMan</a>`;
  const actions = `(<a href="${wiki}User_talk:TransporterMan" class="extiw" title="w:User talk:TransporterMan">talk</a>) (<a href="${wiki}Special:ListFiles/TransporterMan" class="extiw" title="w:Special:ListFiles/TransporterMan">Uploads</a>)`;
  const sourceUrl = 'https://commons.wikimedia.org/wiki/File:Bisbee_panorama_2009.JPG';
  const licenseUrl = 'https://creativecommons.org/licenses/by-sa/3.0';
  const credit = (artist: string) => normalizeExtMetadata('Bisbee_panorama_2009.JPG', {
    extmetadata: {
      Artist: { value: artist },
      LicenseShortName: { value: 'CC BY-SA 3.0' },
      LicenseUrl: { value: licenseUrl },
    },
  }, sourceUrl).credit;
  assert.deepEqual(credit(`${name} ${actions}`), {
    author: 'TransporterMan', license: 'CC BY-SA 3.0', licenseUrl, sourceUrl,
  });
  assert.equal(credit(`Alice &amp; ${name} ${actions}`)?.author, 'Alice & TransporterMan');
  for (const suffix of [
    '(talk) (Uploads)',
    actions.replaceAll('en.wikipedia.org', 'commons.wikimedia.org.example.org'),
    actions.replace('ListFiles/TransporterMan', 'ListFiles/Alice'),
    actions.replace('>talk<', '>Jane<'),
    actions.replace('User_talk:', 'User:'),
    actions + ' &amp; Bob',
  ]) {
    assert.equal(credit(`${name} ${suffix}`)?.author, stripHtmlToPlainText(`${name} ${suffix}`));
  }
});

test('Commons duplicate unknown author placeholder is collapsed during import', () => {
  const result = normalizeExtMetadata('House.jpg', { extmetadata: {
    Artist: { value: '<span>Unknown author</span><span>Unknown author</span>' },
    LicenseShortName: { value: 'Public domain' },
  } }, 'https://commons.wikimedia.org/wiki/File:House.jpg');
  assert.equal(result.credit?.author, 'Unknown author');
});
