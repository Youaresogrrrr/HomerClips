/** Text size and line breaks, shared by the editor preview and the export so both match. */
export function captionLayout(text: string, width: number, height: number) {
  const size = Math.max(8, Math.round(Math.min(height / 18, width / 14)));
  // 0.6 em is a safe average for bold Segoe UI, capitals included.
  const limit = Math.max(4, Math.floor((width * 0.92) / (size * 0.6)));
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r?\n/)) {
    let line = '';
    for (let word of paragraph.split(/\s+/)) {
      if (line && line.length + 1 + word.length > limit) { lines.push(line); line = ''; }
      while (word.length > limit) { lines.push(word.slice(0, limit)); word = word.slice(limit); }
      line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
  }
  return { size, lines };
}
