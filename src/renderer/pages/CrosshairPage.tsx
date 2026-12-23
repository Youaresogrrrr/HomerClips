import { Check, Copy, Eraser, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { CROSSHAIRS, crosshairSvg, DEFAULT_CROSSHAIR, findCrosshair, GRID, type Crosshair, type CrosshairGroup } from '../../shared/crosshair';
import { media, saveSettings, useStore } from '../api';
import { Field, Segmented, Select, Slider, Switch } from '../components/ui';
import { useNav } from '../nav';

const COLORS: [string, string][] = [['#00ff66', 'Vert'], ['#00e5ff', 'Cyan'], ['#ffd400', 'Jaune'], ['#ffffff', 'Blanc'], ['#ff4fd8', 'Rose'], ['#ff3030', 'Rouge'], ['#ff8a1f', 'Orange'], ['#4d7cff', 'Bleu']];
const GROUPS: CrosshairGroup[] = ['Points', 'Croix', 'Croix en X', 'Croix en T', 'Cercles', 'Flèches', 'Dessins'];
const BLANK = '0'.repeat(GRID * GRID);
const px = (v: number) => `${v} px`;

// The drawing holds only checked numbers and colours: see cleanCrosshair.
const Draw = ({ style, half }: { style: Crosshair; half: number }) => { const html = useMemo(() => ({ __html: crosshairSvg(style, half) }), [style, half]); return <span className="xh-draw" aria-hidden="true" dangerouslySetInnerHTML={html} />; };

export function CrosshairPage() {
  const { crosshair: prefs, hotkeys } = useStore('settings');
  const library = useStore('library');
  const { go } = useNav();
  // Shown at once while the saved copy makes its round trip.
  const [draft, setDraft] = useState<Crosshair | null>(null);
  const [group, setGroup] = useState<'all' | CrosshairGroup>('all');
  const [back, setBack] = useState<'dark' | 'light' | 'clip'>('dark');
  const [zoom, setZoom] = useState<'1' | '4'>('1');
  const [asking, setAsking] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const mine = prefs.custom.some((c) => c.id === prefs.selected);
  const current = draft?.id === prefs.selected ? draft : findCrosshair(prefs.selected, prefs.custom);
  const set = (patch: Partial<typeof prefs>) => saveSettings({ crosshair: patch });
  const pick = (id: string) => { setAsking(false); setDraft(null); set({ selected: id }); };
  const edit = (patch: Partial<Crosshair>) => { const next = { ...current, ...patch }; setDraft(next); set({ custom: prefs.custom.map((c) => (c.id === next.id ? next : c)) }); };
  const create = (from: Crosshair, name: string) => {
    const { group: _group, ...style } = from as Crosshair & { group?: string };
    const copy = { ...style, id: crypto.randomUUID(), name };
    setAsking(false);
    setDraft(copy);
    set({ custom: [...prefs.custom, copy], selected: copy.id });
    top.current?.scrollIntoView({ block: 'nearest' });
  };
  const clip = library[0];
  return <>
    <div className="head" ref={top}><div><h1>Viseur</h1><p>Un viseur affiché au centre de l’écran, par-dessus le jeu. Il n’apparaît pas dans vos vidéos.</p></div>
      <label className="row"><span className="muted">Afficher le viseur</span><Switch label="Afficher le viseur" on={prefs.enabled} set={(enabled) => set({ enabled })} /></label></div>

    <div className="xh-top">
      <section className="card xh-preview">
        <div className={`xh-stage ${back}`} role="img" aria-label={`Aperçu : ${current.name}`} style={back === 'clip' && clip ? { backgroundImage: `url("${media('thumb', clip.id)}")` } : undefined}>
          <div style={{ transform: `scale(${zoom})` }}><Draw style={current} half={128} /></div>
        </div>
        <div className="spread wrap">
          <Segmented label="Fond" value={back} set={setBack} options={[['dark', 'Sombre'], ['light', 'Clair'], ...(clip ? [['clip', 'Dernier clip'] as const] : [])]} />
          <Segmented label="Zoom" value={zoom} set={setZoom} options={[['1', 'Taille réelle'], ['4', '× 4']]} />
        </div>
        <div className="rows">
          <Field title="Quand l’afficher"><Select label="Quand l’afficher" value={prefs.show} options={[['game', 'Quand le jeu est au premier plan'], ['always', 'Tout le temps']]} set={(show) => set({ show })} /></Field>
          <Field title="Décalage horizontal"><Slider live label="Décalage horizontal" value={prefs.offsetX} min={-50} max={50} set={(offsetX) => set({ offsetX })} format={px} /></Field>
          <Field title="Décalage vertical"><Slider live label="Décalage vertical" value={prefs.offsetY} min={-50} max={50} set={(offsetY) => set({ offsetY })} format={px} /></Field>
          <Field title="Raccourci" hint="Affiche ou masque le viseur en pleine partie."><button className="btn" onClick={() => go({ page: 'settings', section: 'hotkeys' })}>{hotkeys.toggleCrosshair || 'Aucun'}</button></Field>
        </div>
        <p className="muted small">Si le viseur n’apparaît pas, réglez le jeu en « fenêtré sans bordure » : le plein écran exclusif cache toutes les fenêtres. Certains tournois interdisent les viseurs ajoutés, vérifiez leur règlement.</p>
      </section>

      <section className="card xh-edit">
        {mine ? <>
          <div className="row"><input className="input grow" aria-label="Nom du viseur" maxLength={40} value={current.name} onChange={(e) => edit({ name: e.target.value })} />
            <button className="icon-btn" aria-label="Dupliquer" title="Dupliquer" onClick={() => create(current, `${current.name} (copie)`.slice(0, 40))}><Copy size={17} /></button>
            <button className="icon-btn" aria-label="Supprimer" title="Supprimer" onClick={() => setAsking(true)}><Trash2 size={17} /></button></div>
          {asking && <div className="spread"><span>Supprimer ce viseur ?</span><div className="row"><button className="btn" onClick={() => setAsking(false)}>Annuler</button><button className="btn danger" onClick={() => { setAsking(false); setDraft(null); set({ custom: prefs.custom.filter((c) => c.id !== current.id), selected: DEFAULT_CROSSHAIR.id }); }}>Supprimer</button></div></div>}
          <Editor style={current} edit={edit} />
        </> : <div className="stack"><div><h2>{current.name}</h2><p className="muted">Modèle fourni. Créez-en une copie pour changer la couleur, la taille ou la forme.</p></div>
          <button className="btn primary" onClick={() => create(current, `${current.name} perso`)}>Personnaliser ce modèle</button>
          <button className="btn" onClick={() => create({ ...DEFAULT_CROSSHAIR, pixels: BLANK }, 'Mon dessin')}>Dessiner le mien</button></div>}
      </section>
    </div>

    <section className="stack"><div className="spread"><h2>Mes viseurs</h2></div>
      <div className="xh-grid"><button className="xh-tile new" onClick={() => create(DEFAULT_CROSSHAIR, `Viseur ${prefs.custom.length + 1}`)}><span className="xh-box"><Plus size={24} /></span><span className="cut">Créer un viseur</span></button>
        {prefs.custom.map((c) => <Tile key={c.id} style={c.id === current.id ? current : c} on={c.id === prefs.selected} pick={pick} />)}</div></section>
    <section className="stack"><div className="spread wrap"><h2>Modèles</h2>
      <Segmented label="Famille" value={group} set={setGroup} options={[['all', 'Tous'], ...GROUPS.map((g) => [g, g] as const)]} /></div>
      <div className="xh-grid">{CROSSHAIRS.filter((c) => group === 'all' || c.group === group).map((c) => <Tile key={c.id} style={c} on={!mine && c.id === current.id} pick={pick} />)}</div></section>
  </>;
}

function Tile({ style, on, pick }: { style: Crosshair; on: boolean; pick: (id: string) => void }) {
  return <button className="xh-tile" aria-pressed={on} onClick={() => pick(style.id)}><span className="xh-box"><Draw style={style} half={50} />{on && <Check size={16} />}</span><span className="cut">{style.name || 'Sans nom'}</span></button>;
}

function Editor({ style: c, edit }: { style: Crosshair; edit: (patch: Partial<Crosshair>) => void }) {
  // Both versions are kept while editing, so switching back loses nothing.
  const drawing = useRef(c.pixels);
  if (c.pixels) drawing.current = c.pixels;
  const slider = (title: string, key: 'length' | 'thickness' | 'gap' | 'dot' | 'ring' | 'ringWidth' | 'chevron' | 'outline' | 'pixelSize' | 'angle', min: number, max: number, format: (v: number) => string = (v) => (v ? px(v) : 'Aucun')) =>
    <Field title={title}><Slider live label={title} value={c[key]} min={min} max={max} set={(v) => edit({ [key]: v })} format={format} /></Field>;
  const lines = c.top || c.right || c.bottom || c.left;
  return <>
    <Segmented label="Méthode" value={c.pixels ? 'draw' : 'shapes'} set={(v) => edit({ pixels: v === 'draw' ? drawing.current || BLANK : '' })} options={[['shapes', 'Formes'], ['draw', 'Dessin à la main']]} />
    <div className="stack" style={{ gap: 10 }}><h3>Couleur</h3><div className="xh-colors">
      {COLORS.map(([hex, name]) => <button key={hex} aria-label={name} title={name} aria-pressed={c.color.toLowerCase() === hex} style={{ background: hex }} onClick={() => edit({ color: hex })} />)}
      <input type="color" aria-label="Autre couleur" title="Autre couleur" value={c.color} onChange={(e) => edit({ color: e.target.value })} /></div></div>
    {c.pixels ? <><Painter pixels={c.pixels} color={c.color} change={(pixels) => edit({ pixels })} />{slider('Taille d’un carré', 'pixelSize', 1, 8)}</> : <div className="rows">
      <Field title="Branches"><div className="xh-arms" role="group" aria-label="Branches">{([['top', 'Haut'], ['left', 'Gauche'], ['right', 'Droite'], ['bottom', 'Bas']] as const).map(([k, name]) => <button key={k} className={`arm-${k}`} aria-pressed={c[k]} onClick={() => edit({ [k]: !c[k] })}>{name}</button>)}</div></Field>
      {lines && <>{slider('Longueur', 'length', 1, 60)}{slider('Écart au centre', 'gap', 0, 50)}{slider('Rotation', 'angle', 0, 90, (v) => `${v}°`)}</>}
      {(lines || c.chevron > 0) && slider('Épaisseur', 'thickness', 1, 12)}
      {slider('Point central', 'dot', 0, 24)}
      {c.dot > 0 && <Field title="Forme du point"><Segmented label="Forme du point" value={c.square ? 'square' : 'round'} set={(v) => edit({ square: v === 'square' })} options={[['round', 'Rond'], ['square', 'Carré']]} /></Field>}
      {slider('Cercle', 'ring', 0, 100)}
      {c.ring > 0 && slider('Épaisseur du cercle', 'ringWidth', 1, 10)}
      {slider('Chevron', 'chevron', 0, 40)}
    </div>}
    <div className="rows">{slider('Contour noir', 'outline', 0, 4)}
      <Field title="Opacité"><Slider live label="Opacité" value={Math.round(c.opacity * 100)} min={10} max={100} step={5} set={(v) => edit({ opacity: v / 100 })} format={(v) => `${v} %`} /></Field></div>
  </>;
}

/** Drawing grid. The first cell touched decides whether the stroke paints or erases. */
function Painter({ pixels, color, change }: { pixels: string; color: string; change: (pixels: string) => void }) {
  const [mirror, setMirror] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ value: string; cells: string[]; last: [number, number] } | null>(null);
  useEffect(() => {
    const g = canvas.current!.getContext('2d')!;
    const s = canvas.current!.width / GRID;
    const mid = (GRID - 1) / 2;
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      g.fillStyle = pixels[y * GRID + x] === '1' ? color : x === mid || y === mid ? '#262626' : '#141414';
      g.fillRect(x * s + 1, y * s + 1, s - 2, s - 2);
    }
  }, [pixels, color]);
  const cell = (e: PointerEvent): [number, number] => { const b = canvas.current!.getBoundingClientRect(); const at = (n: number) => Math.max(0, Math.min(GRID - 1, Math.floor(n * GRID))); return [at((e.clientX - b.left) / b.width), at((e.clientY - b.top) / b.height)]; };
  const paint = (e: PointerEvent) => {
    const s = stroke.current;
    if (!s) return;
    const [x1, y1] = cell(e);
    const [x0, y0] = s.last;
    // Joins the points of a fast movement.
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const y = Math.round(y0 + ((y1 - y0) * i) / steps);
      const far = GRID - 1;
      for (const [a, b] of mirror ? [[x, y], [far - x, y], [x, far - y], [far - x, far - y]] : [[x, y]]) s.cells[b * GRID + a] = s.value;
    }
    s.last = [x1, y1];
    const next = s.cells.join('');
    if (next !== pixels) change(next);
  };
  return <div className="stack" style={{ gap: 10 }}>
    <canvas ref={canvas} width={500} height={500} className="xh-paint" role="img" aria-label="Grille de dessin" onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); const [x, y] = cell(e); stroke.current = { value: pixels[y * GRID + x] === '1' ? '0' : '1', cells: [...pixels], last: [x, y] }; paint(e); }} onPointerMove={paint} onPointerUp={() => { stroke.current = null; }} onPointerCancel={() => { stroke.current = null; }} />
    <div className="spread"><label className="row"><Switch label="Symétrie" on={mirror} set={setMirror} /><span>Symétrie</span></label><button className="btn" disabled={pixels === BLANK} onClick={() => change(BLANK)}><Eraser size={16} />Tout effacer</button></div>
    <p className="muted small">Cliquez et glissez pour dessiner. Repassez sur un carré plein pour l’effacer.</p>
  </div>;
}
