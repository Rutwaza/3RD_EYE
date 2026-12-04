import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOLLOWS_KEY,
  checkFollows,
  loadFollows,
  measure,
  saveFollows,
} from './follows.js';

const story = (id, codes, priority = 50, level = 'normal') => ({
  id,
  priority,
  level,
  category: 'conflict',
  countries: codes.map((iso2) => ({ iso2 })),
});

test('coverage of a pair counts only stories naming both countries', () => {
  const news = {
    stories: [
      story('a', ['IL', 'IR'], 90, 'critical'),
      story('b', ['IR'], 60),
      { ...story('c', ['IL', 'IR']), category: 'entertainment' },
    ],
  };
  assert.deepEqual(measure(news, 'IL-IR'), {
    count: 1,
    weight: 0.9,
    critical: ['a'],
    lead: news.stories[0],
  });
  assert.equal(measure(news, 'IR').count, 2);
});

test('a new critical story raises an alert once', () => {
  const rows = [
    { key: 'SD', label: 'Sudan', count: 1, weight: 0.5, critical: [] },
  ];
  const news = { stories: [story('x', ['SD'], 92, 'critical')] };
  const first = checkFollows(rows, news);
  assert.equal(first.alerts.length, 1);
  assert.equal(first.alerts[0].reason, 'New critical story');
  assert.equal(checkFollows(first.rows, news).alerts.length, 0);
});

test('fast growing coverage raises an alert; a small rise does not', () => {
  const rows = [
    {
      key: 'CN-TW',
      label: 'China ↔ Taiwan',
      count: 1,
      weight: 0.5,
      critical: [],
    },
  ];
  const grown = {
    stories: ['a', 'b', 'c'].map((id) => story(id, ['CN', 'TW'], 40)),
  };
  assert.equal(
    checkFollows(rows, grown).alerts[0].reason,
    'Coverage is rising fast',
  );
  const small = { stories: [story('a', ['CN', 'TW'], 60)] };
  assert.equal(checkFollows(rows, small).alerts.length, 0);
});

test('stored follows survive a round trip and bad rows are dropped', () => {
  const memory = new Map();
  const store = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  };
  saveFollows([{ key: 'KE', label: 'Kenya' }, { key: 'bad' }, null], store);
  assert.deepEqual(
    loadFollows(store).map(({ key }) => key),
    ['KE'],
  );
  memory.set(FOLLOWS_KEY, '{not json');
  assert.deepEqual(loadFollows(store), []);
});
