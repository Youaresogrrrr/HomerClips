import { ChevronDown, CircleAlert, CircleCheck, Info, X, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dismiss, useStore } from '../api';

export function Switch({ on, set, label, disabled }: { on: boolean; set: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button className="switch" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => set(!on)} />;
}

export function Select<T extends string | number>({ value, options, set, label }: { value: T; options: readonly (readonly [T, string])[]; set: (v: T) => void; label: string }) {
  return (
    <span className="select">
      <select aria-label={label} value={value} onChange={(e) => set(options[e.target.selectedIndex][0])}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
      <span className="cut" aria-hidden>{options.find(([v]) => v === value)?.[1]}</span><ChevronDown size={16} />
    </span>
  );
}

/** Follows the pointer locally and saves once released, so the engine is not restarted on every step. */
export function Slider({ value, min, max, step = 1, set, live, label, format }: { value: number; min: number; max: number; step?: number; set: (v: number) => void; live?: boolean; label: string; format: (v: number) => string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => { if (draft !== value) set(draft); };
  return (
    <span className="slider">
      <input type="range" aria-label={label} aria-valuetext={format(draft)} min={min} max={max} step={step} value={draft} style={{ '--fill': `${((draft - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => { const v = Number(e.target.value); setDraft(v); if (live) set(v); }} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <output>{format(draft)}</output>
    </span>
  );
}

export function Segmented<T extends string>({ value, options, set, label }: { value: T; options: readonly (readonly [T, string, LucideIcon?])[]; set: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, text, Icon]) => <button key={v} aria-pressed={v === value} onClick={() => set(v)}>{Icon && <Icon size={15} />}{text}</button>)}</div>;
}

export function Field({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return <div className="field"><div><h3>{title}</h3>{hint && <p>{hint}</p>}</div><div>{children}</div></div>;
}

/** `calm`: a plain measure, not something in progress. */
export const Bar = ({ value, calm }: { value: number; calm?: boolean }) => <div className={`bar ${calm ? 'calm' : ''}`} role="progressbar" aria-valuenow={Math.round(value * 100)}><i style={{ transform: `scaleX(${value})` }} /></div>;
export const Empty = ({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children: ReactNode; action?: ReactNode }) =>
  <div className="empty"><Icon size={24} /><h3>{title}</h3><p>{children}</p>{action}</div>;
export const Status = ({ tone, children }: { tone: '' | 'yellow' | 'green' | 'red' | 'rec'; children: ReactNode }) => <span className="status"><i className={`dot ${tone}`} />{children}</span>;

export interface Anchor { x: number; y: number; right?: boolean }

/** Drop-down and context menu. Stays inside the window, closes with Escape or a click elsewhere. */
export function Menu({ at, close, children, className = '' }: { at: Anchor; close: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ left: at.x, top: at.y, visibility: 'hidden' });
  useLayoutEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    const left = at.right ? at.x - box.width : at.x;
    setPlace({ left: Math.max(8, Math.min(left, innerWidth - box.width - 8)), top: Math.max(8, Math.min(at.y, innerHeight - box.height - 8)) });
    const previous = document.activeElement as HTMLElement | null;
    return () => previous?.focus?.();
  }, [at]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...ref.current!.querySelectorAll('button')];
      all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
    };
    addEventListener('pointerdown', down, true);
    addEventListener('keydown', key, true);
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', key, true); };
  }, [close]);
  return createPortal(<div ref={ref} className={`menu ${className}`} style={place} onClick={(e) => { if ((e.target as HTMLElement).closest('button')) close(); }}>{children}</div>, document.body);
}
export const below = (e: { currentTarget: Element }): Anchor => { const r = e.currentTarget.getBoundingClientRect(); return { x: r.right, y: r.bottom + 6, right: true }; };

export function Modal({ close, children, className = '', label }: { close: () => void; children: ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (!ref.current!.contains(previous)) ref.current!.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Tab') return;
      const all = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input, video')];
      const edge = e.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === edge || document.activeElement === ref.current) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus(); }
    };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); previous?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(<div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}><div ref={ref} tabIndex={-1} style={{ outline: 0 }} className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={label}>{children}</div></div>, document.body);
}

const TONES = { success: CircleCheck, error: CircleAlert, info: Info };
export const ToneIcon = ({ tone }: { tone: keyof typeof TONES }) => { const Icon = TONES[tone]; return <Icon size={18} className={`tone-${tone}`} />; };

export function Toasts() {
  const toasts = useStore('toasts');
  return createPortal(<div className="toasts" role="status">{toasts.map((t) => (
    <div className="toast" key={t.id}><ToneIcon tone={t.tone} /><div className="grow"><h3>{t.title}</h3>{t.body && <p className="muted small">{t.body}</p>}</div>
      <button aria-label="Fermer" className="muted" onClick={() => dismiss(t.id)}><X size={16} /></button></div>
  ))}</div>, document.body);
}

export function GameIcon({ src, small, icon: Icon }: { src?: string; small?: boolean; icon: LucideIcon }) {
  return <span className={`game-icon ${small ? 's' : ''}`}>{src ? <img src={src} alt="" /> : <Icon size={small ? 16 : 22} />}</span>;
}
