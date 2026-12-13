import { getThirdEyeControl } from '../ui/news/control.js';
import { resolveCountry } from '../ui/news/situation.js';
import {
  DESK_IDS as DESKS,
  THIRD_EYE_ACTION_SCHEMAS,
} from './thirdEyeSchemas.js';

export { THIRD_EYE_ACTION_SCHEMAS };

export const THIRD_EYE_TOOL_NAMES = new Set(
  THIRD_EYE_ACTION_SCHEMAS.map(({ name }) => name),
);

const clean = (value, max) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

function needControl() {
  const control = getThirdEyeControl();
  if (!control) throw new Error('The World Desk is still starting');
  return control;
}

async function runDesk(control, args) {
  const prefs = control.desk.getPrefs();
  const patch = {};
  if (args.region) patch.region = args.region;
  if (Array.isArray(args.onlyDesks) && args.onlyDesks.length)
    patch.hidden = DESKS.filter((desk) => !args.onlyDesks.includes(desk));
  if (args.windowHours) patch.windowHours = args.windowHours;
  if (Number.isFinite(args.minPriority)) patch.floor = args.minPriority;
  if (typeof args.alerts === 'boolean') patch.alerts = args.alerts;
  const watch = clean(args.watch, 40);
  const unwatch = clean(args.unwatch, 40).toLowerCase();
  if (watch || unwatch)
    patch.watchlist = [
      ...prefs.watchlist.filter((term) => term.toLowerCase() !== unwatch),
      ...(watch &&
      !prefs.watchlist.some(
        (term) => term.toLowerCase() === watch.toLowerCase(),
      )
        ? [watch]
        : []),
    ];
  if (Object.keys(patch).length) control.desk.setPrefs(patch);
  const search = clean(args.search, 60);
  if (search) control.desk.search(search);
  if (typeof args.open === 'boolean')
    control.setWorkspace(args.open ? 'desk' : 'globe');
  const next = control.desk.getPrefs();
  return {
    ok: true,
    action: 'control_world_desk',
    open: control.desk.isOpen(),
    region: next.region,
    hiddenDesks: next.hidden,
    windowHours: next.windowHours,
    minPriority: next.floor,
    watchlist: next.watchlist,
    alerts: next.alerts,
    search: search || undefined,
  };
}

async function runFaceMap(styleManager, args) {
  const panel = styleManager?._faceRecognitionControls;
  if (!panel) throw new Error('Face Map is not available');
  styleManager.setPanelCollapsed?.('face-recognition-panel', false);
  if (args.action === 'stop') {
    await panel.stop('Stopped by voice');
  } else if (args.action === 'start') {
    const result = await panel.startWith(clean(args.camera, 80));
    if (!result.ok)
      return { ok: false, action: 'control_face_map', error: result.error };
  }
  return { action: 'control_face_map', ...panel.getStatus() };
}

/** Countries named by voice, or the open dossier's when none are named. */
function subjectFrom(control, args) {
  const nameA = clean(args.countryA, 60);
  const nameB = clean(args.countryB, 60);
  if (!nameA) {
    const open = control.dossier.isOpen() ? control.dossier.current() : null;
    if (!open) return { error: 'Name a country, or open a dossier first.' };
    return { a: open.a, b: open.b };
  }
  const a = resolveCountry(nameA);
  if (!a) return { error: `No country matched "${nameA}"` };
  const b = nameB ? resolveCountry(nameB) : null;
  if (nameB && !b) return { error: `No country matched "${nameB}"` };
  if (b && b.iso2 === a.iso2) return { a };
  return { a, b };
}

async function runDossier(control, args) {
  if (args.action === 'close') {
    control.dossier.close();
    return { ok: true, action: 'open_dossier', open: false };
  }
  const subject = subjectFrom(control, args);
  if (subject.error)
    return { ok: false, action: 'open_dossier', error: subject.error };
  const data = await control.dossier.open(subject.a.iso2, subject.b?.iso2);
  if (!data)
    return {
      ok: false,
      action: 'open_dossier',
      error: 'The dossier could not be read right now.',
    };
  return {
    ok: true,
    action: 'open_dossier',
    subject: data.subject,
    relation: data.relation,
    brief: data.brief.slice(0, 3),
    sides: data.sides.map(({ country, status, items }) => ({
      country,
      status,
      headlines: items.slice(0, 2).map(({ title }) => title),
    })),
    videos: data.videos.slice(0, 4).map(({ title, channel }, index) => ({
      number: index + 1,
      title,
      channel,
    })),
    note: 'Headline extracts; foreign press is in its own language.',
  };
}

function runVideo(control, args) {
  if (args.action === 'stop')
    return { action: 'control_news_video', ...control.video.stop() };
  const index = Math.max(1, Math.min(8, Math.round(args.index || 1))) - 1;
  return {
    action: 'control_news_video',
    ...control.video.playFromDossier(index),
  };
}

function runFollow(control, args) {
  if (args.action === 'list')
    return {
      ok: true,
      action: 'follow_topic',
      following: control.follows.list(),
    };
  const subject = subjectFrom(control, args);
  if (subject.error)
    return { ok: false, action: 'follow_topic', error: subject.error };
  const { a, b } = subject;
  const label = b ? `${a.name} ↔ ${b.name}` : a.name;
  return {
    action: 'follow_topic',
    ...control.follows.set(a.iso2, b?.iso2, args.action === 'follow', label),
    note:
      args.action === 'follow'
        ? 'An alert appears when a new critical story lands or coverage jumps.'
        : undefined,
  };
}

/** Run one of the tools above. Returns undefined for any other tool name. */
export async function runThirdEyeAction(
  name,
  args = {},
  { styleManager, dataManager } = {},
) {
  if (!THIRD_EYE_TOOL_NAMES.has(name)) return undefined;
  if (name === 'control_face_map') return runFaceMap(styleManager, args);
  const control = needControl();
  if (name === 'set_globe_lens') {
    const result = control.setLens(args.lens);
    // The lens is drawn by the theatre layer, so switch that on with it.
    if (result.ok && dataManager && !dataManager.isEnabled?.('world-theatre'))
      await dataManager.setEnabled('world-theatre', true, { origin: 'voice' });
    return { action: 'set_globe_lens', ...result };
  }
  if (name === 'set_workspace')
    return { action: 'set_workspace', ...control.setWorkspace(args.workspace) };
  if (name === 'control_world_desk') return runDesk(control, args);
  if (name === 'get_world_situation')
    return {
      action: 'get_world_situation',
      ...control.situation({
        lens: args.lens || control.getLens(),
        country: clean(args.country, 60),
        limit: args.limit,
      }),
    };
  if (name === 'focus_on_conflict')
    return {
      action: 'focus_on_conflict',
      ...(await control.focusConflict(
        clean(args.countryA, 60),
        clean(args.countryB, 60),
      )),
    };
  if (name === 'open_dossier') return runDossier(control, args);
  if (name === 'control_news_video') return runVideo(control, args);
  if (name === 'follow_topic') return runFollow(control, args);
  return undefined;
}
