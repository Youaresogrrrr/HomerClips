import path from 'node:path';
import { app } from 'electron';
import { cleanCrosshair, DEFAULT_CROSSHAIR, findCrosshair } from '../shared/crosshair';
import { PRESETS } from '../shared/quality';
import type { Settings } from '../shared/types';
import { deepMerge, JsonStore } from './store';

export function createSettings() {
  const defaults: Settings = {
    general: { launchAtStartup: false, closeToTray: true, autoUpdate: true, displayName: process.env.USERNAME ?? 'Joueur' },
    overlay: { enabled: true, position: 'top-right', game: true, saved: true, recording: true },
    sound: { enabled: true, volume: 0.6 },
    crosshair: { enabled: false, show: 'game', selected: DEFAULT_CROSSHAIR.id, custom: [], offsetX: 0, offsetY: 0 },
    capture: { source: 'game', display: 0, autoRecord: false, autoReplay: true, replaySeconds: 30, cursor: true, screenFallback: true },
    video: { preset: 'high', ...PRESETS.high, device: 'gpu', gpu: 'auto', codec: 'h264' },
    audio: {
      mode: 'all', systemVolume: 1, game: { on: true, volume: 1 }, own: { on: false, volume: 1 }, apps: [], separate: true,
      mic: false, micDevice: 'default', micVolume: 1, noiseSuppression: true,
    },
    hotkeys: { saveReplay: 'F8', toggleRecord: 'F9', toggleMic: 'F7', toggleSource: 'Alt+F8', toggleCrosshair: 'Alt+F7' },
    games: { disabled: [], ignored: [], custom: [] },
    autoclip: { enabled: false, sensitivity: 50, before: 15, after: 5, disabledGames: [] },
    storage: { folder: path.join(process.env.HOMERCLIPS_DATA ?? app.getPath('videos'), 'HomerClips') },
    ui: { sidebarCollapsed: false, clipsView: 'grid' },
  };
  return new JsonStore<Settings>(path.join(app.getPath('userData'), 'settings.json'), defaults, (raw, base) => clean(deepMerge(base, migrate(raw))));
}

/** Settings written by version 1.0. */
export function migrate(raw: any) {
  if (raw?.video && !raw.video.preset) {
    const { height, fps, bitrate, encoder } = raw.video;
    const match = Object.entries(PRESETS).find(([, p]) => p.height === height && p.fps === fps && p.bitrate === bitrate);
    raw.video.preset = match?.[0] ?? 'custom';
    if (encoder === 'hevc_nvenc') raw.video.codec = 'h265';
    if (encoder === 'libx264') raw.video.device = 'cpu';
  }
  if (raw?.audio?.system === false && !raw.audio.mode) raw.audio.mode = 'off';
  if (raw?.general?.overlay === false && !raw.overlay) raw.overlay = { enabled: false };
  return raw;
}

const clamp = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min);

/** Keeps every number in the range the engine accepts, whatever the file contains. */
export function clean(s: Settings): Settings {
  s.capture.replaySeconds = Math.round(clamp(s.capture.replaySeconds, 15, 1200));
  s.video.bitrate = Math.round(clamp(s.video.bitrate, 1, 100));
  if (![24, 30, 60, 120, 144].includes(s.video.fps)) s.video.fps = 60;
  if (![0, 360, 480, 720, 1080, 1440, 2160].includes(s.video.height)) s.video.height = 1080;
  if (s.video.preset !== 'custom') {
    if (PRESETS[s.video.preset]) Object.assign(s.video, PRESETS[s.video.preset]); else s.video.preset = 'custom';
  }
  s.audio.systemVolume = clamp(s.audio.systemVolume, 0, 2);
  s.audio.game.volume = clamp(s.audio.game.volume, 0, 2);
  s.audio.own.volume = clamp(s.audio.own.volume, 0, 2);
  s.audio.apps = s.audio.apps.filter((a) => a && typeof a.exe === 'string' && typeof a.name === 'string').map((a) => ({ ...a, on: !!a.on, volume: clamp(a.volume, 0, 2) }));
  const x = s.crosshair;
  x.custom = x.custom.filter((c) => c && typeof c.id === 'string').slice(0, 200).map(cleanCrosshair);
  x.selected = findCrosshair(x.selected, x.custom).id;
  x.offsetX = Math.round(clamp(x.offsetX, -50, 50));
  x.offsetY = Math.round(clamp(x.offsetY, -50, 50));
  s.sound.volume = clamp(s.sound.volume, 0, 1);
  s.audio.micVolume = clamp(s.audio.micVolume, 0, 2);
  s.autoclip.sensitivity = clamp(s.autoclip.sensitivity, 0, 100);
  s.autoclip.before = Math.round(clamp(s.autoclip.before, 5, 60));
  s.autoclip.after = Math.round(clamp(s.autoclip.after, 2, 30));
  return s;
}
