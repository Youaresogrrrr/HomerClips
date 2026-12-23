import net from 'node:net';
import { RATE, SOUND_DELAY_MS, syncFrames } from './segments';

const RING = RATE * 3;
const DELAY = (RATE * SOUND_DELAY_MS) / 1000;
const TICK_MS = 20;

/** One source placed on the wall clock. Frame 0 is the start of the capture. */
class Source {
  private ring = new Float32Array(RING * 2);
  private position = 0;
  private aligned = false;
  private offSince = 0;
  private last = 0;

  push(pcm: Float32Array, now: number, clock: number, read: number) {
    const frames = pcm.length >> 1;
    if (now - this.last > 400) this.aligned = false;
    this.last = now;
    const { silence, drop } = syncFrames(this.position, clock, frames, this.aligned, RATE * 0.06);
    if (!silence && !drop) this.offSince = 0;
    // One late packet is normal; only a lasting shift means the source really moved.
    else if (!this.aligned || (this.offSince && now - this.offSince > 500)) { this.position = Math.round(clock - frames); this.offSince = 0; } else this.offSince ||= now;
    this.aligned = true;
    for (let i = 0; i < frames; i++) {
      const at = this.position + i;
      if (at < read) continue;
      const slot = (at % RING) * 2;
      this.ring[slot] = pcm[i * 2];
      this.ring[slot + 1] = pcm[i * 2 + 1];
    }
    this.position += frames;
  }

  /** Adds the source to the output, then clears what was read. */
  take(from: number, frames: number, gain: number, out: Float32Array, channels: number, track: number) {
    for (let i = 0; i < frames; i++) {
      const slot = ((from + i) % RING) * 2;
      const left = this.ring[slot] * gain;
      const right = this.ring[slot + 1] * gain;
      this.ring[slot] = this.ring[slot + 1] = 0;
      const at = i * channels;
      out[at] += left; out[at + 1] += right;
      if (track) { out[at + track * 2] = left; out[at + track * 2 + 1] = right; }
    }
  }
}

/**
 * Mixes live sources and hands them to FFmpeg through one named pipe. Channels 1-2
 * hold the complete mix; with separate tracks, each source follows on its own pair.
 */
export class AudioMixer {
  readonly path = `\\\\.\\pipe\\homerclips-audio-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  readonly channels: number;
  private sources: Map<string, Source>;
  private server: net.Server;
  private socket: net.Socket | null = null;
  private written = 0;
  private timer: NodeJS.Timeout;

  constructor(private origin: number, private ids: string[], separate: boolean, private gain: (id: string) => number) {
    this.channels = separate ? 2 + ids.length * 2 : 2;
    this.sources = new Map(ids.map((id) => [id, new Source()]));
    this.server = net.createServer((socket) => {
      if (this.socket) { socket.destroy(); return; }
      this.socket = socket;
      socket.on('error', () => { /* FFmpeg closed first: normal at the end. */ });
      socket.on('close', () => { this.socket = null; });
    });
    this.timer = setInterval(() => this.flow(), TICK_MS);
  }

  listen() {
    return new Promise<void>((resolve, reject) => { this.server.once('error', reject); this.server.listen(this.path, resolve); });
  }

  private clock() { return ((Date.now() - this.origin) / 1000) * RATE; }

  push(id: string, pcm: Float32Array) { this.sources.get(id)?.push(pcm, Date.now(), this.clock(), this.written); }

  private flow() {
    if (!this.socket) return;
    const target = Math.floor(this.clock() - DELAY);
    while (this.written < target) {
      const frames = Math.min(target - this.written, RATE / 10);
      const out = new Float32Array(frames * this.channels);
      this.ids.forEach((id, i) => this.sources.get(id)!.take(this.written, frames, this.gain(id), out, this.channels, this.channels > 2 ? i + 1 : 0));
      for (let i = 0; i < out.length; i++) if (out[i] > 1) out[i] = 1; else if (out[i] < -1) out[i] = -1;
      this.socket.write(Buffer.from(out.buffer));
      this.written += frames;
    }
  }

  close() {
    clearInterval(this.timer);
    this.socket?.destroy();
    this.server.close();
  }
}
