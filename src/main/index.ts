import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, protocol, screen, session, shell, Tray } from 'electron';
import type { Api, DeepPartial, Detection, Events, LibraryItem, Notice, OverlayMessage, Settings, SystemInfo } from '../shared/types';
import { gpuOf } from '../shared/quality';
import { audioLayout } from '../shared/tracks';
import { PeakDetector } from './analysis';
import { AudioHub } from './audio-hub';
import { CrosshairOverlay } from './crosshair';
import { Engine, type Finished, type Recovery, type Target } from './engine';
import { availableEncoders } from './ffmpeg';
import { GameDetector, registry } from './games';
import { Jobs } from './jobs';
import { Library } from './library';
import { clean, createSettings } from './settings';
import { Updater } from './updater';
import { deepMerge, JsonStore } from './store';

if (process.env.HOMERCLIPS_DATA) app.setPath('userData', path.join(process.env.HOMERCLIPS_DATA, 'data'));
// Test runs report in the terminal instead of opening an error window.
if (process.env.HOMERCLIPS_DATA) process.on('uncaughtException', (error) => console.error('UNCAUGHT', error));
app.setAppUserModelId('com.homerclips.app');
protocol.registerSchemesAsPrivileged([{ scheme: 'hc-media', privileges: { stream: true, supportFetchAPI: true, bypassCSP: false } }]);

const asset = (name: string) => (app.isPackaged ? path.join(process.resourcesPath, 'brand', name) : path.join(app.getAppPath(), 'brand', name));
const preload = path.join(import.meta.dirname, '../preload/index.cjs');

function loadPage(win: BrowserWindow, page: string) {
  const dev = process.env.ELECTRON_RENDERER_URL;
  return dev ? win.loadURL(`${dev}/${page}.html`) : win.loadFile(path.join(import.meta.dirname, `../renderer/${page}.html`));
}

let win: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

function main() {
  const settings = createSettings();
  const detections = new JsonStore<Detection[]>(path.join(app.getPath('userData'), 'detections.json'), []);
  const library = new Library();
  const engine = new Engine(() => settings.data);
  const games = new GameDetector(() => settings.data);
  const hub = new AudioHub(() => settings.data, preload, loadPage);
  const crosshair = new CrosshairOverlay(() => settings.data, () => games.current, preload, loadPage);
  const jobs = new Jobs(library, () => settings.data.storage.folder);
  const updater = new Updater();
  let notices: Notice[] = [];
  /** Replay of the desktop, switched on by hand while no game runs. */
  let screenReplay = false;
  let desktopMuted = false;
  /** The recording in progress was started by the "whole game" option. */
  let autoRecording = false;
  /** Set when the user turns the replay off by hand during a game. */
  let mutedPid = 0;

  const send = <K extends keyof Events>(name: K, data: Events[K]) => { if (win && !win.isDestroyed()) win.webContents.send(name, data); };

  function notify(tone: Notice['tone'], title: string, body?: string, extra: { itemId?: string; overlay?: OverlayMessage['kind'] } = {}) {
    const notice: Notice = { id: randomUUID(), at: Date.now(), tone, title, body, itemId: extra.itemId };
    notices = [notice, ...notices].slice(0, 50);
    send('notices', notices);
    send('toast', notice);
    if (extra.overlay) showOverlay({ kind: extra.overlay, title, body, thumb: extra.itemId });
  }
  const fail = (title: string) => (error: unknown) => { console.error(title, error); notify('error', title, error instanceof Error ? error.message : String(error), { overlay: 'error' }); };

  // ---- Overlay shown above the game. Click-through, never focused, and invisible in captures. ----
  let overlayTimer: NodeJS.Timeout | null = null;
  function showOverlay(message: Omit<OverlayMessage, 'corner'>, force = false) {
    const o = settings.data.overlay;
    const allowed = { game: o.game, saved: o.saved, record: o.recording, info: true, error: true }[message.kind];
    if (!overlay || overlay.isDestroyed() || (!force && (!o.enabled || !allowed || win?.isFocused()))) return;
    const { workArea: area } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const size = { width: 400, height: 112 };
    overlay.setBounds({ ...size, x: o.position.endsWith('right') ? area.x + area.width - size.width - 8 : area.x + 8, y: o.position.startsWith('top') ? area.y + 8 : area.y + area.height - size.height - 8 });
    overlay.webContents.send('overlay', { ...message, corner: o.position } satisfies OverlayMessage);
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.showInactive();
    if (overlayTimer) clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => overlay?.hide(), 4300);
  }
  function chime(force = false) {
    if ((settings.data.sound.enabled || force) && overlay && !overlay.isDestroyed()) overlay.webContents.send('sound', settings.data.sound.volume);
  }

  // ---- Capture ----
  const isEnabled = (key: string) => !settings.data.games.disabled.includes(key);
  const onDesktop = () => settings.data.capture.source === 'desktop';
  function target(recording = !!engine.state.recording): Target {
    const { autoReplay, display } = settings.data.capture;
    if (onDesktop()) return (autoReplay && !desktopMuted) || recording ? { kind: 'screen', display } : null;
    const game = games.current;
    if (!game) return screenReplay || recording ? { kind: 'screen', display } : null;
    const wanted = isEnabled(game.key) && game.pid !== mutedPid && (autoReplay || screenReplay);
    return wanted || recording ? { kind: 'game', game } : null;
  }
  function follow() {
    hub.setGame(games.current?.pid ?? 0);
    engine.patch({ game: games.current });
    return engine.setTarget(target()).catch(fail('Capture impossible'));
  }

  games.on('started', async (game) => {
    mutedPid = 0;
    await follow();
    const { autoReplay, autoRecord } = settings.data.capture;
    const enabled = isEnabled(game.key);
    notify('info', `${game.name} détecté`, !enabled || (!autoReplay && !autoRecord) ? 'La capture automatique est désactivée pour ce jeu.' : onDesktop() ? 'Le bureau reste filmé.' : autoRecord ? 'La partie est enregistrée en entier.' : `Replay actif. ${settings.data.hotkeys.saveReplay} pour sauvegarder.`, { overlay: 'game' });
    if (autoRecord && enabled && !engine.state.recording) { autoRecording = true; await startRecording(true); }
  });
  games.on('changed', (game) => { engine.updateGame(game); void follow(); });
  games.on('icon', (game) => engine.updateGame(game));
  games.on('ended', async (game) => {
    // A recording of the desktop goes on after the game, unless the game started it.
    if (engine.state.recording && (!onDesktop() || autoRecording)) await finishRecording();
    await follow();
    notify('info', `${game.name} fermé`, onDesktop() ? 'Le bureau reste filmé.' : 'Le Replay s’est arrêté.');
  });
  games.on('library', (list) => send('games', list));

  const clipPath = (game: string) => library.newPath(settings.data.storage.folder, 'clip', game);
  const recordPath = (game: string) => library.newPath(settings.data.storage.folder, 'recording', game);

  async function register(result: Finished, type: LibraryItem['type'], origin: LibraryItem['origin']) {
    return library.add(result.file, { type, origin, game: result.game, tracks: result.tracks });
  }

  async function saveReplay() {
    if (engine.state.saving) return;
    try {
      const item = await register(await engine.save(clipPath), 'clip', 'replay');
      notify('success', 'Clip sauvegardé', `${item.game} · ${Math.round(item.duration)} s`, { itemId: item.id, overlay: 'saved' });
      chime();
    } catch (error) { fail('Clip non sauvegardé')(error); }
  }

  const spoken = (s: number) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);
  async function finishRecording() {
    try {
      for (const file of await engine.stopRecording(recordPath)) {
        const item = await register(file, 'recording', 'record');
        notify('success', 'Enregistrement sauvegardé', `${item.game} · ${spoken(item.duration)}`, { itemId: item.id, overlay: 'saved' });
        chime();
      }
    } catch (error) { fail('Enregistrement non sauvegardé')(error); }
    autoRecording = false;
    await follow();
  }

  async function startRecording(quiet = false) {
    if (freeSpace() < 2e9) { notify('error', 'Espace disque insuffisant', 'Il faut au moins 2 Go libres pour enregistrer.', { overlay: 'error' }); return; }
    await engine.startRecording(target(true)).catch(fail('Enregistrement impossible'));
    await follow();
    if (!quiet) notify('info', 'Enregistrement en cours', `${settings.data.hotkeys.toggleRecord} pour arrêter.`, { overlay: 'record' });
  }
  const toggleRecord = () => (engine.state.recording ? finishRecording() : startRecording());
  engine.recoverPath = recordPath;
  async function recover(work: Recovery | null) {
    if (!work) return;
    try {
      await work(async (file) => {
        const item = await register(file, 'recording', 'record');
        notify('success', 'Enregistrement récupéré', `HomerClips s’était arrêté brusquement. ${spoken(item.duration)} de vidéo ont été sauvées.`, { itemId: item.id });
      });
    } catch (error) { fail('Récupération impossible')(error); }
  }

  function toggleSource() {
    applySettings({ capture: { source: onDesktop() ? 'game' : 'desktop' } });
    notify('info', onDesktop() ? 'HomerClips filme le bureau' : 'HomerClips filme le jeu', games.current || onDesktop() ? undefined : 'Le Replay démarrera avec le prochain jeu.', { overlay: 'info' });
  }

  function freeSpace() {
    try { const s = fs.statfsSync(settings.data.storage.folder); return s.bavail * s.bsize; } catch { return 0; }
  }
  setInterval(() => {
    // The final file needs as much room as the pieces already written.
    const { recording } = engine.state;
    const size = recording ? ((Date.now() - recording.startedAt) / 1000) * settings.data.video.bitrate * 1.3e5 : 0;
    if (recording && freeSpace() < size + 1e9) { notify('error', 'Disque presque plein', 'L’enregistrement a été arrêté et sauvegardé.', { overlay: 'error' }); void finishRecording(); }
  }, 10_000);

  // ---- Sound ----
  hub.on('pcm', (id: string, pcm: Float32Array) => engine.pushAudio(id, pcm));
  hub.on('mic', (micActive: boolean) => engine.patch({ micActive }));
  hub.on('status', (audio) => engine.patch({ audio }));
  hub.on('apps', (list) => send('apps', list));
  hub.on('problem', (text: string) => notify('error', 'Problème de son', text));
  engine.on('session', (on: boolean) => hub.setCapturing(on));

  // ---- Live Auto Clipping, from the game's sound level. ----
  let peaks = new PeakDetector();
  engine.on('session', () => { peaks = new PeakDetector(); });
  hub.on('levels', (levels: { system: number; mic: number }, gameLevel: number) => {
    if (win?.isVisible()) send('levels', levels);
    const { autoclip } = settings.data;
    const { game } = engine.state;
    if (engine.state.status !== 'active' || !game || !autoclip.enabled || autoclip.disabledGames.includes(game.key)) return;
    const now = Date.now();
    const rise = peaks.push(gameLevel, now, autoclip.sensitivity, (autoclip.before + autoclip.after) * 1000);
    if (rise !== null) void autoClip(now, rise, game.name);
  });
  async function autoClip(at: number, level: number, game: string) {
    const { before, after } = settings.data.autoclip;
    const entry: Detection = { id: randomUUID(), at, game, kind: 'audio', level: Math.round(level), clipId: null };
    detections.data = [entry, ...detections.data].slice(0, 200);
    detections.save();
    send('detections', detections.data);
    try {
      const saved = await new Promise<Finished>((resolve, reject) => setTimeout(() => engine.save(clipPath, { from: at - before * 1000, to: at + after * 1000 }).then(resolve, reject), after * 1000));
      const item = await register(saved, 'clip', 'auto');
      detections.data = detections.data.map((d) => (d.id === entry.id ? { ...d, clipId: item.id } : d));
      detections.save();
      send('detections', detections.data);
      notify('success', 'Clip automatique créé', `${item.game} · ${Math.round(item.duration)} s`, { itemId: item.id, overlay: 'saved' });
      chime();
    } catch (error) { fail('Clip automatique non créé')(error); }
  }

  // ---- Pushes to the interface ----
  let statePending = false;
  engine.on('state', () => {
    if (statePending) return;
    statePending = true;
    setTimeout(() => { statePending = false; send('state', engine.state); updateTray(); }, 60);
  });
  updater.on('state', (state) => {
    send('update', state);
    if (state.status === 'ready') notify('info', `HomerClips ${state.version} est prêt`, 'La mise à jour s’installera à la fermeture, ou depuis le bouton en haut de la fenêtre.');
  });
  library.on('changed', (items) => send('library', items));
  let jobsPending = false;
  jobs.on('changed', () => {
    if (jobsPending) return;
    jobsPending = true;
    setTimeout(() => { jobsPending = false; send('jobs', jobs.list); }, 120);
  });
  jobs.on('finished', (job) => {
    if (job.status === 'done') notify('success', job.label, job.outputIds ? 'La vidéo est dans Mes Clips.' : `${job.moments?.length ?? 0} moment(s) trouvé(s).`, { itemId: job.outputIds?.[0] });
    if (job.status === 'error') notify('error', job.label, job.error);
  });

  // ---- Shortcuts ----
  const toggleMic = () => { applySettings({ audio: { mic: !settings.data.audio.mic } }); notify('info', settings.data.audio.mic ? 'Microphone activé' : 'Microphone coupé', undefined, { overlay: 'info' }); };
  const toggleCrosshair = () => { applySettings({ crosshair: { enabled: !settings.data.crosshair.enabled } }); };
  function registerHotkeys() {
    globalShortcut.unregisterAll();
    const { saveReplay: save, toggleRecord: record, toggleMic: mic, toggleSource: source, toggleCrosshair: aim } = settings.data.hotkeys;
    const failed: string[] = [];
    for (const [key, action] of [[save, saveReplay], [record, toggleRecord], [mic, toggleMic], [source, toggleSource], [aim, toggleCrosshair]] as const) {
      if (!key) continue;
      let ok = false;
      try { ok = globalShortcut.register(key, () => void action()); } catch { /* Invalid combination: reported below. */ }
      if (!ok) failed.push(key);
    }
    engine.patch({ hotkeyErrors: failed });
  }

  function applySettings(patch: DeepPartial<Settings>) {
    const old = structuredClone(settings.data);
    settings.data = clean(deepMerge(settings.data, patch));
    const now = settings.data;
    const differs = (pick: (s: Settings) => unknown) => JSON.stringify(pick(old)) !== JSON.stringify(pick(now));
    settings.save();
    send('settings', now);
    engine.patch({ replaySeconds: now.capture.replaySeconds });
    if (differs((s) => s.crosshair)) crosshair.update();
    if (differs((s) => s.general.autoUpdate)) updater.automatic(now.general.autoUpdate);
    if (differs((s) => s.hotkeys)) registerHotkeys();
    if (differs((s) => s.general.launchAtStartup)) app.setLoginItemSettings({ openAtLogin: now.general.launchAtStartup, args: ['--hidden'] });
    const layout = (s: Settings) => [s.audio.separate, audioLayout(s.audio)];
    if (differs((s) => [s.audio, s.autoclip.enabled])) hub.settingsChanged();
    if (differs((s) => [s.video, s.capture.cursor, layout(s)])) void engine.restart().catch(fail('Capture impossible'));
    if (differs((s) => s.capture.source)) { desktopMuted = false; screenReplay = false; mutedPid = 0; }
    if (differs((s) => [s.capture.autoReplay, s.capture.source, s.capture.display, s.games.disabled])) void follow();
    if (differs((s) => [s.games.custom, s.games.ignored])) void games.scan();
    return now;
  }

  async function gpus(): Promise<SystemInfo['gpus']> {
    const encoders = await availableEncoders();
    const names = [...(await registry(['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}', '/s', '/v', 'DriverDesc'])).matchAll(/DriverDesc\s+REG_SZ\s+(.+)/g)].map((m) => m[1].trim());
    return ([['nvidia', /nvidia/i], ['amd', /amd|radeon/i], ['intel', /intel/i]] as const).filter(([id]) => encoders.some((e) => gpuOf(e) === id))
      .map(([id, test]) => ({ id, name: names.find((n) => test.test(n)) ?? id.toUpperCase(), h265: encoders.some((e) => gpuOf(e) === id && e.startsWith('hevc')) }));
  }

  // ---- Requests from the interface ----
  const handlers: { [K in keyof Api]: (...args: Parameters<Api[K]>) => ReturnType<Api[K]> | Promise<ReturnType<Api[K]>> } = {
    'state:get': () => engine.state,
    'settings:get': () => settings.data,
    'settings:set': (patch) => { const { storage: _moved, ...rest } = patch; return applySettings(rest); }, // The folder changes only through its dialog.
    'system:info': async () => {
      const disk = fs.statfsSync(settings.data.storage.folder);
      return {
        version: app.getVersion(), user: settings.data.general.displayName, encoders: await availableEncoders(), gpus: await gpus(),
        diskFree: disk.bavail * disk.bsize, diskTotal: disk.blocks * disk.bsize, libraryBytes: library.items.reduce((n, i) => n + i.size, 0),
      };
    },
    'update:get': () => updater.state,
    'update:check': () => updater.check(),
    'update:install': () => {
      if (updater.state.status !== 'ready') return;
      if (engine.state.recording) throw new Error('Arrêtez l’enregistrement avant d’installer la mise à jour.');
      if (jobs.list.some((j) => j.status === 'running' || j.status === 'queued')) throw new Error('Attendez la fin des vidéos en cours de création.');
      void shutdown(() => updater.install());
    },
    'library:get': () => library.items,
    'library:update': (id, patch) => library.update(id, patch),
    'library:delete': (ids) => library.remove(ids),
    'library:reveal': (id) => shell.showItemInFolder(library.find(id).file),
    'library:open': async (id) => { const error = await shell.openPath(library.find(id).file); if (error) throw new Error(error); },
    'capture:replay': (on) => {
      if (onDesktop()) { desktopMuted = !on; if (on && !settings.data.capture.autoReplay) applySettings({ capture: { autoReplay: true } }); void follow(); return; }
      if (games.current) { mutedPid = on ? 0 : games.current.pid; screenReplay = on && !settings.data.capture.autoReplay; } else screenReplay = on;
      if (on && games.current && !isEnabled(games.current.key)) applySettings({ games: { disabled: settings.data.games.disabled.filter((k) => k !== games.current!.key) } });
      void follow();
    },
    'capture:displays': () => screen.getAllDisplays().map((d, i) => ({ id: d.id, label: `Écran ${i + 1} · ${Math.round(d.size.width * d.scaleFactor)} × ${Math.round(d.size.height * d.scaleFactor)}${d.id === screen.getPrimaryDisplay().id ? ' (principal)' : ''}` })),
    'capture:apps': () => hub.apps,
    'overlay:preview': () => showOverlay({ kind: 'saved', title: 'Clip sauvegardé', body: 'Voici un aperçu', thumb: library.items[0]?.id }, true),
    'overlay:sound': () => chime(true),
    'capture:save': saveReplay,
    'capture:record': toggleRecord,
    'games:list': () => games.library,
    'games:rescan': () => games.scan(),
    'games:add': async () => {
      const pick = await dialog.showOpenDialog(win!, { title: 'Choisir le programme du jeu', filters: [{ name: 'Programme', extensions: ['exe'] }], properties: ['openFile'] });
      const exe = pick.filePaths[0];
      if (!exe) return null;
      const name = games.describeExe(exe);
      const { custom, ignored } = settings.data.games;
      applySettings({ games: { custom: [...custom.filter((c) => c.exe !== exe), { exe, name }], ignored: ignored.filter((k) => k !== name.toLowerCase()) } });
      return { key: name.toLowerCase(), name, source: 'custom', exe };
    },
    'games:remove': (exe) => { applySettings({ games: { custom: settings.data.games.custom.filter((c) => c.exe !== exe) } }); },
    'detections:get': () => detections.data,
    'detections:clear': () => { detections.data = []; detections.save(); send('detections', []); },
    'jobs:get': () => jobs.list,
    'jobs:tool': (tool, id) => jobs.tool(tool, id),
    'jobs:export': (project) => jobs.export(project),
    'jobs:cancel': (id) => jobs.cancel(id),
    'jobs:cut': (id, moment) => jobs.cut(id, moment),
    'media:strip': (id) => library.makeStrip(id),
    'media:waveform': (id, track) => library.waveform(id, track),
    'media:tracks': (id) => library.makeTracks(id),
    'notices:get': () => notices,
    'notices:clear': () => { notices = []; send('notices', notices); },
    'storage:choose': async () => {
      const pick = await dialog.showOpenDialog(win!, { title: 'Dossier des vidéos', properties: ['openDirectory', 'createDirectory'] });
      const folder = pick.filePaths[0];
      if (!folder) return null;
      if (engine.state.recording) throw new Error('Arrêtez l’enregistrement avant de changer de dossier.');
      await engine.shutdown();
      engine.clearBuffer();
      settings.data.storage.folder = folder;
      settings.save();
      void recover(engine.setFolder(folder));
      send('settings', settings.data);
      await follow();
      return folder;
    },
    'storage:open': async () => { await shell.openPath(settings.data.storage.folder); },
  };
  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle(name, (event, ...args) => {
      if (event.sender !== win?.webContents) throw new Error('Demande refusée.');
      return (handler as (...a: unknown[]) => unknown)(...args);
    });
  }

  // ---- Videos and thumbnails, addressed by library id only. ----
  protocol.handle('hc-media', (request) => {
    const url = new URL(request.url);
    const id = url.pathname.slice(1);
    let file: string;
    try { file = url.host === 'video' ? library.find(id).file : url.host === 'strip' ? library.strip(id) : url.host.startsWith('track') ? library.track(id, Number(url.host.slice(5)) || 0) : library.thumb(id); } catch { return new Response(null, { status: 404 }); }
    return serveFile(file, request.headers.get('range'), url.host === 'video' ? 'video/mp4' : url.host.startsWith('track') ? 'audio/mp4' : 'image/jpeg');
  });

  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    if (!hub.pageFrame || request.frame !== hub.pageFrame) return callback({});
    void desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then((sources) => callback({ video: sources[0], audio: 'loopback' }));
  });
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'media' || permission === 'display-capture'));

  // ---- Windows ----
  function createWindow(show: boolean) {
    win = new BrowserWindow({
      width: 1440, height: 860, minWidth: 1100, minHeight: 640, show: false, backgroundColor: '#080808', icon: asset('icon.ico'), title: 'HomerClips',
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#080808', symbolColor: '#A0A0A0', height: 55 }, webPreferences: { preload },
    });
    win.once('ready-to-show', () => { if (show) win!.show(); });
    win.on('close', (event) => { if (!quitting && settings.data.general.closeToTray) { event.preventDefault(); win!.hide(); } });
    win.on('closed', () => { win = null; if (!quitting) app.quit(); });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    void loadPage(win, 'index');
  }
  const showWindow = () => { win?.show(); if (win?.isMinimized()) win.restore(); win?.focus(); };

  function createOverlay() {
    overlay = new BrowserWindow({
      width: 400, height: 112, show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      webPreferences: { preload, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    overlay.setIgnoreMouseEvents(true);
    overlay.setContentProtection(true); // Seen by the player, absent from every recording.
    void loadPage(overlay, 'overlay');
  }

  let trayLabel = '';
  function updateTray() {
    const { status, recording } = engine.state;
    const label = recording ? 'Enregistrement en cours' : status === 'active' ? `Replay actif · ${engine.label}` : 'En attente d’un jeu';
    if (!tray || label + onDesktop() === trayLabel) return;
    trayLabel = label + onDesktop();
    tray.setToolTip(`HomerClips – ${label}`);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label, enabled: false }, { type: 'separator' },
      { label: 'Ouvrir HomerClips', click: showWindow },
      { label: 'Sauvegarder le Replay', enabled: status === 'active', click: () => void saveReplay() },
      { label: onDesktop() ? 'Filmer le jeu' : 'Filmer le bureau', click: toggleSource },
      { label: recording ? 'Arrêter l’enregistrement' : 'Enregistrer', click: () => void toggleRecord() },
      { type: 'separator' }, { label: 'Quitter', click: () => app.quit() },
    ]));
  }

  app.on('second-instance', showWindow);
  /** Saves everything, then runs the last step. */
  async function shutdown(last: () => void) {
    if (quitting) return;
    quitting = true;
    games.stop();
    crosshair.close();
    if (engine.state.recording) await finishRecording();
    await engine.shutdown();
    engine.clearBuffer();
    hub.close();
    settings.flush(); detections.flush(); library.flush();
    globalShortcut.unregisterAll();
    last();
  }
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    void shutdown(() => app.quit());
  });
  app.on('window-all-closed', () => { if (!quitting) app.quit(); });

  fs.mkdirSync(settings.data.storage.folder, { recursive: true });
  const interrupted = engine.setFolder(settings.data.storage.folder);
  library.verify();
  Menu.setApplicationMenu(null);
  tray = new Tray(nativeImage.createFromPath(asset('icon.ico')));
  tray.on('click', showWindow);
  updateTray();
  createWindow(!process.argv.includes('--hidden'));
  createOverlay();
  crosshair.update();
  registerHotkeys();
  hub.start();
  void recover(interrupted);
  if (onDesktop()) void follow();
  updater.automatic(settings.data.general.autoUpdate);
  void games.start().catch(fail('Détection des jeux impossible'));
}

function serveFile(file: string, range: string | null, type: string): Response {
  let size: number;
  try { size = fs.statSync(file).size; } catch { return new Response(null, { status: 404 }); }
  const match = range?.match(/bytes=(\d*)-(\d*)/);
  let start = match?.[1] ? Number(match[1]) : 0;
  let end = match?.[2] ? Number(match[2]) : size - 1;
  if (match && !match[1] && match[2]) { start = Math.max(0, size - Number(match[2])); end = size - 1; }
  end = Math.min(end, size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  const headers: Record<string, string> = { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' };
  if (match) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream, { status: match ? 206 : 200, headers });
}

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(main);
