import { Circle, Clapperboard, Film, Square, Grid2x2, List, SearchX, Star, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ItemType, LibraryItem } from '../../shared/types';
import { act, bytes, saveSettings, useStore } from '../api';
import { ClipCard, DeleteModal, RenameModal } from '../components/clips';
import { Empty, Segmented, Select } from '../components/ui';
import { useNav } from '../nav';

const SORTS = { recent: 'Plus récents', old: 'Plus anciens', long: 'Plus longs', big: 'Plus lourds', name: 'Nom (A à Z)' } as const;
type Sort = keyof typeof SORTS;
const compare: Record<Sort, (a: LibraryItem, b: LibraryItem) => number> = {
  recent: (a, b) => b.createdAt - a.createdAt, old: (a, b) => a.createdAt - b.createdAt, long: (a, b) => b.duration - a.duration, big: (a, b) => b.size - a.size, name: (a, b) => a.name.localeCompare(b.name),
};
const ORIGINS = { all: 'Toutes les sources', replay: 'Replay', record: 'Enregistrement', auto: 'Clip automatique', edit: 'Éditeur', analysis: 'Analyse' } as const;

export function LibraryPage({ type }: { type: ItemType }) {
  const all = useStore('library');
  const view = useStore('settings').ui.clipsView;
  const { query, setQuery, route } = useNav();
  const [sort, setSort] = useState<Sort>('recent');
  const [game, setGame] = useState(route.game ?? '');
  const [origin, setOrigin] = useState<keyof typeof ORIGINS>('all');
  const [favorites, setFavorites] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const last = useRef<string | null>(null);
  const own = useMemo(() => all.filter((i) => i.type === type), [all, type]);
  const gameNames = useMemo(() => [...new Set(own.map((i) => i.game))].sort(), [own]);
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return own.filter((i) => (!game || i.game === game) && (origin === 'all' || i.origin === origin) && (!favorites || i.favorite) && words.every((w) => `${i.name} ${i.game}`.toLowerCase().includes(w))).sort(compare[sort]);
  }, [own, query, game, origin, favorites, sort]);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const select = useCallback((id: string, range: boolean) => {
    setSelected((old) => {
      const next = new Set(old);
      const ids = shownRef.current.map((i) => i.id);
      const from = last.current ? ids.indexOf(last.current) : -1;
      if (range && from >= 0) { const to = ids.indexOf(id); ids.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((x) => next.add(x)); }
      else if (!next.delete(id)) next.add(id);
      last.current = id;
      return next;
    });
  }, []);
  const clear = () => setSelected(new Set());
  const picked = shown.filter((i) => selected.has(i.id));
  const filtered = !!(query || game || favorites || origin !== 'all');
  const clip = type === 'clip';
  const recording = useStore('state').recording;
  return <>
    <div className="head"><div><h1>{clip ? 'Mes Clips' : 'Enregistrements'}</h1><p>{own.length ? `${own.length} vidéo${own.length > 1 ? 's' : ''}, ${bytes(own.reduce((n, i) => n + i.size, 0))}` : clip ? 'Vos moments sauvegardés arrivent ici.' : 'Sans limite de durée : une partie, une soirée ou votre bureau.'}</p></div>
      <div className="row">{!clip && <button className="btn primary" onClick={() => act('capture:record')}>{recording ? <Square size={14} fill="currentColor" /> : <Circle size={14} fill="currentColor" />}{recording ? 'Arrêter l’enregistrement' : 'Nouvel enregistrement'}</button>}<Segmented label="Affichage" value={view} set={(clipsView) => saveSettings({ ui: { clipsView } })} options={[['grid', 'Grille', Grid2x2], ['list', 'Liste', List]]} /></div></div>
    {own.length > 0 && (picked.length ? (
      <div className="tools"><strong>{picked.length} sélectionnée{picked.length > 1 ? 's' : ''}</strong>
        <button className="btn" onClick={() => setSelected(new Set(shown.map((i) => i.id)))}>Tout sélectionner</button>
        <button className="btn" onClick={() => { const add = picked.some((i) => !i.favorite); picked.forEach((i) => act('library:update', i.id, { favorite: add })); }}><Star size={16} />Favoris</button>
        <button className="btn danger" onClick={() => dispatchEvent(new CustomEvent('hc:delete', { detail: picked.map((i) => i.id) }))}><Trash2 size={16} />Supprimer</button>
        <button className="btn" onClick={clear}><X size={16} />Annuler</button></div>
    ) : (
      <div className="tools">
        <Select label="Jeu" value={game} set={setGame} options={[['', 'Tous les jeux'], ...gameNames.map((g) => [g, g] as const)]} />
        <Select label="Source" value={origin} set={setOrigin} options={Object.entries(ORIGINS) as [keyof typeof ORIGINS, string][]} />
        <Select label="Tri" value={sort} set={setSort} options={Object.entries(SORTS) as [Sort, string][]} />
        <button className="btn" aria-pressed={favorites} style={favorites ? { color: 'var(--yellow)', borderColor: 'var(--yellow)' } : undefined} onClick={() => setFavorites(!favorites)}><Star size={16} fill={favorites ? 'currentColor' : 'none'} />Favoris</button>
      </div>
    ))}
    {shown.length ? <VirtualList items={shown} line={view === 'list'} selected={selected} select={select} />
      : filtered && own.length ? <Empty icon={SearchX} title="Aucun résultat" action={<button className="btn" onClick={() => { setQuery(''); setGame(''); setOrigin('all'); setFavorites(false); }}>Effacer les filtres</button>}>Aucune vidéo ne correspond à cette recherche.</Empty>
        : <Empty icon={clip ? Film : Clapperboard} title={clip ? 'Aucun clip' : 'Aucun enregistrement'}>{clip ? 'Pendant une partie, sauvegardez le Replay pour créer votre premier clip.' : 'Lancez un enregistrement depuis l’accueil ou avec le raccourci clavier.'}</Empty>}
    <LibraryDialogs done={clear} />
  </>;
}

/** Only the rows near the screen exist in the page, so thousands of clips stay smooth. */
function VirtualList({ items, line, selected, select }: { items: LibraryItem[]; line: boolean; selected: ReadonlySet<string>; select: (id: string, range: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, top: 0, bottom: 1200 });
  useLayoutEffect(() => {
    const scroller = ref.current!.closest('.page')!;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      const port = scroller.getBoundingClientRect();
      const next = { width: rect.width, top: Math.floor((port.top - rect.top) / 200) * 200, bottom: Math.ceil((port.bottom - rect.top) / 200) * 200 };
      setBox((old) => (old.width === next.width && old.top === next.top && old.bottom === next.bottom ? old : next));
    };
    const later = () => { frame ||= requestAnimationFrame(measure); };
    measure();
    scroller.addEventListener('scroll', later, { passive: true });
    const observer = new ResizeObserver(later);
    observer.observe(ref.current!);
    observer.observe(scroller);
    return () => { scroller.removeEventListener('scroll', later); observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  const gap = line ? 0 : 20;
  const columns = line ? 1 : Math.max(1, Math.floor((box.width + gap) / (260 + gap)));
  const width = (box.width - gap * (columns - 1)) / columns;
  const height = line ? 84 : Math.round((width * 9) / 16) + 76 + gap;
  const rows = Math.ceil(items.length / columns);
  const first = Math.max(0, Math.floor(box.top / height) - 2);
  const end = Math.min(rows, Math.ceil(box.bottom / height) + 2);
  return (
    <div ref={ref} className={`${line ? 'lines' : ''} ${selected.size ? 'picking' : ''}`} style={{ position: 'relative', height: rows * height }}>
      {box.width > 0 && items.slice(first * columns, end * columns).map((item, i) => {
        const n = first * columns + i;
        return <div key={item.id} style={{ position: 'absolute', width, height: height - gap, transform: `translate(${(n % columns) * (width + gap)}px, ${Math.floor(n / columns) * height}px)` }}><ClipCard item={item} line={line} selected={selected.has(item.id)} onSelect={select} /></div>;
      })}
    </div>
  );
}

/** Rename and delete dialogs, opened from any clip menu on the page. */
export function LibraryDialogs({ done = () => {} }: { done?: () => void }) {
  const [renaming, setRenaming] = useState<LibraryItem | null>(null);
  const [deleting, setDeleting] = useState<string[] | null>(null);
  useEffect(() => {
    const rename = (e: Event) => setRenaming((e as CustomEvent).detail);
    const remove = (e: Event) => setDeleting((e as CustomEvent).detail);
    addEventListener('hc:rename', rename);
    addEventListener('hc:delete', remove);
    return () => { removeEventListener('hc:rename', rename); removeEventListener('hc:delete', remove); };
  }, []);
  return <>{renaming && <RenameModal item={renaming} close={() => setRenaming(null)} />}{deleting && <DeleteModal ids={deleting} close={() => setDeleting(null)} done={done} />}</>;
}
