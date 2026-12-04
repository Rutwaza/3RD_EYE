import * as Cesium from 'cesium';
import { INTEL_SELECTED_EVENT } from '../../layers/intel/index.js';
import { THEATRE_SELECTED_EVENT } from '../../layers/theatre/index.js';
import {
  LENS_CATEGORIES,
  LENS_IDS,
  getLens,
  onLensChange,
  setLens,
} from '../lens.js';
import { CATEGORY_IDS } from './deskModel.js';
import { setThirdEyeControl } from './control.js';
import { createDeskStore } from './deskStore.js';
import { Dossier, dossierKey } from './dossier.js';
import { checkFollows, loadFollows, measure, saveFollows } from './follows.js';
import { IntelCard } from './intelCard.js';
import { findRelation, summarizeSituation } from './situation.js';
import { VideoPin } from './videoPin.js';
import { WorldDesk } from './worldDesk.js';

/** Layers the Africa workspace turns on; everything else stays as it was. */
const AFRICA_LAYERS = [
  'world-theatre',
  'world-news',
  'africa-environment',
  'africa-seismic',
  'africa-volcanoes',
];
const EAST_AFRICA_VIEW = { lat: -1.5, lon: 33.2, height: 3_900_000 };
const THEATRE_SHOWN_KEY = 'third-eye:theatre-shown:v1';

/** Join the World Desk, the lens and the theatre to the globe. Returns cleanup. */
export function mountWorldDesk({ viewer, styleManager, dataManager }) {
  const root = document.getElementById('world-desk');
  if (!root) return () => {};

  const store = createDeskStore();

  function fly(lat, lon, height) {
    const go = () => {
      viewer.trackedEntity = undefined;
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
        orientation: {
          heading: 0,
          pitch: Cesium.Math.toRadians(-90),
          roll: 0,
        },
        duration: 2.2,
      });
      return true;
    };
    if (typeof styleManager?._runExplicitNavigation === 'function')
      styleManager._runExplicitNavigation('destination', go);
    else go();
  }

  async function enable(id) {
    try {
      await dataManager.setEnabled(id, true, { origin: 'user' });
    } catch (error) {
      console.warn(`[World Desk] ${id} could not be enabled:`, error);
    }
  }

  const storiesFor = (iso2) =>
    (store.state.news?.stories || []).filter((story) =>
      story.countries.some((country) => country.iso2 === iso2),
    );

  const card = new IntelCard({
    root: document.getElementById('intel-card'),
    onFly: (place) => fly(place.lat, place.lon, 900_000),
    onOpenDesk: () => desk.setOpen(true),
    onRead: (id) => store.markRead(id),
    onDossier: (a, b) => void openDossier(a, b),
    findStory: (id) =>
      store.state.news?.stories.find((story) => story.id === id) || null,
  });

  // Followed countries and pairs, checked against every news refresh.
  let follows = loadFollows();
  const isFollowing = (key) => follows.some((row) => row.key === key);
  function setFollow(subject, label, on) {
    const key = subject.key || dossierKey(subject.a, subject.b);
    follows = follows.filter((row) => row.key !== key);
    if (on) follows.unshift({ key, label, ...measure(store.state.news, key) });
    saveFollows(follows);
    return { ok: true, following: on, subject: label, key };
  }

  const videoPin = new VideoPin({
    viewer,
    root: document.getElementById('video-pin'),
  });

  function playVideo(video, data) {
    const named = new Set(video.countries?.map(({ iso2 }) => iso2) || []);
    const place =
      [data?.a, data?.b].find((c) => c && named.has(c.iso2)) || data?.a;
    return videoPin.play(video, place);
  }

  const dossier = new Dossier({
    root: document.getElementById('dossier'),
    actions: {
      isFollowing,
      toggleFollow: (subject, label) =>
        setFollow(subject, label, !isFollowing(subject.key)),
      playVideo,
      showOnGlobe(data) {
        if (!data) return;
        void enable('world-theatre');
        if (data.b)
          fly(
            (data.a.lat + data.b.lat) / 2,
            (data.a.lon + data.b.lon) / 2,
            6_000_000,
          );
        else fly(data.a.lat, data.a.lon, 3_000_000);
      },
    },
  });

  async function openDossier(a, b = '') {
    card.hide();
    if (desk.open) desk.setOpen(false);
    return dossier.show(a, b);
  }

  const removeFollowWatch = store.subscribe(({ reason }) => {
    if (reason !== 'news' || !follows.length || !store.state.news) return;
    const result = checkFollows(follows, store.state.news);
    follows = result.rows;
    saveFollows(follows);
    for (const alert of result.alerts)
      desk.showFollowAlert(alert, ({ key }) => {
        const [a, b] = key.split('-');
        void openDossier(a, b);
      });
  });

  const scopeButton = document.getElementById('scope-toggle');
  const circleOn = () => scopeButton?.classList.contains('active') === true;

  function openAfrica() {
    fly(EAST_AFRICA_VIEW.lat, EAST_AFRICA_VIEW.lon, EAST_AFRICA_VIEW.height);
    for (const id of AFRICA_LAYERS) void enable(id);
  }

  const desk = new WorldDesk({
    store,
    actions: {
      closeCard: () => card.hide(),
      flyToPlace(place) {
        fly(place.lat, place.lon, 2_600_000);
        void enable('world-theatre');
      },
      flyToStory(story) {
        fly(story.place.lat, story.place.lon, 2_600_000);
        void enable('world-theatre');
        card.showStory(story);
      },
      showStory(story) {
        if (desk.open) desk.setOpen(false);
        card.showStory(story);
      },
      openAfrica,
      setFraming(view) {
        if ((view === 'circle') !== circleOn()) scopeButton?.click();
        desk.syncFraming(circleOn());
      },
    },
  });

  // The lens switch on the globe, kept in step with the World Desk's desks.
  const lensButtons = [...document.querySelectorAll('[data-lens]')];
  const paintLens = (lens) => {
    for (const button of lensButtons) {
      const on = button.dataset.lens === lens;
      button.classList.toggle('active', on);
      button.setAttribute('aria-checked', String(on));
    }
    document.body.dataset.lens = lens;
  };
  for (const button of lensButtons)
    button.addEventListener('click', () => setLens(button.dataset.lens));
  const removeLens = onLensChange((lens) => {
    paintLens(lens);
    const keep = LENS_CATEGORIES[lens];
    store.setPrefs({
      hidden: keep
        ? CATEGORY_IDS.filter((id) => !keep.includes(id))
        : ['entertainment'],
    });
  });
  paintLens(getLens());

  function showRelation(relation) {
    if (desk.open) desk.setOpen(false);
    card.showRelation(relation);
  }

  function showCountry(iso2, name) {
    if (desk.open) desk.setOpen(false);
    card.showCountry({ iso2, name }, storiesFor(iso2), store.state.news);
  }

  const onTheatre = ({ detail }) => {
    if (detail.type === 'relation') showRelation(detail.relation);
    else if (detail.type === 'country') showCountry(detail.iso2, detail.name);
    else if (detail.type === 'event') card.showStory(detail.story);
  };

  const observer = new MutationObserver(() => desk.syncFraming(circleOn()));
  if (scopeButton)
    observer.observe(scopeButton, {
      attributes: true,
      attributeFilter: ['class'],
    });
  desk.syncFraming(circleOn());

  const onSelected = (event) => card.showRecord(event.detail);
  window.addEventListener(INTEL_SELECTED_EVENT, onSelected);
  window.addEventListener(THEATRE_SELECTED_EVENT, onTheatre);
  store.start();

  // The theatre is the first thing a new visitor sees; after that their own
  // choice, saved with the other layers, wins. A share link decides for itself.
  try {
    const shared = /(?:^|[#&])l=/.test(window.location.hash);
    if (!shared && !localStorage.getItem(THEATRE_SHOWN_KEY)) {
      localStorage.setItem(THEATRE_SHOWN_KEY, '1');
      void enable('world-theatre');
    }
  } catch {
    // Storage refused: leave the layer to the visitor.
  }

  const theatre = () => dataManager.layers?.get('world-theatre')?.module;
  const removeControl = setThirdEyeControl({
    lenses: LENS_IDS,
    getLens,
    setLens: (lens) => setLens(lens, { origin: 'voice' }),
    setWorkspace(workspace) {
      if (workspace === 'desk') desk.setOpen(true);
      else if (workspace === 'africa') {
        desk.setOpen(false);
        openAfrica();
      } else if (workspace === 'globe') desk.setOpen(false);
      else return { ok: false, error: `Unknown workspace: ${workspace}` };
      return { ok: true, workspace };
    },
    desk: {
      isOpen: () => desk.open,
      getPrefs: () => store.getPrefs(),
      setPrefs: (patch) => store.setPrefs(patch),
      search: (text) => desk.searchFor(text),
      refresh: () => store.refresh(),
    },
    situation: (options) => summarizeSituation(store.state.news, options),
    async focusConflict(countryA, countryB) {
      const found = findRelation(store.state.news, countryA, countryB);
      if (!found.ok) return found;
      await enable('world-theatre');
      const { a, b, relation } = found;
      if (relation) {
        const midLon = (relation.a.lon + relation.b.lon) / 2;
        const midLat = (relation.a.lat + relation.b.lat) / 2;
        fly(midLat, midLon, 6_000_000);
        showRelation(relation);
      } else {
        fly(a.lat, a.lon, 3_000_000);
        showCountry(a.iso2, a.name);
      }
      return {
        ok: true,
        found: Boolean(relation),
        between: relation
          ? `${relation.a.name} and ${relation.b.name}`
          : b
            ? `${a.name} and ${b.name}`
            : a.name,
        kind: relation?.kind || null,
        trend: relation?.trend || null,
        stories:
          relation?.stories
            .slice(0, 3)
            .map(({ title, source }) => ({ title, source })) || [],
        note: relation
          ? 'Inferred from news coverage, not confirmed events.'
          : 'No current headlines name these countries together; showing the first country instead.',
      };
    },
    theatre,
    dossier: {
      open: (a, b) => openDossier(a, b),
      close: () => dossier.close(),
      isOpen: () => dossier.open,
      current: () => dossier.data || null,
    },
    video: {
      play: (video, place) => videoPin.play(video, place),
      playFromDossier(index = 0) {
        const data = dossier.open ? dossier.data : null;
        const video = data?.videos?.[index];
        if (!video)
          return {
            ok: false,
            error: data
              ? 'This dossier has no video at that position.'
              : 'Open a dossier first; videos come from it.',
          };
        return playVideo(video, data);
      },
      stop: () => {
        const was = videoPin.playing;
        videoPin.stop();
        return { ok: true, stopped: was };
      },
      isPlaying: () => videoPin.playing,
    },
    follows: {
      list: () =>
        follows.map(({ key, label, count }) => ({
          key,
          label,
          stories: count,
        })),
      set: (a, b, on, label) => setFollow({ a, b }, label, on),
      isFollowing: (a, b) => isFollowing(dossierKey(a, b)),
    },
  });

  return () => {
    window.removeEventListener(INTEL_SELECTED_EVENT, onSelected);
    window.removeEventListener(THEATRE_SELECTED_EVENT, onTheatre);
    removeLens();
    removeControl();
    removeFollowWatch();
    videoPin.stop();
    dossier.close();
    observer.disconnect();
    desk.destroy();
    card.hide();
    store.destroy();
  };
}
