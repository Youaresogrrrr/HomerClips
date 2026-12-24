export interface Segment { file: string; from: number; to: number; key: string; label: string; tracks: string[]; hevc: boolean }

/** Segments overlapping a period, limited to the most recent run that can be joined without re-encoding. */
export function pickSegments(all: Segment[], from: number, to: number): Segment[] {
  const hits = all.filter((s) => s.to > from && s.from < to);
  const key = hits.at(-1)?.key;
  let first = hits.length;
  while (first > 0 && hits[first - 1].key === key) first--;
  return hits.slice(first);
}

/** Consecutive groups of segments that share the same picture format. */
export function groupSegments(all: Segment[]): Segment[][] {
  const groups: Segment[][] = [];
  for (const segment of all) {
    const last = groups.at(-1);
    if (last && last[0].key === segment.key) last.push(segment); else groups.push([segment]);
  }
  return groups;
}

/**
 * List for FFmpeg's concat reader. Neighbouring pieces of one capture are read as a single
 * file, 60 at a time: a long recording has thousands of them and opening each is slow.
 */
export function joinList(files: string[]) {
  const session = (file: string) => file.replace(/-\d+\.ts$/, '');
  const packs: string[][] = [];
  for (const file of files.map((f) => f.replaceAll('\\', '/'))) {
    const last = packs.at(-1);
    if (last && last.length < 60 && session(last[0]) === session(file)) last.push(file); else packs.push([file]);
  }
  return packs.map((pack) => `file 'concat:${pack.join('|').replaceAll("'", "'\\''")}'`).join('\n');
}

export const bufferedSeconds = (all: Segment[], from: number, to: number) =>
  pickSegments(all, from, to).reduce((sum, s) => sum + (s.to - s.from) / 1000, 0);

/** Output size: keeps the ratio, never enlarges, always even. */
export function outputSize(width: number, height: number, target: number) {
  const ratio = target && height > target ? target / height : 1;
  const even = (n: number) => Math.max(2, Math.floor((n * ratio) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export const RATE = 48000;

/** Sound is written this long after it was heard, so every source has time to arrive. */
export const SOUND_DELAY_MS = 180;

/**
 * FFmpeg holds the picture back whenever sound is behind it, and reads sound in packets of
 * 85 ms: the picture would then move only once per packet. During the capture it is labelled
 * earlier than sound by several packets, and joining puts the shift back. Measured at 144 images
 * per second: a margin of 120 ms repeats up to 3 images out of 4, 220 ms and more repeats none.
 */
export const PICTURE_SHIFT_MS = SOUND_DELAY_MS + 420;

/** How many frames of silence to insert, or how many incoming frames to drop, to stay on the wall clock. */
export function syncFrames(written: number, expectedEnd: number, incoming: number, aligned: boolean, tolerance = RATE * 0.15) {
  const gap = Math.round(expectedEnd - incoming - written);
  if (!aligned) return gap >= 0 ? { silence: gap, drop: 0 } : { silence: 0, drop: Math.min(incoming, -gap) };
  if (gap > tolerance) return { silence: gap, drop: 0 };
  if (gap < -tolerance) return { silence: 0, drop: Math.min(incoming, -gap) };
  return { silence: 0, drop: 0 };
}
