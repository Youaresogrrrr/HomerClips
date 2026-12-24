import { AppWindow, BellRing, Check, Cloud, FolderOpen, Gamepad2, HardDrive, Info, Keyboard, Mic, MonitorPlay, Radar, SlidersHorizontal, Sparkles, Video, Volume2, type LucideIcon } from 'lucide-react';
import { PRESETS } from '../../shared/quality';
import { useEffect, useState, type ReactNode } from 'react';
import logo from '../../../brand/logo.svg';
import type { AppSound, Corner } from '../../shared/types';
import { act, bytes, call, refreshInfo, saveSettings, useStore } from '../api';
import { Bar, Field, GameIcon, Segmented, Select, Slider, Status, Switch } from '../components/ui';
import { useNav, type Page } from '../nav';

const SECTIONS: [string, string, LucideIcon][] = [
  ['general', 'Général', SlidersHorizontal], ['capture', 'Capture', MonitorPlay], ['video', 'Vidéo', Video], ['audio', 'Audio', Volume2], ['overlay', 'Overlay et son', BellRing], ['hotkeys', 'Raccourcis', Keyboard], ['games', 'Jeux', Gamepad2],
  ['autoclip', 'Auto Clipping', Radar], ['ai', 'Intelligence artificielle', Sparkles], ['cloud', 'Cloud', Cloud], ['storage', 'Stockage', HardDrive], ['about', 'À propos', Info],
];
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 300, 600, 1200];

export function SettingsPage() {
  const { route, go } = useNav();
  const section = route.section ?? 'general';
  return <>
    <div className="head"><h1>Paramètres</h1></div>
    <div className="settings">
      <nav className="cats" aria-label="Catégories">{SECTIONS.map(([id, label, Icon]) => <button key={id} aria-current={id === section ? 'true' : undefined} onClick={() => go({ page: 'settings', section: id })}><Icon size={17} />{label}</button>)}</nav>
      <section className="card rows" key={section} aria-label={SECTIONS.find((s) => s[0] === section)![1]}><Section id={section} /></section>
    </div>
  </>;
}

function Section({ id }: { id: string }) {
  const s = useStore('settings');
  const info = useStore('info');
  const state = useStore('state');
  if (id === 'general') return <>
    <Field title="Nom affiché"><Name value={s.general.displayName} /></Field>
    <Field title="Lancer avec Windows" hint="HomerClips démarre en arrière-plan. Il doit être ouvert pour reconnaître vos jeux."><Switch label="Lancer avec Windows" on={s.general.launchAtStartup} set={(launchAtStartup) => saveSettings({ general: { launchAtStartup } })} /></Field>
    <Field title="Garder actif après la fermeture" hint="Fermer la fenêtre laisse HomerClips près de l’horloge."><Switch label="Garder actif après la fermeture" on={s.general.closeToTray} set={(closeToTray) => saveSettings({ general: { closeToTray } })} /></Field>
  </>;
  if (id === 'capture') return <>
    <Field title="Que filmer" hint={`« Bureau » filme tout l’écran en permanence, même quand un jeu est reconnu. Raccourci : ${s.hotkeys.toggleSource}.`}><Segmented label="Que filmer" value={s.capture.source} set={(source) => saveSettings({ capture: { source } })} options={[['game', 'Jeu'], ['desktop', 'Bureau']]} /></Field>
    <Displays />
    <Field title="Replay automatique" hint="Active le Replay dès qu’un jeu est reconnu."><Switch label="Replay automatique" on={s.capture.autoReplay} set={(autoReplay) => saveSettings({ capture: { autoReplay } })} /></Field>
    <Field title="Durée du Replay" hint={`Environ ${bytes((s.capture.replaySeconds * s.video.bitrate * 1e6) / 8)} d’espace disque temporaire.`}><Select label="Durée du Replay" value={s.capture.replaySeconds} options={DURATIONS.map((d) => [d, d < 60 ? `${d} secondes` : d % 60 ? `${Math.floor(d / 60)} min ${d % 60} s` : `${d / 60} minute${d > 60 ? 's' : ''}`] as const)} set={(replaySeconds) => saveSettings({ capture: { replaySeconds } })} /></Field>
    <Field title="Enregistrer chaque partie en entier" hint={`L’enregistrement démarre avec le jeu et se termine avec lui. Environ ${bytes(s.video.bitrate * 4.5e8)} par heure.`}><Switch label="Enregistrer chaque partie en entier" on={s.capture.autoRecord} set={(autoRecord) => saveSettings({ capture: { autoRecord } })} /></Field>
    <Field title="Montrer le curseur"><Switch label="Montrer le curseur" on={s.capture.cursor} set={(cursor) => saveSettings({ capture: { cursor } })} /></Field>
    <Field title="Capturer l’écran si la fenêtre est refusée" hint="Certains jeux bloquent la capture de leur fenêtre. L’écran entier est alors filmé, y compris ce que vous affichez avec Alt+Tab."><Switch label="Capturer l’écran si la fenêtre est refusée" on={s.capture.screenFallback} set={(screenFallback) => saveSettings({ capture: { screenFallback } })} /></Field>
  </>;
  if (id === 'video') return <Quality />;
  if (id === 'overlay') return <Overlay />;
  if (id === 'audio') return <Audio />;
  if (id === 'hotkeys') return <>
    {([['saveReplay', 'Sauvegarder le Replay'], ['toggleRecord', 'Démarrer ou arrêter l’enregistrement'], ['toggleMic', 'Activer ou couper le microphone'], ['toggleSource', 'Passer du jeu au bureau'], ['toggleCrosshair', 'Afficher ou masquer le viseur']] as const).map(([key, label]) => (
      <Field key={key} title={label} hint={state.hotkeyErrors.includes(s.hotkeys[key]) ? <span className="tone-error">Déjà utilisé par un autre logiciel.</span> : undefined}>
        <Hotkey label={label} value={s.hotkeys[key]} set={(v) => saveSettings({ hotkeys: { [key]: v } })} taken={Object.entries(s.hotkeys).filter(([k]) => k !== key).map(([, v]) => v)} /></Field>
    ))}
    <p className="muted small">Cliquez sur un raccourci, puis appuyez sur les touches voulues. Échap annule. Ils fonctionnent aussi pendant le jeu.</p>
  </>;
  if (id === 'games') return <Jump page="games" title="Jeux reconnus" text={`${s.games.disabled.length} jeu(x) sans Replay automatique, ${s.games.custom.length} ajouté(s) à la main.`} label="Gérer les jeux" />;
  if (id === 'autoclip') return <><Field title="Auto Clipping" hint="Crée un clip quand le son du jeu monte d’un coup."><Switch label="Auto Clipping" on={s.autoclip.enabled} set={(enabled) => saveSettings({ autoclip: { enabled } })} /></Field><Jump page="autoclip" title="Sensibilité et durées" text={`${s.autoclip.before} s avant, ${s.autoclip.after} s après, sensibilité ${s.autoclip.sensitivity} %.`} label="Configurer" /></>;
  if (id === 'ai') return <><Jump page="ai" title="Outils d’analyse" text="Ils fonctionnent sur ce PC, sans compte ni connexion." label="Ouvrir les outils" /><Field title="Sous-titres automatiques" hint="Le modèle de reconnaissance vocale n’est pas encore intégré."><Status tone="">Non disponible</Status></Field></>;
  if (id === 'cloud') return <Field title="Sauvegarde en ligne" hint="Aucun serveur HomerClips n’existe pour l’instant. Vos vidéos restent sur ce PC."><Status tone="">Non disponible</Status></Field>;
  if (id === 'storage') return <>
    <Field title="Dossier des vidéos" hint={s.storage.folder}><button className="btn" onClick={() => act('storage:open')}><FolderOpen size={16} />Ouvrir</button><button className="btn" onClick={() => { call('storage:choose').then(() => refreshInfo(), () => {}); }}>Changer</button></Field>
    <div className="stack" style={{ gap: 10 }}><div className="spread"><h3>Espace disque</h3><span className="muted small">{bytes(info.diskFree)} libres sur {bytes(info.diskTotal)}</span></div><Bar calm value={1 - info.diskFree / info.diskTotal} /><p className="muted small">HomerClips utilise {bytes(info.libraryBytes)}. Les vidéos déjà créées restent dans leur dossier d’origine si vous en changez.</p></div>
  </>;
  return <>
    <div className="stack"><img src={logo} alt="HomerClips" style={{ height: 40 }} /><p className="muted">Version {info.version}</p></div>
    <Updates />
    <p className="muted small">La capture et les exports utilisent FFmpeg, logiciel libre sous licence GPL v3. Police Archivo, licence SIL Open Font. Icônes Lucide, licence ISC.</p>
  </>;
}

function Jump({ page, title, text, label }: { page: Page; title: string; text: ReactNode; label: string }) {
  const { go } = useNav();
  return <Field title={title} hint={text}><button className="btn" onClick={() => go({ page })}>{label}</button></Field>;
}

function Name({ value }: { value: string }) {
  const [name, setName] = useState(value);
  return <input className="input" aria-label="Nom affiché" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => { const next = name.trim() || value; setName(next); if (next !== value) saveSettings({ general: { displayName: next } }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

function Updates() {
  const update = useStore('update');
  const { autoUpdate } = useStore('settings').general;
  if (update.status === 'unavailable') return <Field title="Mises à jour" hint="Cette copie n’est reliée à aucun dépôt : installez les nouvelles versions à la main."><span /></Field>;
  const busy = update.status === 'checking' || update.status === 'downloading';
  const text = { idle: 'Aucune recherche faite pour l’instant.', checking: 'Recherche en cours…', latest: 'Vous avez la dernière version.', downloading: `Téléchargement de la ${update.version} : ${update.percent ?? 0} %`, ready: `La ${update.version} est prête. HomerClips se ferme puis se rouvre tout seul.`, error: 'Recherche impossible. Vérifiez votre connexion.' }[update.status];
  return <>
    <Field title="Mises à jour" hint={text}>{update.status === 'ready' ? <button className="btn primary" onClick={() => act('update:install')}>Installer et redémarrer</button> : <button className="btn" disabled={busy} onClick={() => act('update:check')}>Rechercher</button>}</Field>
    <Field title="Mettre à jour automatiquement" hint="HomerClips interroge GitHub au démarrage puis toutes les 4 heures, et installe à la fermeture. Aucune donnée sur vous ou vos vidéos n’est envoyée."><Switch label="Mettre à jour automatiquement" on={autoUpdate} set={(on) => saveSettings({ general: { autoUpdate: on } })} /></Field>
  </>;
}

function Displays() {
  const { display } = useStore('settings').capture;
  const [list, setList] = useState<{ id: number; label: string }[]>([]);
  useEffect(() => { call('capture:displays').then(setList, () => {}); }, []);
  return <Field title="Écran à filmer" hint="Utilisé pour le bureau."><Select label="Écran à filmer" value={list.some((d) => d.id === display) ? display : 0} options={[[0, 'Celui où se trouve la souris'] as const, ...list.map((d) => [d.id, d.label] as const)]} set={(id) => saveSettings({ capture: { display: id } })} /></Field>;
}

const QUALITIES = [
  ['low', 'Légère', 'PC modeste, fichiers très petits'], ['standard', 'Standard', 'Fluide et rapide à partager'],
  ['high', 'Haute', 'Image nette, fichiers plus lourds'], ['custom', 'Personnalisée', 'Choisissez chaque réglage'],
] as const;

function Quality() {
  const { video } = useStore('settings');
  const info = useStore('info');
  const set = (patch: Partial<typeof video>) => saveSettings({ video: patch });
  const gpu = info.gpus.find((g) => g.id === video.gpu) ?? info.gpus[0];
  const noH265 = video.device === 'gpu' && !info.gpus.some((g) => g.h265);
  return <>
    <div className="stack"><div><h3>Qualité des vidéos</h3><p className="muted small">Une qualité plus haute demande plus de place. Environ {bytes(video.bitrate * 4.5e8)} par heure avec ce choix.</p></div>
      <div className="presets" role="group" aria-label="Qualité">{QUALITIES.map(([id, name, text]) => (
        <button key={id} aria-pressed={video.preset === id} onClick={() => set({ preset: id })}><strong>{name}{video.preset === id && <Check size={17} />}</strong><span>{text}</span><span>{id === 'custom' ? `${video.height ? `${video.height}p` : 'Comme le jeu'} · ${video.fps} i/s` : `${PRESETS[id].height}p · ${PRESETS[id].fps} i/s`}</span></button>
      ))}</div></div>
    {video.preset === 'custom' && <>
      <Field title="Résolution" hint="L’image n’est jamais agrandie au-delà de celle du jeu."><Select label="Résolution" value={video.height} options={[[360, '360p'], [480, '480p'], [720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K'], [0, 'Comme le jeu']]} set={(height) => set({ height })} /></Field>
      <Field title="Images par seconde"><Select label="Images par seconde" value={video.fps} options={[[24, '24'], [30, '30'], [60, '60'], [120, '120'], [144, '144']]} set={(fps) => set({ fps })} /></Field>
      <Field title="Débit" hint="Plus il est élevé, plus l’image est nette et les fichiers lourds."><Slider label="Débit" value={video.bitrate} min={1} max={100} set={(bitrate) => set({ bitrate })} format={(v) => `${v} Mb/s`} /></Field>
    </>}
    <Field title="Encodeur vidéo" hint={video.device === 'cpu' ? 'Le processeur travaille beaucoup plus : le jeu peut ralentir.' : 'La carte graphique encode presque sans ralentir le jeu.'}><Segmented label="Encodeur vidéo" value={video.device} set={(device) => set({ device })} options={info.gpus.length ? [['gpu', 'Carte graphique'], ['cpu', 'Processeur']] : [['cpu', 'Processeur']]} /></Field>
    {video.device === 'gpu' && gpu && <Field title="Carte graphique"><Select label="Carte graphique" value={video.gpu} options={[['auto', `Automatique (${info.gpus[0].name})`] as const, ...info.gpus.map((g) => [g.id, g.name] as const)]} set={(id) => set({ gpu: id })} /></Field>}
    <Field title="Codec" hint={noH265 ? 'Cette carte graphique ne sait pas encoder en H.265.' : 'H.265 donne une meilleure image à poids égal. H.264 se lit partout, même sur d’anciens appareils.'}><Segmented label="Codec" value={noH265 ? 'h264' : video.codec} set={(codec) => set({ codec })} options={noH265 ? [['h264', 'H.264']] : [['h264', 'H.264'], ['h265', 'H.265']]} /></Field>
    <p className="muted small">Changer ces réglages redémarre la capture en cours.</p>
  </>;
}

const CORNERS: [Corner, string][] = [['top-right', 'En haut à droite'], ['top-left', 'En haut à gauche'], ['bottom-right', 'En bas à droite'], ['bottom-left', 'En bas à gauche']];
function Overlay() {
  const { overlay, sound } = useStore('settings');
  const set = (patch: Partial<typeof overlay>) => saveSettings({ overlay: patch });
  return <>
    <Field title="Overlay" hint="Messages animés affichés par-dessus le jeu. Vous les voyez, mais ils n’apparaissent jamais dans vos vidéos."><button className="btn" onClick={() => act('overlay:preview')}>Aperçu</button><Switch label="Overlay" on={overlay.enabled} set={(enabled) => set({ enabled })} /></Field>
    {overlay.enabled && <>
      <Field title="Position"><Select label="Position" value={overlay.position} options={CORNERS} set={(position) => set({ position })} /></Field>
      <Field title="Jeu reconnu"><Switch label="Jeu reconnu" on={overlay.game} set={(game) => set({ game })} /></Field>
      <Field title="Clip ou enregistrement sauvegardé"><Switch label="Clip ou enregistrement sauvegardé" on={overlay.saved} set={(saved) => set({ saved })} /></Field>
      <Field title="Début d’un enregistrement"><Switch label="Début d’un enregistrement" on={overlay.recording} set={(recording) => set({ recording })} /></Field>
    </>}
    <Field title="Son de confirmation" hint="Joué quand un clip ou un enregistrement est bien sauvegardé."><button className="btn" onClick={() => act('overlay:sound')}>Écouter</button><Switch label="Son de confirmation" on={sound.enabled} set={(enabled) => saveSettings({ sound: { enabled } })} /></Field>
    {sound.enabled && <Field title="Volume du son"><Slider label="Volume du son" value={Math.round(sound.volume * 100)} min={5} max={100} step={5} set={(v) => saveSettings({ sound: { volume: v / 100 } })} format={(v) => `${v} %`} /></Field>}
  </>;
}

function SoundRow({ name, note, icon, on, volume, toggle, setVolume }: { name: string; note?: string; icon: ReactNode; on: boolean; volume: number; toggle: (on: boolean) => void; setVolume: (v: number) => void }) {
  return (
    <div className={`sound-row ${on ? '' : 'off'}`}>
      <button className="check" role="checkbox" aria-checked={on} aria-label={`Enregistrer ${name}`} onClick={() => toggle(!on)}>{on && <Check size={14} strokeWidth={3} />}</button>
      {icon}<div className="grow"><h3 className="cut">{name}</h3>{note && <p className="muted small cut">{note}</p>}</div>
      <Slider label={`Volume : ${name}`} value={Math.round(volume * 100)} min={0} max={200} step={5} set={(v) => setVolume(v / 100)} format={(v) => `${v} %`} />
    </div>
  );
}

function Audio() {
  const { audio } = useStore('settings');
  const live = useStore('apps');
  const game = useStore('state').game;
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const load = () => void navigator.mediaDevices.enumerateDevices().then((d) => setMics(d.filter((x) => x.kind === 'audioinput' && x.deviceId !== 'default' && x.deviceId !== 'communications')));
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, []);
  const set = (patch: Partial<typeof audio>) => saveSettings({ audio: patch });
  const gameExe = game?.exePath.split(/[\\/]/).pop()!.toLowerCase();
  const apps: AppSound[] = [...audio.apps, ...live.filter((l) => l.exe !== gameExe && !audio.apps.some((a) => a.exe === l.exe)).map((l) => ({ exe: l.exe, name: l.name, on: false, volume: 1 }))].sort((a, b) => Number(b.exe === 'discord.exe') - Number(a.exe === 'discord.exe') || a.name.localeCompare(b.name));
  // Only programs the user touched are remembered; the others are listed while they use sound.
  const setApp = (app: AppSound, patch: Partial<AppSound>) => { const next = { ...app, ...patch }; set({ apps: [...audio.apps.filter((a) => a.exe !== app.exe), ...(next.on || next.volume !== 1 ? [next] : [])] }); };
  const iconOf = (exe: string) => live.find((l) => l.exe === exe)?.icon;
  return <>
    <Field title="Sons à enregistrer" hint={{ all: 'Tout ce que vous entendez, sauf les sons de HomerClips.', apps: 'Seulement les sources cochées ci-dessous.', off: 'Seul le micro est enregistré, s’il est activé.' }[audio.mode]}><Select label="Sons à enregistrer" value={audio.mode} options={[['all', 'Tout le son du PC'], ['apps', 'Applications choisies'], ['off', 'Aucun son du PC']]} set={(mode) => set({ mode })} /></Field>
    <div className="stack" style={{ gap: 10 }}><div className="sound-list">
      {audio.mode === 'all' && <SoundRow name="Tout le son du PC" icon={<GameIcon small icon={Volume2} />} on volume={audio.systemVolume} toggle={() => set({ mode: 'off' })} setVolume={(systemVolume) => set({ systemVolume })} />}
      {audio.mode === 'apps' && <SoundRow name="Son du jeu" note={game?.name} icon={<GameIcon small src={game?.icon} icon={Gamepad2} />} on={audio.game.on} volume={audio.game.volume} toggle={(on) => set({ game: { ...audio.game, on } })} setVolume={(volume) => set({ game: { ...audio.game, volume } })} />}
      <SoundRow name="Microphone" icon={<GameIcon small icon={Mic} />} on={audio.mic} volume={audio.micVolume} toggle={(mic) => set({ mic })} setVolume={(micVolume) => set({ micVolume })} />
      {audio.mode === 'apps' && apps.map((a) => <SoundRow key={a.exe} name={a.name} note={iconOf(a.exe) || live.some((l) => l.exe === a.exe) ? undefined : 'Fermé pour l’instant'} icon={<GameIcon small src={iconOf(a.exe)} icon={AppWindow} />} on={a.on} volume={a.volume} toggle={(on) => setApp(a, { on })} setVolume={(volume) => setApp(a, { volume })} />)}
      <SoundRow name="Son de confirmation HomerClips" icon={<GameIcon small icon={BellRing} />} on={audio.own.on} volume={audio.own.volume} toggle={(on) => set({ own: { ...audio.own, on } })} setVolume={(volume) => set({ own: { ...audio.own, volume } })} />
    </div>{audio.mode === 'apps' && <p className="muted small">Une application apparaît ici dès qu’elle utilise le son. Vous pouvez en cocher jusqu’à 8.</p>}</div>
    <Field title="Pistes audio séparées" hint="Chaque source garde sa propre piste, réglable ou coupée après coup dans l’éditeur. Un mix complet reste en première piste pour les lecteurs vidéo."><Switch label="Pistes audio séparées" on={audio.separate} set={(separate) => set({ separate })} /></Field>
    <Field title="Microphone utilisé" hint="Il n’est ouvert que pendant une capture."><Select label="Périphérique" value={audio.micDevice} options={[['default', 'Par défaut (Windows)'], ...mics.map((m) => [m.deviceId, m.label || 'Microphone'] as const)]} set={(micDevice) => set({ micDevice })} /></Field>
    <Field title="Réduction du bruit"><Switch label="Réduction du bruit" on={audio.noiseSuppression} set={(noiseSuppression) => set({ noiseSuppression })} /></Field>
    <p className="muted small">Cocher une source ou séparer les pistes redémarre le Replay. Le volume et le micro changent sans coupure.</p>
  </>;
}

function Hotkey({ value, set, taken, label }: { value: string; set: (v: string) => void; taken: string[]; label: string }) {
  const [listening, setListening] = useState(false);
  const [clash, setClash] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const down = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { setListening(false); return; }
      if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return;
      const key = /^F\d+$/.test(e.key) ? e.key : /^(Key|Digit)/.test(e.code) ? (e.code.startsWith('Key') ? e.key.toUpperCase() : e.code.slice(5)) : { Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Delete: 'Delete', PrintScreen: 'PrintScreen' }[e.key];
      const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
      // A plain letter would be captured everywhere in Windows, so it needs Ctrl or Alt.
      if (!key || (key.length === 1 && !e.ctrlKey && !e.altKey)) return;
      const next = [...mods, key].join('+');
      setClash(taken.includes(next));
      if (taken.includes(next)) return;
      set(next);
      setListening(false);
    };
    addEventListener('keydown', down, true);
    return () => removeEventListener('keydown', down, true);
  }, [listening, set, taken]);
  return <>{clash && listening && <span className="small tone-error">Déjà pris ici</span>}<button className={`btn key ${listening ? 'listening' : ''}`} aria-label={`${label} : ${value}`} onClick={() => { setListening(!listening); setClash(false); }} onBlur={() => setListening(false)}>{listening ? 'Appuyez…' : value.replace('Shift', 'Maj')}</button></>;
}
