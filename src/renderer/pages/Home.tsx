import { ArrowRight, Circle, Cloud, Gamepad2, Cpu, Film, Gauge, HardDrive, Mic, Monitor, Save, Square, Volume2 } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import type { LibraryItem } from '../../shared/types';
import { act, bytes, clock, saveSettings, useStore } from '../api';
import { ClipCard } from '../components/clips';
import { Bar, Empty, GameIcon, Segmented, Status, Switch } from '../components/ui';
import { useNav, type Page } from '../nav';
import { LibraryDialogs } from './LibraryPage';

export function Home() {
  const settings = useStore('settings');
  const library = useStore('library');
  const info = useStore('info');
  const state = useStore('state');
  const clips = library.filter((i) => i.type === 'clip');
  const recordings = library.filter((i) => i.type === 'recording');
  const favorites = library.filter((i) => i.favorite);
  const used = info ? 1 - info.diskFree / info.diskTotal : 0;
  return <>
    <div className="head"><div><h1>Bonjour {settings.general.displayName}</h1><p>{state.game ? `${state.game.name} est lancé.` : 'Lancez un jeu, HomerClips s’occupe du reste.'}</p></div></div>
    {state.hotkeyErrors.length > 0 && <div className="banner error"><p className="grow">Un autre logiciel utilise déjà {state.hotkeyErrors.join(', ')}. Choisissez un autre raccourci.</p><SettingsLink section="hotkeys" label="Changer" /></div>}
    <Deck />
    <Shelf title="Derniers clips" page="clips" items={clips} empty={<Empty icon={Film} title="Aucun clip pour l’instant">Pendant une partie, appuyez sur {settings.hotkeys.saveReplay} pour garder les {settings.capture.replaySeconds} dernières secondes.</Empty>} />
    {favorites.length > 0 && <Shelf title="Clips favoris" page="clips" items={favorites} />}
    {recordings.length > 0 && <Shelf title="Derniers enregistrements" page="recordings" items={recordings} />}
    <section className="numbers" aria-label="Statistiques">
      <div><b>{clips.length}</b><span className="muted">clip{clips.length > 1 ? 's' : ''}</span></div>
      <div><b>{recordings.length}</b><span className="muted">enregistrement{recordings.length > 1 ? 's' : ''}</span></div>
      <div><b>{clock(library.reduce((n, i) => n + i.duration, 0))}</b><span className="muted">de vidéo</span></div>
      <div><b>{bytes(info?.libraryBytes ?? 0)}</b><span className="muted">utilisés par HomerClips</span></div>
      <div className="grow" style={{ maxWidth: 380, marginLeft: 'auto', gap: 8 }}><div className="spread small"><span className="row muted" style={{ gap: 8 }}><HardDrive size={15} />Espace disque</span><span>{bytes(info?.diskFree ?? 0)} libres</span></div><Bar value={used} /></div>
    </section>
    <LibraryDialogs />
  </>;
}

function SettingsLink({ section, label }: { section: string; label: string }) {
  const { go } = useNav();
  return <button className="btn" onClick={() => go({ page: 'settings', section })}>{label}</button>;
}

function Shelf({ title, items, page, empty }: { title: string; items: LibraryItem[]; page: Page; empty?: React.ReactNode }) {
  const { go } = useNav();
  return (
    <section className="shelf">
      <div className="spread"><h2>{title}</h2>{items.length > 0 && <button className="row muted small" style={{ gap: 6 }} onClick={() => go({ page })}>Tout voir<ArrowRight size={15} /></button>}</div>
      {items.length ? <div className="shelf-row">{items.slice(0, 8).map((i) => <ClipCard key={i.id} item={i} />)}</div> : empty}
    </section>
  );
}

/** Quick control of the replay. The band shows how much footage can be saved right now. */
function Deck() {
  const state = useStore('state');
  const settings = useStore('settings');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!state.recording) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.recording]);
  const active = state.status === 'active';
  const running = active || state.status === 'starting' || state.status === 'paused';
  const desktop = settings.capture.source === 'desktop';
  const filmsDesktop = desktop || (running && state.target === 'screen');
  const title = filmsDesktop ? 'Bureau' : state.game?.name ?? 'En attente d’un jeu';
  const text = { idle: desktop ? 'Le Replay du bureau est en pause.' : state.game ? 'Replay désactivé pour cette partie.' : 'La détection des jeux est active.', starting: 'La capture démarre.', active: state.fallback ? 'Capture de l’écran du jeu.' : !filmsDesktop ? 'Seule la fenêtre du jeu est capturée.' : state.game ? `Tout l’écran est capturé, ${state.game.name} compris.` : 'Tout l’écran est capturé.', paused: 'Le jeu est réduit : la capture reprendra à son retour.', error: state.error ?? 'La capture s’est arrêtée.' }[state.status];
  const fill = Math.min(1, state.bufferSeconds / state.replaySeconds);
  return (
    <section className="card deck" aria-label="Contrôle du Replay">
      <div className="deck-main">
        <div className="spread">
          <div className="deck-title"><GameIcon src={filmsDesktop ? undefined : state.game?.icon} icon={Monitor} /><div className="grow"><h2 className="cut">{title}</h2><p className={state.status === 'error' ? 'tone-error' : 'muted'}>{text}</p></div></div>
          <div className="row" style={{ gap: 20 }}><Segmented label="Que filmer" value={settings.capture.source} set={(source) => saveSettings({ capture: { source } })} options={[['game', 'Jeu', Gamepad2], ['desktop', 'Bureau', Monitor]]} />
          <label className="row"><span className="muted">Replay</span><Switch label="Replay" on={running} set={(on) => act('capture:replay', on)} /></label></div>
        </div>
        <div className="tape">
          <div className="tape-track" style={{ '--ticks': 15 } as CSSProperties}><div className={`tape-fill ${active ? '' : 'dim'}`} style={{ transform: `scaleX(${fill})` }} /><div className="tape-ticks" /></div>
          <div className="spread small muted"><span>−{clock(state.replaySeconds)}</span><span>{state.bufferSeconds ? `${state.bufferSeconds} s prêtes à sauvegarder` : 'Rien en mémoire'}</span><span>Maintenant</span></div>
        </div>
        <div className="row wrap">
          <button className="btn primary big" disabled={!state.bufferSeconds || state.saving} onClick={() => act('capture:save')}><Save size={18} />{state.saving ? 'Sauvegarde…' : 'Sauvegarder le Replay'}<kbd>{settings.hotkeys.saveReplay}</kbd></button>
          <button className="btn big" onClick={() => act('capture:record')}>{state.recording ? <Square size={16} fill="#ef4444" stroke="#ef4444" /> : <Circle size={16} fill="#ef4444" stroke="#ef4444" />}{state.recording ? `Arrêter · ${clock((now - state.recording.startedAt) / 1000)}` : 'Enregistrer'}<kbd>{settings.hotkeys.toggleRecord}</kbd></button>
        </div>
      </div>
      <div className="deck-side">
        <div className="fact"><span><Gauge size={16} />Moteur</span><Status tone={active ? 'green' : state.status === 'error' ? 'red' : running ? 'yellow' : ''}>{{ idle: 'Prêt', starting: 'Démarrage', active: 'En marche', paused: 'En pause', error: 'Erreur' }[state.status]}</Status></div>
        <div className="fact"><span><Monitor size={16} />Qualité</span><b>{active ? `${state.width} × ${state.height}` : settings.video.height ? `${settings.video.height}p` : 'Source'}</b></div>
        <div className="fact"><span><Film size={16} />Images/s</span><b>{active && state.measuredFps ? `${Math.min(state.measuredFps, state.fps)} sur ${state.fps}` : settings.video.fps}</b></div>
        <div className="fact"><span><Cpu size={16} />Encodeur</span><b>{state.encoder ? encoderName(state.encoder) : settings.video.device === 'cpu' ? 'Processeur' : 'Carte graphique'}</b></div>
        <div className="fact"><span><Volume2 size={16} />{settings.audio.mode === 'apps' ? 'Applications' : 'Son du PC'}</span>{settings.audio.mode !== 'off' ? <Level kind="system" on={state.audio === 'on'} /> : <b>Coupé</b>}</div>
        <div className="fact"><span><Mic size={16} />Micro</span><span className="row">{settings.audio.mic && <Level kind="mic" on={state.micActive} />}<Switch label="Microphone" on={settings.audio.mic} set={(mic) => saveSettings({ audio: { mic } })} /></span></div>
        <div className="fact"><span><Cloud size={16} />Cloud</span><Status tone="">Non connecté</Status></div>
      </div>
    </section>
  );
}
export const encoderName = (id: string) => ({ h264_nvenc: 'NVIDIA H.264', hevc_nvenc: 'NVIDIA H.265', h264_amf: 'AMD H.264', hevc_amf: 'AMD H.265', h264_qsv: 'Intel H.264', hevc_qsv: 'Intel H.265', libx264: 'Processeur H.264', libx265: 'Processeur H.265' } as Record<string, string>)[id] ?? id;

/** Separate component: sound levels change ten times a second. */
function Level({ kind, on }: { kind: 'system' | 'mic'; on: boolean }) {
  const levels = useStore('levels');
  const db = 20 * Math.log10(Math.max(levels[kind], 1e-5));
  return <span className="level" aria-hidden><i style={{ transform: `scaleX(${on ? Math.max(0, Math.min(1, (db + 60) / 60)) : 0})` }} /></span>;
}
