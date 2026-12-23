import { EyeOff, Film, Gamepad2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { GameEntry } from '../../shared/types';
import { act, call, saveSettings, toast, useStore } from '../api';
import { Empty, GameIcon, Status, Switch } from '../components/ui';
import { useNav } from '../nav';

const SOURCES = { steam: 'Steam', epic: 'Epic Games', riot: 'Riot Games', gog: 'GOG', xbox: 'Xbox', windows: 'Détecté par Windows', known: 'Détecté sur ce PC', engine: 'Détecté sur ce PC', custom: 'Ajouté à la main' };

export function Games() {
  const games = useStore('games');
  const { games: prefs } = useStore('settings');
  const state = useStore('state');
  const library = useStore('library');
  const { go } = useNav();
  const [busy, setBusy] = useState(false);
  const setEnabled = (g: GameEntry, on: boolean) => saveSettings({ games: { disabled: on ? prefs.disabled.filter((k) => k !== g.key) : [...prefs.disabled, g.key] } });
  const rescan = () => { setBusy(true); call('games:rescan').then((l) => toast({ tone: 'success', title: 'Recherche terminée', body: `${l.length} jeu(x) trouvé(s).` }), () => {}).finally(() => setBusy(false)); };
  const add = () => { call('games:add').then((g) => { if (g) toast({ tone: 'success', title: `${g.name} ajouté`, body: 'Il sera reconnu à son prochain lancement.' }); }, () => {}); };
  return <>
    <div className="head"><div><h1>Mes Jeux</h1><p>Dès qu’un de ces jeux démarre, HomerClips le reconnaît et active le Replay. Un jeu absent de la liste est souvent reconnu quand même à son lancement.</p></div>
      <div className="row"><button className="btn" disabled={busy} onClick={rescan}><RefreshCw size={16} />{busy ? 'Recherche…' : 'Actualiser'}</button><button className="btn primary" onClick={add}><Plus size={16} />Ajouter un jeu</button></div></div>
    {games.length ? <section className="card rows">{games.map((g) => {
      const count = library.filter((i) => i.game === g.name).length;
      const running = state.game?.key === g.key;
      return (
        <div className="field" key={g.key}>
          <div className="row"><GameIcon src={g.icon} icon={Gamepad2} /><div className="grow"><h3 className="cut">{g.name}</h3><p>{SOURCES[g.source]}</p></div></div>
          <div>{running && <Status tone="green">En cours</Status>}
            {count > 0 && <button className="btn" onClick={() => go({ page: 'clips', game: g.name })}><Film size={16} />{count}</button>}
            {g.source === 'custom' ? <button className="icon-btn" aria-label={`Retirer ${g.name}`} title="Retirer" onClick={() => act('games:remove', g.exe!)}><Trash2 size={17} /></button>
              : <button className="icon-btn" aria-label={`Ce n’est pas un jeu : ${g.name}`} title="Ce n’est pas un jeu" onClick={() => saveSettings({ games: { ignored: [...prefs.ignored, g.key] } })}><EyeOff size={17} /></button>}
            <Switch label={`Replay automatique pour ${g.name}`} on={!prefs.disabled.includes(g.key)} set={(on) => setEnabled(g, on)} /></div>
        </div>
      );
    })}</section> : <Empty icon={Gamepad2} title="Aucun jeu trouvé" action={<button className="btn primary" onClick={add}><Plus size={16} />Ajouter un jeu</button>}>HomerClips cherche dans Steam, Epic, Riot, GOG et Xbox. Ajoutez un jeu en choisissant son fichier .exe.</Empty>}
    {prefs.ignored.length > 0 && <section className="stack"><h2>Programmes ignorés</h2><div className="tools">{prefs.ignored.map((k) => <button className="btn" key={k} title="Ne plus ignorer" onClick={() => saveSettings({ games: { ignored: prefs.ignored.filter((x) => x !== k) } })}>{k}<RefreshCw size={14} /></button>)}</div></section>}
  </>;
}
