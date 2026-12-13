import { el, externalLink, safeUrl } from './dom.js';
import { relativeTime } from './deskModel.js';

const KIND_COLORS = {
  military: '#ff4d6d',
  diplomatic: '#a98bff',
  trade: '#3ee6a8',
  cyber: '#35d6ff',
  tech: '#ffd166',
};
const TREND = { rising: '▲ RISING', cooling: '▼ COOLING', steady: '• STEADY' };
const LANGUAGES = {
  ru: 'Russian',
  uk: 'Ukrainian',
  'zh-CN': 'Chinese',
  'zh-TW': 'Chinese',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  'es-419': 'Spanish',
  'pt-BR': 'Portuguese',
  'pt-PT': 'Portuguese',
  tr: 'Turkish',
  ar: 'Arabic',
  pl: 'Polish',
  nl: 'Dutch',
  sv: 'Swedish',
  id: 'Indonesian',
  vi: 'Vietnamese',
  th: 'Thai',
};

/** Key for one dossier subject: a country, or a pair in a stable order. */
export const dossierKey = (a, b = '') =>
  [a, b].filter(Boolean).sort().join('-');

/** The Dossier: everything about one country or one pair of countries. */
export class Dossier {
  constructor({
    root,
    fetchImpl = (...args) => globalThis.fetch(...args),
    actions,
  }) {
    this.root = root;
    this.fetch = fetchImpl;
    this.actions = actions;
    this.current = null;
    this.request = null;
  }

  get open() {
    return !this.root.hidden;
  }

  close() {
    this.request?.abort();
    this.current = null;
    this.root.hidden = true;
    this.root.replaceChildren();
    document.body.classList.remove('dossier-open');
  }

  /** Open on two countries, or one. Codes are ISO 3166 alpha-2. */
  async show(a, b = '') {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.current = { a, b, key: dossierKey(a, b) };
    this.root.hidden = false;
    document.body.classList.add('dossier-open');
    this._loading();
    try {
      const query = new URLSearchParams({ a, ...(b ? { b } : {}) });
      const response = await this.fetch(`/api/intel/dossier?${query}`, {
        signal: request.signal,
        cache: 'no-store',
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body)
        throw new Error(body?.error || `HTTP ${response.status}`);
      if (request.signal.aborted) return null;
      this.data = body;
      this.render(body);
      return body;
    } catch (error) {
      if (request.signal.aborted) return null;
      this._message('The dossier could not be read', error.message);
      return null;
    }
  }

  _head(kicker, title, color) {
    const following = this.actions.isFollowing(this.current.key);
    this.root.style.setProperty('--dossier', color);
    return el(
      'header',
      { class: 'dossier-head' },
      el(
        'div',
        { class: 'dossier-kicker' },
        el('span', { text: kicker }),
        el('button', {
          type: 'button',
          class: 'dossier-close',
          text: '×',
          'aria-label': 'Close the dossier',
          onClick: () => this.close(),
        }),
      ),
      el('h2', { text: title }),
      el(
        'div',
        { class: 'dossier-actions' },
        el('button', {
          type: 'button',
          class: following ? 'active' : '',
          'aria-pressed': String(following),
          text: following ? 'FOLLOWING' : 'FOLLOW',
          title: 'Alert me when this escalates',
          onClick: () => {
            this.actions.toggleFollow(
              this.current,
              this.data?.subject || title,
            );
            this.render(this.data);
          },
        }),
        el('button', {
          type: 'button',
          text: 'SHOW ON GLOBE',
          onClick: () => this.actions.showOnGlobe(this.data),
        }),
      ),
    );
  }

  _loading() {
    this.root.replaceChildren(
      el(
        'div',
        { class: 'dossier-body' },
        el('div', { class: 'dossier-loading' }, el('i'), el('i'), el('i')),
        el('p', {
          class: 'mono-dim',
          text: 'Reading both sides’ press and the news channels…',
        }),
      ),
    );
  }

  _message(title, text) {
    this.root.replaceChildren(
      this._head('DOSSIER', title, '#ff9f43'),
      el('div', { class: 'dossier-body' }, el('p', { text })),
    );
  }

  _section(title, ...children) {
    return el(
      'section',
      { class: 'dossier-section' },
      el('h3', { text: title }),
      ...children,
    );
  }

  render(data) {
    if (!data) return;
    const relation = data.relation;
    const color = KIND_COLORS[relation?.kind] || '#ff7a59';
    const kicker = relation
      ? `${relation.kind.toUpperCase()} · ${TREND[relation.trend] || ''} · ${relation.count} STORIES`
      : data.b
        ? 'NOT NAMED TOGETHER IN CURRENT HEADLINES'
        : `COUNTRY · ${data.timeline.length} STORIES`;
    const sections = [];

    sections.push(
      this._section(
        'BRIEF',
        data.brief.length
          ? el(
              'ul',
              { class: 'dossier-brief' },
              data.brief.map((line) => el('li', { text: line })),
            )
          : el('p', { class: 'mono-dim', text: 'No current headlines yet.' }),
        el('p', {
          class: 'dossier-note',
          text: relation
            ? 'Headline extracts. Country pairs are inferred from news coverage, not confirmed events.'
            : 'Headline extracts.',
        }),
      ),
    );

    if (data.videos.length)
      sections.push(
        this._section(
          `VIDEOS · ${data.videos.length}`,
          el(
            'div',
            { class: 'dossier-videos' },
            data.videos.map((video) =>
              el(
                'button',
                {
                  type: 'button',
                  class: 'dossier-video',
                  title: `${video.channel}: ${video.title}`,
                  onClick: () => this.actions.playVideo(video, data),
                },
                el('img', {
                  src: safeUrl(video.thumbnail),
                  alt: '',
                  loading: 'lazy',
                  referrerpolicy: 'no-referrer',
                }),
                el('span', {
                  class: 'dossier-play',
                  'aria-hidden': 'true',
                  text: '▶',
                }),
                el('b', { text: video.title }),
                el('small', {
                  text: `${video.channel}${video.publishedAt ? ` · ${relativeTime(video.publishedAt)}` : ''}`,
                }),
              ),
            ),
          ),
        ),
      );

    if (data.sides.length === 2)
      sections.push(
        this._section(
          'HOW EACH SIDE TELLS IT',
          el(
            'div',
            { class: 'dossier-sides' },
            data.sides.map((side) => this._side(side)),
          ),
          data.sharedWords.length > 0 &&
            el(
              'div',
              { class: 'dossier-shared' },
              el('span', { text: 'BOTH SAY' }),
              data.sharedWords.map((word) => el('i', { text: word })),
            ),
          el('p', {
            class: 'dossier-note',
            text: 'Read from each country’s own Google News edition, in its own language.',
          }),
        ),
      );

    sections.push(
      this._section(
        'TIMELINE',
        data.timeline.length
          ? el(
              'ol',
              { class: 'dossier-timeline' },
              data.timeline.map((story) =>
                el(
                  'li',
                  { dataset: { level: story.level, category: story.category } },
                  el('time', {
                    text: relativeTime(story.firstSeenAt || story.publishedAt),
                  }),
                  el(
                    'div',
                    {},
                    externalLink(story.url, story.title),
                    el('small', {
                      text: `${story.source}${story.outlets > 1 ? ` · ${story.outlets} outlets` : ''} · P${story.priority}`,
                    }),
                  ),
                ),
              ),
            )
          : el('p', {
              class: 'mono-dim',
              text: 'Nothing in the last five days.',
            }),
      ),
    );

    this.root.replaceChildren(
      this._head(kicker, data.subject, color),
      el('div', { class: 'dossier-body' }, sections.filter(Boolean)),
    );
  }

  _side(side) {
    const language = LANGUAGES[side.language];
    return el(
      'div',
      { class: 'dossier-side' },
      el('h4', { text: `${side.country}’s press` }),
      el('small', {
        class: 'mono-dim',
        text:
          side.status === 'live'
            ? `${side.items.length} headlines${language ? ` · in ${language}` : ''}`
            : side.status === 'no-edition'
              ? 'No national news edition to read'
              : 'Unavailable right now',
      }),
      side.words?.length > 0 &&
        el(
          'div',
          { class: 'dossier-words' },
          side.words.map((word) => el('i', { text: word })),
        ),
      el(
        'ul',
        {},
        side.items.slice(0, 6).map((item) =>
          el(
            'li',
            {},
            externalLink(item.url, item.title),
            el('small', {
              text: [
                item.outlet,
                item.publishedAt && relativeTime(item.publishedAt),
              ]
                .filter(Boolean)
                .join(' · '),
            }),
          ),
        ),
      ),
    );
  }
}
