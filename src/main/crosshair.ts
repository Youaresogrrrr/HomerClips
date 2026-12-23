import { BrowserWindow, screen } from 'electron';
import { findCrosshair, HALF } from '../shared/crosshair';
import type { RunningGame, Settings } from '../shared/types';
import { clientCenter, foregroundWindow, windowPid } from './win32';

const TICK_MS = 200;

/** Small click-through window kept on the centre of the game. It exists only while the crosshair is on. */
export class CrosshairOverlay {
  private win: BrowserWindow | null = null;
  private timer: NodeJS.Timeout | null = null;
  private ready = false;
  private placed = '';
  private ticks = 0;

  constructor(private settings: () => Settings, private game: () => RunningGame | null, private preload: string, private load: (win: BrowserWindow, page: string) => Promise<void>) {}

  update() {
    if (!this.settings().crosshair.enabled) { this.close(); return; }
    this.placed = '';
    if (!this.win) this.open();
    this.follow();
  }

  close() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.win?.destroy();
    this.win = null;
    this.ready = false;
  }

  private open() {
    const win = this.win = new BrowserWindow({
      width: HALF * 2, height: HALF * 2, show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      webPreferences: { preload: this.preload, backgroundThrottling: false },
    });
    win.setIgnoreMouseEvents(true);
    win.setContentProtection(true); // Seen by the player, absent from every recording.
    win.webContents.once('did-finish-load', () => { if (this.win === win) { this.ready = true; this.follow(); } });
    void this.load(win, 'crosshair');
    this.timer = setInterval(() => this.follow(), TICK_MS);
  }

  /** Centre in screen pixels, or null when the crosshair must stay hidden. */
  private center() {
    const game = this.game();
    if (game && !game.minimized && windowPid(foregroundWindow()) === game.pid) return clientCenter(game.hwnd);
    if (this.settings().crosshair.show === 'game') return null;
    const area = screen.dipToScreenRect(null, screen.getPrimaryDisplay().bounds);
    return { x: area.x + Math.floor(area.width / 2), y: area.y + Math.floor(area.height / 2) };
  }

  private follow() {
    const { win } = this;
    if (!win || win.isDestroyed() || !this.ready) return;
    const center = this.center();
    if (!center) { if (win.isVisible()) win.hide(); this.placed = ''; return; }
    const { selected, custom, offsetX, offsetY } = this.settings().crosshair;
    const x = center.x + offsetX;
    const y = center.y + offsetY;
    const place = `${x},${y}`;
    if (place !== this.placed) {
      this.placed = place;
      win.setBounds(screen.screenToDipRect(null, { x: x - HALF, y: y - HALF, width: HALF * 2, height: HALF * 2 }));
      // With Windows scaling the window lands on a rounded position: the page corrects the rest.
      const real = screen.dipToScreenRect(win, win.getBounds());
      win.webContents.send('crosshair', { style: findCrosshair(selected, custom), x: x - real.x, y: y - real.y });
      this.ticks = 0;
    }
    if (!win.isVisible()) win.showInactive();
    // Some games put themselves back in front.
    if (this.ticks++ % 10 === 0) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); }
  }
}
