import fs from 'node:fs';
import path from 'node:path';

/** Small JSON file with atomic, debounced writes. */
export class JsonStore<T> {
  private timer: NodeJS.Timeout | null = null;
  data: T;

  constructor(private file: string, fallback: T, merge?: (raw: unknown, fallback: T) => T) {
    this.data = fallback;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.data = merge ? merge(raw, fallback) : raw;
    } catch (error) {
      // An unreadable file is kept aside so nothing is lost silently.
      if (fs.existsSync(file)) {
        console.error('Fichier illisible, copie conservée :', file, error);
        fs.copyFileSync(file, `${file}.bak`);
      }
    }
  }

  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 250);
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 2));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }
}

export function deepMerge<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object') return base;
  const out = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in out) || value === undefined) continue;
    const current = out[key];
    const isObject = current !== null && typeof current === 'object' && !Array.isArray(current);
    if (isObject) out[key] = deepMerge(current, value);
    else if (typeof value === typeof current && Array.isArray(value) === Array.isArray(current)) out[key] = value;
  }
  return out as T;
}
