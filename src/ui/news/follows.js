/** Followed subjects and their escalation checks. Pure, apart from storage. */
export const FOLLOWS_KEY = 'third-eye:follows:v1';
const LIMIT = 24;

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function loadFollows(store = storage()) {
  try {
    const rows = JSON.parse(store?.getItem(FOLLOWS_KEY) || '[]');
    return Array.isArray(rows)
      ? rows
          .filter((row) => row && /^[A-Z]{2}(-[A-Z]{2})?$/.test(row.key))
          .slice(0, LIMIT)
      : [];
  } catch {
    return [];
  }
}

export function saveFollows(rows, store = storage()) {
  try {
    store?.setItem(FOLLOWS_KEY, JSON.stringify(rows.slice(0, LIMIT)));
  } catch {
    // The session keeps them even when storage refuses.
  }
}

/** How much coverage a subject has right now. */
export function measure(news, key) {
  const codes = key.split('-');
  const stories = (news?.stories || []).filter((story) => {
    const named = new Set(story.countries.map(({ iso2 }) => iso2));
    return (
      story.category !== 'entertainment' &&
      codes.every((code) => named.has(code))
    );
  });
  return {
    count: stories.length,
    weight:
      Math.round(
        stories.reduce((sum, story) => sum + story.priority / 100, 0) * 100,
      ) / 100,
    critical: stories
      .filter((story) => story.level === 'critical')
      .map(({ id }) => id),
    lead: stories[0] || null,
  };
}

/**
 * Compare each followed subject with its last measurement. Escalation means a
 * new critical story, or coverage up by a half with at least two more stories.
 */
export function checkFollows(rows, news) {
  const alerts = [];
  const next = rows.map((row) => {
    const now = measure(news, row.key);
    const fresh = now.critical.filter(
      (id) => !(row.critical || []).includes(id),
    );
    const grew =
      row.weight > 0 &&
      now.weight >= row.weight * 1.5 &&
      now.count >= (row.count || 0) + 2;
    if (fresh.length || grew)
      alerts.push({
        key: row.key,
        label: row.label,
        reason: fresh.length ? 'New critical story' : 'Coverage is rising fast',
        story: now.lead,
      });
    return {
      ...row,
      count: now.count,
      weight: now.weight,
      critical: now.critical,
    };
  });
  return { rows: next, alerts };
}
