import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('Movement excludes transit and bike share from the panel ordering', () => {
  const source = readFileSync(
    new URL('./layerPanel.js', import.meta.url),
    'utf8',
  );
  const declarations = source.slice(
    source.indexOf('export const ESSENTIAL_LAYER_IDS'),
    source.indexOf('const PANEL_POSITIONS ='),
  );
  const order = JSON.parse(
    runInNewContext(
      `${declarations.replaceAll('export ', '')}\nJSON.stringify(PANEL_ORDER)`,
    ),
  );
  assert.deepEqual(
    order.filter(({ label }) => label === 'Movement').map(({ id }) => id),
    ['satellites', 'military', 'traffic'],
  );
  assert.deepEqual(
    order.filter(({ label }) => label === 'Essentials').map(({ id }) => id),
    [
      'world-theatre',
      'world-news',
      'crisis-alerts',
      'flights',
      'ais-live-vessels',
      'cctv',
    ],
  );
  assert.equal(order.filter(({ id }) => id === 'transit').length, 0);
  assert.equal(order.filter(({ id }) => id === 'bikeshare').length, 0);
});

test('camera panel exposes self-deployed cameras instead of mapped ALPR', () => {
  const source = readFileSync(
    new URL('./layerPanel.js', import.meta.url),
    'utf8',
  );
  const declarations = source.slice(
    source.indexOf('export const ESSENTIAL_LAYER_IDS'),
    source.indexOf('const PANEL_POSITIONS ='),
  );
  const order = JSON.parse(
    runInNewContext(
      `${declarations.replaceAll('export ', '')}\nJSON.stringify(PANEL_ORDER)`,
    ),
  );
  assert.deepEqual(
    order.filter(({ label }) => label === 'Cameras').map(({ id }) => id),
    ['self-deployed-cameras'],
  );
  assert.equal(
    order.some(({ id }) => id === 'alpr-cameras'),
    false,
  );
});

test('partial feed controls distinguish incomplete records from stale data and outages', async () => {
  const { LayerPanel, layerFeedState } = await import('./layerPanel.js');
  const classes = new Map();
  const attrs = new Map();
  const button = {
    classList: { toggle: (key, value) => classes.set(key, value) },
    dataset: {},
    setAttribute: (key, value) => attrs.set(key, value),
  };
  const layer = {
    id: 'ais-live-vessels',
    name: 'Live Vessels',
    source: 'AISStream',
    enabled: true,
    stats: {
      partial: true,
      stale: false,
      count: 2,
      acceptedRowCount: 2,
      rawRowCount: 3,
      lastUpdate: Date.now(),
    },
  };
  const panel = LayerPanel.prototype;
  panel._syncToggleButton(button, layer);
  assert.equal(button.textContent, 'PARTIAL');
  assert.equal(button.dataset.feedState, 'partial');
  assert.equal(classes.get('feed-partial'), true);
  assert.equal(classes.get('feed-stale'), false);
  assert.match(attrs.get('aria-label'), /PARTIAL/);
  assert.match(
    panel._buildMetaText(layer),
    /^PARTIAL · AISStream · 2 of 3 records accepted · /,
  );
  assert.match(
    panel._buildMetaText({
      ...layer,
      stats: { ...layer.stats, rawRowCount: 2 },
    }),
    /incomplete snapshot/,
  );
  assert.equal(layerFeedState({ ...layer.stats, stale: true }), 'stale');
  assert.equal(
    layerFeedState({ ...layer.stats, error: 'Connection lost' }),
    'degraded',
  );
  assert.equal(
    layerFeedState({ ...layer.stats, status: 'unavailable' }),
    'unavailable',
  );
  assert.equal(layerFeedState({ ...layer.stats, loading: true }), 'loading');
  layer.stats = { ...layer.stats, partial: false };
  panel._syncToggleButton(button, layer);
  assert.equal(button.textContent, 'ON');
  assert.equal(classes.get('feed-partial'), false);
  layer.enabled = false;
  panel._syncToggleButton(button, layer);
  assert.equal(button.textContent, 'OFF');
});

test('a full catalogue shows the essentials and anything switched on', async () => {
  const { visiblePanelLayers, ESSENTIAL_LAYER_IDS } =
    await import('./layerPanel.js');
  const row = (id, enabled = false) => ({
    id,
    enabled,
    showInTogglePanel: true,
  });
  const many = [
    ...ESSENTIAL_LAYER_IDS.map((id) => row(id)),
    row('africa-power', true),
    row('africa-airports'),
    row('satellites'),
    row('radio'),
    { id: 'military-awareness', showInTogglePanel: false },
  ];
  assert.deepEqual(
    visiblePanelLayers(many, false).map(({ id }) => id),
    [...ESSENTIAL_LAYER_IDS, 'africa-power'],
  );
  assert.equal(visiblePanelLayers(many, true).length, 10);
  assert.equal(
    visiblePanelLayers(many.slice(0, 4), false).length,
    4,
    'a short catalogue is shown whole',
  );
});
