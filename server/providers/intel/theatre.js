import { countryByCode } from '../../../src/data/gazetteer.js';

/** Which lens each story desk belongs to. Disasters and health show in ALL only. */
export const LENS_OF_CATEGORY = Object.freeze({
  conflict: 'politics',
  geopolitics: 'politics',
  technology: 'tech',
  economy: 'economy',
});
export const LENSES = Object.freeze(['all', 'politics', 'tech', 'economy']);

const CYBER =
  /\b(?:cyber\w*|hack(?:ers?|ed|ing)?|ransomware|malware|espionage|spyware|data breach)\b/i;
const TRADE =
  /\b(?:tariffs?|trade|exports?|imports?|sanctions?|embargo|deal|investment|loans?|debt|currency|oil|gas|minerals?)\b/i;
const MILITARY =
  /\b(?:war|attack\w*|strikes?|missiles?|drones?|troops|army|military|invasion|invades?|shelling|clash\w*|fighting|rebels?|ceasefire|bomb\w*|killed|offensive|border)\b/i;
const MILITARY_STRONG =
  /\b(?:war|attack\w*|strikes?|missiles?|drones?|troops|invasion|invades?|shelling|clash\w*|fighting|bomb\w*|killed|offensive)\b/i;
const DIPLOMATIC =
  /\b(?:summons?|summoned|ambassadors?|envoys?|talks|visits?|treaty|summit|diplomat\w*|recogni[sz]\w*|ties)\b/i;
/** Roundups name many unrelated countries in one headline. */
const ROUNDUP =
  /\b(?:in brief|live|briefing|news wrap|round-?up|what we know|morning|evening|digest|headlines)\b/i;
const CHIPS = /\b(?:chips?|semiconductors?|AI|export controls?)\b/;

/**
 * What kind of contact two countries are in, judged from one story. The kinds
 * drive arc colour: military, diplomatic, trade, cyber and tech.
 */
export function relationKind(story) {
  const text = `${story.title} ${story.summary || ''}`;
  if (CYBER.test(text)) return 'cyber';
  if (DIPLOMATIC.test(story.title) && !MILITARY_STRONG.test(story.title))
    return 'diplomatic';
  if (story.category === 'conflict' || MILITARY.test(story.title))
    return 'military';
  if (story.category === 'technology' || CHIPS.test(story.title)) return 'tech';
  if (story.category === 'economy' || TRADE.test(story.title)) return 'trade';
  return 'diplomatic';
}

const KIND_LENS = {
  military: 'politics',
  diplomatic: 'politics',
  cyber: 'tech',
  tech: 'tech',
  trade: 'economy',
};

const place = (iso2) => {
  const country = countryByCode(iso2);
  return country
    ? {
        iso2,
        name: country.name,
        lat: country.lat,
        lon: country.lon,
        africa: country.africa,
        eastAfrica: country.eastAfrica,
      }
    : null;
};

const brief = (story) => ({
  id: story.id,
  title: story.title,
  url: story.url,
  source: story.source,
  outlets: story.outlets,
  publishedAt: story.publishedAt,
  priority: story.priority,
  category: story.category,
  level: story.level,
});

/**
 * Turn ranked stories into what the globe draws: country attention per lens,
 * country pairs in contact, and pinned events. Pairs are inferred from
 * coverage — two countries named together — never from ground reports.
 */
export function buildTheatre(stories, { now = Date.now() } = {}) {
  const attention = Object.fromEntries(LENSES.map((lens) => [lens, {}]));
  const pairs = new Map();
  const events = [];
  for (const story of stories) {
    if (story.category === 'entertainment' || !story.countries.length) continue;
    const lens = LENS_OF_CATEGORY[story.category] || null;
    const weight =
      (story.priority / 100) * (1 + Math.min(4, story.outlets - 1) * 0.35);
    story.countries.forEach((country, index) => {
      const share = weight * (index ? 0.55 : 1);
      attention.all[country.iso2] = (attention.all[country.iso2] || 0) + share;
      if (lens)
        attention[lens][country.iso2] =
          (attention[lens][country.iso2] || 0) + share;
    });
    // Only countries named in the headline make a pair; the summary's
    // background mentions would link everything to everything.
    const named = story.titleCountries || story.countries.slice(0, 3);
    if (
      lens &&
      named.length >= 2 &&
      named.length <= 4 &&
      !ROUNDUP.test(story.title)
    ) {
      const kind = relationKind(story);
      // Every pair includes the headline's first country, its subject.
      for (let i = 0; i < 1; i += 1)
        for (let j = 1; j < named.length; j += 1) {
          const [a, b] = [named[i].iso2, named[j].iso2].sort();
          if (a === b) continue;
          const key = `${a}-${b}`;
          const row = pairs.get(key) || {
            id: key,
            a,
            b,
            kinds: {},
            weight: 0,
            count: 0,
            recent: 0,
            earlier: 0,
            lastAt: 0,
            stories: [],
          };
          row.kinds[kind] = (row.kinds[kind] || 0) + weight;
          row.weight += weight;
          row.count += 1;
          const age = now - story.publishedAt;
          if (age < 12 * 3_600_000) row.recent += weight;
          else if (age < 36 * 3_600_000) row.earlier += weight;
          row.lastAt = Math.max(row.lastAt, story.publishedAt);
          if (row.stories.length < 8) row.stories.push(brief(story));
          pairs.set(key, row);
        }
    }
    if (story.level === 'critical' || story.level === 'high')
      events.push({
        ...brief(story),
        lens: lens || 'all',
        place: story.place,
      });
  }

  const relations = [...pairs.values()]
    .map((row) => {
      const kind = Object.entries(row.kinds).sort((x, y) => y[1] - x[1])[0][0];
      return {
        id: row.id,
        a: place(row.a),
        b: place(row.b),
        kind,
        lens: KIND_LENS[kind],
        weight: Math.round(row.weight * 100) / 100,
        count: row.count,
        trend:
          row.recent > row.earlier * 1.3
            ? 'rising'
            : row.recent < row.earlier * 0.7
              ? 'cooling'
              : 'steady',
        lastAt: row.lastAt,
        stories: row.stories,
      };
    })
    .filter((row) => row.a && row.b)
    .sort((x, y) => y.weight - x.weight)
    .slice(0, 80);

  const round = (table) =>
    Object.fromEntries(
      Object.entries(table)
        .map(([iso2, value]) => [iso2, Math.round(value * 100) / 100])
        .sort((x, y) => y[1] - x[1]),
    );
  return {
    attention: Object.fromEntries(
      LENSES.map((lens) => [lens, round(attention[lens])]),
    ),
    relations,
    events: events.filter((event) => event.place).slice(0, 60),
  };
}
