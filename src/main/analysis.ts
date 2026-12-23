// Pure signal analysis shared by live Auto Clipping and the analysis tools.
import { captionLayout } from '../shared/caption.ts';
import type { EditFormat, EditProject, Moment } from '../shared/types.ts';

export const toDb = (rms: number) => 20 * Math.log10(Math.max(rms, 1e-6));

/** Sensitivity 0..100 to the rise, in dB, needed above the ambient level. */
export const thresholdFor = (sensitivity: number) => 20 - (sensitivity / 100) * 14;

/** Detects sudden loud events against a slowly moving ambient level. */
export class PeakDetector {
  private ambient: number | null = null;
  private loud = 0;
  private quietUntil = 0;
  private samples = 0;

  /** Feed one level every ~100 ms. Returns the rise in dB when an event starts. */
  push(rms: number, now: number, sensitivity: number, cooldownMs: number): number | null {
    const db = toDb(rms);
    this.ambient ??= db;
    const rise = db - Math.max(this.ambient, -60);
    // Ambient follows drops quickly and rises slowly, so one event does not mask the next.
    this.ambient += (db - this.ambient) * (db < this.ambient ? 0.05 : 0.01);
    this.samples++;
    if (this.samples < 50) return null;
    this.loud = rise >= thresholdFor(sensitivity) && db > -32 ? this.loud + 1 : 0;
    if (this.loud < 2 || now < this.quietUntil) return null;
    this.quietUntil = now + cooldownMs;
    this.loud = 0;
    return rise;
  }
}

/** Loud moments of a finished video, from one level every `step` seconds. */
export function audioMoments(levels: number[], step: number, sensitivity = 50): Moment[] {
  if (!levels.length) return [];
  const db = levels.map(toDb);
  const median = [...db].sort((a, b) => a - b)[Math.floor(db.length / 2)];
  const floor = Math.max(median, -60) + thresholdFor(sensitivity) * 0.6;
  const moments: Moment[] = [];
  db.forEach((value, i) => {
    if (value < floor || value < -40) return;
    const last = moments.at(-1);
    const at = i * step;
    const score = value - median;
    if (last && at - last.end < 1.5) { last.end = at + step; last.score = Math.max(last.score, score); }
    else moments.push({ start: at, end: at + step, score, reason: 'Pic sonore' });
  });
  return moments;
}

/** Combines loud moments and picture changes, then keeps the best windows in time order. */
export function highlights(audio: Moment[], cuts: Moment[], duration: number, count: number, length = 10): Moment[] {
  const scored = audio.map((m) => {
    const nearby = cuts.filter((c) => c.start > m.start - 4 && c.start < m.end + 4).length;
    const middle = (m.start + m.end) / 2;
    const span = Math.min(duration, Math.max(length, m.end - m.start + 5));
    const start = Math.max(0, Math.min(middle - span * 0.6, duration - span));
    return { start, end: start + span, score: m.score + Math.min(nearby, 4) * 2, reason: nearby ? 'Pic sonore et action à l’image' : 'Pic sonore' };
  }).sort((a, b) => b.score - a.score);
  const kept: Moment[] = [];
  for (const m of scored) {
    if (kept.length >= count) break;
    if (kept.every((k) => m.end <= k.start || m.start >= k.end)) kept.push(m);
  }
  return kept.sort((a, b) => a.start - b.start);
}

export const outputDuration = (segments: EditProject['segments']) => segments.reduce((sum, s) => sum + (s.end - s.start) / s.speed, 0);

/** Filter that gives the picture its final shape. */
export function formatFilter(format: EditFormat, focusX: number, width: number, height: number): string {
  const even = (n: number) => Math.floor(n / 2) * 2;
  if (format === 'source') return 'null';
  if (format === 'vertical-blur') return 'split[bg][fg];[bg]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,gblur=sigma=12,scale=1080:1920[b];[fg]scale=1080:1920:force_original_aspect_ratio=decrease[f];[b][f]overlay=(W-w)/2:(H-h)/2';
  const ratio = format === 'square' ? 1 : 9 / 16;
  const cw = even(Math.min(width, height * ratio));
  const ch = even(Math.min(height, width / ratio));
  const x = Math.round(Math.min(Math.max(focusX * width - cw / 2, 0), width - cw));
  const target = format === 'square' ? '1080:1080' : '1080:1920';
  return `crop=${cw}:${ch}:${x}:${Math.round((height - ch) / 2)},scale=${target}:flags=lanczos`;
}

/** Size of the exported picture. */
export function finalSize(format: EditFormat, media: { width: number; height: number }) {
  if (format === 'source') return { width: media.width, height: media.height };
  return { width: 1080, height: format === 'square' ? 1080 : 1920 };
}

/** Full filter graph of an edit. `textFile` is relative to the working directory. */
export function editGraph(project: EditProject, media: { width: number; height: number; fps: number; hasAudio: boolean }, textFile: string | null): string {
  const parts: string[] = [];
  // Untouched tracks are already in the mix; otherwise the mix is rebuilt from them.
  const remix = media.hasAudio && project.trackVolumes.some((v) => v !== 1);
  if (media.hasAudio) {
    const count = project.segments.length;
    const split = `asplit=${count}${project.segments.map((_, i) => `[m${i}]`).join('')}`;
    if (remix) parts.push(...project.trackVolumes.map((v, i) => `[0:a:${i + 1}]volume=${v.toFixed(2)}[t${i}]`), `${project.trackVolumes.map((_, i) => `[t${i}]`).join('')}amix=inputs=${project.trackVolumes.length}:normalize=0,${split}`);
    else parts.push(`[0:a:0]${split}`);
  }
  const inputs: string[] = [];
  project.segments.forEach((s, i) => {
    parts.push(`[0:v]trim=${s.start.toFixed(3)}:${s.end.toFixed(3)},setpts=(PTS-STARTPTS)/${s.speed},fps=${media.fps || 60}[v${i}]`);
    inputs.push(`[v${i}]`);
    if (media.hasAudio) {
      parts.push(`[m${i}]atrim=${s.start.toFixed(3)}:${s.end.toFixed(3)},asetpts=PTS-STARTPTS,${tempo(s.speed)}volume=${project.volume.toFixed(2)}[a${i}]`);
      inputs.push(`[a${i}]`);
    }
  });
  parts.push(`${inputs.join('')}concat=n=${project.segments.length}:v=1:a=${media.hasAudio ? 1 : 0}[cv]${media.hasAudio ? '[a]' : ''}`);
  const out = finalSize(project.format, media);
  const { size } = captionLayout(project.text, out.width, out.height);
  const y = { top: 'h*0.08', middle: '(h-text_h)/2', bottom: 'h*0.88-text_h' }[project.textPosition];
  const text = textFile ? `,drawtext=fontfile=font.ttf:textfile=${textFile}:expansion=none:text_align=C:fontsize=${size}:fontcolor=white:borderw=${Math.max(2, Math.round(size / 16))}:bordercolor=black@0.85:x=(w-text_w)/2:y=${y}` : '';
  parts.push(`[cv]${formatFilter(project.format, project.focusX, media.width, media.height)}${text},setsar=1[v]`);
  return parts.join(';');
}

/** atempo accepts 0.5 to 2 with good quality, so wider speeds are chained. */
function tempo(speed: number): string {
  let out = '';
  let left = speed;
  while (left < 0.5) { out += 'atempo=0.5,'; left /= 0.5; }
  while (left > 2) { out += 'atempo=2,'; left /= 2; }
  return left === 1 ? out : `${out}atempo=${left},`;
}
