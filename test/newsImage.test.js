import assert from 'node:assert/strict';
import test from 'node:test';
import { extractFeedImageUrl, parseFeedEntries, sanitizeSafeImageUrl } from '../src/services/feedParser.js';

test('sanitizeSafeImageUrl allows public https images and blocks unsafe/private/tracking URLs', () => {
  assert.equal(sanitizeSafeImageUrl('https://ichef.bbci.co.uk/news/976/cpsprodpb/photo.jpg'), 'https://ichef.bbci.co.uk/news/976/cpsprodpb/photo.jpg');
  assert.equal(sanitizeSafeImageUrl('http://example.com/photo.jpg'), null);
  assert.equal(sanitizeSafeImageUrl('data:image/png;base64,AAAA'), null);
  assert.equal(sanitizeSafeImageUrl('https://127.0.0.1/photo.jpg'), null);
  assert.equal(sanitizeSafeImageUrl('https://192.168.1.10/photo.jpg'), null);
  assert.equal(sanitizeSafeImageUrl('https://example.com/tracker.svg'), null);
  assert.equal(sanitizeSafeImageUrl('https://doubleclick.net/pixel.gif'), null);
  assert.equal(sanitizeSafeImageUrl('https://localhost/a.png'), null);
});

test('extractFeedImageUrl extracts media:content, media:thumbnail, enclosure, and description img safely', () => {
  const rss = `
    <rss><channel>
      <item>
        <title>One</title>
        <link>https://example.com/1</link>
        <media:thumbnail url="https://cdn.example.com/thumb1.jpg" width="600" />
      </item>
      <item>
        <title>Two</title>
        <link>https://example.com/2</link>
        <enclosure url="https://cdn.example.com/enc2.webp" type="image/webp" length="12345" />
      </item>
      <item>
        <title>Three</title>
        <link>https://example.com/3</link>
        <description><![CDATA[<p><img src="https://cdn.example.com/desc3.png" alt="x">Hello</p>]]></description>
      </item>
      <item>
        <title>Four</title>
        <link>https://example.com/4</link>
        <media:content url="https://cdn.example.com/video4.mp4" medium="video" type="video/mp4" />
        <description>No image here</description>
      </item>
    </channel></rss>
  `;
  const entries = parseFeedEntries(rss, { name: 'Test', lang: 'tr' });
  assert.equal(entries.length, 4);
  assert.equal(entries[0].imageUrl, 'https://cdn.example.com/thumb1.jpg');
  assert.equal(entries[1].imageUrl, 'https://cdn.example.com/enc2.webp');
  assert.equal(entries[2].imageUrl, 'https://cdn.example.com/desc3.png');
  assert.equal(entries[3].imageUrl, null);
  assert.equal(extractFeedImageUrl('<media:content url="http://insecure.example/a.jpg" />'), null);
});
