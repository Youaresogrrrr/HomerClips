import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { app } from 'electron';
import { pickEncoder } from '../shared/quality';
import type { EncoderId, Settings } from '../shared/types';

const dir = () => (app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg') : path.join(app.getAppPath(), 'vendor', 'ffmpeg'));
export const ffmpegPath = () => path.join(dir(), 'ffmpeg.exe');
export const ffprobePath = () => path.join(dir(), 'ffprobe.exe');

export interface RunOptions {
  cwd?: string;
  signal?: AbortSignal;
  /** Output length in seconds, needed to report progress. */
  duration?: number;
  onProgress?: (ratio: number) => void;
  onLine?: (line: string) => void;
}

/** Runs FFmpeg to the end. Lines printed on stderr go to onLine. */
export function runFfmpeg(args: string[], options: RunOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', '-nostats', '-y', '-progress', 'pipe:1', ...args], {
      cwd: options.cwd, windowsHide: true, signal: options.signal, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const tail: string[] = [];
    let rest = '';
    child.stdout.on('data', (chunk) => {
      const time = [...String(chunk).matchAll(/out_time_us=(\d+)/g)].at(-1);
      if (time && options.duration) options.onProgress?.(Math.min(0.99, Number(time[1]) / 1e6 / options.duration));
    });
    child.stderr.on('data', (chunk) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop()!;
      for (const line of lines) { options.onLine?.(line); tail.push(line); if (tail.length > 12) tail.shift(); }
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error([...tail, rest].filter(Boolean).slice(-3).join(' ') || `FFmpeg a échoué (${code})`))));
  });
}

/** Raw bytes written by FFmpeg on its standard output. */
export function readFfmpeg(args: string[], maxBuffer = 512e6): Promise<Buffer> {
  return new Promise((resolve, reject) => execFile(ffmpegPath(), ['-hide_banner', '-v', 'error', '-nostdin', ...args], { encoding: 'buffer', maxBuffer, windowsHide: true },
    (error, stdout) => (error ? reject(error) : resolve(stdout))));
}

export interface Probe { duration: number; width: number; height: number; fps: number; hasAudio: boolean }

export function probe(file: string): Promise<Probe> {
  return new Promise((resolve, reject) => execFile(ffprobePath(), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { windowsHide: true, maxBuffer: 16e6 }, (error, out) => {
    if (error) return reject(error);
    const data = JSON.parse(out);
    const video = data.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    if (!video) return reject(new Error('Aucune image dans ce fichier.'));
    const [n, d] = String(video.avg_frame_rate).split('/').map(Number);
    resolve({
      duration: Number(data.format.duration) || 0, width: video.width, height: video.height,
      fps: Math.round(n / (d || 1)) || 0, hasAudio: data.streams.some((s: { codec_type: string }) => s.codec_type === 'audio'),
    });
  }));
}

let encoders: Promise<EncoderId[]> | null = null;

/** Encoders that really work on this PC, best first. Each one encodes a few frames. */
export function availableEncoders(): Promise<EncoderId[]> {
  const all: EncoderId[] = ['h264_nvenc', 'hevc_nvenc', 'h264_amf', 'hevc_amf', 'h264_qsv', 'hevc_qsv', 'libx264', 'libx265'];
  encoders ??= Promise.all(all.map((id) => readFfmpeg(['-f', 'lavfi', '-i', 'color=black:s=640x360:r=30', '-frames:v', '5', '-pix_fmt', id.endsWith('qsv') ? 'nv12' : 'yuv420p', '-c:v', id, '-f', 'null', '-'])
    .then(() => id, () => null))).then((ids) => ids.filter((id) => id !== null));
  return encoders;
}

export const resolveEncoder = async (video: Pick<Settings['video'], 'device' | 'gpu' | 'codec'>) => pickEncoder(await availableEncoders(), video);

/** Quality-based settings for exports. */
export async function exportCodec(): Promise<string[]> {
  const id = await resolveEncoder({ device: 'gpu', gpu: 'auto', codec: 'h264' });
  const common = ['-pix_fmt', id === 'h264_qsv' ? 'nv12' : 'yuv420p', '-c:v', id];
  if (id === 'h264_nvenc') return [...common, '-preset', 'p5', '-rc', 'vbr', '-cq', '18', '-b:v', '0'];
  if (id === 'h264_amf') return [...common, '-quality', 'quality', '-rc', 'cqp', '-qp_i', '18', '-qp_p', '20'];
  if (id === 'h264_qsv') return [...common, '-global_quality', '21'];
  return [...common, '-preset', 'veryfast', '-crf', '18'];
}
