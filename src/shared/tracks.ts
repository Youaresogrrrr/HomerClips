import type { Settings } from './types.ts';

export interface TrackDef { id: string; name: string }
export const appId = (exe: string) => `app:${exe}`;

/** Sound sources to record, in the order of the tracks. */
export function audioLayout(audio: Settings['audio']): TrackDef[] {
  const list: TrackDef[] = [];
  if (audio.mode === 'all') list.push({ id: 'system', name: 'Son du PC' });
  if (audio.mode === 'apps') {
    if (audio.game.on) list.push({ id: 'game', name: 'Jeu' });
    for (const app of audio.apps.filter((a) => a.on).slice(0, 8)) list.push({ id: appId(app.exe), name: app.name });
  }
  // The microphone keeps its track even when muted: switching it on must not restart the capture.
  list.push({ id: 'mic', name: 'Micro' });
  if (audio.own.on) list.push({ id: 'own', name: 'HomerClips' });
  return list;
}

export function gainOf(id: string, audio: Settings['audio']): number {
  if (id === 'system') return audio.systemVolume;
  if (id === 'game') return audio.game.volume;
  if (id === 'mic') return audio.mic ? audio.micVolume : 0;
  if (id === 'own') return audio.own.volume;
  return audio.apps.find((a) => appId(a.exe) === id)?.volume ?? 1;
}
