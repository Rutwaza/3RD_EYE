import { fetchText } from './fetch.js';
import { countriesInText } from '../../../src/data/gazetteer.js';
import { classifyStory } from './newsAnalysis.js';
import { plainText } from './rss.js';

/** News channels whose public video feeds need no key. */
export const VIDEO_CHANNELS = Object.freeze([
  { id: 'UC16niRr50-MSBwiO3YDb3RA', name: 'BBC News' },
  { id: 'UCupvZG-5ko_eiXAupbDfxWw', name: 'CNN' },
  { id: 'UChqUTb7kYRX8-EiaN3XFrSQ', name: 'Reuters' },
  { id: 'UC52X5wxOL_s5yw0dQk7NtgA', name: 'Associated Press' },
  { id: 'UCQfwfsi5VrQ8yKZ-UWmAEFg', name: 'France 24' },
  { id: 'UCknLrEdhRCp1aegoMqRaCZg', name: 'DW News' },
  { id: 'UCoMdktPbSTixAyNGwb-UYkQ', name: 'Sky News' },
  { id: 'UC7fWeaHhqgM4Ry-RMpM2YYw', name: 'TRT World' },
  { id: 'UCIALMKvObZNtJ6AmdCLP7Lg', name: 'Bloomberg' },
  { id: 'UCvJJ_dzjViJCoLf5uKUTwoA', name: 'CNBC' },
  { id: 'UC8p1vwvWtl6T73JiExfWs1g', name: 'CBS News' },
  { id: 'UC1_E8NeF5QHY2dtdLRBCCLA', name: 'Africanews', home: 'africa' },
  { id: 'UCKVsdeoHExltrWMuK0hOWmg', name: 'KTN News Kenya', home: 'KE' },
  { id: 'UCqBJ47FjJcl61fmSbcadAVg', name: 'NTV Kenya', home: 'KE' },
  { id: 'UCwga1dPCqBddbtq5KYRii2g', name: 'NTV Uganda', home: 'UG' },
  { id: 'UC8yH-uI81UUtEMDsowQyx1g', name: 'SABC News', home: 'ZA' },
  { id: 'UCI3RT5PGmdi1KVp9FG_CneA', name: 'eNCA', home: 'ZA' },
  { id: 'UCEXGDNclvmg6RW0vipJYsTQ', name: 'Channels Television', home: 'NG' },
]);

const VIDEO_ID = /^[\w-]{11}$/;
/** A channel that times out keeps showing its last good list. */
const lastGood = new Map();

/** Parse one channel's Atom feed into videos. Unsafe ids are skipped. */
export function parseVideoFeed(xml, channel) {
  const videos = [];
  for (const [, entry] of String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = /<yt:videoId>([^<]+)<\/yt:videoId>/.exec(entry)?.[1];
    const title = plainText(
      /<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] || '',
      200,
    );
    const publishedAt = Date.parse(
      /<published>([^<]+)<\/published>/.exec(entry)?.[1],
    );
    if (!VIDEO_ID.test(id || '') || !title) continue;
    // Shorts and clips with no subject add noise to a news desk.
    if (/#shorts?\b/i.test(title)) continue;
    videos.push({
      id,
      title,
      channel: channel.name,
      channelHome: channel.home || null,
      publishedAt: Number.isFinite(publishedAt) ? publishedAt : null,
      thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    });
  }
  return videos;
}

/** Latest videos from every channel, tagged with countries and a desk. */
export async function readVideos({
  channels = VIDEO_CHANNELS,
  readText = fetchText,
  now = Date.now(),
} = {}) {
  const results = await Promise.allSettled(
    channels.map(async (channel) =>
      parseVideoFeed(
        await readText(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`,
          { timeoutMs: 30_000, maxBytes: 1024 * 1024 },
        ),
        channel,
      ),
    ),
  );
  results.forEach((result, index) => {
    const { id } = channels[index];
    if (result.status === 'fulfilled') lastGood.set(id, result.value);
    else if (lastGood.has(id))
      results[index] = { status: 'stale', value: lastGood.get(id) };
  });
  const videos = results
    .flatMap((result) => result.value || [])
    .filter(
      (video) => !video.publishedAt || now - video.publishedAt < 4 * 86_400_000,
    )
    .map((video) => ({
      ...video,
      countries: countriesInText(video.title)
        .slice(0, 3)
        .map(({ iso2, name }) => ({ iso2, name })),
      category: classifyStory({ title: video.title }),
    }))
    .sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
  if (!videos.length) throw new Error('No video channel answered');
  return {
    videos: videos.slice(0, 240),
    channels: channels.map((channel, index) => ({
      name: channel.name,
      status:
        results[index].status === 'fulfilled'
          ? 'live'
          : results[index].status === 'stale'
            ? 'stale'
            : 'down',
    })),
  };
}

/** Videos about one or two countries, newest first. */
export function videosAbout(videos, isoCodes, limit = 8) {
  const wanted = new Set(isoCodes);
  return videos
    .map((video) => ({
      video,
      hits: video.countries.filter(({ iso2 }) => wanted.has(iso2)).length,
    }))
    .filter(({ hits }) => hits > 0)
    .sort(
      (a, b) =>
        b.hits - a.hits ||
        (b.video.publishedAt || 0) - (a.video.publishedAt || 0),
    )
    .slice(0, limit)
    .map(({ video }) => video);
}
