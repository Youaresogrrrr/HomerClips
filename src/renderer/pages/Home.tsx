import { ArrowRight, Circle, Film, Gamepad2, HardDrive, Monitor, Play, Save, Square } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import type { LibraryItem } from '../../shared/types';
import { act, ago, bytes, clock, media, saveSettings, useStore } from '../api';
import { ClipCard } from '../components/clips';
import { Bar, Empty, Segmented, Status, Switch } from '../components/ui';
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
    {state.hotkeyErrors.length > 0 && <div className="banner error"><p className="grow">Un autre logiciel utilise déjà {state.hotkeyErrors.join(', ')}. Choisissez un autre raccourci.</p><SettingsLink section="hotkeys" label="Changer" /></div>}
    <Deck last={clips[0]} />
    <Shelf title="Derniers clips" page="clips" items={clips} empty={<Empty icon={Film} title="Aucun clip pour l’instant">Pendant une partie, appuyez sur {settings.hotkeys.saveReplay} pour garder les {settings.capture.replaySeconds} dernières secondes.</Empty>} />
    {favorites.length > 0 && <Shelf title="Clips favoris" page="clips" items={favorites} />}
    {recordings.length > 0 && <Shelf title="Derniers enregistrements" page="recordings" items={recordings} />}
    <section className="card numbers" aria-label="Statistiques">
      <div><b>{clips.length}</b><span className="muted">clip{clips.length > 1 ? 's' : ''}</span></div>
      <div><b>{recordings.length}</b><span className="muted">enregistrement{recordings.length > 1 ? 's' : ''}</span></div>
      <div><b>{clock(library.reduce((n, i) => n + i.duration, 0))}</b><span className="muted">de vidéo</span></div>
      <div><b>{bytes(info?.libraryBytes ?? 0)}</b><span className="muted">utilisés par HomerClips</span></div>
      <div style={{ gap: 10 }}><div className="spread small"><span className="row muted" style={{ gap: 8 }}><HardDrive size={15} />Espace disque</span><span>{bytes(info?.diskFree ?? 0)} libres</span></div><Bar calm value={used} /></div>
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
      <div className="spread"><h2>{title}</h2>{items.length > 0 && <button className="link" onClick={() => go({ page })}>Tout voir<ArrowRight size={15} /></button>}</div>
      {items.length ? <div className="shelf-row">{items.slice(0, 8).map((i) => <ClipCard key={i.id} item={i} />)}</div> : empty}
    </section>
  );
}

/** Quick control of the replay. The band shows how much footage can be saved right now. */
function Deck({ last }: { last?: LibraryItem }) {
  const { play } = useNav();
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
  const tone = state.recording ? 'rec' : active ? 'green' : state.status === 'error' ? 'red' : running ? 'yellow' : '';
  const status = state.recording ? 'Enregistrement en cours' : { idle: 'Prêt', starting: 'Démarrage', active: 'Replay en marche', paused: 'En pause', error: 'Erreur' }[state.status];
  return (
    <section className="card hero" aria-label="Contrôle du Replay">
      {last && <div className="hero-shot" aria-hidden><img src={media('thumb', last.id)} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /></div>}
      <div className="hero-top">
        <div className="hero-main">
          <div className="hero-title"><Status tone={tone}>{status}</Status><h1>{title}</h1><p className={state.status === 'error' ? 'tone-error' : 'muted'}>{text}</p></div>
          <div className="row wrap">
            <button className="btn primary big" disabled={!state.bufferSeconds || state.saving} onClick={() => act('capture:save')}><Save size={18} />{state.saving ? 'Sauvegarde…' : 'Sauvegarder le Replay'}{settings.hotkeys.saveReplay && <kbd>{settings.hotkeys.saveReplay}</kbd>}</button>
            <button className="btn big" onClick={() => act('capture:record')}>{state.recording ? <Square size={16} fill="#ef4444" stroke="#ef4444" /> : <Circle size={16} fill="#ef4444" stroke="#ef4444" />}{state.recording ? `Arrêter · ${clock((now - state.recording.startedAt) / 1000)}` : 'Enregistrer'}{settings.hotkeys.toggleRecord && <kbd>{settings.hotkeys.toggleRecord}</kbd>}</button>
          </div>
        </div>
        {last && <button className="hero-last" onClick={() => play(last.id)}><i><Play size={16} fill="currentColor" /></i><span><b className="cut">{last.name}</b><span className="muted cut">Dernier clip · {ago(last.createdAt)}</span></span></button>}
      </div>
      <div className="hero-tape">
        <div className="tape-track" style={{ '--ticks': 15 } as CSSProperties}><div className={`tape-fill ${active ? '' : 'dim'}`} style={{ transform: `translateX(${(1 - fill) * 100}%)` }} />{state.bufferSeconds > 0 && <i className="tape-grip" />}<div className="tape-ticks" /><span className={`tape-label ${state.bufferSeconds ? '' : 'muted'}`}>{state.bufferSeconds ? `${state.bufferSeconds} s prêtes à sauvegarder` : 'Rien en mémoire'}</span></div>
        <div className="spread small muted"><span>−{clock(state.replaySeconds)}</span><span>Maintenant</span></div>
      </div>
      <div className="specs">
        <div><span>Que filmer</span><div className="live"><Segmented label="Que filmer" value={settings.capture.source} set={(source) => saveSettings({ capture: { source } })} options={[['game', 'Jeu', Gamepad2], ['desktop', 'Bureau', Monitor]]} /></div></div>
        <div><span>Replay</span><div className="live"><Switch label="Replay" on={running} set={(on) => act('capture:replay', on)} /></div></div>
        <div><span>Qualité</span><b>{active ? `${state.width} × ${state.height}` : settings.video.height ? `${settings.video.height}p` : 'Comme le jeu'}</b></div>
        <div><span>Images par seconde</span><b>{active && state.measuredFps ? `${Math.min(state.measuredFps, state.fps)} sur ${state.fps}` : settings.video.fps}</b></div>
        <div><span>Encodeur</span><b>{state.encoder ? encoderName(state.encoder) : settings.video.device === 'cpu' ? 'Processeur' : 'Carte graphique'}</b></div>
        <div><span>{settings.audio.mode === 'apps' ? 'Applications' : 'Son du PC'}</span><div className="live">{settings.audio.mode !== 'off' ? <Level kind="system" on={state.audio === 'on'} /> : <b>Coupé</b>}</div></div>
        <div><span>Micro</span><div className="live"><Switch label="Microphone" on={settings.audio.mic} set={(mic) => saveSettings({ audio: { mic } })} />{settings.audio.mic && <Level kind="mic" on={state.micActive} />}</div></div>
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
