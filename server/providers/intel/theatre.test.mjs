import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTheatre, relationKind } from './theatre.js';
import { countriesInText } from '../../../src/data/gazetteer.js';

const NOW = Date.UTC(2026, 11, 4, 12);
let seq = 0;
function story(title, extra = {}) {
  const countries = countriesInText(title).map(({ iso2, name }) => ({
    iso2,
    name,
  }));
  seq += 1;
  return {
    id: `s${seq}`,
    title,
    summary: '',
    url: `https://example.org/${seq}`,
    source: 'A',
    outlets: 1,
    publishedAt: NOW - 3_600_000,
    priority: 80,
    level: 'high',
    category: 'conflict',
    countries,
    titleCountries: countries,
    place: countries[0] ? { iso2: countries[0].iso2, lat: 0, lon: 0 } : null,
    ...extra,
  };
}

test('two countries in one war headline become a military pair', () => {
  const theatre = buildTheatre(
    [
      story('Russia launches missile attack on Ukraine'),
      story('Ukraine strikes Russian refinery', { outlets: 3 }),
    ],
    { now: NOW },
  );
  assert.equal(theatre.relations[0].id, 'RU-UA');
  assert.equal(theatre.relations[0].kind, 'military');
  assert.equal(theatre.relations[0].count, 2);
  assert.ok(theatre.attention.politics.RU > 0);
});

test('every pair includes the headline subject, and roundups make no pairs', () => {
  const theatre = buildTheatre(
    [
      story('Russia summons UK and French ambassadors', {
        category: 'geopolitics',
      }),
      story(
        'World News in Brief: Myanmar airstrikes, DR Congo Ebola, Afghanistan quake',
      ),
    ],
    { now: NOW },
  );
  assert.deepEqual(theatre.relations.map(({ id }) => id).sort(), [
    'FR-RU',
    'GB-RU',
  ]);
  assert.equal(theatre.relations[0].kind, 'diplomatic');
});

test('celebrity and society stories never draw arcs', () => {
  const theatre = buildTheatre(
    [
      story('Museveni and Ruto mourn singer in Uganda and Kenya', {
        category: 'society',
      }),
      story('Kenya and Uganda pop stars tour', { category: 'entertainment' }),
    ],
    { now: NOW },
  );
  assert.equal(theatre.relations.length, 0);
});

test('contact kinds follow the headline', () => {
  assert.equal(
    relationKind({
      title: 'China hackers breach US agency',
      category: 'conflict',
    }),
    'cyber',
  );
  assert.equal(
    relationKind({
      title: 'US tightens AI chip export controls on China',
      category: 'geopolitics',
    }),
    'tech',
  );
  assert.equal(
    relationKind({
      title: 'Kenya and Tanzania sign trade deal',
      category: 'economy',
    }),
    'trade',
  );
});

test('a pair with more coverage in the last half-day is rising', () => {
  const theatre = buildTheatre(
    [
      story('Sudan accuses Chad over border attack', {
        publishedAt: NOW - 3_600_000,
      }),
      story('Chad denies Sudan border attack claims', {
        publishedAt: NOW - 2 * 3_600_000,
      }),
    ],
    { now: NOW },
  );
  assert.equal(theatre.relations[0].trend, 'rising');
});
