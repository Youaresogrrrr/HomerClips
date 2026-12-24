import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import type { ItemOrigin, ItemType, LibraryItem } from '../shared/types';
import { probe, readFfmpeg, runFfmpeg } from './ffmpeg';
import { JsonStore } from './store';

export const safeName = (name: string) => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim() || 'Clip';

export class Library extends EventEmitter {
  private store = new JsonStore<LibraryItem[]>(path.join(app.getPath('userData'), 'library.json'), []);
  private cache = path.join(app.getPath('userData'), 'previews');

  constructor() {
    super();
    fs.mkdirSync(this.cache, { recursive: true });
  }

  /** Files removed outside HomerClips disappear from the list; an unplugged drive keeps its entries. */
  verify() {
    const before = this.store.data.length;
    this.store.data = this.store.data.filter((i) => fs.existsSync(i.file) || !fs.existsSync(path.dirname(i.file)));
    if (this.store.data.length !== before) this.changed();
  }

  get items() { return this.store.data; }
  find(id: string) {
    const item = this.store.data.find((i) => i.id === id);
    if (!item) throw new Error('Cette vidéo n’est plus dans la bibliothèque.');
    return item;
  }

  thumb(id: string) { return path.join(this.cache, `${this.find(id).id}.jpg`); }
  strip(id: string) { return path.join(this.cache, `${this.find(id).id}-strip.jpg`); }

  track(id: string, index: number) { return path.join(this.cache, `${this.find(id).id}-track${Math.trunc(index)}.m4a`); }

  /** Browsers play a single track, so the editor gets each one as a small sound file. */
  async makeTracks(id: string) {
    const item = this.find(id);
    const missing = (item.tracks ?? []).map((_, i) => i).filter((i) => !fs.existsSync(this.track(id, i)));
    if (missing.length) await runFfmpeg(['-v', 'error', '-i', item.file, ...missing.flatMap((i) => ['-map', `0:a:${i + 1}`, '-c', 'copy', this.track(id, i)])]);
    return (item.tracks ?? []).map((_, i) => `hc-media://track${i}/${id}`);
  }

  /** Free path such as "Fortnite 2026-12-23 18.04.11.mp4". */
  newPath(folder: string, type: ItemType, title: string) {
    const dir = path.join(folder, type === 'clip' ? 'Clips' : 'Enregistrements');
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    const stem = `${safeName(title)} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
    let file = path.join(dir, `${stem}.mp4`);
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${stem} (${n}).mp4`);
    return file;
  }

  async add(file: string, info: { type: ItemType; origin: ItemOrigin; game: string; name?: string; tracks?: string[] }): Promise<LibraryItem> {
    const media = await probe(file);
    const item: LibraryItem = {
      id: randomUUID(), file, type: info.type, origin: info.origin, game: info.game, name: info.name ?? info.game,
      createdAt: Date.now(), size: fs.statSync(file).size, favorite: false, tracks: info.tracks?.length ? info.tracks : undefined,
      duration: media.duration, width: media.width, height: media.height, fps: media.fps,
    };
    await runFfmpeg(['-v', 'error', '-ss', String(media.duration * 0.6), '-i', file, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '4', path.join(this.cache, `${item.id}.jpg`)])
      .catch((error) => console.error('Miniature :', error));
    this.store.data = [item, ...this.store.data];
    this.changed();
    return item;
  }

  update(id: string, patch: { name?: string; favorite?: boolean }) {
    this.find(id);
    this.store.data = this.store.data.map((i) => (i.id === id ? { ...i, name: patch.name?.trim() || i.name, favorite: patch.favorite ?? i.favorite } : i));
    this.changed();
  }

  /** Videos go to the Windows recycle bin, so a mistake can be undone. */
  async remove(ids: string[]) {
    for (const id of ids) {
      const item = this.find(id);
      if (fs.existsSync(item.file)) await shell.trashItem(item.file);
      fs.rmSync(this.thumb(id), { force: true });
      fs.rmSync(this.strip(id), { force: true });
      (item.tracks ?? []).forEach((_, i) => fs.rmSync(this.track(id, i), { force: true }));
      this.store.data = this.store.data.filter((i) => i.id !== id);
    }
    this.changed();
  }

  /** One row of 20 frames for the editor timeline. */
  async makeStrip(id: string) {
    const item = this.find(id);
    const file = this.strip(id);
    if (!fs.existsSync(file)) {
      const count = 20;
      const frames = await Promise.all(Array.from({ length: count }, (_, i) => readFfmpeg(['-ss', String((item.duration * (i + 0.5)) / count), '-i', item.file, '-frames:v', '1', '-vf', 'scale=160:90:force_original_aspect_ratio=increase,crop=160:90', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])));
      const valid = frames.map((f) => (f.length === 160 * 90 * 3 ? f : Buffer.alloc(160 * 90 * 3)));
      const raw = `${file}.rgb`;
      fs.writeFileSync(raw, Buffer.concat(valid));
      try {
        await runFfmpeg(['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '160x90', '-r', '1', '-i', raw, '-vf', `tile=${count}x1`, '-frames:v', '1', '-q:v', '5', file]);
      } finally { fs.rmSync(raw, { force: true }); }
    }
    return `hc-media://strip/${id}`;
  }

  async waveform(id: string, track = 0, points = 1200): Promise<number[]> {
    const item = this.find(id);
    if (!(await probe(item.file)).hasAudio) return [];
    const pcm = await readFfmpeg(['-i', item.file, '-map', `0:a:${Math.trunc(track)}`, '-ac', '1', '-ar', '4000', '-f', 's16le', '-']);
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
    const step = Math.max(1, samples.length / points);
    return Array.from({ length: Math.min(points, samples.length) }, (_, i) => {
      let peak = 0;
      for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) peak = Math.max(peak, Math.abs(samples[j]));
      return peak / 32768;
    });
  }

  private changed() { this.store.save(); this.emit('changed', this.store.data); }
  flush() { this.store.flush(); }
}
