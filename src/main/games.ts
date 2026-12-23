import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { app } from 'electron';
import type { GameEntry, GameSource, RunningGame, Settings } from '../shared/types';
import { gameKey, KNOWN_GAMES, matchGame, prettyName, vdfValues, baseName } from './game-rules';
import { foregroundWindow, listWindows, processPath, windowPid } from './win32';

const run = promisify(execFile);
const POLL_MS = 1500;
/** Steam entries that are tools, not games. */
const STEAM_TOOLS = new Set(['228980', '250820', '431960', '993090', '1070560', '1391110', '1628350']);

export async function registry(args: string[]): Promise<string> {
  try {
    return (await run('reg.exe', ['query', ...args], { windowsHide: true, maxBuffer: 16e6 })).stdout;
  } catch {
    return ''; // The key does not exist: that store is simply not installed.
  }
}

const readDir = (dir: string) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };

export class GameDetector extends EventEmitter {
  library: GameEntry[] = [];
  current: RunningGame | null = null;
  private windowsList = new Set<string>();
  private windowsPaths: string[] = [];
  private paths = new Map<number, string>();
  private engineCache = new Map<string, boolean>();
  private icons = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private candidate: { pid: number; hwnd: number; seen: number } | null = null;

  constructor(private settings: () => Settings) { super(); }

  async start() {
    await this.scan();
    this.poll();
    this.timer = setInterval(() => this.poll(), POLL_MS);
  }

  stop() { if (this.timer) clearInterval(this.timer); }

  /** Lists installed games from every store found on this PC. */
  async scan(): Promise<GameEntry[]> {
    const found: GameEntry[] = [];
    const add = (name: string, source: GameSource, dir?: string, exe?: string) => found.push({ key: gameKey(name), name, source, dir, exe });

    const [steamKey, gogKey, windowsKey] = await Promise.all([
      registry(['HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']),
      registry(['HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s']),
      registry(['HKCU\\System\\GameConfigStore\\Children', '/s', '/v', 'MatchedExeFullPath']),
    ]);

    const steam = steamKey.match(/SteamPath\s+REG_SZ\s+(.+)/)?.[1].trim();
    if (steam) {
      const roots = new Set([path.normalize(steam)]);
      try {
        for (const p of vdfValues(fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8'), 'path')) roots.add(path.normalize(p));
      } catch { /* No extra library folder. */ }
      const seen = new Set<string>();
      for (const root of roots) {
        for (const file of readDir(path.join(root, 'steamapps'))) {
          if (!/^appmanifest_\d+\.acf$/.test(file.name)) continue;
          const text = fs.readFileSync(path.join(root, 'steamapps', file.name), 'utf8');
          const [id] = vdfValues(text, 'appid'); const [name] = vdfValues(text, 'name'); const [dir] = vdfValues(text, 'installdir');
          if (!name || !dir || STEAM_TOOLS.has(id) || seen.has(id)) continue;
          seen.add(id);
          add(name, 'steam', path.join(root, 'steamapps', 'common', dir));
        }
      }
    }

    const epic = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    for (const file of readDir(epic)) {
      if (!file.name.endsWith('.item')) continue;
      try {
        const item = JSON.parse(fs.readFileSync(path.join(epic, file.name), 'utf8'));
        const isMain = !item.MainGameAppName || item.MainGameAppName === item.AppName;
        if (isMain && item.DisplayName && item.InstallLocation) add(item.DisplayName, 'epic', path.normalize(item.InstallLocation));
      } catch { /* A half-written manifest is skipped until the next scan. */ }
    }

    for (const block of gogKey.split(/\r?\n\r?\n/)) {
      const name = block.match(/gameName\s+REG_SZ\s+(.+)/i)?.[1].trim();
      const dir = block.match(/^\s+path\s+REG_SZ\s+(.+)/im)?.[1].trim();
      if (name && dir) add(name, 'gog', dir);
    }

    const riot = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Riot Games', 'Metadata');
    for (const folder of readDir(riot)) {
      try {
        const yaml = fs.readFileSync(path.join(riot, folder.name, `${folder.name}.product_settings.yaml`), 'utf8');
        const dir = yaml.match(/product_install_full_path:\s*"?([^"\r\n]+)/)?.[1];
        const name = yaml.match(/shortcut_name:\s*"?([^"\r\n]+?)(?:\.lnk)?"?\s*$/m)?.[1];
        if (dir && name && !/riot client/i.test(name)) add(name, 'riot', path.normalize(dir));
      } catch { /* Not a product folder. */ }
    }

    for (const folder of readDir('C:\\XboxGames')) {
      if (folder.isDirectory() && folder.name !== 'GameSave') add(folder.name, 'xbox', path.join('C:\\XboxGames', folder.name));
    }

    this.windowsPaths = [...windowsKey.matchAll(/MatchedExeFullPath\s+REG_SZ\s+(.+)/g)].map((m) => m[1].trim());
    this.windowsList = new Set(this.windowsPaths.map((p) => p.toLowerCase()));
    this.library = found;
    // Windows remembers games started outside stores. Keep those that still exist and pass the same rules.
    for (const exe of this.windowsPaths) {
      if (!fs.existsSync(exe)) continue;
      const match = this.match(exe);
      if (match) found.push({ ...match, exe });
    }
    for (const custom of this.settings().games.custom) add(custom.name, 'custom', undefined, custom.exe);

    const unique = new Map<string, GameEntry>();
    for (const game of found) {
      const previous = unique.get(game.key);
      unique.set(game.key, previous ? { ...game, ...previous, exe: previous.exe ?? game.exe } : game);
    }
    this.library = [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
    await Promise.all(this.library.map(async (game) => {
      game.exe ??= this.mainExe(game.dir);
      if (game.exe) game.icon = await this.icon(game.exe);
    }));
    this.emit('library', this.library);
    return this.library;
  }

  match(exePath: string): GameEntry | null {
    const { custom, ignored } = this.settings().games;
    return matchGame(exePath, {
      library: this.library, windowsList: this.windowsList, custom, ignored,
      hasEngineFiles: (file) => this.hasEngineFiles(file),
    });
  }

  describeExe(exe: string) { return KNOWN_GAMES[baseName(exe)] ?? prettyName(exe); }

  async icon(exe: string): Promise<string | undefined> {
    if (!this.icons.has(exe)) {
      try { this.icons.set(exe, (await app.getFileIcon(exe, { size: 'large' })).toDataURL()); } catch { return undefined; }
    }
    return this.icons.get(exe);
  }

  private hasEngineFiles(exePath: string): boolean {
    let known = this.engineCache.get(exePath);
    if (known === undefined) {
      const dir = path.dirname(exePath);
      known = path.isAbsolute(exePath) && ['UnityPlayer.dll', 'steam_api64.dll', 'steam_api.dll', 'EOSSDK-Win64-Shipping.dll'].some((f) => fs.existsSync(path.join(dir, f)));
      this.engineCache.set(exePath, known);
    }
    return known;
  }

  /** Largest executable near the root of a game folder: used for its icon only. */
  private mainExe(dir?: string): string | undefined {
    if (!dir) return undefined;
    let best: { file: string; size: number } | undefined;
    const visit = (folder: string, depth: number) => {
      for (const item of readDir(folder)) {
        const file = path.join(folder, item.name);
        if (item.isDirectory()) { if (depth < 4 && /^(bin|binaries|win64|x64|content|game|.*game.*|retail|live)$/i.test(item.name)) visit(file, depth + 1); }
        else if (/\.exe$/i.test(item.name) && !/(crash|setup|redist|anticheat|unins)/i.test(item.name)) {
          try { const { size } = fs.statSync(file); if (!best || size > best.size) best = { file, size }; } catch { /* Locked file. */ }
        }
      }
    };
    visit(dir, 0);
    return best?.file;
  }

  private pathOf(pid: number): string {
    let file = this.paths.get(pid);
    if (file === undefined) { file = processPath(pid); this.paths.set(pid, file); }
    return file;
  }

  private poll() {
    try { this.detect(); } catch (error) { console.error('Détection des jeux :', error); }
  }

  private detect() {
    const windows = listWindows().filter((w) => w.minimized || (w.width >= 480 && w.height >= 320));
    const alive = new Set(windows.map((w) => w.pid));
    for (const pid of this.paths.keys()) if (!alive.has(pid)) this.paths.delete(pid); // Windows reuses process ids.

    const frontPid = windowPid(foregroundWindow());
    const games = windows.flatMap((w) => {
      const match = w.pid === process.pid ? null : this.match(this.pathOf(w.pid));
      return match ? [{ ...w, match }] : [];
    });

    // Priority: game in front, then the one already followed, then the largest window.
    const rank = (g: (typeof games)[number]) =>
      (g.pid === frontPid ? 4e9 : 0) + (g.pid === this.current?.pid ? 2e9 : 0) + (g.hwnd === this.current?.hwnd ? 1e9 : 0) + g.width * g.height;
    const best = games.sort((a, b) => rank(b) - rank(a))[0];

    if (!best) {
      this.candidate = null;
      if (this.current) { const ended = this.current; this.current = null; this.emit('ended', ended); }
      return;
    }
    if (best.hwnd === this.current?.hwnd && best.pid === this.current.pid) {
      this.candidate = null;
      if (best.minimized !== this.current.minimized) {
        this.current = { ...this.current, minimized: best.minimized };
        this.emit('changed', this.current);
      }
      return;
    }
    // A window must be seen twice before capture: this skips splash screens.
    if (this.candidate?.hwnd !== best.hwnd) { this.candidate = { pid: best.pid, hwnd: best.hwnd, seen: 1 }; return; }
    this.candidate = null;
    const sameGame = this.current?.pid === best.pid;
    const exePath = this.pathOf(best.pid);
    this.current = {
      ...best.match, pid: best.pid, hwnd: best.hwnd, exePath, minimized: best.minimized,
      since: sameGame ? this.current!.since : Date.now(),
      icon: this.library.find((g) => g.key === best.match.key)?.icon,
    };
    this.emit(sameGame ? 'changed' : 'started', this.current);
    if (!this.current.icon) {
      const { pid } = best;
      void this.icon(exePath).then((icon) => {
        if (icon && this.current?.pid === pid) { this.current = { ...this.current, icon }; this.emit('icon', this.current); }
      });
    }
  }
}
