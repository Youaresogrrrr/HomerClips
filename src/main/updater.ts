import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateState } from '../shared/types';

const EVERY_MS = 4 * 3600_000;

/**
 * Looks for new versions in the GitHub releases named in app-update.yml. The download is checked
 * against the published SHA-512, and installed when HomerClips closes or on demand: never during a game.
 */
export class Updater extends EventEmitter<{ state: [UpdateState] }> {
  /** Without this file (development, or a build with no repository) there is nowhere to look. */
  readonly available = app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
  state: UpdateState = { status: this.available ? 'idle' : 'unavailable' };
  private timer: NodeJS.Timeout | null = null;

  constructor() {
    super();
    if (!this.available) return;
    const { autoUpdater } = electronUpdater;
    autoUpdater.logger = null;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-available', ({ version }) => this.set({ status: 'downloading', version, percent: 0 }));
    autoUpdater.on('download-progress', ({ percent }) => this.set({ ...this.state, status: 'downloading', percent: Math.round(percent) }));
    autoUpdater.on('update-not-available', () => this.set({ status: 'latest' }));
    autoUpdater.on('update-downloaded', ({ version }) => this.set({ status: 'ready', version }));
    // Often just a missing connection: shown in the settings, never as an alert.
    autoUpdater.on('error', (error) => { console.error('Mise à jour :', error.message); if (this.state.status !== 'ready') this.set({ status: 'error' }); });
  }

  /** Starts or stops the regular checks. */
  automatic(on: boolean) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!on || !this.available) return;
    this.timer = setInterval(() => void this.check(), EVERY_MS);
    void this.check();
  }

  async check() {
    if (!this.available || ['checking', 'downloading', 'ready'].includes(this.state.status)) return;
    this.set({ status: 'checking' });
    await electronUpdater.autoUpdater.checkForUpdates().catch(() => { /* Reported by the error event. */ });
  }

  /** Call once everything is saved: installs silently, then opens the new version. */
  install() { electronUpdater.autoUpdater.quitAndInstall(true, true); }

  private set(state: UpdateState) { this.state = state; this.emit('state', state); }
}
