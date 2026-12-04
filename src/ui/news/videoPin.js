import * as Cesium from 'cesium';
import { el } from './dom.js';

const VIDEO_ID = /^[\w-]{11}$/;
const WIDTH = 360;
const HEIGHT = 203;

/**
 * A news video pinned to a place on the globe. It follows the place as the
 * camera moves and docks in a corner when the place is out of sight.
 */
export class VideoPin {
  constructor({ viewer, root }) {
    this.viewer = viewer;
    this.root = root;
    this.place = null;
    this.video = null;
    this.remove = null;
  }

  get playing() {
    return Boolean(this.video);
  }

  play(video, place) {
    if (!VIDEO_ID.test(video?.id || ''))
      return { ok: false, error: 'Unknown video' };
    this.stop();
    this.video = video;
    this.place = place && Number.isFinite(place.lat) ? place : null;
    this.root.replaceChildren(
      el(
        'header',
        {},
        el('span', { text: `${video.channel} · ${video.title}` }),
        el('button', {
          type: 'button',
          text: '×',
          'aria-label': 'Close the video',
          onClick: () => this.stop(),
        }),
      ),
      el('iframe', {
        src: `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&mute=1&playsinline=1&rel=0`,
        title: video.title,
        allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
        referrerpolicy: 'strict-origin-when-cross-origin',
        width: String(WIDTH),
        height: String(HEIGHT),
      }),
    );
    this.root.hidden = false;
    this.remove = this.viewer.scene.postRender.addEventListener(
      () => this.place && this._follow(),
    );
    this._follow();
    return { ok: true, title: video.title, channel: video.channel };
  }

  stop() {
    this.remove?.();
    this.remove = null;
    this.video = null;
    this.place = null;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.root.classList.remove('docked');
  }

  _follow() {
    const scene = this.viewer.scene;
    let spot = null;
    if (this.place) {
      const position = Cesium.Cartesian3.fromDegrees(
        this.place.lon,
        this.place.lat,
      );
      const occluder = new Cesium.EllipsoidalOccluder(
        Cesium.Ellipsoid.WGS84,
        this.viewer.camera.positionWC,
      );
      if (occluder.isPointVisible(position))
        spot = Cesium.SceneTransforms.worldToWindowCoordinates(scene, position);
    }
    const canvas = scene.canvas;
    // An open dossier takes the right side; the video stays clear of it.
    const panel = document.getElementById('dossier');
    const right =
      panel && !panel.hidden
        ? panel.getBoundingClientRect().left - 12
        : canvas.clientWidth;
    const inside =
      spot &&
      spot.x > 40 &&
      spot.y > 140 &&
      spot.x < right - 40 &&
      spot.y < canvas.clientHeight - 40;
    this.root.classList.toggle('docked', !inside);
    if (!inside) {
      this.root.style.removeProperty('transform');
      return;
    }
    // Sit above and to the right of the place, with its stem on the point.
    const x = Math.min(spot.x + 24, right - WIDTH - 12);
    const y = Math.max(150, spot.y - HEIGHT - 56);
    this.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.root.style.setProperty('--stem-x', `${Math.round(spot.x - x)}px`);
    this.root.style.setProperty('--stem-y', `${Math.round(spot.y - y)}px`);
  }
}
