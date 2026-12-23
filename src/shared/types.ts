import type { Crosshair } from './crosshair';

export type EncoderId = 'h264_nvenc' | 'hevc_nvenc' | 'h264_amf' | 'hevc_amf' | 'h264_qsv' | 'hevc_qsv' | 'libx264' | 'libx265';
export type Corner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface AppSound { /** Program file name, lower case. */ exe: string; name: string; on: boolean; volume: number }

export interface Settings {
  general: { launchAtStartup: boolean; closeToTray: boolean; autoUpdate: boolean; displayName: string };
  overlay: { enabled: boolean; position: Corner; game: boolean; saved: boolean; recording: boolean };
  sound: { enabled: boolean; volume: number };
  /** Drawn over the game. Built-in models are not stored, only their id. */
  crosshair: { enabled: boolean; show: 'game' | 'always'; selected: string; custom: Crosshair[]; offsetX: number; offsetY: number };
  capture: {
    /** What the replay films. `desktop` ignores the recognised game. */
    source: 'game' | 'desktop'; /** Electron display id, 0 for the one under the cursor. */ display: number; autoRecord: boolean;
    autoReplay: boolean; replaySeconds: number; cursor: boolean; screenFallback: boolean;
  };
  video: {
    preset: 'low' | 'standard' | 'high' | 'custom'; height: 0 | 360 | 480 | 720 | 1080 | 1440 | 2160; fps: 24 | 30 | 60 | 120 | 144; bitrate: number;
    device: 'gpu' | 'cpu'; gpu: 'auto' | 'nvidia' | 'amd' | 'intel'; codec: 'h264' | 'h265';
  };
  audio: {
    /** `all`: everything the PC plays, without HomerClips itself. `apps`: chosen programs only. */
    mode: 'all' | 'apps' | 'off'; systemVolume: number;
    game: { on: boolean; volume: number }; own: { on: boolean; volume: number }; apps: AppSound[];
    /** Adds one track per source after the complete mix. */
    separate: boolean;
    mic: boolean; micDevice: string; micVolume: number; noiseSuppression: boolean;
  };
  hotkeys: { saveReplay: string; toggleRecord: string; toggleMic: string; toggleSource: string; toggleCrosshair: string };
  games: { disabled: string[]; ignored: string[]; custom: { exe: string; name: string }[] };
  autoclip: { enabled: boolean; sensitivity: number; before: number; after: number; disabledGames: string[] };
  storage: { folder: string };
  ui: { sidebarCollapsed: boolean; clipsView: 'grid' | 'list' };
}

export type GameSource = 'steam' | 'epic' | 'riot' | 'gog' | 'xbox' | 'windows' | 'known' | 'engine' | 'custom';

export interface GameEntry {
  /** Stable key: lower-cased game name. */
  key: string;
  name: string;
  source: GameSource;
  dir?: string;
  exe?: string;
  icon?: string;
}

export interface RunningGame extends GameEntry {
  pid: number;
  hwnd: number;
  exePath: string;
  minimized: boolean;
  since: number;
}

export type EngineStatus = 'idle' | 'starting' | 'active' | 'paused' | 'error';

export interface CaptureState {
  status: EngineStatus;
  target: 'game' | 'screen' | null;
  /** True when a game is captured through its monitor because window capture failed. */
  fallback: boolean;
  game: RunningGame | null;
  bufferSeconds: number;
  replaySeconds: number;
  recording: { startedAt: number } | null;
  saving: boolean;
  width: number;
  height: number;
  fps: number;
  measuredFps: number;
  encoder: string;
  audio: 'off' | 'starting' | 'on' | 'error';
  micActive: boolean;
  error: string | null;
  hotkeyErrors: string[];
}

export type ItemType = 'clip' | 'recording';
export type ItemOrigin = 'replay' | 'record' | 'auto' | 'edit' | 'analysis';

export interface LibraryItem {
  id: string;
  type: ItemType;
  origin: ItemOrigin;
  file: string;
  name: string;
  game: string;
  createdAt: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  size: number;
  favorite: boolean;
  /** Names of the separate sound tracks, after the mix. */
  tracks?: string[];
}

export interface Moment { start: number; end: number; score: number; reason: string }

export type ToolId = 'highlights' | 'autoedit' | 'vertical' | 'scenes' | 'audio';

export interface Job {
  id: string;
  kind: ToolId | 'export';
  label: string;
  itemId: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  progress: number;
  error?: string;
  moments?: Moment[];
  outputIds?: string[];
}

export interface EditSegment { start: number; end: number; speed: number }
export type EditFormat = 'source' | 'vertical-crop' | 'vertical-blur' | 'square';

export interface EditProject {
  itemId: string;
  name: string;
  segments: EditSegment[];
  volume: number;
  /** Volume of each separate track; empty when the video has only a mix. */
  trackVolumes: number[];
  format: EditFormat;
  /** Horizontal crop centre, 0 to 1. */
  focusX: number;
  text: string;
  textPosition: 'top' | 'middle' | 'bottom';
}

export interface Detection { id: string; at: number; game: string; kind: 'audio'; level: number; clipId: string | null }

export interface Notice { id: string; at: number; tone: 'info' | 'success' | 'error'; title: string; body?: string; itemId?: string }

export interface SystemInfo {
  version: string; user: string; encoders: EncoderId[];
  gpus: { id: 'nvidia' | 'amd' | 'intel'; name: string; h265: boolean }[];
  diskFree: number; diskTotal: number; libraryBytes: number;
}

/** A program that is using sound right now. */
export interface LiveApp { exe: string; name: string; pid: number; active: boolean; icon?: string }
export interface UpdateState { status: 'unavailable' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'error'; version?: string; percent?: number }
export interface DisplayInfo { id: number; label: string }
export interface OverlayMessage { kind: 'game' | 'saved' | 'record' | 'info' | 'error'; title: string; body?: string; thumb?: string; corner: Corner }

export interface Levels { system: number; mic: number }

/** Every request the interface can send to the main process. */
export interface Api {
  'state:get': () => CaptureState;
  'settings:get': () => Settings;
  'settings:set': (patch: DeepPartial<Settings>) => Settings;
  'system:info': () => SystemInfo;
  'update:get': () => UpdateState;
  'update:check': () => void;
  'update:install': () => void;
  'library:get': () => LibraryItem[];
  'library:update': (id: string, patch: { name?: string; favorite?: boolean }) => void;
  'library:delete': (ids: string[]) => void;
  'library:reveal': (id: string) => void;
  'library:open': (id: string) => void;
  'capture:replay': (on: boolean) => void;
  'capture:save': () => void;
  'capture:record': () => void;
  'capture:displays': () => DisplayInfo[];
  'capture:apps': () => LiveApp[];
  'overlay:preview': () => void;
  'overlay:sound': () => void;
  'games:list': () => GameEntry[];
  'games:rescan': () => GameEntry[];
  'games:add': () => GameEntry | null;
  'games:remove': (exe: string) => void;
  'detections:get': () => Detection[];
  'detections:clear': () => void;
  'jobs:get': () => Job[];
  'jobs:tool': (tool: ToolId, itemId: string) => Job;
  'jobs:export': (project: EditProject) => Job;
  'jobs:cancel': (id: string) => void;
  'jobs:cut': (itemId: string, moment: Moment) => Job;
  'media:strip': (id: string) => string;
  'media:waveform': (id: string, track?: number) => number[];
  'media:tracks': (id: string) => string[];
  'notices:get': () => Notice[];
  'notices:clear': () => void;
  'storage:choose': () => string | null;
  'storage:open': () => void;
}

export interface Events {
  state: CaptureState;
  settings: Settings;
  library: LibraryItem[];
  jobs: Job[];
  detections: Detection[];
  notices: Notice[];
  toast: Notice;
  levels: Levels;
  games: GameEntry[];
  apps: LiveApp[];
  update: UpdateState;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };
