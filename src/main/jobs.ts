import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { EditProject, ItemOrigin, Job, LibraryItem, Moment, ToolId } from '../shared/types';
import { captionLayout } from '../shared/caption';
import { audioMoments, editGraph, finalSize, highlights, outputDuration } from './analysis';
import { exportCodec, probe, readFfmpeg, runFfmpeg } from './ffmpeg';
import type { Library } from './library';

const LABELS: Record<ToolId, string> = {
  highlights: 'Moments forts', autoedit: 'Montage automatique', vertical: 'Format vertical', scenes: 'Détection de scènes', audio: 'Analyse du son',
};
const LEVEL_STEP = 0.1;

type Work = (job: Job, signal: AbortSignal) => Promise<void>;

/** Runs heavy work one task at a time, so a game in progress keeps its resources. */
export class Jobs extends EventEmitter {
  list: Job[] = [];
  private queue: { job: Job; work: Work }[] = [];
  private active: { id: string; abort: AbortController } | null = null;

  constructor(private library: Library, private folder: () => string) { super(); }

  private add(kind: Job['kind'], label: string, itemId: string, work: Work): Job {
    const job: Job = { id: randomUUID(), kind, label, itemId, status: 'queued', progress: 0 };
    this.list = [job, ...this.list].slice(0, 40);
    this.queue.push({ job, work });
    this.changed();
    void this.next();
    return { ...job };
  }

  private async next() {
    if (this.active) return;
    const task = this.queue.shift();
    if (!task) return;
    const abort = new AbortController();
    this.active = { id: task.job.id, abort };
    this.patch(task.job, { status: 'running' });
    try {
      await task.work(task.job, abort.signal);
      this.patch(task.job, { status: 'done', progress: 1 });
    } catch (error) {
      if (abort.signal.aborted) this.patch(task.job, { status: 'cancelled' });
      else this.patch(task.job, { status: 'error', error: error instanceof Error ? error.message : String(error) });
    }
    this.active = null;
    this.emit('finished', task.job);
    void this.next();
  }

  cancel(id: string) {
    if (this.active?.id === id) this.active.abort.abort();
    const waiting = this.queue.find((t) => t.job.id === id);
    if (waiting) { this.queue = this.queue.filter((t) => t !== waiting); this.patch(waiting.job, { status: 'cancelled' }); }
  }

  private patch(job: Job, change: Partial<Job>) { Object.assign(job, change); this.changed(); }
  private changed() { this.emit('changed', this.list); }

  export(project: EditProject) {
    const item = this.library.find(project.itemId);
    if (!project.segments.length) throw new Error('La timeline est vide.');
    if (project.trackVolumes.length && project.trackVolumes.length !== item.tracks?.length) throw new Error('Les pistes audio ne correspondent pas à cette vidéo.');
    for (const s of project.segments) if (!(s.end > s.start && s.start >= 0 && s.speed >= 0.25 && s.speed <= 4)) throw new Error('Un segment de la timeline n’est pas valide.');
    return this.add('export', `Export de « ${project.name} »`, item.id, (job, signal) => this.render(job, signal, project, 'edit'));
  }

  cut(itemId: string, moment: Moment) {
    const item = this.library.find(itemId);
    const from = Math.max(0, moment.start - (moment.end - moment.start < 5 ? 5 : 0));
    const to = Math.min(item.duration, moment.end + (moment.end - moment.start < 5 ? 3 : 0));
    return this.add('export', `Clip tiré de « ${item.name} »`, itemId, (job, signal) =>
      this.render(job, signal, this.project(item, [{ start: from, end: to, score: 0, reason: '' }], `${item.name} – extrait`), 'analysis'));
  }

  tool(tool: ToolId, itemId: string) {
    const item = this.library.find(itemId);
    return this.add(tool, LABELS[tool], itemId, async (job, signal) => {
      if (tool === 'vertical') return this.render(job, signal, { ...this.project(item, [{ start: 0, end: item.duration, score: 0, reason: '' }], `${item.name} – vertical`), format: 'vertical-blur' }, 'analysis');
      if (tool === 'audio') return this.patch(job, { moments: audioMoments(await this.levels(item), LEVEL_STEP) });
      if (tool === 'scenes') return this.patch(job, { moments: await this.scenes(job, item, signal, 1) });

      const audio = audioMoments(await this.levels(item), LEVEL_STEP, 65);
      const cuts = await this.scenes(job, item, signal, tool === 'autoedit' ? 0.5 : 0.95);
      const best = highlights(audio, cuts, item.duration, tool === 'autoedit' ? 6 : 5, tool === 'autoedit' ? 6 : 10);
      if (!best.length) throw new Error('Aucun moment fort trouvé : le son de cette vidéo reste trop régulier.');
      this.patch(job, { moments: best });
      if (tool === 'autoedit') await this.render(job, signal, this.project(item, best, `${item.name} – montage`), 'analysis', 0.5);
    });
  }

  private project(item: LibraryItem, moments: Moment[], name: string): EditProject {
    return { itemId: item.id, name, segments: moments.map((m) => ({ start: m.start, end: m.end, speed: 1 })), volume: 1, trackVolumes: [], format: 'source', focusX: 0.5, text: '', textPosition: 'bottom' };
  }

  private async levels(item: LibraryItem): Promise<number[]> {
    if (!(await probe(item.file)).hasAudio) throw new Error('Cette vidéo n’a pas de son.');
    const pcm = await readFfmpeg(['-i', item.file, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
    const size = 8000 * LEVEL_STEP;
    return Array.from({ length: Math.floor(samples.length / size) }, (_, i) => {
      let sum = 0;
      for (let j = i * size; j < (i + 1) * size; j++) sum += (samples[j] / 32768) ** 2;
      return Math.sqrt(sum / size);
    });
  }

  private async scenes(job: Job, item: LibraryItem, signal: AbortSignal, share: number): Promise<Moment[]> {
    const cuts: Moment[] = [];
    let time = 0;
    await runFfmpeg(['-v', 'info', '-i', item.file, '-an', '-vf', "fps=10,scale=320:-2,select='gt(scene,0.25)',metadata=print", '-f', 'null', '-'], {
      signal, duration: item.duration,
      onProgress: (p) => this.patch(job, { progress: p * share }),
      onLine: (line) => {
        const at = line.match(/pts_time:([\d.]+)/);
        if (at) time = Number(at[1]);
        const score = line.match(/scene_score=([\d.]+)/);
        if (score) cuts.push({ start: time, end: Math.min(item.duration, time + 0.1), score: Number(score[1]) * 100, reason: 'Changement de plan' });
      },
    });
    return cuts;
  }

  private async render(job: Job, signal: AbortSignal, project: EditProject, origin: ItemOrigin, base = 0) {
    const item = this.library.find(project.itemId);
    const media = await probe(item.file);
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'homerclips-'));
    const target = this.library.newPath(this.folder(), 'clip', project.name);
    try {
      const text = project.text.trim();
      if (text) {
        const size = finalSize(project.format, media);
        // Copied next to the job: Windows paths cannot be written safely inside a filter.
        fs.writeFileSync(path.join(work, 'text.txt'), captionLayout(text, size.width, size.height).lines.join('\n'));
        fs.copyFileSync(path.join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts', 'segoeuib.ttf'), path.join(work, 'font.ttf'));
      }
      await runFfmpeg([
        '-v', 'error', '-i', item.file, '-filter_complex', editGraph(project, media, text ? 'text.txt' : null),
        '-map', '[v]', ...(media.hasAudio ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '192k'] : []), ...(await exportCodec()), '-movflags', '+faststart', target,
      ], { cwd: work, signal, duration: outputDuration(project.segments), onProgress: (p) => this.patch(job, { progress: base + p * (1 - base) }) });
      const added = await this.library.add(target, { type: 'clip', origin, game: item.game, name: project.name });
      this.patch(job, { outputIds: [...(job.outputIds ?? []), added.id] });
    } catch (error) {
      fs.rmSync(target, { force: true }); // Never leave a truncated video behind.
      throw error;
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  }
}
