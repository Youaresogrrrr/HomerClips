import { AudioLines, Download, Film, Pause, Play, Redo2, Scissors, SkipBack, SkipForward, Trash2, Undo2, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditFormat, EditProject, EditSegment, LibraryItem } from '../../shared/types';
import { captionLayout } from '../../shared/caption';
import { act, call, clock, media, toast, useStore } from '../api';
import { Bar, Empty, Segmented, Slider } from '../components/ui';
import { useNav } from '../nav';

const FORMATS: [EditFormat, string][] = [['source', 'Original'], ['square', 'Carré 1:1'], ['vertical-crop', '9:16 recadré'], ['vertical-blur', '9:16 fond flou']];
const MIN = 0.2;

export function Editor() {
  const { route, go } = useNav();
  const library = useStore('library');
  const item = library.find((i) => i.id === route.itemId);
  if (item) return <Workspace key={item.id} item={item} />;
  return (
    <div style={{ height: '100%', overflow: 'auto', padding: 32 }}><div className="stack" style={{ gap: 24 }}>
      <div className="head"><div><h1>Éditeur vidéo</h1><p>Choisissez une vidéo à couper, recadrer ou titrer. L’original n’est jamais modifié.</p></div></div>
      {library.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 20 }}>{library.slice(0, 40).map((i) => (
        <button className="clip" key={i.id} onClick={() => go({ page: 'editor', itemId: i.id })}><div className="shot"><img src={media('thumb', i.id)} alt="" loading="lazy" /><span className="time">{clock(i.duration)}</span></div><div className="clip-text"><strong className="cut">{i.name}</strong><span className="muted cut">{i.game}</span></div></button>
      ))}</div> : <Empty icon={Film} title="Aucune vidéo à modifier">Sauvegardez un clip ou un enregistrement, il apparaîtra ici.</Empty>}
    </div></div>
  );
}

const initial = (item: LibraryItem): EditProject => ({ itemId: item.id, name: `${item.name} – montage`, segments: [{ start: 0, end: item.duration, speed: 1 }], volume: 1, trackVolumes: (item.tracks ?? []).map(() => 1), format: 'source', focusX: 0.5, text: '', textPosition: 'bottom' });

function Workspace({ item }: { item: LibraryItem }) {
  const { go, play: openPlayer } = useNav();
  const jobs = useStore('jobs');
  const [history, setHistory] = useState({ past: [] as EditProject[], now: initial(item), future: [] as EditProject[] });
  const project = history.now;
  const [selected, setSelected] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exportId, setExportId] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const back = useRef<HTMLVideoElement>(null);
  // With separate tracks the video is silent and each track plays beside it, so mutes are heard at once.
  const [trackUrls, setTrackUrls] = useState<string[]>([]);
  const sounds = useRef<(HTMLAudioElement | null)[]>([]);
  const names = item.tracks ?? [];
  const hasTracks = names.length > 0;
  useEffect(() => { let alive = true; if (hasTracks) call('media:tracks', item.id).then((u) => { if (alive) setTrackUrls(u); }, () => {}); return () => { alive = false; }; }, [item.id, hasTracks]);
  const eachSound = useCallback((f: (a: HTMLAudioElement) => void) => sounds.current.forEach((a) => { if (a) f(a); }), []);
  const live = useRef({ project, playing });
  live.current = { project, playing };

  /** `merge` groups a continuous gesture (slider, drag, typing) into one undo step. */
  const lastMerge = useRef('');
  const edit = useCallback((patch: Partial<EditProject>, merge = '') => {
    const join = merge !== '' && merge === lastMerge.current;
    lastMerge.current = merge;
    setHistory((h) => ({ past: join ? h.past : [...h.past.slice(-99), h.now], now: { ...h.now, ...patch }, future: [] }));
  }, []);
  const undo = useCallback(() => { lastMerge.current = ''; setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h)); }, []);
  const redo = useCallback(() => { lastMerge.current = ''; setHistory((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h)); }, []);

  const seek = useCallback((t: number) => {
    const next = Math.max(0, Math.min(item.duration - 0.01, t));
    if (video.current) video.current.currentTime = next;
    if (back.current) back.current.currentTime = next;
    eachSound((a) => { a.currentTime = next; });
    setTime(next);
  }, [item.duration, eachSound]);

  const { segments } = project;
  const current = segments[Math.min(selected, segments.length - 1)];
  const inside = segments.findIndex((s) => time >= s.start && time < s.end);

  // The preview plays what will be exported: it jumps over removed parts and applies speed.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const v = video.current;
      if (v) {
        const list = live.current.project.segments;
        const t = v.currentTime;
        const here = list.find((s) => t >= s.start - 0.02 && t < s.end - 0.01);
        if (here) { if (v.playbackRate !== here.speed) { v.playbackRate = here.speed; if (back.current) back.current.playbackRate = here.speed; eachSound((a) => { a.playbackRate = here.speed; }); } eachSound((a) => { if (!v.seeking && Math.abs(a.currentTime - t) > 0.12) a.currentTime = t; }); setTime(t); }
        else {
          const next = list.find((s) => s.start > t);
          if (next) seek(next.start); else { v.pause(); back.current?.pause(); eachSound((a) => a.pause()); setPlaying(false); setTime(t); return; }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, seek, eachSound]);

  // The browser cannot go above 100 %; louder settings apply to the export.
  useEffect(() => {
    if (video.current) { video.current.volume = Math.min(1, project.volume); video.current.muted = trackUrls.length > 0; }
    sounds.current.forEach((a, i) => { if (a) a.volume = Math.min(1, project.volume * (project.trackVolumes[i] ?? 1)); });
  }, [project.volume, project.trackVolumes, trackUrls]);

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (live.current.playing) { v.pause(); back.current?.pause(); eachSound((a) => a.pause()); setPlaying(false); return; }
    const list = live.current.project.segments;
    if (v.currentTime >= list.at(-1)!.end - 0.05) seek(list[0].start);
    void v.play().then(() => setPlaying(true), () => {});
    void back.current?.play().catch(() => {});
    eachSound((a) => void a.play().catch(() => {}));
  }, [seek, eachSound]);

  const split = useCallback(() => {
    const i = segments.findIndex((s) => time > s.start + MIN && time < s.end - MIN);
    if (i < 0) return;
    const s = segments[i];
    edit({ segments: [...segments.slice(0, i), { ...s, end: time }, { ...s, start: time }, ...segments.slice(i + 1)] });
    setSelected(i + 1);
  }, [segments, time, edit]);
  const remove = useCallback(() => {
    if (segments.length < 2) return;
    edit({ segments: segments.filter((_, i) => i !== selected) });
    setSelected(Math.max(0, selected - 1));
  }, [segments, selected, edit]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range') return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (e.ctrlKey && k === 'y') { e.preventDefault(); redo(); }
      else if (e.ctrlKey) return;
      else if (k === ' ') { e.preventDefault(); toggle(); }
      else if (k === 's') split();
      else if (k === 'delete') remove();
      else if ((k === 'arrowleft' || k === 'arrowright') && (e.target as HTMLInputElement).type !== 'range') { e.preventDefault(); seek(time + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 5 : 1 / (item.fps || 60))); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [redo, undo, toggle, split, remove, seek, time, item.fps]);

  const total = segments.reduce((n, s) => n + (s.end - s.start) / s.speed, 0);
  const job = jobs.find((j) => j.id === exportId);
  const busy = job?.status === 'running' || job?.status === 'queued';
  const setSegment = (patch: Partial<EditSegment>, merge: string) => edit({ segments: segments.map((s, i) => (s === current ? { ...s, ...patch } : segments[i])) }, merge);
  const canSplit = segments.some((s) => time > s.start + MIN && time < s.end - MIN);

  return (
    <div className="editor">
      <div className="ed-top">
        <button className="icon-btn" aria-label="Fermer la vidéo" title="Fermer la vidéo" onClick={() => go({ page: 'editor' })}><X size={18} /></button>
        <input className="input" aria-label="Nom de la vidéo exportée" value={project.name} maxLength={120} onChange={(e) => edit({ name: e.target.value }, 'name')} />
        <button className="icon-btn" aria-label="Annuler" title="Annuler (Ctrl+Z)" disabled={!history.past.length} onClick={undo}><Undo2 size={18} /></button>
        <button className="icon-btn" aria-label="Rétablir" title="Rétablir (Ctrl+Y)" disabled={!history.future.length} onClick={redo}><Redo2 size={18} /></button>
        <div className="grow" />
        {busy ? <><span className="muted small">Export {Math.round(job.progress * 100)} %</span><div style={{ width: 160 }}><Bar value={job.progress} /></div><button className="btn" onClick={() => act('jobs:cancel', job.id)}>Annuler</button></> : <>
          {job?.status === 'done' && job.outputIds && <button className="btn" onClick={() => openPlayer(job.outputIds![0])}><Play size={16} />Voir le résultat</button>}
          <button className="btn primary" disabled={!project.name.trim()} onClick={() => { call('jobs:export', project).then((j) => { setExportId(j.id); toast({ tone: 'info', title: 'Export lancé', body: 'Vous pouvez continuer à utiliser HomerClips.' }); }, () => {}); }}><Download size={16} />Exporter</button></>}
      </div>
      <div className="ed-view">
        {trackUrls.map((url, i) => <audio key={url} ref={(a) => { sounds.current[i] = a; }} src={url} preload="auto" />)}
        <Stage item={item} project={project} video={video} back={back} onClick={toggle} />
        <div className="transport">
          <button className="icon-btn" aria-label="Aller au début" onClick={() => seek(segments[0].start)}><SkipBack size={18} /></button>
          <button className="icon-btn" style={{ background: 'var(--yellow)', color: '#080808' }} aria-label={playing ? 'Pause' : 'Lecture'} title="Espace" onClick={toggle}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
          <button className="icon-btn" aria-label="Aller à la fin" onClick={() => seek(segments.at(-1)!.end - 0.05)}><SkipForward size={18} /></button>
          <span className="clock">{clock(time, true)} <span className="muted">/ {clock(item.duration, true)}</span></span>
          <button className="btn" disabled={!canSplit} title="Couper (S)" onClick={split}><Scissors size={16} />Couper</button>
          <button className="btn" disabled={segments.length < 2} title="Supprimer (Suppr)" onClick={remove}><Trash2 size={16} />Supprimer</button>
        </div>
      </div>
      <div className="ed-tools">
        <section><h3>Segment {segments.indexOf(current) + 1} sur {segments.length}</h3>
          <div className="spread small"><span className="muted">Durée</span><span>{clock((current.end - current.start) / current.speed, true)}</span></div>
          <div className="spread small"><span className="muted">Vitesse</span><Slider live label="Vitesse" value={current.speed} min={0.25} max={4} step={0.25} set={(speed) => setSegment({ speed }, `speed${selected}`)} format={(v) => `×${v}`} /></div>
        </section>
        <section><h3>Format</h3><div className="choices">{FORMATS.map(([id, label]) => <button key={id} aria-pressed={project.format === id} onClick={() => edit({ format: id })}>{label}</button>)}</div>
          {(project.format === 'square' || project.format === 'vertical-crop') && <div className="spread small"><span className="muted">Cadrage</span><Slider live label="Cadrage horizontal" value={Math.round(project.focusX * 100)} min={0} max={100} set={(v) => edit({ focusX: v / 100 }, 'focus')} format={(v) => `${v} %`} /></div>}
        </section>
        <section><h3>Son</h3>{hasTracks && <div className="mix">{names.map((name, i) => { const v = project.trackVolumes[i]; const put = (n: number, merge = '') => edit({ trackVolumes: project.trackVolumes.map((x, j) => (j === i ? n : x)) }, merge); return (
          <div key={name}><button className="icon-btn" aria-pressed={v === 0} aria-label={v ? `Couper ${name}` : `Réactiver ${name}`} title={v ? 'Couper' : 'Réactiver'} onClick={() => put(v ? 0 : 1)}>{v ? <Volume2 size={16} /> : <VolumeX size={16} />}</button><span className={`cut ${v ? '' : 'muted'}`}>{name}</span><Slider live label={`Volume de ${name}`} value={Math.round(v * 100)} min={0} max={200} step={5} set={(n) => put(n / 100, `track${i}`)} format={(n) => `${n} %`} /></div>); })}</div>}
          {hasTracks && <span className="muted small">Volume général</span>}<Slider live label="Volume" value={Math.round(project.volume * 100)} min={0} max={200} step={5} set={(v) => edit({ volume: v / 100 }, 'volume')} format={(v) => (v ? `${v} %` : 'Muet')} /></section>
        <section><h3>Texte</h3><textarea className="input" aria-label="Texte affiché" placeholder="Texte affiché sur la vidéo" maxLength={160} value={project.text} onChange={(e) => edit({ text: e.target.value }, 'text')} />
          {project.text && <Segmented label="Position du texte" value={project.textPosition} set={(textPosition) => edit({ textPosition })} options={[['top', 'Haut'], ['middle', 'Milieu'], ['bottom', 'Bas']]} />}</section>
        <p className="muted small">Durée finale : {clock(total, true)}</p>
      </div>
      <Timeline item={item} volumes={project.trackVolumes} segments={segments} selected={segments.indexOf(current)} time={time} seek={seek} select={setSelected} change={(list, merge) => edit({ segments: list }, merge)} playingIn={inside} />
    </div>
  );
}

function Stage({ item, project, video, back, onClick }: { item: LibraryItem; project: EditProject; video: React.RefObject<HTMLVideoElement | null>; back: React.RefObject<HTMLVideoElement | null>; onClick: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => setRoom({ w: e.contentRect.width, h: e.contentRect.height }));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  const source = item.width / item.height;
  const ratio = { source, square: 1, 'vertical-crop': 9 / 16, 'vertical-blur': 9 / 16 }[project.format];
  const h = Math.min(room.h, room.w / ratio);
  const w = h * ratio;
  const crop = project.format === 'square' || project.format === 'vertical-crop';
  // Same crop as the export: centred on focusX, kept inside the picture.
  const visible = Math.min(1, ratio / source);
  const left = Math.max(0, Math.min(1 - visible, project.focusX - visible / 2));
  const position = visible < 1 ? `${(left / (1 - visible)) * 100}% 50%` : '50% 50%';
  const place = { top: { top: '8%' }, middle: { top: '50%', transform: 'translateY(-50%)' }, bottom: { bottom: '12%' } }[project.textPosition];
  const caption = captionLayout(project.text, w, h);
  const blur = project.format === 'vertical-blur';
  useEffect(() => { if (blur && back.current && video.current) back.current.currentTime = video.current.currentTime; }, [blur, back, video]);
  return (
    <div className="stage" ref={host}><div className="frame" style={{ width: w, height: h }} onClick={onClick}>
      {blur && <video ref={back} className="back" src={media('video', item.id)} muted preload="auto" />}
      <video ref={video} src={media('video', item.id)} preload="auto" style={{ objectFit: crop ? 'cover' : 'contain', objectPosition: position }} onError={() => toast({ tone: 'error', title: 'Lecture impossible', body: 'Cette vidéo ne peut pas être affichée ici.' })} />
      {project.text && <div className="caption" style={{ ...place, fontSize: caption.size }}>{caption.lines.join('\n')}</div>}
    </div></div>
  );
}

function Timeline({ item, volumes, segments, selected, time, seek, select, change }: { item: LibraryItem; volumes: number[]; segments: EditSegment[]; selected: number; time: number; seek: (t: number) => void; select: (i: number) => void; change: (s: EditSegment[], merge: string) => void; playingIn: number }) {
  const area = useRef<HTMLDivElement>(null);
  const [strip, setStrip] = useState('');
  const names = useMemo(() => item.tracks ?? [], [item.tracks]);
  const [waves, setWaves] = useState<(number[] | null)[]>(() => (names.length ? names.map(() => null) : [null]));
  useEffect(() => {
    let alive = true;
    call('media:strip', item.id).then((url) => { if (alive) setStrip(url); }, () => {});
    (names.length ? names.map((_, i) => i + 1) : [0]).forEach((track, i) => { call('media:waveform', item.id, track).then((w) => { if (alive) setWaves((all) => all.map((x, j) => (j === i ? w : x))); }, () => {}); });
    return () => { alive = false; };
  }, [item.id, names]);
  const total = item.duration;
  const at = (e: React.PointerEvent) => { const r = area.current!.getBoundingClientRect(); return Math.max(0, Math.min(total, ((e.clientX - r.left) / r.width) * total)); };
  const drag = useRef<{ mode: 'seek' | 'l' | 'r'; index: number; id: number } | null>(null);
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const index = Number(target.closest<HTMLElement>('[data-i]')?.dataset.i ?? -1);
    const mode = target.classList.contains('grip') ? (target.classList.contains('l') ? 'l' : 'r') : 'seek';
    if (index >= 0) select(index);
    drag.current = { mode, index, id: Date.now() };
    area.current!.setPointerCapture(e.pointerId);
    if (mode === 'seek') seek(at(e));
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const t = at(e);
    if (d.mode === 'seek') { seek(t); return; }
    const s = segments[d.index];
    const next = d.mode === 'l'
      ? { ...s, start: Math.max(segments[d.index - 1]?.end ?? 0, Math.min(t, s.end - MIN)) }
      : { ...s, end: Math.min(segments[d.index + 1]?.start ?? total, Math.max(t, s.start + MIN)) };
    change(segments.map((x, i) => (i === d.index ? next : x)), `trim${d.id}`);
    seek(d.mode === 'l' ? next.start : next.end - 0.02);
  };
  const up = () => { drag.current = null; };
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].find((s) => total / s <= 12) ?? 3600;
  const marks = useMemo(() => Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step).filter((t) => t < total * 0.97), [total, step]);
  const pct = (t: number) => `${(t / total) * 100}%`;
  const silent = waves.length === 1 && waves[0]?.length === 0;
  const pieces = (wave: number[] | null | 'film') => segments.map((s, i) => {
    const length = s.end - s.start;
    const inner = { left: `${(-s.start / length) * 100}%`, width: `${(total / length) * 100}%` };
    return (
      <div key={i} data-i={i} className={`piece ${i === selected ? 'sel' : ''}`} style={{ left: pct(s.start), width: pct(length) }}>
        {wave === 'film' ? strip && <div className="film" style={{ ...inner, backgroundImage: `url(${strip})` }} /> : wave && <Wave data={wave} style={inner} />}
        {wave === 'film' && s.speed !== 1 && <span className="tag">×{s.speed}</span>}
        <i className="grip l" /><i className="grip r" />
      </div>
    );
  });
  return (
    <div className="timeline"><div className="tl-grid">
      <span /><div className="ruler">{marks.map((t) => <i key={t} style={{ left: pct(t) }}>{clock(t, step < 1)}</i>)}</div>
      <div className="tl-labels"><span className="track" style={{ background: 'none' }}><Film size={14} />Image</span>{names.length ? names.map((n) => <span key={n} className="track small-sound" style={{ background: 'none' }}><span className="cut">{n}</span></span>) : <span className="track sound" style={{ background: 'none' }}>{silent ? <Volume2 size={14} /> : <AudioLines size={14} />}{silent ? 'Sans son' : 'Son'}</span>}</div>
      <div className="tracks" ref={area} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="track">{pieces('film')}</div>
        {waves.map((w, i) => <div key={i} className={`track ${names.length ? 'small-sound' : 'sound'} ${volumes[i] === 0 ? 'dimmed' : ''}`}>{pieces(w)}</div>)}
        <div className="head-line" style={{ left: pct(time) }} />
      </div>
    </div></div>
  );
}

function Wave({ data, style }: { data: number[]; style: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const g = c.getContext('2d')!;
    c.width = Math.max(1, data.length);
    c.height = 80;
    g.fillStyle = '#8b8b8b';
    const top = Math.max(0.05, ...data);
    data.forEach((v, x) => { const h = Math.max(1, (v / top) * 72); g.fillRect(x, 40 - h / 2, 1, h); });
  }, [data]);
  return <canvas ref={ref} style={style} />;
}
