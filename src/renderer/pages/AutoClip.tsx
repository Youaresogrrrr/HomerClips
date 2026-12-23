import { AudioLines, Crosshair, Gamepad2, History, ScanEye } from 'lucide-react';
import { act, ago, saveSettings, useStore } from '../api';
import { Empty, Field, GameIcon, Slider, Status, Switch } from '../components/ui';
import { useNav } from '../nav';

export function AutoClip() {
  const { autoclip } = useStore('settings');
  const state = useStore('state');
  const games = useStore('games');
  const detections = useStore('detections');
  const library = useStore('library');
  const { play, go } = useNav();
  const listening = autoclip.enabled && state.status === 'active' && !!state.game && state.audio === 'on' && !autoclip.disabledGames.includes(state.game.key);
  const set = (patch: Partial<typeof autoclip>) => saveSettings({ autoclip: patch });
  return <>
    <div className="head"><div><h1>Auto Clipping</h1><p>HomerClips écoute le son du jeu et crée un clip quand il monte d’un coup : tir, explosion, cri de victoire.</p></div>
      <label className="row"><Status tone={listening ? 'green' : autoclip.enabled ? 'yellow' : ''}>{listening ? `À l’écoute de ${state.game!.name}` : autoclip.enabled ? 'Prêt, en attente d’un jeu' : 'Désactivé'}</Status><Switch label="Auto Clipping" on={autoclip.enabled} set={(enabled) => set({ enabled })} /></label></div>
    <div className="two">
      <div className="stack" style={{ gap: 24 }}>
        <section className="card rows">
          <Field title="Sensibilité" hint="Plus elle est haute, plus il suffit d’un petit écart de volume pour créer un clip."><Slider label="Sensibilité" value={autoclip.sensitivity} min={0} max={100} step={5} set={(sensitivity) => set({ sensitivity })} format={(v) => `${v} %`} /></Field>
          <Field title="Avant l’événement"><Slider label="Avant l’événement" value={autoclip.before} min={5} max={60} set={(before) => set({ before })} format={(v) => `${v} s`} /></Field>
          <Field title="Après l’événement"><Slider label="Après l’événement" value={autoclip.after} min={2} max={30} set={(after) => set({ after })} format={(v) => `${v} s`} /></Field>
        </section>
        <section className="stack"><h2>Détecteurs</h2><div className="card rows">
          <div className="field"><div className="row"><AudioLines size={20} className={autoclip.enabled ? 'tone-info' : 'muted'} /><div><h3>Pics sonores</h3><p>Fonctionne avec tous les jeux, sans rien lire dans leur mémoire. Le son du PC doit être capturé.</p></div></div><div><Status tone={listening ? 'green' : 'yellow'}>{listening ? 'Actif' : 'Disponible'}</Status></div></div>
          <div className="field"><div className="row"><Crosshair size={20} className="muted" /><div><h3>Éliminations et victoires</h3><p>Demande un module propre à chaque jeu. Aucun n’est installé.</p></div></div><div><Status tone="">Non disponible</Status></div></div>
          <div className="field"><div className="row"><ScanEye size={20} className="muted" /><div><h3>Lecture de l’écran</h3><p>Reconnaissance des messages affichés par le jeu. Pas encore développée.</p></div></div><div><Status tone="">Non disponible</Status></div></div>
        </div></section>
        <section className="stack"><div className="spread"><h2>Historique</h2>{detections.length > 0 && <button className="btn" onClick={() => act('detections:clear')}>Effacer</button>}</div>
          {detections.length ? <div className="card rows">{detections.slice(0, 30).map((d) => { const clip = library.find((i) => i.id === d.clipId); return (
            <div className="field" key={d.id}><div><h3>{d.game}</h3><p>Pic sonore de +{d.level} dB · {ago(d.at)}</p></div><div>{clip ? <button className="btn" onClick={() => play(clip.id)}>Voir le clip</button> : <span className="muted small">{Date.now() - d.at < 60000 ? 'Clip en préparation' : 'Clip absent'}</span>}</div></div>
          ); })}</div> : <Empty icon={History} title="Aucune détection">Les moments repérés pendant vos parties seront listés ici.</Empty>}</section>
      </div>
      <section className="card stack"><div className="spread"><h2>Jeux concernés</h2><button className="muted small" onClick={() => go({ page: 'games' })}>Gérer</button></div>
        <div className="rows">{games.map((g) => <div className="field" key={g.key}><div className="row"><GameIcon small src={g.icon} icon={Gamepad2} /><h3 className="cut">{g.name}</h3></div><div><Switch label={`Auto Clipping pour ${g.name}`} on={!autoclip.disabledGames.includes(g.key)} set={(on) => set({ disabledGames: on ? autoclip.disabledGames.filter((k) => k !== g.key) : [...autoclip.disabledGames, g.key] })} /></div></div>)}
          {!games.length && <p className="muted">Aucun jeu trouvé sur ce PC pour l’instant.</p>}</div>
      </section>
    </div>
  </>;
}
