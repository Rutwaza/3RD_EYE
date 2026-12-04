import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDossier, compareFraming } from './dossier.js';
import { parseVideoFeed, videosAbout } from './videos.js';

const entry = (id, title, published = '2026-12-04T08:00:00Z') => `
  <entry>
    <yt:videoId>${id}</yt:videoId>
    <title>${title}</title>
    <published>${published}</published>
  </entry>`;

test('a channel feed keeps news videos and drops shorts and bad ids', () => {
  const xml = `<feed>${entry('abcDEF12345', 'Kenya votes on new budget &amp; taxes')}${entry(
    'short000001',
    'Market wrap #shorts',
  )}${entry('bad id', 'Broken entry')}</feed>`;
  const videos = parseVideoFeed(xml, { name: 'KTN News Kenya', home: 'KE' });
  assert.equal(videos.length, 1);
  assert.deepEqual(
    {
      id: videos[0].id,
      title: videos[0].title,
      channel: videos[0].channel,
      home: videos[0].channelHome,
    },
    {
      id: 'abcDEF12345',
      title: 'Kenya votes on new budget & taxes',
      channel: 'KTN News Kenya',
      home: 'KE',
    },
  );
  assert.equal(
    videos[0].thumbnail,
    'https://i.ytimg.com/vi/abcDEF12345/mqdefault.jpg',
  );
});

test('videos about a pair rank those naming both countries first', () => {
  const video = (id, codes, publishedAt) => ({
    id,
    publishedAt,
    countries: codes.map((iso2) => ({ iso2 })),
  });
  const list = [
    video('one', ['RU'], 30),
    video('two', ['RU', 'UA'], 10),
    video('three', ['FR'], 50),
    video('four', ['UA'], 20),
  ];
  assert.deepEqual(
    videosAbout(list, ['RU', 'UA']).map(({ id }) => id),
    ['two', 'one', 'four'],
  );
  assert.equal(videosAbout(list, ['RU', 'UA'], 1).length, 1);
});

test('framing separates the words each side repeats from the shared ones', () => {
  const left = [
    { title: 'Special operation advances near Pokrovsk' },
    { title: 'Special operation forces hold Pokrovsk line' },
    { title: 'Talks with Washington continue' },
  ];
  const right = [
    { title: 'Invasion forces shell Pokrovsk again' },
    { title: 'Invasion: drones hit Kharkiv' },
    { title: 'Talks with Washington stall' },
  ];
  const framing = compareFraming(left, right);
  assert.ok(framing.onlyLeft.includes('special'));
  assert.ok(framing.onlyRight.includes('invasion'));
  assert.ok(!framing.onlyLeft.includes('pokrovsk'));
  assert.ok(framing.shared.includes('pokrovsk'));
});

const news = {
  stories: [
    {
      id: 's1',
      title: 'Russia and Ukraine trade drone strikes',
      source: 'Reuters',
      outlets: 4,
      priority: 88,
      level: 'critical',
      category: 'conflict',
      publishedAt: 1,
      countries: [{ iso2: 'RU' }, { iso2: 'UA' }],
    },
    {
      id: 's2',
      title: 'Ukraine grain exports rise',
      source: 'Bloomberg',
      outlets: 1,
      priority: 40,
      level: 'normal',
      category: 'economy',
      publishedAt: 2,
      countries: [{ iso2: 'UA' }],
    },
  ],
  theatre: {
    relations: [
      {
        a: { iso2: 'UA' },
        b: { iso2: 'RU' },
        kind: 'military',
        trend: 'rising',
        count: 1,
        weight: 0.9,
      },
    ],
  },
};

test('a pair dossier reads both sides and finds the relation either way round', async () => {
  const asked = [];
  const readPress = async (viewer, subject) => {
    asked.push(`${viewer.iso2}>${subject.iso2}`);
    if (viewer.iso2 === 'UA') throw new Error('timeout');
    return {
      status: 'live',
      edition: 'RU',
      language: 'ru',
      items: [{ title: 'Headline', url: 'https://example.com' }],
    };
  };
  const data = await buildDossier(
    { news, videos: { videos: [] } },
    { a: 'RU', b: 'UA' },
    { readPress },
  );
  assert.deepEqual(asked.sort(), ['RU>UA', 'UA>RU']);
  assert.equal(data.relation.kind, 'military');
  assert.deepEqual(
    data.timeline.map(({ id }) => id),
    ['s1'],
  );
  assert.deepEqual(
    data.sides.map(({ iso2, status }) => [iso2, status]),
    [
      ['RU', 'live'],
      ['UA', 'down'],
    ],
  );
});

test('a single-country dossier reads no sides; unknown codes are refused', async () => {
  const data = await buildDossier(
    { news, videos: { videos: [] } },
    { a: 'UA' },
    {
      readPress: () => {
        throw new Error('should not read');
      },
    },
  );
  assert.equal(data.b, null);
  assert.equal(data.sides.length, 0);
  assert.equal(data.timeline.length, 2);
  await assert.rejects(
    buildDossier({ news, videos: { videos: [] } }, { a: 'ZZ' }),
    TypeError,
  );
});
