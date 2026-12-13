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

/** The details of one map record or story, shown over the globe. */
export class IntelCard {
  constructor({
    root,
    onFly,
    onOpenDesk,
    onRead,
    onDossier = () => {},
    findStory = () => null,
  }) {
    this.root = root;
    this.actions = { onFly, onOpenDesk, onRead, onDossier };
    this.findStory = findStory;
  }

  _storyList(stories) {
    return el(
      'ol',
      { class: 'intel-card-stories' },
      stories.map((story) =>
        el(
          'li',
          { dataset: { category: story.category } },
          el('button', {
            type: 'button',
            text: story.title,
            onClick: () => this.showStory(story),
          }),
          el('small', {
            text: `${story.source} · ${relativeTime(story.publishedAt)} · P${story.priority}${story.outlets > 1 ? ` · ${story.outlets} outlets` : ''}`,
          }),
        ),
      ),
    );
  }

  /** Two countries in contact, with the coverage that links them. */
  showRelation(relation) {
    this._frame(
      `${relation.kind.toUpperCase()} · ${TREND[relation.trend] || ''} · ${relation.count} STORIES`,
      `${relation.a.name} ↔ ${relation.b.name}`,
      KIND_COLORS[relation.kind],
      [
        el('p', {
          class: 'intel-card-note',
          text: 'Inferred from current headlines that name both countries. It is not a confirmed event.',
        }),
        this._storyList(relation.stories),
        el(
          'div',
          { class: 'story-actions' },
          el('button', {
            type: 'button',
            class: 'primary',
            text: 'OPEN DOSSIER',
            onClick: () =>
              this.actions.onDossier(relation.a.iso2, relation.b.iso2),
          }),
          el('button', {
            type: 'button',
            text: relation.a.name.toUpperCase(),
            onClick: () => this.actions.onFly(relation.a),
          }),
          el('button', {
            type: 'button',
            text: relation.b.name.toUpperCase(),
            onClick: () => this.actions.onFly(relation.b),
          }),
          el('button', {
            type: 'button',
            text: 'WORLD DESK',
            onClick: () => this.actions.onOpenDesk(),
          }),
        ),
      ],
    );
  }

  /** One country: what the press is saying about it now. */
  showCountry(country, stories, news) {
    const pairs = (news?.theatre?.relations || []).filter((relation) =>
      [relation.a.iso2, relation.b.iso2].includes(country.iso2),
    );
    const categories = {};
    for (const story of stories)
      categories[story.category] = (categories[story.category] || 0) + 1;
    this._frame(
      `COUNTRY · ${stories.length} STORIES IN THE LAST DAYS`,
      country.name,
      '#ff7a59',
      [
        el(
          'div',
          { class: 'intel-card-tags' },
          Object.entries(categories)
            .sort((a, b) => b[1] - a[1])
            .map(([category, count]) =>
              el('span', {
                dataset: { category },
                text: `${category} ${count}`,
              }),
            ),
        ),
        pairs.length &&
          el(
            'div',
            { class: 'intel-card-tags' },
            pairs.slice(0, 6).map((relation) =>
              el('button', {
                type: 'button',
                style: { '--cat': KIND_COLORS[relation.kind] },
                text: `↔ ${relation.a.iso2 === country.iso2 ? relation.b.name : relation.a.name} · ${relation.kind}`,
                onClick: () => this.showRelation(relation),
              }),
            ),
          ),
        this._storyList(stories.slice(0, 8)),
        el(
          'div',
          { class: 'story-actions' },
          el('button', {
            type: 'button',
            class: 'primary',
            text: 'OPEN DOSSIER',
            onClick: () => this.actions.onDossier(country.iso2),
          }),
        ),
      ],
    );
  }

  hide() {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  _frame(kicker, title, color, nodes) {
    this.root.style.setProperty('--card-accent', color || '#35d6ff');
    this.root.replaceChildren(
      el(
        'header',
        { class: 'intel-card-head' },
        el('span', { text: kicker }),
        el('button', {
          type: 'button',
          text: '×',
          'aria-label': 'Close details',
          onClick: () => this.hide(),
        }),
      ),
      el('h3', { text: title }),
      ...nodes.filter(Boolean),
    );
    this.root.hidden = false;
  }

  showRecord({ layerName, item, kind }) {
    this._frame(layerName.toUpperCase(), item.title, kind?.color, [
      item.details?.length &&
        el(
          'dl',
          {},
          item.details.flatMap(([name, value]) => [
            el('dt', { text: name }),
            el('dd', { text: String(value) }),
          ]),
        ),
      item.summary && el('p', { text: item.summary }),
      item.stories?.length &&
        el(
          'ol',
          { class: 'intel-card-stories' },
          item.stories.map((story) =>
            el(
              'li',
              { dataset: { category: story.category } },
              el('button', {
                type: 'button',
                text: story.title,
                onClick: () => this.showStory(story),
              }),
              el('small', {
                text: `${story.source} · ${relativeTime(story.publishedAt)} · P${story.priority}`,
              }),
            ),
          ),
        ),
      el(
        'footer',
        {},
        el('span', {
          text: [item.source, `${item.lat.toFixed(3)}, ${item.lon.toFixed(3)}`]
            .filter(Boolean)
            .join(' · '),
        }),
        item.at && el('span', { text: `${relativeTime(item.at)} ago` }),
      ),
      el(
        'div',
        { class: 'story-actions' },
        el('button', {
          type: 'button',
          text: 'FLY HERE',
          onClick: () => this.actions.onFly(item),
        }),
        safeUrl(item.url) && externalLink(item.url, 'OPEN SOURCE'),
      ),
    ]);
  }

  showStory(brief) {
    // Globe pins carry a short form of the story; the desk has the full one.
    const story = brief.sources
      ? brief
      : this.findStory(brief.id) || { ...brief, summary: '', sources: [] };
    this.actions.onRead(story.id);
    this._frame(
      `${story.category.toUpperCase()} · ${story.level.toUpperCase()} · P${story.priority}`,
      story.title,
      `var(--cat-${story.category}, #35d6ff)`,
      [
        story.summary && el('p', { text: story.summary }),
        el(
          'ul',
          { class: 'lead-sources' },
          story.sources
            .slice(0, 6)
            .map((source) =>
              el(
                'li',
                {},
                externalLink(
                  source.url,
                  `${source.name} · ${relativeTime(source.publishedAt)}`,
                ),
              ),
            ),
        ),
        el(
          'div',
          { class: 'story-actions' },
          story.place &&
            el('button', {
              type: 'button',
              text: 'FLY HERE',
              onClick: () => this.actions.onFly(story.place),
            }),
          el('button', {
            type: 'button',
            text: 'WORLD DESK',
            onClick: () => this.actions.onOpenDesk(),
          }),
          safeUrl(story.url) && externalLink(story.url, 'OPEN SOURCE'),
        ),
      ],
    );
  }
}
