import path from 'node:path';
import { makeRateLimiter, clientKey } from './common/rate-limit.js';
import { createCachedFeed } from './intel/fetch.js';
import { createNewsReader } from './intel/news.js';
import { buildTheatre } from './intel/theatre.js';
import { readCalendar, readMarkets } from './intel/calendar.js';
import { readVideos } from './intel/videos.js';
import { buildDossier } from './intel/dossier.js';
import {
  readCrises,
  readDisplacement,
  readEconomy,
  readEnvironment,
  readOutbreaks,
  readRivers,
  readSeismic,
  readVolcanoActivity,
} from './intel/africaFeeds.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function defaultLoaders() {
  return {
    news: [90_000, createNewsReader()],
    calendar: [2 * HOUR, () => readCalendar()],
    markets: [10 * MINUTE, () => readMarkets()],
    seismic: [5 * MINUTE, () => readSeismic()],
    crises: [10 * MINUTE, () => readCrises()],
    outbreaks: [6 * HOUR, () => readOutbreaks()],
    environment: [20 * MINUTE, () => readEnvironment()],
    rivers: [6 * HOUR, () => readRivers()],
    economy: [7 * 24 * HOUR, () => readEconomy()],
    displacement: [7 * 24 * HOUR, () => readDisplacement()],
    volcanoes: [6 * HOUR, () => readVolcanoActivity()],
    videos: [15 * MINUTE, () => readVideos()],
  };
}

const DERIVED = {
  theatre: {
    from: 'news',
    // A copy saved before the theatre existed is worked out on the spot.
    pick: (news) => ({
      ...(news.theatre || buildTheatre(news.stories)),
      hotspots: news.hotspots,
    }),
  },
};

/** Serve a fixed set of public feeds; callers can never choose a URL. */
const DOSSIER_TTL_MS = 20 * MINUTE;
const DOSSIER_CACHE_LIMIT = 80;
const ISO2 = /^[A-Z]{2}$/;

export function createIntelMiddleware({
  loaders = defaultLoaders(),
  makeDossier = buildDossier,
  cacheDirectory = path.join(process.cwd(), '.gev-cache', 'intel'),
  allow = makeRateLimiter({ windowMs: MINUTE, max: 120, globalMax: 480 }),
} = {}) {
  const feeds = new Map(
    Object.entries(loaders).map(([name, [ttlMs, load]]) => [
      name,
      createCachedFeed({ name, ttlMs, load, cacheDirectory }),
    ]),
  );
  const dossiers = new Map();

  /** One dossier per pair, cached briefly; each costs two edition reads. */
  async function readDossier(params) {
    const [a, b] = [params.get('a'), params.get('b')].map((value) =>
      String(value || '').toUpperCase(),
    );
    if (!ISO2.test(a) || (b && !ISO2.test(b)))
      throw new TypeError('Two-letter country codes are required');
    const key = [a, b].filter(Boolean).sort().join('-');
    const held = dossiers.get(key);
    if (held && Date.now() - held.at < DOSSIER_TTL_MS) return held;
    const readVideoFeed = feeds.get('videos');
    const [news, videos] = await Promise.all([
      feeds.get('news')(),
      readVideoFeed ? readVideoFeed().catch(() => null) : null,
    ]);
    const data = await makeDossier(
      { news: news.data, videos: videos?.data },
      { a, b },
    );
    const entry = { at: Date.now(), data, stale: news.stale };
    dossiers.delete(key);
    dossiers.set(key, entry);
    while (dossiers.size > DOSSIER_CACHE_LIMIT)
      dossiers.delete(dossiers.keys().next().value);
    return entry;
  }

  return async function intelMiddleware(request, response) {
    const reply = (status, payload) => {
      response.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(JSON.stringify(payload));
    };
    if (request.method !== 'GET')
      return reply(405, { error: 'Method Not Allowed' });
    if (!allow(clientKey(request)))
      return reply(429, { error: 'Rate limit exceeded' });
    const url = new URL(request.url || '/', 'http://localhost');
    const name = url.pathname.replace(/^\/+|\/+$/g, '');
    if (name === 'dossier') {
      try {
        const { at, data, stale } = await readDossier(url.searchParams);
        return reply(200, { ...data, updatedAt: at, stale });
      } catch (error) {
        if (error instanceof TypeError)
          return reply(400, { error: error.message });
        console.warn('[Intel] dossier unavailable:', error?.message || error);
        return reply(503, { error: 'This dossier is unavailable right now' });
      }
    }
    // Derived views reuse the news read, so the globe adds no upstream traffic.
    const derived = DERIVED[name];
    const read = derived
      ? async () => {
          const entry = await feeds.get(derived.from)();
          return { ...entry, data: derived.pick(entry.data) };
        }
      : feeds.get(name);
    if (!read) return reply(404, { error: 'Unknown intelligence feed' });
    try {
      const { at, data, stale } = await read();
      return reply(200, { ...data, updatedAt: at, stale });
    } catch (error) {
      console.warn(`[Intel] ${name} unavailable:`, error?.message || error);
      return reply(503, { error: 'This source is unavailable right now' });
    }
  };
}

export function intelProxy(options) {
  const middleware = createIntelMiddleware(options);
  // Vite treats a returned function as a post-hook, so this returns nothing.
  const install = (server) => {
    server.middlewares.use('/api/intel', middleware);
  };
  return {
    name: 'third-eye-intel',
    configureServer: install,
    configurePreviewServer: install,
  };
}
