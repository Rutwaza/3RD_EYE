import test from 'node:test';
import assert from 'node:assert/strict';
import { runThirdEyeAction, THIRD_EYE_TOOL_NAMES } from './thirdEyeActions.js';
import { setThirdEyeControl } from '../ui/news/control.js';
import { GEV_REALTIME_TOOLS } from '../../server/providers/openai/tools.js';
import { summarizeSituation, findRelation } from '../ui/news/situation.js';

const news = {
  updatedAt: Date.now(),
  hotspots: [{ iso2: 'UA', name: 'Ukraine' }],
  stories: [
    {
      id: 'a',
      title: 'Russia strikes Kyiv',
      source: 'BBC',
      outlets: 3,
      priority: 90,
      category: 'conflict',
      publishedAt: Date.now(),
      countries: [{ iso2: 'RU' }, { iso2: 'UA' }],
    },
    {
      id: 'b',
      title: 'Nvidia unveils chip',
      source: 'CNBC',
      outlets: 1,
      priority: 60,
      category: 'technology',
      publishedAt: Date.now(),
      countries: [{ iso2: 'US' }],
    },
  ],
  theatre: {
    attention: { all: { UA: 3 }, politics: { UA: 3 }, tech: {}, economy: {} },
    relations: [
      {
        id: 'RU-UA',
        a: { iso2: 'RU', name: 'Russia' },
        b: { iso2: 'UA', name: 'Ukraine' },
        kind: 'military',
        lens: 'politics',
        trend: 'rising',
        count: 4,
        stories: [{ title: 'Russia strikes Kyiv' }],
      },
    ],
  },
};

test('every new feature has a described voice tool', () => {
  const byName = new Map(GEV_REALTIME_TOOLS.map((tool) => [tool.name, tool]));
  for (const name of THIRD_EYE_TOOL_NAMES) {
    assert.ok(byName.get(name)?.description, `${name} needs a description`);
  }
  const layers = byName.get('set_layer_visibility').parameters.properties
    .layerId.enum;
  for (const id of ['world-theatre', 'world-news', 'africa-facilities'])
    assert.ok(layers.includes(id));
});

test('lens, desk and situation tools reach the registered control', async (t) => {
  const calls = [];
  let prefs = {
    region: 'world',
    hidden: [],
    windowHours: 24,
    floor: 0,
    alerts: true,
    watchlist: ['Rwanda'],
  };
  t.after(
    setThirdEyeControl({
      getLens: () => 'politics',
      setLens: (lens) => (calls.push(['lens', lens]), { ok: true, lens }),
      setWorkspace: (workspace) => (
        calls.push(['workspace', workspace]),
        { ok: true, workspace }
      ),
      desk: {
        isOpen: () => true,
        getPrefs: () => prefs,
        setPrefs: (patch) => (prefs = { ...prefs, ...patch }),
        search: (text) => calls.push(['search', text]),
      },
      situation: (options) => summarizeSituation(news, options),
      focusConflict: async (a, b) => ({ ok: true, a, b }),
      theatre: () => null,
    }),
  );
  const dataManager = {
    isEnabled: () => false,
    setEnabled: async (id) => calls.push(['enable', id]),
  };
  assert.equal(
    (
      await runThirdEyeAction(
        'set_globe_lens',
        { lens: 'tech' },
        { dataManager },
      )
    ).lens,
    'tech',
  );
  assert.deepEqual(calls.slice(0, 2), [
    ['lens', 'tech'],
    ['enable', 'world-theatre'],
  ]);
  const desk = await runThirdEyeAction('control_world_desk', {
    region: 'east-africa',
    onlyDesks: ['economy'],
    watch: 'M23',
    unwatch: 'rwanda',
  });
  assert.equal(desk.region, 'east-africa');
  assert.deepEqual(desk.watchlist, ['M23']);
  assert.ok(
    desk.hiddenDesks.includes('conflict') &&
      !desk.hiddenDesks.includes('economy'),
  );
  const situation = await runThirdEyeAction('get_world_situation', {
    lens: 'politics',
  });
  assert.equal(situation.conflicts[0].between, 'Russia and Ukraine');
  assert.equal(
    situation.topStories.length,
    1,
    'the politics lens leaves out the chip story',
  );
  assert.equal(await runThirdEyeAction('fly_to_location', {}), undefined);
});

test('countries are found from spoken names', () => {
  assert.equal(findRelation(news, 'ukrainian').relation.id, 'RU-UA');
  assert.equal(findRelation(news, 'Atlantis').ok, false);
  assert.equal(
    summarizeSituation(news, { country: 'Ukraine' }).conflicts.length,
    1,
  );
});
