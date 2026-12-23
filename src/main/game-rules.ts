// Pure matching rules, kept free of Electron so they can be unit tested.
import type { GameEntry, GameSource } from '../shared/types.ts';

/** Executable name (without .exe, lower case) to display name. */
export const KNOWN_GAMES: Record<string, string> = {
  'fortniteclient-win64-shipping': 'Fortnite', 'fortniteclient-win64-shipping_eac': 'Fortnite', 'fortniteclient-win64-shipping_eac_eos': 'Fortnite',
  'marvel-win64-shipping': 'Marvel Rivals', robloxplayerbeta: 'Roblox', 'valorant-win64-shipping': 'VALORANT',
  'league of legends': 'League of Legends', cs2: 'Counter-Strike 2', csgo: 'CS:GO', r5apex: 'Apex Legends', r5apex_dx12: 'Apex Legends',
  gta5: 'Grand Theft Auto V', gta5_enhanced: 'Grand Theft Auto V', gta6: 'Grand Theft Auto VI', fivem_gtaprocess: 'FiveM', rdr2: 'Red Dead Redemption 2',
  cod: 'Call of Duty', modernwarfare: 'Call of Duty: Modern Warfare', overwatch: 'Overwatch', rocketleague: 'Rocket League',
  rainbowsix: 'Rainbow Six Siege', rainbowsix_vulkan: 'Rainbow Six Siege', rainbowsix_be: 'Rainbow Six Siege', 'tslgame': 'PUBG: Battlegrounds',
  'escapefromtarkov': 'Escape from Tarkov', rustclient: 'Rust', dota2: 'Dota 2', 'minecraft.windows': 'Minecraft', eldenring: 'Elden Ring',
  cyberpunk2077: 'Cyberpunk 2077', bf2042: 'Battlefield 2042', bf6: 'Battlefield 6', destiny2: 'Destiny 2', warframe: 'Warframe', 'warframe.x64': 'Warframe',
  genshinimpact: 'Genshin Impact', starrail: 'Honkai: Star Rail', zenlesszonezero: 'Zenless Zone Zero', 'deadbydaylight-win64-shipping': 'Dead by Daylight',
  terraria: 'Terraria', 'stardew valley': 'Stardew Valley', hogwartslegacy: 'Hogwarts Legacy', witcher3: 'The Witcher 3', bg3: "Baldur's Gate 3", bg3_dx11: "Baldur's Gate 3",
  helldivers2: 'Helldivers 2', palworld: 'Palworld', 'palworld-win64-shipping': 'Palworld', forzahorizon5: 'Forza Horizon 5', forzahorizon6: 'Forza Horizon 6',
  wow: 'World of Warcraft', 'diablo iv': 'Diablo IV', deadlock: 'Deadlock', 'discovery': 'THE FINALS', 'fallguys_client_game': 'Fall Guys', 'among us': 'Among Us',
  phasmophobia: 'Phasmophobia', 'lethal company': 'Lethal Company', seaofthieves: 'Sea of Thieves', sotgame: 'Sea of Thieves', 'fc26': 'EA SPORTS FC 26', 'fc27': 'EA SPORTS FC 27',
  smite2: 'SMITE 2', osu: 'osu!', 'trackmania': 'Trackmania', brawlhalla: 'Brawlhalla', 'dyinglightgame_x64_rwdi': 'Dying Light',
};

/** Programs that are never a game, even when Windows or a store folder says so. */
const NOT_GAMES = new Set([
  'chrome', 'brave', 'msedge', 'firefox', 'opera', 'vivaldi', 'discord', 'spotify', 'obs64', 'medal', 'medalencoder', 'explorer', 'homerclips', 'electron',
  'steam', 'steamwebhelper', 'epicgameslauncher', 'epicwebhelper', 'riotclientux', 'riotclientservices', 'riot client', 'leagueclient', 'leagueclientux', 'leagueclientuxrender', 'battle.net', 'eadesktop', 'ubisoftconnect', 'upc', 'galaxyclient',
  'robloxstudiobeta', 'robloxstudioinstaller', 'robloxplayerinstaller', 'code', 'devenv', 'claude', 'vlc', 'photoshop', 'afterfx', 'applicationframehost', 'wallpaper32', 'wallpaper64', 'vrmonitor', 'powershell', 'cmd', 'windowsterminal', 'taskmgr', 'nvidia overlay', 'nvcontainer', 'losslessscaling',
]);

const HELPER = /(crash|report|setup|install|uninst|redist|updat|patch|launcher|bootstrap|easyanticheat|beservice|battleye|anticheat|cefsubprocess|webhelper|overlay|benchmark(?!er)|config(?:urator)?$|server$)/i;

export const baseName = (file: string) => file.split(/[\\/]/).pop()!.replace(/\.exe$/i, '').toLowerCase();
export const gameKey = (name: string) => name.trim().toLowerCase();
const normal = (file: string) => file.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

export function prettyName(exePath: string): string {
  const parts = exePath.split(/[\\/]/);
  const stem = parts.pop()!.replace(/\.exe$/i, '');
  // Unreal games live in <Game>\Binaries\Win64\<Project>-Win64-Shipping.exe
  const cleaned = stem.replace(/[-_](win(64|32|gdk)|x64|x86|dx1[12]|vulkan|shipping|client)\b/gi, '').replace(/[-_]+/g, ' ');
  return cleaned.replace(/([a-z])([A-Z])/g, '$1 $2').trim() || stem;
}

export interface MatchContext {
  library: GameEntry[];
  windowsList: Set<string>;
  custom: { exe: string; name: string }[];
  ignored: string[];
  hasEngineFiles: (exePath: string) => boolean;
}

/** Decides whether a program is a game, and which one. */
export function matchGame(exePath: string, ctx: MatchContext): GameEntry | null {
  if (!exePath) return null;
  const full = normal(exePath);
  const base = baseName(exePath);
  const entry = (name: string, source: GameSource): GameEntry | null =>
    ctx.ignored.includes(gameKey(name)) ? null : { key: gameKey(name), name, source, exe: exePath };

  const custom = ctx.custom.find((c) => normal(c.exe) === full);
  if (custom) return entry(custom.name, 'custom');
  if (NOT_GAMES.has(base)) return null;
  if (KNOWN_GAMES[base]) return entry(KNOWN_GAMES[base], 'known');
  if (HELPER.test(base)) return null;

  const owner = ctx.library
    .filter((g) => g.dir && full.startsWith(`${normal(g.dir)}\\`))
    .sort((a, b) => b.dir!.length - a.dir!.length)[0];
  if (owner) return entry(owner.name, owner.source);
  if (/^javaw?$/.test(base) && full.includes('minecraft')) return entry('Minecraft', 'known');
  if (ctx.windowsList.has(full)) return entry(prettyName(exePath), 'windows');
  if (/-win(64|gdk)-shipping$/.test(base) || ctx.hasEngineFiles(exePath)) return entry(prettyName(exePath), 'engine');
  return null;
}

/** Reads the values of a Valve .vdf / .acf file for one key. */
export function vdfValues(text: string, key: string): string[] {
  return [...text.matchAll(new RegExp(`"${key}"\\s+"((?:[^"\\\\]|\\\\.)*)"`, 'gi'))].map((m) => m[1].replace(/\\\\/g, '\\'));
}
