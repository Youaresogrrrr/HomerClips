import { Check, Copy, Ellipsis, ExternalLink, FolderOpen, Pencil, Play, Scissors, Sparkles, Star, Trash2, X } from 'lucide-react';
import { memo, useCallback, useState } from 'react';
import type { LibraryItem } from '../../shared/types';
import { act, ago, bytes, call, clock, media, toast, useStore } from '../api';
import { useNav } from '../nav';
import { below, Menu, Modal, type Anchor } from './ui';

export function ClipMenu({ item, at, close }: { item: LibraryItem; at: Anchor; close: () => void }) {
  const { go, play } = useNav();
  return (
    <Menu at={at} close={close}>
      <button onClick={() => play(item.id)}><Play size={16} />Lire</button>
      <button onClick={() => go({ page: 'editor', itemId: item.id })}><Scissors size={16} />Modifier dans l’éditeur</button>
      <button onClick={() => go({ page: 'ai', itemId: item.id })}><Sparkles size={16} />Analyser</button>
      <hr />
      <button onClick={() => act('library:update', item.id, { favorite: !item.favorite })}><Star size={16} />{item.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}</button>
      <button onClick={() => dispatchEvent(new CustomEvent('hc:rename', { detail: item }))}><Pencil size={16} />Renommer</button>
      <button onClick={() => { void navigator.clipboard.writeText(item.file).then(() => toast({ tone: 'success', title: 'Chemin copié' })); }}><Copy size={16} />Copier le chemin</button>
      <button onClick={() => act('library:reveal', item.id)}><FolderOpen size={16} />Afficher dans le dossier</button>
      <button onClick={() => act('library:open', item.id)}><ExternalLink size={16} />Ouvrir avec Windows</button>
      <hr />
      <button className="danger" onClick={() => dispatchEvent(new CustomEvent('hc:delete', { detail: [item.id] }))}><Trash2 size={16} />Supprimer</button>
    </Menu>
  );
}

export const ClipCard = memo(function ClipCard({ item, selected, onSelect, line }: { item: LibraryItem; selected?: boolean; onSelect?: (id: string, range: boolean) => void; line?: boolean }) {
  const { play, go } = useNav();
  const [menu, setMenu] = useState<Anchor | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const stop = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f(); };
  const spec = `${item.height}p · ${item.fps} i/s`;
  const shot = (
    <div className="shot">
      <img src={media('thumb', item.id)} alt="" loading="lazy" draggable={false} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
      {onSelect && <button className="pick" aria-label={`Sélectionner ${item.name}`} aria-pressed={selected} onClick={(e) => { e.stopPropagation(); onSelect(item.id, e.shiftKey); }}>{selected && <Check size={15} strokeWidth={3} />}</button>}
      <span className="play-hint"><Play size={20} fill="currentColor" /></span>
      <div className="quick">
        <button aria-label="Favori" title="Favori" onClick={stop(() => act('library:update', item.id, { favorite: !item.favorite }))}><Star size={16} fill={item.favorite ? 'currentColor' : 'none'} /></button>
        <button aria-label="Modifier" title="Modifier" onClick={stop(() => go({ page: 'editor', itemId: item.id }))}><Scissors size={16} /></button>
        <button aria-label="Plus d’actions" title="Plus d’actions" onClick={(e) => { e.stopPropagation(); setMenu(below(e)); }}><Ellipsis size={16} /></button>
      </div>
      {item.favorite && <Star className="star" size={16} fill="currentColor" />}
      <span className="time" title={spec}>{clock(item.duration)}</span>
    </div>
  );
  return (
    <article className={`clip ${selected ? 'selected' : ''}`} tabIndex={0} aria-label={item.name} onClick={() => play(item.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) play(item.id); }}
      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>
      {shot}
      {line ? <>
        <strong className="cut">{item.name}</strong><span className="cut muted">{item.game}</span><span className="muted">{clock(item.duration)}</span><span className="muted">{spec}</span><span className="muted cut">{ago(item.createdAt)}</span>
        <button className="icon-btn" aria-label="Plus d’actions" onClick={(e) => { e.stopPropagation(); setMenu(below(e)); }}><Ellipsis size={18} /></button>
      </> : <div className="clip-text"><strong className="cut">{item.name}</strong><span className="muted cut" title={spec}>{item.name === item.game ? '' : `${item.game} · `}{ago(item.createdAt)}</span></div>}
      {menu && <span onClick={(e) => e.stopPropagation()}><ClipMenu item={item} at={menu} close={close} /></span>}
    </article>
  );
});

export function Player({ id, close }: { id: string; close: () => void }) {
  const item = useStore('library').find((i) => i.id === id);
  const { go } = useNav();
  if (!item) return null;
  return (
    <Modal close={close} className="player" label={item.name}>
      <video src={media('video', id)} controls autoPlay onError={() => toast({ tone: 'error', title: 'Lecture impossible', body: 'Le fichier a été déplacé ou son format n’est pas lisible ici. Essayez « Ouvrir avec Windows ».' })} />
      <footer className="spread">
        <div className="grow"><h2 className="cut">{item.name}</h2><p className="muted small cut">{item.game} · {item.width} × {item.height} · {item.fps} i/s · {bytes(item.size)}</p></div>
        <div className="row">
          <button className={`icon-btn ${item.favorite ? 'on' : ''}`} aria-label="Favori" aria-pressed={item.favorite} onClick={() => act('library:update', id, { favorite: !item.favorite })}><Star size={18} fill={item.favorite ? 'currentColor' : 'none'} /></button>
          <button className="icon-btn" aria-label="Afficher dans le dossier" onClick={() => act('library:reveal', id)}><FolderOpen size={18} /></button>
          <button className="btn primary" onClick={() => go({ page: 'editor', itemId: id })}><Scissors size={16} />Modifier</button>
          <button className="icon-btn" aria-label="Fermer" onClick={close}><X size={18} /></button>
        </div>
      </footer>
    </Modal>
  );
}

export function RenameModal({ item, close }: { item: LibraryItem; close: () => void }) {
  const [name, setName] = useState(item.name);
  return (
    <Modal close={close} label="Renommer"><form onSubmit={(e) => { e.preventDefault(); if (name.trim()) { act('library:update', item.id, { name }); close(); } }}>
      <h2>Renommer la vidéo</h2>
      <input className="input" style={{ width: '100%', marginTop: 16 }} autoFocus maxLength={120} aria-label="Nom" value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
      <div className="actions"><button type="button" className="btn" onClick={close}>Annuler</button><button className="btn primary" disabled={!name.trim()}>Renommer</button></div>
    </form></Modal>
  );
}

export function DeleteModal({ ids, close, done }: { ids: string[]; close: () => void; done: () => void }) {
  const many = ids.length > 1;
  return (
    <Modal close={close} label="Supprimer">
      <h2>{many ? `Supprimer ${ids.length} vidéos ?` : 'Supprimer cette vidéo ?'}</h2>
      <p className="muted" style={{ marginTop: 8 }}>{many ? 'Les fichiers iront' : 'Le fichier ira'} dans la corbeille Windows. Vous pourrez encore {many ? 'les' : 'le'} récupérer.</p>
      <div className="actions"><button className="btn" onClick={close}>Annuler</button><button className="btn danger" autoFocus onClick={() => { call('library:delete', ids).then(done, () => {}); close(); }}>Supprimer</button></div>
    </Modal>
  );
}
