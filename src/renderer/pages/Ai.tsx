import { AudioLines, Captions, Clapperboard, Film, Flame, Smartphone, SplitSquareVertical, Wand2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { Job, ToolId } from '../../shared/types';
import { act, clock, media, useStore } from '../api';
import { Bar, Empty, Select, Status } from '../components/ui';
import { useNav } from '../nav';

const TOOLS: { id: ToolId | null; name: string; icon: LucideIcon; text: string; action: string }[] = [
  { id: 'highlights', name: 'AI Highlights', icon: Flame, text: 'Repère jusqu’à 5 moments forts en croisant les pics de son et les changements d’image.', action: 'Chercher' },
  { id: 'autoedit', name: 'AI Auto Edit', icon: Wand2, text: 'Assemble les meilleurs moments en un seul montage court, prêt à partager.', action: 'Créer le montage' },
  { id: 'vertical', name: 'AI Vertical', icon: Smartphone, text: 'Convertit la vidéo en 9:16 avec un fond flou, pour TikTok, Shorts et Reels.', action: 'Convertir' },
  { id: 'scenes', name: 'AI Scene Detection', icon: SplitSquareVertical, text: 'Trouve chaque changement de plan : mort, réapparition, écran de fin.', action: 'Analyser' },
  { id: 'audio', name: 'AI Audio Detection', icon: AudioLines, text: 'Liste les passages où le son dépasse nettement le niveau habituel.', action: 'Analyser' },
  { id: null, name: 'AI Subtitles', icon: Captions, text: 'Sous-titres à partir de la voix. Demande un modèle de reconnaissance vocale, qui n’est pas encore intégré.', action: 'Non disponible' },
];

export function Ai() {
  const library = useStore('library');
  const jobs = useStore('jobs');
  const { route, play } = useNav();
  const [id, setId] = useState(route.itemId ?? library[0]?.id ?? '');
  const item = library.find((i) => i.id === id) ?? library[0];
  const latest = (tool: ToolId | null) => jobs.find((j) => j.kind === tool && j.itemId === item?.id);
  return <>
    <div className="head"><div><h1>Intelligence artificielle</h1><p>Tout se passe sur ce PC, rien n’est envoyé en ligne. Ces outils analysent le son et l’image de la vidéo : ils ne comprennent pas encore les règles de chaque jeu.</p></div></div>
    {!item ? <Empty icon={Film} title="Aucune vidéo à analyser">Sauvegardez d’abord un clip ou un enregistrement.</Empty> : <>
      <section className="card source">
        <button className="shot" aria-label="Lire la vidéo" onClick={() => play(item.id)}><img src={media('thumb', item.id)} alt="" /><span className="time">{clock(item.duration)}</span></button>
        <div className="grow"><h2 className="cut">{item.name}</h2><p className="muted">{item.game}</p></div>
        <Select label="Vidéo à analyser" value={item.id} set={setId} options={library.map((i) => [i.id, `${i.name} · ${clock(i.duration)} · ${new Date(i.createdAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`] as const)} />
      </section>
      <section className="card rows">{TOOLS.map((tool) => {
        const job = latest(tool.id);
        const busy = job?.status === 'running' || job?.status === 'queued';
        return (
          <div key={tool.name}>
            <div className={`toolrow ${tool.id ? '' : 'off'}`}><tool.icon size={22} />
              <div><h3>{tool.name}</h3><p>{tool.text}</p></div>
              {busy ? <div className="stack" style={{ gap: 6 }}><span className="small muted">{job.status === 'queued' ? 'En file d’attente' : `${Math.round(job.progress * 100)} %`}</span><Bar value={job.progress} /></div>
                : <Status tone={!tool.id ? '' : job?.status === 'error' ? 'red' : job?.status === 'done' ? 'green' : 'yellow'}>{!tool.id ? 'Non disponible' : job?.status === 'error' ? 'Échec' : job?.status === 'done' ? 'Terminé' : 'Prêt'}</Status>}
              {busy ? <button className="btn" onClick={() => act('jobs:cancel', job.id)}>Annuler</button> : <button className="btn" disabled={!tool.id} onClick={() => tool.id && act('jobs:tool', tool.id, item.id)}>{job?.status === 'done' ? 'Relancer' : tool.action}</button>}
            </div>
            {job && !busy && <Result job={job} itemId={item.id} />}
          </div>
        );
      })}</section>
    </>}
  </>;
}

function Result({ job, itemId }: { job: Job; itemId: string }) {
  const { play } = useNav();
  if (job.status === 'error') return <p className="tone-error small" style={{ margin: '10px 0 0 56px' }}>{job.error}</p>;
  if (job.status !== 'done') return null;
  return (
    <div style={{ margin: '12px 0 0 56px' }} className="stack">
      {job.outputIds && <div><button className="btn" onClick={() => play(job.outputIds![0])}><Clapperboard size={16} />Voir la vidéo créée</button></div>}
      {job.moments && !job.outputIds && (job.moments.length ? <div className="moments">{job.moments.map((m) => <div key={m.start}><b style={{ minWidth: 104 }}>{clock(m.start, true)} – {clock(m.end, true)}</b><span className="muted grow cut">{m.reason}</span><button className="btn" onClick={() => act('jobs:cut', itemId, m)}>Créer un clip</button></div>)}</div> : <p className="muted small">Rien de notable dans cette vidéo.</p>)}
    </div>
  );
}
