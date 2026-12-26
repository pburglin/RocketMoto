import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMONS_CREDITS_URL,
  commonsCaption,
  createCommonsCreditsLoader,
  parseCommonsUploadUrl,
  resolveCommonsCredit,
  sanitizeLicenseUrl,
  sanitizeWikimediaFileUrl,
  validateCreditRecord,
} from '../src/lib/commonsCredit.ts';

test('parseCommonsUploadUrl matches canonical and thumbnail Commons URLs', () => {
  const full = parseCommonsUploadUrl(
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/Route%2066%20Arizona.jpg',
  );
  assert.deepEqual(full, {
    fileKey: 'Route_66_Arizona.jpg',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Route_66_Arizona.jpg',
    isThumb: false,
  });

  const thumb = parseCommonsUploadUrl(
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Route%2066%20Arizona.jpg/1280px-Route_66_Arizona.jpg',
  );
  assert.deepEqual(thumb, {
    fileKey: 'Route_66_Arizona.jpg',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Route_66_Arizona.jpg',
    isThumb: true,
  });
});

test('parseCommonsUploadUrl rejects YouTube, private, http, lookalike, and malformed URLs', () => {
  const rejected = [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://example.supabase.co/storage/v1/object/sign/photos/a.jpg?token=secret',
    'https://example.com/photo.jpg',
    'data:image/jpeg;base64,/9j/4AAQ',
    'blob:https://rocketmoto.us/1234',
    'http://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg',
    'https://upload.wikimedia.org.evil.com/wikipedia/commons/a/ab/Example.jpg',
    'https://user:pass@upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg',
    'https://upload.wikimedia.org:443/wikipedia/commons/a/ab/Example.jpg',
    'https://upload.wikimedia.org:8443/wikipedia/commons/a/ab/Example.jpg',
    'https://upload.wikimedia.org/wikipedia/en/a/ab/Example.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/a/bc/Example.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/..',
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/foo%2Fbar.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/%E0%A4%A.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Example.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/a//ab/Example.jpg',
    '',
    null,
  ];

  for (const url of rejected) {
    assert.equal(parseCommonsUploadUrl(url), null, `expected reject for ${String(url)}`);
  }
});

test('sanitizeWikimediaFileUrl and sanitizeLicenseUrl strictly validate external links', () => {
  assert.equal(
    sanitizeWikimediaFileUrl('https://commons.wikimedia.org/wiki/File:My Photo.jpg', 'Fallback.jpg'),
    'https://commons.wikimedia.org/wiki/File:My_Photo.jpg',
  );
  assert.equal(
    sanitizeWikimediaFileUrl('https://evil.example/wiki/File:My_Photo.jpg', 'Fallback.jpg'),
    'https://commons.wikimedia.org/wiki/File:Fallback.jpg',
  );
  assert.equal(
    sanitizeWikimediaFileUrl('javascript:alert(1)', 'Fallback.jpg'),
    'https://commons.wikimedia.org/wiki/File:Fallback.jpg',
  );
  assert.equal(
    sanitizeWikimediaFileUrl('http://commons.wikimedia.org/wiki/File:My_Photo.jpg', 'Fallback.jpg'),
    'https://commons.wikimedia.org/wiki/File:Fallback.jpg',
  );

  assert.equal(
    sanitizeLicenseUrl('https://creativecommons.org/licenses/by-sa/4.0/#summary'),
    'https://creativecommons.org/licenses/by-sa/4.0/',
  );
  assert.equal(
    sanitizeLicenseUrl('https://creativecommons.org/publicdomain/zero/1.0/'),
    'https://creativecommons.org/publicdomain/zero/1.0/',
  );
  assert.equal(sanitizeLicenseUrl('http://creativecommons.org/licenses/by/4.0/'), null);
  assert.equal(sanitizeLicenseUrl('https://creativecommons.org/other/path'), null);
  assert.equal(sanitizeLicenseUrl('https://creativecommons.org/licenses/../secret'), null);
  assert.equal(sanitizeLicenseUrl('https://creativecommons.org/licenses/by/4.0/?x=1'), null);
  assert.equal(sanitizeLicenseUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeLicenseUrl('https://evil.example/licenses/by/4.0/'), null);
});

test('validateCreditRecord sanitizes text, drops unsafe links, and rejects non-free licenses', () => {
  const valid = validateCreditRecord(
    {
      author: '  Jane\u202eRider  ',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Arizona_Pass.jpg',
    },
    'Arizona_Pass.jpg',
  );
  assert.deepEqual(valid, {
    author: 'Jane Rider',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Arizona_Pass.jpg',
  });

  const droppedUnsafeLicenseUrl = validateCreditRecord(
    {
      author: 'Own work',
      license: 'CC0',
      licenseUrl: 'javascript:alert(1)',
      sourceUrl: 'https://evil.example/foo',
    },
    'Arizona_Pass.jpg',
  );
  assert.deepEqual(droppedUnsafeLicenseUrl, {
    author: null,
    license: 'CC0',
    licenseUrl: null,
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Arizona_Pass.jpg',
  });

  assert.equal(
    validateCreditRecord(
      { author: 'Someone', license: 'Fair use', licenseUrl: null, sourceUrl: null },
      'Arizona_Pass.jpg',
    ),
    null,
  );
});

test('resolveCommonsCredit returns fallback for missing records and null for non-Wikimedia URLs', () => {
  const url = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Missing_File.jpg';
  assert.deepEqual(resolveCommonsCredit(url, {}), {
    status: 'fallback',
    fileKey: 'Missing_File.jpg',
    author: null,
    license: null,
    licenseUrl: null,
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Missing_File.jpg',
  });

  const protoUrl = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/toString';
  assert.deepEqual(resolveCommonsCredit(protoUrl, {}), {
    status: 'fallback',
    fileKey: 'toString',
    author: null,
    license: null,
    licenseUrl: null,
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:toString',
  });

  assert.equal(resolveCommonsCredit('https://youtu.be/dQw4w9WgXcQ', {}), null);
  assert.equal(resolveCommonsCredit('https://example.com/image.jpg', {}), null);
});

test('createCommonsCreditsLoader reuses one lazy same-origin fetch and handles errors safely', async () => {
  let calls = 0;
  let lastInit: RequestInit | undefined;
  const loader = createCommonsCreditsLoader(COMMONS_CREDITS_URL, async (_input, init) => {
    calls += 1;
    lastInit = init;
    return {
      ok: true,
      json: async () => ({
        'Route_66_Arizona.jpg': {
          author: 'Alex Rider',
          license: 'CC BY 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
          sourceUrl: 'https://commons.wikimedia.org/wiki/File:Route_66_Arizona.jpg',
        },
      }),
    } as Response;
  });

  assert.equal(loader.getCached(), undefined);
  const [a, b] = await Promise.all([loader.load(), loader.load()]);
  const c = await loader.load();
  assert.equal(calls, 1);
  assert.equal(lastInit?.credentials, 'same-origin');
  assert.equal(a, b);
  assert.equal(b, c);
  assert.equal(loader.getCached(), a);

  const failingLoader = createCommonsCreditsLoader(COMMONS_CREDITS_URL, async () => {
    throw new Error('offline');
  });
  assert.equal(await failingLoader.load(), null);
  assert.equal(failingLoader.getCached(), null);

  let badUrlCalls = 0;
  const badUrlLoader = createCommonsCreditsLoader('//evil.example/commons-credits.json', async () => {
    badUrlCalls += 1;
    return { ok: true, json: async () => ({}) } as Response;
  });
  assert.equal(await badUrlLoader.load(), null);
  assert.equal(badUrlCalls, 0);
});

test('every bundled Commons credit resolves to its file page and preserves supplied license links', () => {
  const credits = JSON.parse(readFileSync('public/commons-credits.json', 'utf8'));
  assert.ok(Object.keys(credits).length > 0);
  for (const fileKey of Object.keys(credits)) {
    const encoded = encodeURIComponent(fileKey);
    const credit = resolveCommonsCredit(`https://upload.wikimedia.org/wikipedia/commons/a/ab/${encoded}`, credits);
    assert.equal(credit?.status, 'credited', fileKey);
    assert.equal(credit.sourceUrl, `https://commons.wikimedia.org/wiki/File:${encoded}`);
    assert.equal(sanitizeWikimediaFileUrl(credits[fileKey].sourceUrl), credit.sourceUrl);
    assert.equal(credit.licenseUrl, credits[fileKey].licenseUrl, fileKey);
  }
});

test('runtime and catalog parsers accept only Commons thumbnails on thumb.wikimedia.org', async () => {
  const { parseCommonsUploadUrl: parseCatalog } = await import('../scripts/commons-credits.mjs');
  const fileKey = 'Big_Cottonwood_Canyon_9-26-21.jpg';
  const path = `/wikipedia/commons/thumb/4/46/${fileKey}/1280px-${fileKey}`;
  const url = 'https://thumb.wikimedia.org' + path;
  const expected = { fileKey, sourceUrl: `https://commons.wikimedia.org/wiki/File:${fileKey}`, isThumb: true };
  assert.deepEqual(parseCommonsUploadUrl(url), expected);
  assert.deepEqual(parseCatalog(url), { ...expected, ok: true, title: `File:${fileKey}` });
  for (const invalid of [
    `https://thumb.wikimedia.org/wikipedia/commons/4/46/${fileKey}`,
    'https://thumb.wikimedia.org.evil.example' + path,
    'http://thumb.wikimedia.org' + path,
    'https://user@thumb.wikimedia.org' + path,
    'https://thumb.wikimedia.org:443' + path,
    'https://upload.wikimedia.org:443' + path,
    'https://thumb.wikimedia.org:8443' + path,
    url.replace('/commons/', '/en/'),
    url.replace('/4/46/', '/4/56/'),
    url.replace('/1280px-', '/%2F'),
    url.slice(0, url.lastIndexOf('/')),
  ]) {
    assert.equal(parseCommonsUploadUrl(invalid), null);
    assert.equal(parseCatalog(invalid).ok, false);
  }
});

test('legacy caption credit disappears only when matching structured attribution is displayed', () => {
  const name = 'Big_Cottonwood_Canyon_9-26-21.jpg';
  const url = `https://thumb.wikimedia.org/wikipedia/commons/thumb/4/46/${name}/1280px-${name}`;
  const caption = 'View — looking east — GyozaDumpling, Wikimedia Commons • CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/';
  const record = {
    author: 'GyozaDumpling',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  };
  const credit = resolveCommonsCredit(url, { [name]: record });
  assert.equal(commonsCaption(caption, credit), 'View — looking east');
  for (const input of [undefined, null, {}, { [name]: { ...record, licenseUrl: null } }]) {
    assert.equal(commonsCaption(caption, resolveCommonsCredit(url, input)), caption);
  }
  assert.equal(commonsCaption(caption, null), caption);
  for (const text of [
    caption.replace('GyozaDumpling', 'Other author'),
    caption.replace('CC BY-SA', 'CC BY'),
    caption.replace('/by-sa/', '/by/'),
    caption.replace(' • ', ' · '),
    caption + ' Additional note',
    'View — looking east',
  ]) {
    assert.equal(commonsCaption(text, credit), text);
  }
  const other = resolveCommonsCredit(url, {
    [name]: { author: 'A. Smith (2020)', license: 'CC BY 3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/' },
  });
  assert.equal(commonsCaption('Pass — A. Smith (2020), Wikimedia Commons • CC BY 3.0 https://creativecommons.org/licenses/by/3.0', other), 'Pass');
});

test('public domain captions keep the source until the same credit is displayed', () => {
  const name = 'Badin-Roque_House.jpg';
  const url = 'https://upload.wikimedia.org/wikipedia/commons/2/27/' + name;
  const sourceUrl = 'https://commons.wikimedia.org/wiki/File:' + name;
  const caption = 'House — Unknown authorUnknown author, Wikimedia Commons • Public domain ' + sourceUrl;
  const credit = resolveCommonsCredit(url, { [name]: {
    author: 'Unknown authorUnknown author', license: 'Public domain', sourceUrl, licenseUrl: null,
  } });
  assert.equal(credit?.author, 'Unknown author');
  assert.equal(commonsCaption(caption, credit), 'House');
  assert.equal(commonsCaption(caption, null), caption.replace('Unknown authorUnknown author', 'Unknown author'));
  assert.ok(commonsCaption(caption + ' other', credit).endsWith(' other'));
  assert.ok(commonsCaption(caption.replace(name, 'Other.jpg'), credit).endsWith('Other.jpg'));
});
