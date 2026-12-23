import { useSyncExternalStore } from 'react';
import type { Api, DeepPartial, Events, Notice, Settings, SystemInfo } from '../shared/types';

interface Bridge {
  call: (name: string, ...args: unknown[]) => Promise<unknown>;
  on: (name: string, listener: (data: never) => void) => () => void;
}
const bridge = (window as unknown as { hc: Bridge }).hc;

export async function call<K extends keyof Api>(name: K, ...args: Parameters<Api[K]>): Promise<Awaited<ReturnType<Api[K]>>> {
  try {
    return (await bridge.call(name, ...args)) as Awaited<ReturnType<Api[K]>>;
  } catch (error) {
    const message = String((error as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    toast({ tone: 'error', title: 'Action impossible', body: message });
    throw new Error(message);
  }
}
/** For buttons: a failure is already shown as a notification. */
export const act = <K extends keyof Api>(name: K, ...args: Parameters<Api[K]>) => { call(name, ...args).catch(() => {}); };
export const on = <K extends keyof Events>(name: K, listener: (data: Events[K]) => void) => bridge.on(name, listener as (data: never) => void);

type Store = Pick<Events, 'state' | 'settings' | 'library' | 'jobs' | 'detections' | 'notices' | 'levels' | 'games' | 'apps' | 'update'> & { toasts: Notice[]; info: SystemInfo };
const data = { levels: { system: 0, mic: 0 }, toasts: [], apps: [] } as unknown as Store;
const listeners = new Set<() => void>();

function set<K extends keyof Store>(key: K, value: Store[K]) { data[key] = value; listeners.forEach((f) => f()); }
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** A component re-renders only when the slice it reads changes. */
export function useStore<K extends keyof Store>(key: K): Store[K] { return useSyncExternalStore(subscribe, () => data[key]); }

export function toast(notice: Omit<Notice, 'id' | 'at'>) {
  const full = { ...notice, id: crypto.randomUUID(), at: Date.now() };
  set('toasts', [...data.toasts, full].slice(-4));
  setTimeout(() => dismiss(full.id), notice.tone === 'error' ? 8000 : 4500);
}
export const dismiss = (id: string) => set('toasts', data.toasts.filter((t) => t.id !== id));

export const saveSettings = (patch: DeepPartial<Settings>) => act('settings:set', patch);
export const refreshInfo = () => call('system:info').then((info) => set('info', info), () => {});

export async function connect() {
  on('toast', (n) => toast(n));
  (['settings', 'library', 'jobs', 'detections', 'notices', 'levels', 'games', 'apps', 'update'] as const).forEach((key) => on(key, (value) => set(key, value as never)));
  on('state', (value) => set('state', { ...value }));
  on('library', () => void refreshInfo());
  const load = async <K extends keyof Store>(key: K, request: keyof Api) => set(key, (await bridge.call(request)) as Store[K]);
  await Promise.all([
    load('state', 'state:get'), load('settings', 'settings:get'), load('library', 'library:get'), load('jobs', 'jobs:get'),
    load('detections', 'detections:get'), load('notices', 'notices:get'), load('games', 'games:list'), load('apps', 'capture:apps'), load('update', 'update:get'), refreshInfo(),
  ]);
}

// ---- Formatting ----
export function clock(seconds: number, tenths = false) {
  const s = Math.max(0, tenths ? seconds : Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = tenths ? (Math.floor((s % 60) * 10) / 10).toFixed(1).padStart(4, '0') : String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}
export function bytes(n: number) {
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (n >= 1000 && i < 4) { n /= 1000; i++; }
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: n < 10 && i > 2 ? 1 : 0 })} ${units[i]}`;
}
export function ago(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return 'À l’instant';
  if (minutes < 60) return `Il y a ${minutes} min`;
  if (minutes < 1440) return `Il y a ${Math.floor(minutes / 60)} h`;
  return new Date(time).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}
export const media = (kind: 'video' | 'thumb' | 'strip', id: string) => `hc-media://${kind}/${id}`;
export const quality = (height: number) => (height ? `${height}p` : 'Source');
