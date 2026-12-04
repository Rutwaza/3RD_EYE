import { countriesInText } from '../../data/gazetteer.js';
import { LENS_CATEGORIES } from '../lens.js';

const short = (story) => ({
  title: story.title,
  source: story.source,
  outlets: story.outlets,
  priority: story.priority,
  category: story.category,
  ageMinutes: Math.round((Date.now() - story.publishedAt) / 60_000),
});

/** Resolve a spoken country name ("Kenya", "Kenyan", "DRC"). */
export function resolveCountry(name) {
  const [country] = countriesInText(
    String(name || '').replace(/^\w/, (c) => c.toUpperCase()),
  );
  return country || null;
}

/** A compact picture of the world, or of one country, for a spoken answer. */
export function summarizeSituation(
  news,
  { lens = 'all', country = '', limit = 5 } = {},
) {
  if (!news?.stories)
    return { ok: false, error: 'The news desk has not loaded yet' };
  const categories = LENS_CATEGORIES[lens];
  const inLens = (story) => !categories || categories.includes(story.category);
  const theatre = news.theatre || { relations: [], attention: {} };
  const place = country ? resolveCountry(country) : null;
  if (country && !place)
    return { ok: false, error: `No country matched "${country}"` };
  const max = Math.max(1, Math.min(10, Number(limit) || 5));
  const stories = news.stories
    .filter((story) => story.category !== 'entertainment' && inLens(story))
    .filter(
      (story) =>
        !place || story.countries.some(({ iso2 }) => iso2 === place.iso2),
    );
  const relations = theatre.relations
    .filter((relation) => lens === 'all' || relation.lens === lens)
    .filter(
      (relation) =>
        !place ||
        relation.a.iso2 === place.iso2 ||
        relation.b.iso2 === place.iso2,
    );
  return {
    ok: true,
    lens,
    country: place?.name || null,
    note: 'Country pairs are inferred from news coverage, not confirmed events.',
    conflicts: relations.slice(0, max).map((relation) => ({
      between: `${relation.a.name} and ${relation.b.name}`,
      kind: relation.kind,
      trend: relation.trend,
      stories: relation.count,
      lead: relation.stories[0]?.title,
    })),
    hotspots: place
      ? []
      : Object.entries(theatre.attention?.[lens] || {})
          .slice(0, max)
          .map(
            ([iso2]) =>
              news.hotspots.find((spot) => spot.iso2 === iso2)?.name || iso2,
          ),
    topStories: stories.slice(0, max).map(short),
    updatedMinutesAgo: Math.round((Date.now() - news.updatedAt) / 60_000),
  };
}

/** The strongest relation for one or two countries. */
export function findRelation(news, countryA, countryB = '') {
  const a = resolveCountry(countryA);
  const b = countryB ? resolveCountry(countryB) : null;
  if (!a) return { ok: false, error: `No country matched "${countryA}"` };
  if (countryB && !b)
    return { ok: false, error: `No country matched "${countryB}"` };
  const relation = (news?.theatre?.relations || []).find(
    (row) =>
      [row.a.iso2, row.b.iso2].includes(a.iso2) &&
      (!b || [row.a.iso2, row.b.iso2].includes(b.iso2)),
  );
  return { ok: true, a, b, relation: relation || null };
}
