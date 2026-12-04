/** The globe's lens: what the country glow, arcs and pins are about. */

export const LENS_IDS = Object.freeze(['all', 'politics', 'tech', 'economy']);
export const LENS_LABELS = Object.freeze({
  all: 'ALL',
  politics: 'POLITICS',
  tech: 'TECH',
  economy: 'ECONOMY',
});
/** Desks each lens keeps on the World Desk. */
export const LENS_CATEGORIES = Object.freeze({
  all: null,
  politics: ['conflict', 'geopolitics'],
  tech: ['technology'],
  economy: ['economy'],
});
export const LENS_EVENT = 'third-eye:lens-changed';
const STORAGE_KEY = 'third-eye:lens:v1';

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

let current = (() => {
  const saved = storage()?.getItem(STORAGE_KEY);
  return LENS_IDS.includes(saved) ? saved : 'all';
})();

export function getLens() {
  return current;
}

/** Change the lens. Unknown values are refused, not guessed. */
export function setLens(lens, { origin = 'user' } = {}) {
  const next = String(lens || '').toLowerCase();
  if (!LENS_IDS.includes(next)) return { ok: false, lens: current };
  if (next !== current) {
    current = next;
    try {
      storage()?.setItem(STORAGE_KEY, next);
    } catch {
      // The lens still applies for this session.
    }
    globalThis.window?.dispatchEvent(
      new CustomEvent(LENS_EVENT, { detail: { lens: next, origin } }),
    );
  }
  return { ok: true, lens: current };
}

export function onLensChange(listener) {
  const handler = (event) => listener(event.detail.lens, event.detail);
  globalThis.window?.addEventListener(LENS_EVENT, handler);
  return () => globalThis.window?.removeEventListener(LENS_EVENT, handler);
}
