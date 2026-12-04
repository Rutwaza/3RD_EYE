import * as Cesium from 'cesium';
import { marker } from '../intel/pointLayer.js';
import { getLens, onLensChange } from '../../ui/lens.js';
import {
  holdContinuousRender,
  releaseContinuousRender,
} from '../../renderGovernor.js';
import {
  registerPickOwner,
  unregisterPickOwner,
} from '../../data/pickRegistry.js';

export const THEATRE_SELECTED_EVENT = 'third-eye:theatre-selected';
const LAYER_ID = 'world-theatre';
const HOLD_ID = 'theatre-arcs';
const countriesUrl = new URL(
  '../../data/local_data/world/countries.json',
  import.meta.url,
).href;

/** Arc colour by kind of contact. */
export const KIND_COLORS = Object.freeze({
  military: '#ff4d6d',
  diplomatic: '#a98bff',
  trade: '#3ee6a8',
  cyber: '#35d6ff',
  tech: '#ffd166',
});
export const KIND_LABELS = Object.freeze({
  military: 'Military',
  diplomatic: 'Diplomatic',
  trade: 'Trade',
  cyber: 'Cyber',
  tech: 'Tech',
});
/** Country glow colour by lens. */
const LENS_GLOW = Object.freeze({
  all: '#ff7a59',
  politics: '#ff4d6d',
  tech: '#35d6ff',
  economy: '#3ee6a8',
});
const MAX_ARCS = 28;
const LABEL_COUNT = 10;
const ARC_SAMPLES = 48;

/**
 * A flowing-light material: a bright pulse runs from A to B. Every arc owns its
 * instance, because removing a polyline destroys its material.
 */
function flowMaterial(color) {
  return new Cesium.Material({
    fabric: {
      type: `ThirdEyeFlow${color.slice(1)}`,
      uniforms: { color: Cesium.Color.fromCssColorString(color) },
      source: `
        uniform vec4 color;
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material material = czm_getDefaultMaterial(materialInput);
          float s = materialInput.st.s;
          float t = czm_frameNumber / 90.0;
          float pulse = pow(1.0 - fract(s * 2.0 - t), 8.0);
          float edge = 1.0 - abs(materialInput.st.t - 0.5) * 2.0;
          material.diffuse = color.rgb;
          material.emission = color.rgb * (0.35 + pulse);
          material.alpha = color.a * (0.28 + 0.72 * pulse) * (0.45 + 0.55 * edge);
          return material;
        }
      `,
    },
    translucent: true,
  });
}

/** A great-circle arc lifted into the sky in proportion to its length. */
export function arcPositions(a, b, samples = ARC_SAMPLES) {
  const geodesic = new Cesium.EllipsoidGeodesic(
    Cesium.Cartographic.fromDegrees(a.lon, a.lat),
    Cesium.Cartographic.fromDegrees(b.lon, b.lat),
  );
  const rise = Math.min(
    1_800_000,
    Math.max(120_000, geodesic.surfaceDistance * 0.22),
  );
  const positions = [];
  for (let index = 0; index <= samples; index += 1) {
    const fraction = index / samples;
    const point = geodesic.interpolateUsingFraction(fraction);
    positions.push(
      Cesium.Cartesian3.fromRadians(
        point.longitude,
        point.latitude,
        Math.sin(Math.PI * fraction) * rise,
      ),
    );
  }
  return positions;
}

/** Relations that belong to a lens, strongest first. */
export function relationsForLens(relations, lens) {
  return relations
    .filter((relation) => lens === 'all' || relation.lens === lens)
    .slice(0, MAX_ARCS);
}

/**
 * The conflict theatre: country glow by attention, animated arcs between
 * countries in contact, and pins for the leading events, for the current lens.
 */
export function createTheatreLayer({
  fetchImpl = (...args) => globalThis.fetch(...args),
  emit = (detail) =>
    globalThis.window?.dispatchEvent(
      new CustomEvent(THEATRE_SELECTED_EVENT, { detail }),
    ),
} = {}) {
  let viewer = null;
  let enabled = false;
  let shapes = null;
  let countries = null;
  let arcs = null;
  let pins = null;
  let labels = null;
  let clickHandler = null;
  let removeLens = null;
  let request = null;
  let theatre = null;
  let lastUpdate = null;
  let lastError = null;
  let stale = false;
  let rowListener = null;
  const picks = new Map();
  const reduceMotion = () =>
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ===
    true;

  async function loadShapes(signal) {
    if (shapes) return shapes;
    const response = await fetchImpl(countriesUrl, {
      signal,
      cache: 'force-cache',
    });
    if (!response.ok) throw new Error(`Country shapes HTTP ${response.status}`);
    shapes = (await response.json()).countries;
    for (const country of shapes) {
      const entity = countries.entities.add({
        id: `theatre:country:${country.iso2}`,
        show: false,
      });
      // Each part of a country (islands, exclaves) is its own polygon.
      entity.parts = country.rings.map((ring) =>
        countries.entities.add({
          id: `theatre:country:${country.iso2}:${countries.entities.values.length}`,
          show: false,
          polygon: {
            hierarchy: Cesium.Cartesian3.fromDegreesArray(ring.flat()),
            material: new Cesium.ColorMaterialProperty(
              Cesium.Color.TRANSPARENT,
            ),
            classificationType: Cesium.ClassificationType.BOTH,
          },
          countryIso: country.iso2,
        }),
      );
      entity.country = country;
    }
    return shapes;
  }

  function draw() {
    if (!viewer || !theatre || !shapes) return;
    const lens = getLens();
    picks.clear();
    arcs.removeAll();
    pins.removeAll();
    labels.removeAll();

    const attention = theatre.attention[lens] || {};
    const top = Math.max(0.001, ...Object.values(attention));
    const glow = Cesium.Color.fromCssColorString(LENS_GLOW[lens]);
    for (const country of shapes) {
      const value = attention[country.iso2] || 0;
      const strength = Math.sqrt(value / top);
      const entity = countries.entities.getById(
        `theatre:country:${country.iso2}`,
      );
      for (const part of entity?.parts || []) {
        // Faint attention stays unpainted, so only the hot countries glow.
        part.show = enabled && strength > 0.22;
        part.polygon.material.color = glow.withAlpha(0.05 + 0.3 * strength);
      }
      if (value > 0)
        picks.set(`theatre:country:${country.iso2}`, {
          type: 'country',
          iso2: country.iso2,
          name: country.name,
          value,
          lens,
        });
    }

    const ranked = Object.entries(attention).slice(0, LABEL_COUNT);
    for (const [iso2] of ranked) {
      const country = shapes.find((item) => item.iso2 === iso2);
      if (!country) continue;
      labels.add({
        id: `theatre:country:${iso2}`,
        position: Cesium.Cartesian3.fromDegrees(
          country.lon,
          country.lat,
          30_000,
        ),
        text: country.name.toUpperCase(),
        font: '600 12px "JetBrains Mono", monospace',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.fromCssColorString('#04080f'),
        outlineWidth: 4,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        showBackground: true,
        backgroundColor: glow.withAlpha(0.22),
        backgroundPadding: new Cesium.Cartesian2(7, 4),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3.2e7),
      });
    }

    const relations = relationsForLens(theatre.relations, lens);
    const heaviest = Math.max(0.001, ...relations.map(({ weight }) => weight));
    for (const relation of relations) {
      const id = `theatre:relation:${relation.id}`;
      const color = KIND_COLORS[relation.kind] || KIND_COLORS.diplomatic;
      arcs.add({
        id,
        positions: arcPositions(relation.a, relation.b),
        width: 2 + 7 * Math.sqrt(relation.weight / heaviest),
        material: reduceMotion()
          ? Cesium.Material.fromType('Color', {
              color: Cesium.Color.fromCssColorString(color).withAlpha(0.8),
            })
          : flowMaterial(color),
      });
      picks.set(id, { type: 'relation', relation });
    }

    for (const event of theatre.events) {
      if (lens !== 'all' && event.lens !== lens) continue;
      // Spread several events in one country around its centre.
      const hash = [...event.id].reduce(
        (sum, char) => sum + char.charCodeAt(0),
        0,
      );
      const angle = (hash % 360) * (Math.PI / 180);
      const spread = 0.6 + (hash % 7) * 0.25;
      const id = `theatre:event:${event.id}`;
      const color =
        event.level === 'critical'
          ? '#ff4d6d'
          : event.lens === 'tech'
            ? '#35d6ff'
            : event.lens === 'economy'
              ? '#3ee6a8'
              : '#ff9f43';
      pins.add({
        id,
        position: Cesium.Cartesian3.fromDegrees(
          event.place.lon + Math.cos(angle) * spread,
          event.place.lat + Math.sin(angle) * spread,
          0,
        ),
        image: marker(color, 'pulse'),
        imageId: `pulse:${color}`,
        width: event.level === 'critical' ? 30 : 22,
        height: event.level === 'critical' ? 30 : 22,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        scaleByDistance: new Cesium.NearFarScalar(2e5, 1.2, 2.4e7, 0.6),
      });
      picks.set(id, { type: 'event', story: event });
    }
    syncMotion();
    viewer.scene.requestRender();
  }

  function syncMotion() {
    if (enabled && arcs?.length && !reduceMotion())
      holdContinuousRender(HOLD_ID);
    else releaseContinuousRender(HOLD_ID);
  }

  function setVisible(show) {
    if (arcs) arcs.show = show;
    if (pins) pins.show = show;
    if (labels) labels.show = show;
    if (countries) countries.show = show;
  }

  return {
    id: LAYER_ID,
    name: 'Conflicts and world pulse',
    icon: '⟁',
    source: 'Inferred from 35 newsrooms',
    updateInterval: 120_000,
    init(activeViewer) {
      if (viewer) throw new Error('The theatre layer is already initialized');
      viewer = activeViewer;
      countries = new Cesium.CustomDataSource(LAYER_ID);
      viewer.dataSources.add(countries);
      arcs = viewer.scene.primitives.add(new Cesium.PolylineCollection());
      pins = viewer.scene.primitives.add(
        new Cesium.BillboardCollection({ scene: viewer.scene }),
      );
      labels = viewer.scene.primitives.add(
        new Cesium.LabelCollection({ scene: viewer.scene }),
      );
      setVisible(false);
      clickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
      clickHandler.setInputAction((event) => {
        if (!enabled) return;
        const picked = viewer.scene.pick(event.position);
        const raw = picked?.id?.id ?? picked?.id;
        const key =
          typeof raw === 'string'
            ? raw.replace(/^(theatre:country:[A-Z]{2}):\d+$/, '$1')
            : '';
        const hit = picks.get(key);
        if (hit) emit({ ...hit, theatre });
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
      registerPickOwner(LAYER_ID, (pickedId) =>
        String(pickedId).startsWith('theatre:'),
      );
      removeLens = onLensChange(() => {
        draw();
        rowListener?.();
      });
    },
    enable() {
      enabled = true;
      setVisible(true);
      draw();
    },
    disable() {
      enabled = false;
      request?.abort();
      setVisible(false);
      for (const entity of countries?.entities.values || [])
        entity.show = false;
      releaseContinuousRender(HOLD_ID);
      viewer?.scene.requestRender();
    },
    async update() {
      if (!enabled) return false;
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        await loadShapes(current.signal);
        const response = await fetchImpl('/api/intel/theatre', {
          signal: current.signal,
          cache: 'no-store',
        });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body?.attention)
          throw new Error(body?.error || `HTTP ${response.status}`);
        if (current.signal.aborted || !enabled) return false;
        theatre = body;
        stale = body.stale === true;
        lastUpdate = body.updatedAt || Date.now();
        lastError = null;
        draw();
        rowListener?.();
        return true;
      } catch (error) {
        if (current.signal.aborted) return false;
        lastError = error?.message || 'The theatre is unavailable';
        rowListener?.();
        return false;
      } finally {
        if (request === current) request = null;
      }
    },
    destroy(activeViewer = viewer) {
      enabled = false;
      request?.abort();
      clickHandler?.destroy();
      removeLens?.();
      unregisterPickOwner(LAYER_ID);
      releaseContinuousRender(HOLD_ID);
      if (activeViewer && !activeViewer.isDestroyed?.()) {
        activeViewer.dataSources.remove(countries, true);
        for (const primitive of [arcs, pins, labels])
          if (primitive) activeViewer.scene.primitives.remove(primitive);
      }
      viewer = countries = arcs = pins = labels = clickHandler = null;
      shapes = null;
    },
    /** The current picture, for voice answers and the World Desk. */
    getTheatre() {
      return theatre;
    },
    getAnalystRecords(maxCount = 40) {
      if (!theatre) return [];
      return relationsForLens(theatre.relations, getLens())
        .slice(0, maxCount)
        .map((relation) => ({
          pair: `${relation.a.name} – ${relation.b.name}`,
          kind: relation.kind,
          trend: relation.trend,
          stories: relation.count,
          lead: relation.stories[0]?.title,
        }));
    },
    getRowControls() {
      if (!theatre) return null;
      const lens = getLens();
      const counts = {};
      for (const relation of relationsForLens(theatre.relations, lens))
        counts[relation.kind] = (counts[relation.kind] || 0) + 1;
      return {
        chips: [],
        legend: Object.entries(counts).map(([kind, count]) => ({
          label: KIND_LABELS[kind],
          count,
          color: KIND_COLORS[kind],
          blurb:
            'Countries named together in current headlines, inferred from news coverage, not confirmed events.',
        })),
      };
    },
    setRowControlsListener(listener) {
      rowListener = typeof listener === 'function' ? listener : null;
    },
    getStats() {
      const relations = theatre
        ? relationsForLens(theatre.relations, getLens())
        : [];
      return {
        count: relations.length,
        countLabel: theatre ? `${relations.length} arcs` : '',
        lastUpdate,
        error: lastError,
        ...(stale ? { stale: true } : {}),
      };
    },
  };
}
