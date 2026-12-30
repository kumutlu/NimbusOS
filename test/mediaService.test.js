import assert from 'node:assert/strict';
import test from 'node:test';
import {
  interleaveMedia,
  isGoodAspectRatio,
  isValidMediaId,
  parseNasaItems,
  parseWikimediaItems,
} from '../src/services/mediaService.js';

test('isValidMediaId blocks path traversal and accepts safe ids', () => {
  assert.equal(isValidMediaId('nasa_0123abcd4567ef'), true);
  assert.equal(isValidMediaId('wiki_abc12345'), true);
  assert.equal(isValidMediaId('../etc/passwd'), false);
  assert.equal(isValidMediaId('nasa/bad'), false);
  assert.equal(isValidMediaId('ab'), false);
});

test('isGoodAspectRatio rejects ultra-wide panoramas and tiny images', () => {
  assert.equal(isGoodAspectRatio(1920, 1080), true);
  assert.equal(isGoodAspectRatio(1280, 853), true);
  assert.equal(isGoodAspectRatio(13000, 1486), false); // aşırı panorama
  assert.equal(isGoodAspectRatio(600, 400), false); // çok küçük
  assert.equal(isGoodAspectRatio(800, 1280), false); // dikey oran
});

test('parseNasaItems keeps space photos and excludes press/diagram items', () => {
  const sample = {
    collection: {
      items: [
        {
          data: [{ nasa_id: 'carina_nebula', title: 'Carina Nebula Cosmic Cliffs', center: 'GSFC' }],
          links: [{ href: 'https://images-assets.nasa.gov/image/carina_nebula/carina_nebula~medium.jpg' }],
        },
        {
          data: [{ nasa_id: 'briefing_1', title: 'NASA Press Briefing Logo Chart', center: 'HQ' }],
          links: [{ href: 'https://images-assets.nasa.gov/image/briefing_1/briefing_1~medium.jpg' }],
        },
      ],
    },
  };

  const parsed = parseNasaItems(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].category, 'Uzay');
  assert.equal(parsed[0].source, 'NASA');
  assert.ok(parsed[0].proxyUrl.startsWith('/api/media/image/nasa_'));
});

test('parseWikimediaItems filters aspect ratio and returns landscape nature items', () => {
  const sample = {
    query: {
      pages: {
        1: {
          title: 'File:2013 Cogden Bridge.jpg',
          imageinfo: [
            {
              width: 4608,
              height: 2592,
              mime: 'image/jpeg',
              thumburl: 'https://upload.wikimedia.org/example/1280px-bridge.jpg',
              extmetadata: { Artist: { value: '<a>Photographer Name</a>' } },
            },
          ],
        },
        2: {
          title: 'File:Extreme Panorama.jpg',
          imageinfo: [
            {
              width: 13000,
              height: 1486,
              mime: 'image/jpeg',
              thumburl: 'https://upload.wikimedia.org/example/1280px-pano.jpg',
            },
          ],
        },
      },
    },
  };

  const parsed = parseWikimediaItems(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].category, 'Doğa');
  assert.equal(parsed[0].credit, 'Photographer Name');
});

test('interleaveMedia alternates nature and space entries', () => {
  const result = interleaveMedia([{ id: 's1' }, { id: 's2' }], [{ id: 'n1' }, { id: 'n2' }], 4);
  assert.deepEqual(
    result.map((x) => x.id),
    ['n1', 's1', 'n2', 's2']
  );
});
