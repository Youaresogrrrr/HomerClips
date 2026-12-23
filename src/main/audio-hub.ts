import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import { appId, audioLayout } from '../shared/tracks';
import type { LiveApp, Settings } from '../shared/types';

interface Wanted { pid: number; mode: 'include' | 'exclude' }
interface Active extends Wanted { slot: number; failures: number; retryAt: number; running: boolean }

/** Friendly names for programs whose file name says little. */
const NAMES: Record<string, string> = { msedge: 'Edge', obs64: 'OBS', vlc: 'VLC', ts3client_win64: 'TeamSpeak' };
const niceName = (file: string) => { const stem = file.replace(/\.exe$/i, ''); return NAMES[stem.toLowerCase()] ?? stem.charAt(0).toUpperCase() + stem.slice(1); };

/**
 * Owns every sound source: one helper process records programs one by one, a hidden
 * page records the microphone. Sources open only while something is captured.
 */
export class AudioHub extends EventEmitter {
  apps: LiveApp[] = [];
  private helper: ChildProcess | null = null;
  private helperDeaths = 0;
  private active = new Map<string, Active>();
  private nextSlot = 1;
  private capturing = false;
  private closing = false;
  private idle: NodeJS.Timeout | null = null;
  private gamePid = 0;
  private page: BrowserWindow | null = null;
  private sums = new Map<string, { sum: number; n: number }>();
  private icons = new Map<string, string | undefined>();
  /** Set when Windows refuses the per-program capture: the page then records the whole PC. */
  private fallback = false;

  constructor(private settings: () => Settings, private preload: string, private load: (win: BrowserWindow, page: string) => Promise<void>) {
    super();
    ipcMain.on('audio:pcm', (event, id: string, data: ArrayBuffer) => { if (event.sender === this.page?.webContents) this.receive(id, new Float32Array(data)); });
    ipcMain.on('audio:status', (event, status: { mic: boolean; error?: string }) => {
      if (event.sender !== this.page?.webContents) return;
      this.emit('mic', status.mic);
      if (status.error) this.emit('problem', status.error);
    });
    setInterval(() => this.emitLevels(), 100);
  }

  get pageFrame() { return this.page?.webContents.mainFrame ?? null; }

  start() {
    const file = path.join(app.isPackaged ? path.join(process.resourcesPath, 'audio') : path.join(app.getAppPath(), 'vendor', 'audio'), 'homerclips-audio.exe');
    const child = spawn(file, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.helper = child;
    let rest: Buffer = Buffer.alloc(0);
    child.stdin.on('error', () => { /* Reported by the close event. */ });
    child.stdout.on('data', (chunk: Buffer) => {
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      let at = 0;
      while (rest.length - at >= 6) {
        const length = rest.readUInt32LE(at + 2);
        if (rest.length - at < 6 + length) break;
        this.message(rest[at], rest[at + 1], rest.subarray(at + 6, at + 6 + length));
        at += 6 + length;
      }
      rest = rest.subarray(at);
    });
    child.on('error', (error) => console.error('Module audio :', error));
    child.on('close', () => {
      if (this.closing || this.helper !== child) return;
      this.helper = null;
      this.active.clear();
      if (++this.helperDeaths > 4) { this.useFallback('Le module audio ne démarre pas.'); return; }
      setTimeout(() => { if (!this.closing) { this.start(); this.sync(); } }, 1000);
    });
  }

  private message(type: number, slot: number, data: Buffer) {
    if (type === 1) { void this.updateApps(data.toString('utf8')); return; }
    const entry = [...this.active].find(([, a]) => a.slot === slot);
    if (!entry) return;
    const [id, state] = entry;
    if (type === 0) this.receive(id, new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)));
    else if (type === 3) { state.running = true; state.failures = 0; this.report(); }
    else if (type === 2) {
      state.running = false;
      state.failures++;
      state.retryAt = Date.now() + 2000 * state.failures;
      console.error(`Son « ${id} » :`, data.toString('utf8'));
      if (id === 'system' && state.failures >= 3) this.useFallback(data.toString('utf8'));
      this.report();
    }
  }

  private useFallback(reason: string) {
    if (this.fallback) return;
    this.fallback = true;
    this.emit('problem', `Séparation du son impossible : tout le son du PC est enregistré. ${reason}`);
    if (this.capturing) this.openPage();
    this.configurePage();
  }

  private async updateApps(text: string) {
    const list = new Map<string, LiveApp>();
    for (const line of text.split('\n')) {
      const [pid, file, active] = line.split('\t');
      if (!file) continue;
      const exe = path.basename(file).toLowerCase();
      if (Number(pid) === process.pid || /^(homerclips|homerclips-audio|electron|audiodg|svchost)\.exe$/.test(exe)) continue;
      const known = list.get(exe);
      if (known && (known.active || active !== '1')) continue;
      if (!this.icons.has(exe)) {
        this.icons.set(exe, undefined);
        this.icons.set(exe, await app.getFileIcon(file, { size: 'normal' }).then((i) => i.toDataURL(), () => undefined));
      }
      list.set(exe, { exe, name: niceName(path.basename(file)), pid: Number(pid), active: active === '1', icon: this.icons.get(exe) });
    }
    this.apps = [...list.values()].sort((a, b) => a.name.localeCompare(b.name));
    this.emit('apps', this.apps);
    this.sync();
  }

  setGame(pid: number) { this.gamePid = pid; this.sync(); }

  setCapturing(on: boolean) {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    if (on) { this.capturing = true; this.sync(); this.openPage(); return; }
    // A game that changes window restarts within seconds: keep the sources open meanwhile.
    this.idle = setTimeout(() => { this.capturing = false; this.sync(); this.closePage(); this.report(); }, 6000);
  }

  settingsChanged() { this.sync(); this.configurePage(); if (this.capturing) this.openPage(); this.report(); }

  /** Opens and closes program captures so they match the settings and what is running. */
  sync() {
    if (!this.helper) return;
    const { audio, autoclip } = this.settings();
    const wanted = new Map<string, Wanted>();
    if (this.capturing) {
      for (const { id } of audioLayout(audio)) {
        if (id === 'system' && !this.fallback) wanted.set(id, { pid: process.pid, mode: 'exclude' });
        else if (id === 'own') wanted.set(id, { pid: process.pid, mode: 'include' });
        else if (id.startsWith('app:')) { const live = this.apps.find((a) => appId(a.exe) === id); if (live) wanted.set(id, { pid: live.pid, mode: 'include' }); }
      }
      // Auto Clipping listens to the game alone, so a voice on Discord never triggers it.
      if (this.gamePid && ((audio.mode === 'apps' && audio.game.on) || autoclip.enabled)) wanted.set('game', { pid: this.gamePid, mode: 'include' });
    }
    for (const [id, state] of this.active) {
      const next = wanted.get(id);
      if (next && next.pid === state.pid) continue;
      this.helper.stdin!.write(`stop ${state.slot}\n`);
      this.active.delete(id);
    }
    for (const [id, next] of wanted) {
      const state = this.active.get(id);
      if (state && (state.running || !state.failures || Date.now() < state.retryAt)) continue;
      const slot = state?.slot ?? (this.nextSlot = (this.nextSlot % 250) + 1);
      this.active.set(id, { ...next, slot, failures: state?.failures ?? 0, retryAt: Infinity, running: false });
      if (state) this.active.get(id)!.retryAt = Date.now() + 5000;
      this.helper.stdin!.write(`start ${slot} ${next.pid} ${next.mode}\n`);
    }
  }

  private receive(id: string, pcm: Float32Array) {
    let sum = 0;
    for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
    const total = this.sums.get(id) ?? { sum: 0, n: 0 };
    this.sums.set(id, { sum: total.sum + sum, n: total.n + pcm.length });
    this.emit('pcm', id, pcm);
  }

  private emitLevels() {
    if (!this.capturing) return;
    const level = (id: string) => { const s = this.sums.get(id); return s?.n ? Math.sqrt(s.sum / s.n) : 0; };
    const { mode, mic } = this.settings().audio;
    const apps = Math.max(0, ...[...this.sums.keys()].filter((id) => id !== 'mic' && id !== 'system').map(level));
    this.emit('levels', { system: mode === 'all' ? level('system') : mode === 'apps' ? apps : 0, mic: mic ? level('mic') : 0 }, this.sums.has('game') ? level('game') : level('system'));
    this.sums.clear();
  }

  private report() {
    const { mode } = this.settings().audio;
    const failed = [...this.active.values()].some((a) => a.failures >= 3);
    const running = this.fallback || [...this.active.values()].some((a) => a.running);
    this.emit('status', mode === 'off' || !this.capturing ? 'off' : failed ? 'error' : running || mode === 'apps' ? 'on' : 'starting');
  }

  // ---- Hidden page: microphone, and whole-PC sound when the helper cannot work ----
  private pageConfig() { return { ...this.settings().audio, fallback: this.fallback && this.settings().audio.mode !== 'off' }; }
  private configurePage() { if (this.page && !this.page.isDestroyed()) this.page.webContents.send('audio:config', this.pageConfig()); }
  private openPage() {
    if (this.page && !this.page.isDestroyed()) return;
    if (!this.settings().audio.mic && !this.fallback) return;
    const page = new BrowserWindow({ show: false, width: 300, height: 200, webPreferences: { preload: this.preload, backgroundThrottling: false } });
    this.page = page;
    page.webContents.on('render-process-gone', () => { page.destroy(); if (this.page === page) this.page = null; if (this.capturing) this.openPage(); });
    // Whole-PC sound requires a user gesture: the second argument grants it.
    void this.load(page, 'audio').then(() => page.webContents.executeJavaScript(`window.startAudio(${JSON.stringify(this.pageConfig())})`, true))
      .catch((error) => { if (!page.isDestroyed()) this.emit('problem', String(error)); });
  }
  private closePage() { this.page?.destroy(); this.page = null; this.emit('mic', false); }

  close() { this.closing = true; this.helper?.stdin?.end(); this.closePage(); }
}
