import { countryByCode } from '../../../src/data/gazetteer.js';
import { fetchText } from './fetch.js';
import { titleTokens } from './newsAnalysis.js';
import { parseFeed } from './rss.js';
import { videosAbout } from './videos.js';

/**
 * Google News national editions: [language, edition]. A country's own press is
 * read through its edition, searched for the other country's name. Countries
 * without an edition are left out rather than guessed.
 */
const EDITIONS = {
  US: ['en-US', 'US'],
  GB: ['en-GB', 'GB'],
  CA: ['en-CA', 'CA'],
  AU: ['en-AU', 'AU'],
  IN: ['en-IN', 'IN'],
  PK: ['en-PK', 'PK'],
  NG: ['en-NG', 'NG'],
  KE: ['en-KE', 'KE'],
  ZA: ['en-ZA', 'ZA'],
  UG: ['en-UG', 'UG'],
  TZ: ['en-TZ', 'TZ'],
  ET: ['en-ET', 'ET'],
  GH: ['en-GH', 'GH'],
  ZW: ['en-ZW', 'ZW'],
  NA: ['en-NA', 'NA'],
  BW: ['en-BW', 'BW'],
  IL: ['en-IL', 'IL'],
  PH: ['en-PH', 'PH'],
  SG: ['en-SG', 'SG'],
  MY: ['en-MY', 'MY'],
  IE: ['en-IE', 'IE'],
  NZ: ['en-NZ', 'NZ'],
  LB: ['en-LB', 'LB'],
  RU: ['ru', 'RU'],
  UA: ['uk', 'UA'],
  CN: ['zh-CN', 'CN'],
  TW: ['zh-TW', 'TW'],
  JP: ['ja', 'JP'],
  KR: ['ko', 'KR'],
  FR: ['fr', 'FR'],
  DE: ['de', 'DE'],
  IT: ['it', 'IT'],
  ES: ['es-419', 'MX'],
  MX: ['es-419', 'MX'],
  BR: ['pt-BR', 'BR'],
  PT: ['pt-PT', 'PT'],
  TR: ['tr', 'TR'],
  SA: ['ar', 'SA'],
  AE: ['ar', 'AE'],
  EG: ['ar', 'EG'],
  MA: ['fr', 'MA'],
  SN: ['fr', 'SN'],
  CI: ['fr', 'CI'],
  CM: ['fr', 'CM'],
  CD: ['fr', 'CD'],
  RW: ['en-KE', 'KE'],
  PL: ['pl', 'PL'],
  NL: ['nl', 'NL'],
  SE: ['sv', 'SE'],
  ID: ['id', 'ID'],
  VN: ['vi', 'VN'],
  TH: ['th', 'TH'],
  AR: ['es-419', 'AR'],
  CO: ['es-419', 'CO'],
  VE: ['es-419', 'VE'],
};

/** What one country's press is saying about another, from its own edition. */
export async function readPressAbout(
  viewer,
  subject,
  { readText = fetchText } = {},
) {
  const edition = EDITIONS[viewer.iso2];
  if (!edition) return { status: 'no-edition', items: [] };
  const [hl, gl] = edition;
  // Rwanda has no edition of its own; East Africa's is the closest.
  const query = viewer.iso2 === 'RW' ? `${subject.name} Rwanda` : subject.name;
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:3d`)}&hl=${hl}&gl=${gl}&ceid=${gl}:${hl.split('-')[0]}`;
  const items = parseFeed(await readText(url, { timeoutMs: 20_000 }), {
    limit: 15,
  }).map((item) => {
    const cut = item.title.lastIndexOf(' - ');
    return {
      title: cut > 15 ? item.title.slice(0, cut).trim() : item.title,
      outlet:
        item.publisher || (cut > 15 ? item.title.slice(cut + 3).trim() : ''),
      url: item.url,
      publishedAt: item.publishedAt,
    };
  });
  return { status: 'live', edition: gl, language: hl, items };
}

/** The words each side uses most, and the ones they share. */
export function compareFraming(left, right, limit = 8) {
  const count = (items) => {
    const totals = new Map();
    for (const item of items)
      for (const token of titleTokens(item.title))
        if (token.length > 3) totals.set(token, (totals.get(token) || 0) + 1);
    return totals;
  };
  const a = count(left);
  const b = count(right);
  const top = (map, other) =>
    [...map]
      .filter(([token, n]) => n > 1 && !other.has(token))
      .sort((x, y) => y[1] - x[1])
      .slice(0, limit)
      .map(([token]) => token);
  const shared = [...a]
    .filter(([token]) => b.has(token))
    .sort((x, y) => y[1] + b.get(y[0]) - (x[1] + b.get(x[0])))
    .slice(0, limit)
    .map(([token]) => token);
  return { shared, onlyLeft: top(a, b), onlyRight: top(b, a) };
}

const brief = (story) => ({
  id: story.id,
  title: story.title,
  url: story.url,
  source: story.source,
  outlets: story.outlets,
  publishedAt: story.publishedAt,
  firstSeenAt: story.firstSeenAt,
  priority: story.priority,
  level: story.level,
  category: story.category,
});

/**
 * Everything about one subject: a pair of countries or one country. The
 * timeline and brief come from the ranked desk; each side's framing is read
 * from that country's own news edition.
 */
export async function buildDossier(
  { news, videos },
  { a: isoA, b: isoB = '' },
  { readPress = readPressAbout, now = Date.now() } = {},
) {
  const a = countryByCode(isoA);
  const b = isoB ? countryByCode(isoB) : null;
  if (!a || (isoB && !b)) throw new TypeError('Unknown country');
  const codes = b ? [a.iso2, b.iso2] : [a.iso2];
  const stories = news.stories.filter((story) => {
    const named = new Set(story.countries.map(({ iso2 }) => iso2));
    return (
      codes.every((code) => named.has(code)) &&
      story.category !== 'entertainment'
    );
  });
  const relation = b
    ? news.theatre?.relations?.find(
        (row) =>
          [row.a.iso2, row.b.iso2].sort().join() === [...codes].sort().join(),
      ) || null
    : null;

  const sides = [];
  if (b) {
    const [left, right] = await Promise.allSettled([
      readPress(a, b),
      readPress(b, a),
    ]);
    const read = (result) =>
      result.status === 'fulfilled'
        ? result.value
        : { status: 'down', items: [] };
    const leftPress = read(left);
    const rightPress = read(right);
    const framing = compareFraming(leftPress.items, rightPress.items);
    sides.push(
      { country: a.name, iso2: a.iso2, ...leftPress, words: framing.onlyLeft },
      {
        country: b.name,
        iso2: b.iso2,
        ...rightPress,
        words: framing.onlyRight,
      },
    );
    sides.shared = framing.shared;
  }

  const neutral = stories
    .filter((story) => story.category !== 'society')
    .slice(0, 30);
  return {
    subject: b ? `${a.name} ↔ ${b.name}` : a.name,
    a: { iso2: a.iso2, name: a.name, lat: a.lat, lon: a.lon },
    b: b ? { iso2: b.iso2, name: b.name, lat: b.lat, lon: b.lon } : null,
    relation: relation && {
      kind: relation.kind,
      trend: relation.trend,
      count: relation.count,
      weight: relation.weight,
    },
    // Headline extracts, until an AI summary key is configured.
    brief: neutral
      .slice(0, 4)
      .map((story) => `${story.title} (${story.source})`),
    timeline: [...neutral]
      .sort(
        (x, y) =>
          (y.firstSeenAt || y.publishedAt) - (x.firstSeenAt || x.publishedAt),
      )
      .slice(0, 16)
      .map(brief),
    sides,
    sharedWords: sides.shared || [],
    videos: videosAbout(videos?.videos || [], codes, 8),
    builtAt: now,
  };
}
