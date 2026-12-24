import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { screen } from 'electron';
import type { CaptureState, RunningGame, Settings } from '../shared/types';
import { audioLayout, gainOf } from '../shared/tracks';
import { AudioMixer } from './audio-mixer';
import { ffmpegPath, resolveEncoder, runFfmpeg } from './ffmpeg';
import { bufferedSeconds, groupSegments, joinList, outputSize, pickSegments, PICTURE_SHIFT_MS, type Segment } from './segments';
import { clientSize, monitorAt, monitorOfWindow, windowExists } from './win32';

const KEEP_EXTRA_MS = 8000;

interface Session {
  child: ChildProcess;
  mixer: AudioMixer;
  origin: number;
  id: string;
  /** Window or screen being filmed. */
  source: string;
  stopping: boolean;
  closed: Promise<void>;
  gotSegment: boolean;
}

export interface Finished { file: string; game: string; from: number; tracks: string[] }
export type Target = { kind: 'game'; game: RunningGame } | { kind: 'screen'; display: number } | null;
type Origin = Pick<Segment, 'label' | 'tracks' | 'hevc'>;
/** Kept on disk during a recording: what each capture session was filming. */
interface Marker { startedAt: number; sessions: Record<string, Origin> }
/** Pieces still to be saved after a crash. */
interface Rescue { sessions: Record<string, Origin>; files: string[] }
export type Recovery = (save: (file: Finished) => Promise<void>) => Promise<void>;

/**
 * One FFmpeg process per capture. It writes one-second pieces to disk; a replay is
 * the last pieces joined, a recording is every piece since its start. Nothing is
 * encoded twice.
 */
/**
 * Windows drops frames unevenly when the limit is close to the refresh rate of the screen: asking
 * for 144 on a 165 Hz screen gave 111. Every frame is taken, and FFmpeg keeps the wanted number.
 */
const CAPTURE_LIMIT = 1000;

/** NVENC always converts colours with the BT.601 matrix. The file must say so, or players show wrong colours. */
const colors = (matrix: 'bt709' | 'smpte170m') => `setparams=colorspace=${matrix}:color_primaries=bt709:color_trc=bt709:range=tv`;

const sessionOf = (file: string) => path.basename(file).split('-')[1];

export class Engine extends EventEmitter {
  state: CaptureState;
  private session: Session | null = null;
  private segments: Segment[] = [];
  private dir = '';
  private busy: Promise<unknown> = Promise.resolve();
  private failures = 0;
  private retry: NodeJS.Timeout | null = null;
  private wanted: Target = null;
  private holds = new Set<number>();
  private counter = 0;

  constructor(private settings: () => Settings) {
    super();
    const s = settings();
    this.state = {
      status: 'idle', target: null, fallback: false, game: null, bufferSeconds: 0, replaySeconds: s.capture.replaySeconds, recording: null, saving: false,
      width: 0, height: 0, fps: s.video.fps, measuredFps: 0, encoder: '', audio: 'off', micActive: false, error: null, hotkeyErrors: [],
    };
  }

  patch(change: Partial<CaptureState>) { Object.assign(this.state, change); this.emit('state', this.state); }

  /** Returns how to save a recording interrupted by a crash or a power cut, if there is one. */
  setFolder(folder: string): Recovery | null {
    const dir = this.dir = path.join(folder, '.replay');
    fs.mkdirSync(dir, { recursive: true });
    const files = fs.readdirSync(dir).filter((file) => /^hc-\w+-\d{6}\.ts$/.test(file)).sort();
    try {
      const { startedAt, sessions } = JSON.parse(fs.readFileSync(this.markerFile(), 'utf8')) as Marker;
      const lost = files.filter((file) => { const stat = fs.statSync(path.join(dir, file)); return sessions[sessionOf(file)] && stat.size > 0 && stat.mtimeMs >= startedAt; });
      if (lost.length) fs.writeFileSync(path.join(dir, `rescue-${Date.now()}.json`), JSON.stringify({ sessions, files: lost } satisfies Rescue));
    } catch { /* No recording was in progress. */ }
    fs.rmSync(this.markerFile(), { force: true });
    // A rescue stays on disk until every piece is saved, so closing HomerClips meanwhile loses nothing.
    const rescues = fs.readdirSync(dir).filter((file) => /^rescue-\d+\.json$/.test(file)).flatMap((name) => {
      try { return [{ name, ...JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Rescue }]; } catch { return []; }
    });
    const kept = new Set(rescues.flatMap((r) => r.files));
    // Only leftovers of a previous run of HomerClips, recognised by their exact name.
    for (const file of files) if (!kept.has(file)) fs.rmSync(path.join(dir, file), { force: true });
    for (const file of fs.readdirSync(dir)) if (/^join-\d+\.txt$/.test(file)) fs.rmSync(path.join(dir, file), { force: true });
    this.segments = [];
    if (!rescues.length) return null;
    return async (save) => {
      for (const rescue of rescues) {
        const parts = rescue.files.filter((file) => fs.existsSync(path.join(dir, file))).map((file) => ({ file: path.join(dir, file), from: 0, to: 0, key: sessionOf(file), ...rescue.sessions[sessionOf(file)] }));
        for (const group of groupSegments(parts)) {
          const { label, tracks } = group[0];
          const file = this.recoverPath(label);
          await this.join(group, file);
          await save({ file, game: label, from: 0, tracks });
          for (const p of group) fs.rmSync(p.file, { force: true });
        }
        fs.rmSync(path.join(dir, rescue.name), { force: true });
      }
    };
  }
  recoverPath: (label: string) => string = () => { throw new Error('Chemin non défini'); };
  private markerFile() { return path.join(this.dir, 'recording.json'); }

  pushAudio(id: string, pcm: Float32Array) { this.session?.mixer.push(id, pcm); }

  setTarget(target: Target) {
    this.wanted = target;
    this.failures = 0;
    return this.queue(() => this.apply());
  }

  updateGame(game: RunningGame) { if (this.wanted?.kind === 'game') this.wanted = { kind: 'game', game }; this.patch({ game }); }
  get label() { return this.wanted?.kind === 'game' ? this.wanted.game.name : 'Bureau'; }

  restart() { return this.queue(async () => { await this.halt(); await this.apply(); }); }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.busy.then(work, work);
    this.busy = next.catch((error) => console.error('Moteur :', error));
    return next;
  }

  private async apply() {
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    const target: Target = this.wanted ?? (this.state.recording ? { kind: 'screen', display: this.settings().capture.display } : null);
    if (!target) { await this.halt(); this.patch({ status: 'idle', target: null, width: 0, height: 0, measuredFps: 0 }); return; }
    if (target.kind === 'game' && target.game.minimized) { await this.halt(); this.patch({ status: 'paused', target: 'game', measuredFps: 0 }); return; }
    const source = target.kind === 'game' ? `window:${target.game.hwnd}` : `display:${target.display}`;
    if (this.session && this.session.source === source && !this.session.stopping) return;
    await this.halt();
    await this.launch(target, source);
  }

  private async launch(target: NonNullable<Target>, sourceId: string) {
    const s = this.settings();
    const game = target.kind === 'game' ? target.game : null;
    const label = game?.name ?? 'Bureau';
    const fallback = !!game && this.failures >= 2 && s.capture.screenFallback;
    if (game && !windowExists(game.hwnd)) return; // The detector reports the end right after.

    let source: { width: number; height: number };
    let input: string;
    if (game && !fallback) {
      source = clientSize(game.hwnd);
      input = `hwnd=${game.hwnd}`;
    } else {
      const chosen = target.kind === 'screen' && screen.getAllDisplays().find((d) => d.id === target.display);
      const display = chosen || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const native = { x: Math.round(display.nativeOrigin.x) + 10, y: Math.round(display.nativeOrigin.y) + 10 };
      source = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
      input = `hmonitor=${game ? monitorOfWindow(game.hwnd) : monitorAt(native.x, native.y)}`;
    }
    if (source.width < 64 || source.height < 64) { this.scheduleRetry(); return; }

    const size = outputSize(source.width, source.height, s.video.height);
    const encoder = await resolveEncoder(s.video);
    const origin = Date.now();
    const layout = audioLayout(s.audio);
    const tracks = s.audio.separate ? layout.map((t) => t.name) : [];
    const mixer = new AudioMixer(origin, layout.map((t) => t.id), s.audio.separate, (id) => gainOf(id, this.settings().audio));
    await mixer.listen();
    const id = `${origin.toString(36)}${this.counter++}`;
    const { fps, bitrate } = s.video;

    // The first frame is placed on the wall clock, sound does the same in AudioMixer.
    const clock = `setpts='PTS+if(eq(N,0),st(0,(RTCTIME/1000000-${((origin + PICTURE_SHIFT_MS) / 1000).toFixed(3)})/TB-PTS),0)*0+ld(0)'`;
    const grab = `gfxcapture=${input}:max_framerate=${CAPTURE_LIMIT}:capture_cursor=${s.capture.cursor ? 1 : 0}:width=${size.width}:height=${size.height}:resize_mode=scale_aspect:scale_mode=bicubic,${clock}`;
    const viaMemory = !encoder.endsWith('nvenc');
    const pairs = Array.from({ length: tracks.length + 1 }, (_, i) => i);
    const sound = tracks.length ? `;[0:a]asplit=${pairs.length}${pairs.map((i) => `[s${i}]`).join('')};${pairs.map((i) => `[s${i}]pan=stereo|c0=c${i * 2}|c1=c${i * 2 + 1}[a${i}]`).join(';')}` : '';
    const graph = `${grab}${viaMemory ? `,hwdownload,format=bgra,scale=out_color_matrix=bt709:out_range=tv,format=nv12,${colors('bt709')}` : `,${colors('smpte170m')}`}[v]${sound}`;
    const codec: Record<string, string[]> = {
      h264_nvenc: ['-preset', 'p4', '-tune', 'hq', '-rc', 'vbr', '-forced-idr', '1'],
      hevc_nvenc: ['-preset', 'p4', '-tune', 'hq', '-rc', 'vbr', '-forced-idr', '1'],
      h264_amf: ['-quality', 'balanced', '-rc', 'vbr_peak'],
      hevc_amf: ['-quality', 'balanced', '-rc', 'vbr_peak'],
      h264_qsv: ['-preset', 'fast'],
      hevc_qsv: ['-preset', 'fast'],
      libx265: ['-preset', 'ultrafast', '-x265-params', 'log-level=error'],
      libx264: ['-preset', 'veryfast', '-tune', 'zerolatency'],
    };
    const args = [
      '-hide_banner', '-loglevel', 'error', '-stats', '-stats_period', '1', '-y',
      '-f', 'f32le', '-ar', '48000', '-ch_layout', tracks.length ? `${mixer.channels}C` : 'stereo', '-i', mixer.path,
      '-filter_complex', graph, '-map', '[v]', ...(tracks.length ? pairs.flatMap((i) => ['-map', `[a${i}]`]) : ['-map', '0:a']),
      '-fps_mode', 'cfr', '-r', String(fps), '-c:v', encoder, ...codec[encoder],
      '-b:v', `${bitrate}M`, '-maxrate', `${Math.round(bitrate * 1.5)}M`, '-bufsize', `${bitrate * 2}M`, '-g', String(fps), '-bf', '0',
      '-c:a', 'aac', '-b:a', '192k',
      '-f', 'segment', '-segment_time', '1', '-segment_format', 'mpegts', '-segment_list', 'pipe:1', '-segment_list_type', 'csv',
      path.join(this.dir, `hc-${id}-%06d.ts`),
    ];

    const child = spawn(ffmpegPath(), args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const key = `${sourceId}/${size.width}x${size.height}@${fps}/${encoder}/${tracks.join('+')}`;
    const hevc = encoder.startsWith('hevc') || encoder === 'libx265';
    let done!: () => void;
    const session: Session = { child, mixer, origin, id, source: sourceId, stopping: false, gotSegment: false, closed: new Promise((r) => { done = r; }) };
    this.session = session;
    this.patch({ status: 'starting', target: target.kind, fallback, width: size.width, height: size.height, fps, encoder, error: null });
    this.emit('session', true);

    let out = '';
    child.stdout!.on('data', (chunk) => {
      const lines = (out + chunk).split(/\r?\n/);
      out = lines.pop()!;
      for (const line of lines) {
        const [file, start, end] = line.split(',');
        if (end) this.addSegment(session, { file: path.join(this.dir, path.basename(file)), from: origin + PICTURE_SHIFT_MS + Number(start) * 1000, to: origin + PICTURE_SHIFT_MS + Number(end) * 1000, key, label, tracks, hevc });
      }
    });
    let lastError = '';
    let frames = { count: 0, at: 0 };
    let progress = '';
    child.stderr!.on('data', (chunk) => {
      // FFmpeg sends its progress line in small pieces.
      const lines = (progress + chunk).split(/[\r\n]+/);
      progress = lines.pop()!;
      for (const line of lines) {
        const stat = /frame=\s*(\d+)(?:.*?dup=(\d+))?/.exec(line);
        if (!stat) { if (line.trim()) lastError = line.trim(); continue; }
        const now = Date.now();
        // Repeated images are left out, to show what the game really delivers.
        const count = Number(stat[1]) - Number(stat[2] ?? 0);
        if (frames.at && now > frames.at) this.state.measuredFps = Math.max(0, Math.round(((count - frames.count) * 1000) / (now - frames.at)));
        frames = { count, at: now };
      }
    });
    child.stdin!.on('error', () => { /* Process already gone. */ });
    child.on('error', (error) => { lastError = error.message; });
    child.on('close', () => {
      mixer.close();
      if (this.session === session) this.session = null;
      done();
      this.emit('session', false);
      if (session.stopping) return;
      this.failures = session.gotSegment ? 1 : this.failures + 1;
      console.error('Capture interrompue :', lastError);
      const closing = game && !windowExists(game.hwnd);
      this.patch({ status: closing || this.failures < 5 ? 'starting' : 'error', measuredFps: 0, error: closing ? null : lastError || 'La capture s’est arrêtée.' });
      if (!closing && this.failures < 5) this.scheduleRetry();
    });
  }

  private scheduleRetry() {
    if (this.retry) return;
    this.retry = setTimeout(() => { this.retry = null; void this.queue(() => this.apply()); }, 1000 + this.failures * 700);
  }

  private async halt() {
    const { session } = this;
    if (!session) return;
    session.stopping = true;
    session.child.stdin?.write('q');
    const kill = setTimeout(() => session.child.kill(), 4000);
    await session.closed;
    clearTimeout(kill);
  }

  private addSegment(session: Session, segment: Segment) {
    session.gotSegment = true;
    if (Date.now() - session.origin > 10_000) this.failures = 0;
    this.segments.push(segment);
    this.prune();
    const { replaySeconds } = this.settings().capture;
    this.patch({
      status: session.stopping ? this.state.status : 'active', error: null, replaySeconds,
      bufferSeconds: Math.min(replaySeconds, Math.floor(bufferedSeconds(this.segments, segment.to - replaySeconds * 1000, segment.to))),
    });
    if (this.state.recording) this.noteSession(segment);
    this.emit('segment', segment);
  }

  /** Deletes pieces too old for the replay, unless a recording or a save still needs them. */
  private prune() {
    const limit = Math.min(Date.now() - this.settings().capture.replaySeconds * 1000 - KEEP_EXTRA_MS, this.state.recording?.startedAt ?? Infinity, ...this.holds);
    while (this.segments.length && this.segments[0].to < limit) fs.rm(this.segments.shift()!.file, { force: true }, () => {});
  }

  /** Written during a recording, so its pieces survive a crash. */
  private sessions: Marker['sessions'] = {};
  private noteSession(segment?: Segment) {
    if (!segment || this.sessions[sessionOf(segment.file)]) return;
    this.sessions[sessionOf(segment.file)] = { label: segment.label, tracks: segment.tracks, hevc: segment.hevc };
    fs.writeFileSync(this.markerFile(), JSON.stringify({ startedAt: this.state.recording!.startedAt, sessions: this.sessions } satisfies Marker));
  }

  private waitFor(time: number, timeout = 4000) {
    return new Promise<void>((resolve) => {
      const check = () => { if ((this.segments.at(-1)?.to ?? 0) >= time || !this.session) finish(); };
      const finish = () => { clearTimeout(timer); this.off('segment', check); resolve(); };
      const timer = setTimeout(finish, timeout);
      this.on('segment', check);
      check();
    });
  }

  /** In each piece the sound is older than the picture: the end of the sound is in the next piece. */
  private async soundAfter(parts: Segment[]): Promise<Segment | undefined> {
    const last = parts.at(-1)!;
    const next = () => this.segments.find((s) => s.from >= last.to - 1 && sessionOf(s.file) === sessionOf(last.file));
    if (last.tracks.length && !next() && this.session) await this.waitFor(last.to + 1, 2000);
    return next();
  }

  private async join(parts: Segment[], target: string, tail?: Segment) {
    const list = path.join(this.dir, `join-${Date.now()}${this.counter++}.txt`);
    const soundList = path.join(this.dir, `join-${Date.now()}${this.counter++}.txt`);
    fs.writeFileSync(list, joinList(parts.map((p) => p.file)));
    fs.writeFileSync(soundList, joinList([...parts, ...(tail ? [tail] : [])].map((p) => p.file)));
    const concat = (file: string) => ['-protocol_whitelist', 'file,concat', '-f', 'concat', '-safe', '0', '-i', file];
    const seconds = parts.reduce((sum, p) => sum + p.to - p.from, 0) / 1000;
    const names = parts[0].tracks.length ? ['Mix complet', ...parts[0].tracks] : [];
    try {
      await runFfmpeg(['-v', 'error', '-itsoffset', String(PICTURE_SHIFT_MS / 1000), ...concat(list), ...concat(soundList),
        // Drops the sound heard before the first picture. Slightly early, so that picture is always kept.
        '-ss', String(PICTURE_SHIFT_MS / 1000 - 0.01), ...(tail ? ['-t', (seconds + 0.03).toFixed(3)] : []), '-map', '0:v', '-map', '1:a', '-c', 'copy', ...(parts[0].hevc ? ['-tag:v', 'hvc1'] : []),
        ...names.flatMap((name, i) => [`-metadata:s:a:${i}`, `title=${name}`, `-metadata:s:a:${i}`, `handler_name=${name}`, `-disposition:a:${i}`, i ? '0' : 'default']),
        // Moving the index to the front rewrites the whole file: only worth it for short videos.
        ...(parts.length <= 1200 ? ['-movflags', '+faststart'] : []), target]);
    } finally { for (const file of [list, soundList]) fs.rmSync(file, { force: true }); }
  }

  /** Saves a period of the replay. Without argument: the last N seconds. */
  async save(makePath: (game: string) => string, period?: { from: number; to: number }): Promise<Finished> {
    // While paused, the replay ends at its last image, not at the current time.
    const to = period?.to ?? (this.session ? Date.now() : (this.segments.at(-1)?.to ?? Date.now()));
    const from = period?.from ?? to - this.settings().capture.replaySeconds * 1000;
    if (!this.segments.length) throw new Error('Le Replay ne contient encore aucune image.');
    this.holds.add(from);
    this.patch({ saving: true });
    try {
      await this.waitFor(to);
      const parts = pickSegments(this.segments, from, to);
      if (!parts.length) throw new Error('Le Replay ne contient encore aucune image.');
      const { label, tracks } = parts[0];
      const file = makePath(label);
      await this.join(parts, file, await this.soundAfter(parts));
      return { file, game: label, from: parts[0].from, tracks };
    } finally {
      this.holds.delete(from);
      this.patch({ saving: this.holds.size > 0 });
    }
  }

  /** The target is given here so that nothing else is filmed, even for an instant. */
  async startRecording(target: Target) {
    if (this.state.recording) return;
    this.wanted = target;
    this.patch({ recording: { startedAt: Date.now() } });
    this.sessions = {};
    this.noteSession(this.segments.at(-1));
    await this.queue(() => this.apply());
  }

  async stopRecording(makePath: (game: string) => string): Promise<Finished[]> {
    const { recording } = this.state;
    if (!recording) return [];
    const now = Date.now();
    this.holds.add(recording.startedAt);
    this.patch({ saving: true });
    try {
      await this.waitFor(now);
      this.patch({ recording: null });
      const groups = groupSegments(this.segments.filter((s) => s.to > recording.startedAt && s.from < now));
      const files: Finished[] = [];
      for (const parts of groups) {
        const { label, tracks } = parts[0];
        const file = makePath(label);
        await this.join(parts, file, await this.soundAfter(parts));
        files.push({ file, game: label, from: parts[0].from, tracks });
      }
      fs.rmSync(this.markerFile(), { force: true });
      return files;
    } finally {
      this.holds.delete(recording.startedAt);
      this.patch({ saving: this.holds.size > 0, recording: null });
      void this.queue(() => this.apply());
    }
  }

  clearBuffer() {
    if (this.holds.size || this.state.recording) return;
    for (const s of this.segments.splice(0)) fs.rm(s.file, { force: true }, () => {});
    this.patch({ bufferSeconds: 0 });
  }

  shutdown() { this.wanted = null; return this.queue(() => this.halt()); }
}
