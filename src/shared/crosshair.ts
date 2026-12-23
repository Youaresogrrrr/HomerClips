/** Crosshair drawing, shared by the page and the window shown over the game. All sizes are screen pixels. */
export interface Crosshair {
  id: string; name: string;
  color: string; opacity: number; /** Black border, in pixels. */ outline: number;
  top: boolean; right: boolean; bottom: boolean; left: boolean;
  length: number; thickness: number; gap: number; angle: number;
  /** 0 hides the part. */
  dot: number; square: boolean; ring: number; ringWidth: number; chevron: number;
  /** Hand drawing: one character per cell, row by row. Empty when the crosshair is made of shapes. */
  pixels: string; pixelSize: number;
}
export type CrosshairGroup = 'Points' | 'Croix' | 'Croix en X' | 'Croix en T' | 'Cercles' | 'Flèches' | 'Dessins';

/** Half the size of the overlay window. Every crosshair fits inside. */
export const HALF = 128;
export const GRID = 25;

const BASE: Omit<Crosshair, 'id' | 'name'> = {
  color: '#00ff66', opacity: 1, outline: 1, top: false, right: false, bottom: false, left: false,
  length: 6, thickness: 2, gap: 4, angle: 0, dot: 0, square: false, ring: 0, ringWidth: 2, chevron: 0, pixels: '', pixelSize: 2,
};
const PLUS = { top: true, right: true, bottom: true, left: true };
const TEE = { ...PLUS, top: false };
const X = { ...PLUS, angle: 45 };

/** Centres a small drawing in the grid. */
function art(...rows: string[]) {
  const y0 = Math.floor((GRID - rows.length) / 2);
  const x0 = Math.floor((GRID - rows[0].length) / 2);
  return Array.from({ length: GRID * GRID }, (_, i) => (rows[Math.floor(i / GRID) - y0]?.[(i % GRID) - x0] === '#' ? '1' : '0')).join('');
}

const LIST: [CrosshairGroup, string, Partial<Crosshair>][] = [
  ['Points', 'Point fin', { dot: 2 }],
  ['Points', 'Point', { dot: 4 }],
  ['Points', 'Point rouge', { dot: 5, color: '#ff3030' }],
  ['Points', 'Gros point', { dot: 8, color: '#00e5ff' }],
  ['Points', 'Pixel blanc', { dot: 3, square: true, color: '#ffffff' }],
  ['Points', 'Carré jaune', { dot: 6, square: true, color: '#ffd400' }],
  ['Points', 'Point discret', { dot: 4, color: '#ffffff', opacity: 0.55, outline: 0 }],

  ['Croix', 'Classique', { ...PLUS }],
  ['Croix', 'Compacte', { ...PLUS, length: 4, gap: 2 }],
  ['Croix', 'Précise', { ...PLUS, length: 5, gap: 3, thickness: 1, color: '#00e5ff' }],
  ['Croix', 'Pleine', { ...PLUS, length: 8, gap: 0, color: '#ffffff' }],
  ['Croix', 'Croix et point', { ...PLUS, length: 6, gap: 5, dot: 2 }],
  ['Croix', 'Large', { ...PLUS, length: 12, gap: 8, color: '#ffd400' }],
  ['Croix', 'Épaisse', { ...PLUS, length: 7, gap: 4, thickness: 4, color: '#ff4fd8' }],
  ['Croix', 'Ouverte', { ...PLUS, length: 5, gap: 14, color: '#ffffff' }],
  ['Croix', 'Grande lunette', { ...PLUS, length: 60, gap: 10, thickness: 1, dot: 2, color: '#ff3030', outline: 0 }],
  ['Croix', 'Horizontale', { left: true, right: true, length: 10, gap: 5, dot: 2, color: '#00e5ff' }],
  ['Croix', 'Verticale', { top: true, bottom: true, length: 10, gap: 5, dot: 2, color: '#ffd400' }],

  ['Croix en X', 'X simple', { ...X }],
  ['Croix en X', 'X serré', { ...X, length: 6, gap: 0, color: '#ff3030' }],
  ['Croix en X', 'X et point', { ...X, length: 6, gap: 5, dot: 3, color: '#ffffff' }],
  ['Croix en X', 'Impact', { ...X, length: 9, gap: 7, thickness: 3, color: '#ffffff' }],
  ['Croix en X', 'X large', { ...X, length: 12, gap: 10, color: '#ff4fd8' }],

  ['Croix en T', 'T classique', { ...TEE }],
  ['Croix en T', 'T et point', { ...TEE, gap: 5, dot: 2, color: '#00e5ff' }],
  ['Croix en T', 'T long', { ...TEE, length: 14, gap: 6, color: '#ffffff' }],
  ['Croix en T', 'T plein', { ...TEE, length: 8, gap: 0, color: '#ffd400' }],
  ['Croix en T', 'Trépied', { ...TEE, left: false, right: false, bottom: true, length: 12, gap: 4, dot: 4, color: '#ff8a1f' }],

  ['Cercles', 'Anneau', { ring: 10 }],
  ['Cercles', 'Anneau et point', { ring: 12, dot: 3, color: '#ff3030' }],
  ['Cercles', 'Petit anneau', { ring: 5, color: '#ffffff' }],
  ['Cercles', 'Grand cercle', { ring: 28, dot: 2, color: '#00e5ff' }],
  ['Cercles', 'Fusil à pompe', { ring: 40, ringWidth: 3, dot: 4, color: '#ffffff', opacity: 0.8 }],
  ['Cercles', 'Cercle et croix', { ...PLUS, ring: 14, length: 6, gap: 14, color: '#ffd400' }],
  ['Cercles', 'Radar', { ...PLUS, ring: 16, length: 12, gap: 4, thickness: 1, ringWidth: 1, dot: 2 }],
  ['Cercles', 'Cible', { ring: 18, ringWidth: 2, dot: 10, color: '#ff4fd8' }],

  ['Flèches', 'Chevron', { chevron: 8 }],
  ['Flèches', 'Chevron rouge', { chevron: 12, thickness: 3, color: '#ff3030' }],
  ['Flèches', 'Chevron et pied', { chevron: 8, bottom: true, gap: 12, length: 12, color: '#ffd400' }],
  ['Flèches', 'Chevron cerclé', { chevron: 7, ring: 18, color: '#00e5ff' }],
  ['Flèches', 'Grande pointe', { chevron: 18, dot: 0, color: '#ffffff' }],

  ['Dessins', 'Cœur', { color: '#ff3b5c', pixels: art('.##.##.', '#######', '#######', '.#####.', '..###..', '...#...') }],
  ['Dessins', 'Sourire', { color: '#ffd400', pixels: art('..#####..', '.#.....#.', '#..#.#..#', '#..#.#..#', '#.......#', '#.#...#.#', '#..###..#', '.#.....#.', '..#####..') }],
  ['Dessins', 'Étoile', { color: '#ffd400', pixels: art('....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..##.##..', '.##...##.', '.#.....#.') }],
  ['Dessins', 'Crochets', { color: '#ffffff', pixels: art('###...###', '#.......#', '#.......#', '.........', '....#....', '.........', '#.......#', '#.......#', '###...###') }],
  ['Dessins', 'Losange', { color: '#00e5ff', pixels: art('....#....', '...#.#...', '..#...#..', '.#.....#.', '#...#...#', '.#.....#.', '..#...#..', '...#.#...', '....#....') }],
  ['Dessins', 'Crâne', { color: '#ffffff', pixels: art('.#######.', '#########', '#..###..#', '#..###..#', '####.####', '.#######.', '..#.#.#..', '..#.#.#..') }],
  ['Dessins', 'Éclair', { color: '#ffd400', pixels: art('...###.', '..###..', '.###...', '######.', '...##..', '..##...', '.##....', '.#.....') }],
];

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, '-');
export const CROSSHAIRS: (Crosshair & { group: CrosshairGroup })[] = LIST.map(([group, name, part]) => ({ ...BASE, ...part, name, group, id: `modele-${slug(name)}` }));
export const DEFAULT_CROSSHAIR = CROSSHAIRS.find((c) => c.name === 'Classique')!;
export const findCrosshair = (id: string, custom: Crosshair[]) => custom.find((c) => c.id === id) ?? CROSSHAIRS.find((c) => c.id === id) ?? DEFAULT_CROSSHAIR;

const int = (n: unknown, min: number, max: number, fallback: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n as number))) : fallback);
/** Makes any saved value safe to draw. */
export function cleanCrosshair(c: Partial<Crosshair>): Crosshair {
  return {
    id: String(c.id), name: String(c.name ?? '').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(c.color ?? '') ? c.color! : BASE.color,
    opacity: Number.isFinite(c.opacity) ? Math.min(1, Math.max(0.1, c.opacity!)) : 1, outline: int(c.outline, 0, 4, 1),
    top: !!c.top, right: !!c.right, bottom: !!c.bottom, left: !!c.left,
    length: int(c.length, 1, 60, 6), thickness: int(c.thickness, 1, 12, 2), gap: int(c.gap, 0, 50, 4), angle: int(c.angle, 0, 90, 0),
    dot: int(c.dot, 0, 24, 0), square: !!c.square, ring: int(c.ring, 0, 100, 0), ringWidth: int(c.ringWidth, 1, 10, 2), chevron: int(c.chevron, 0, 40, 0),
    pixels: typeof c.pixels === 'string' && c.pixels.length === GRID * GRID && /^[01]+$/.test(c.pixels) ? c.pixels : '', pixelSize: int(c.pixelSize, 1, 8, 2),
  };
}

/**
 * SVG centred on 0,0. The centre of a screen falls between two pixels, so parts with an odd
 * size sit half a pixel lower right: every edge stays on a whole pixel and looks sharp.
 */
export function crosshairSvg(raw: Crosshair, half = HALF) {
  const c = cleanCrosshair(raw);
  const rects: [number, number, number, number][] = [];
  const odd = (c.top || c.right || c.bottom || c.left || c.chevron ? c.thickness : c.dot) % 2;
  const mid = odd / 2;
  let curves = (_grow: number) => '';
  if (c.pixels) {
    const start = -Math.floor((GRID * c.pixelSize) / 2);
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      if (c.pixels[y * GRID + x] !== '1') continue;
      let n = 1;
      while (x + n < GRID && c.pixels[y * GRID + x + n] === '1') n++;
      rects.push([start + x * c.pixelSize, start + y * c.pixelSize, n * c.pixelSize, c.pixelSize]);
      x += n;
    }
  } else {
    const side = -Math.floor(c.thickness / 2);
    if (c.top) rects.push([side, -c.gap - c.length, c.thickness, c.length]);
    if (c.bottom) rects.push([side, c.gap + odd, c.thickness, c.length]);
    if (c.left) rects.push([-c.gap - c.length, side, c.length, c.thickness]);
    if (c.right) rects.push([c.gap + odd, side, c.length, c.thickness]);
    curves = (grow) => [
      c.ring && `<circle cx="${mid}" cy="${mid}" r="${c.ring}" fill="none" stroke-width="${c.ringWidth + grow * 2}"/>`,
      c.dot && !c.square && `<circle cx="${mid}" cy="${mid}" r="${c.dot / 2 + grow}" stroke="none"/>`,
      c.chevron && `<path d="M${mid - c.chevron} ${mid + c.chevron}L${mid} ${mid}L${mid + c.chevron} ${mid + c.chevron}" fill="none" stroke-width="${c.thickness + grow * 2}" stroke-linecap="${grow ? 'square' : 'butt'}"/>`,
    ].filter(Boolean).join('');
  }
  // The angle turns the lines only: everything else looks the same or would be off centre.
  const box = (list: typeof rects, grow: number) => list.map(([x, y, w, h]) => `<rect x="${x - grow}" y="${y - grow}" width="${w + grow * 2}" height="${h + grow * 2}"/>`).join('');
  const dot: typeof rects = !c.pixels && c.dot && c.square ? [[-Math.floor(c.dot / 2), -Math.floor(c.dot / 2), c.dot, c.dot]] : [];
  const layer = (color: string, grow: number) => `<g fill="${color}" stroke="${color}"><g stroke="none"${c.angle && !c.pixels ? ` transform="rotate(${c.angle} ${mid} ${mid})"` : ' shape-rendering="crispEdges"'}>${box(rects, grow)}</g><g stroke="none" shape-rendering="crispEdges">${box(dot, grow)}</g>${curves(grow)}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${half * 2}" height="${half * 2}" viewBox="${-half} ${-half} ${half * 2} ${half * 2}"><g opacity="${c.opacity}">${c.outline ? layer('#000000', c.outline) : ''}${layer(c.color, 0)}</g></svg>`;
}
