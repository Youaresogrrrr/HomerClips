// Draws every HomerClips brand file from a single definition of the symbol.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const fontkit = require('fontkit');

// Report in the terminal instead of opening an error window.
for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, (error) => { console.error(error); process.exit(1); });

const out = path.join(__dirname, '..', 'brand');
const YELLOW = '#FFD400';
const BLACK = '#080808';
const WHITE = '#FFFFFF';

// The H: two trim handles joined by a play triangle.
const SYMBOL = 'M12 8h7a3 3 0 0 1 3 3v8.6L42 31a1.2 1.2 0 0 1 0 2L22 44.4V53a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3ZM45 8h7a3 3 0 0 1 3 3v42a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3V38.6l5.2-3a4.2 4.2 0 0 0 0-7.2l-5.2-3V11a3 3 0 0 1 3-3Z';

const font = fontkit.openSync(path.join(__dirname, '..', 'node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2')).getVariation({ wght: 760, wdth: 112 });
function word(text, size, x, baseline) {
  const run = font.layout(text);
  const k = size / font.unitsPerEm;
  let pen = x;
  const d = run.glyphs.map((glyph, i) => {
    const move = pen;
    pen += run.positions[i].xAdvance * k - size * 0.012;
    return glyph.path.scale(k, -k).translate(move, baseline).toSVG();
  }).join('');
  return { d, end: pen };
}

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="HomerClips">${body}</svg>\n`;
const symbol = (color) => `<path fill="${color}" d="${SYMBOL}"/>`;
function lockup(mark, text) {
  const { d, end } = word('HomerClips', 44, 72, 47.5);
  return svg(Math.ceil(end + 6), 64, `${symbol(mark)}<path fill="${text}" d="${d}"/>`);
}
const tile = (bg, fg, inset = 12) => svg(64, 64, `<rect width="64" height="64" rx="14" fill="${bg}"/><g transform="translate(${inset} ${inset}) scale(${(64 - inset * 2) / 64})">${symbol(fg)}</g>`);

const files = {
  'logo.svg': lockup(YELLOW, WHITE),
  'logo-on-yellow.svg': lockup(BLACK, BLACK),
  'logo-mono-white.svg': lockup(WHITE, WHITE),
  'logo-mono-black.svg': lockup(BLACK, BLACK),
  'symbol.svg': svg(64, 64, symbol(YELLOW)),
  'symbol-mono-white.svg': svg(64, 64, symbol(WHITE)),
  'symbol-mono-black.svg': svg(64, 64, symbol(BLACK)),
  'app-icon.svg': tile(YELLOW, BLACK),
  'favicon.svg': tile(YELLOW, BLACK, 9),
};

/** An .ico is a small directory followed by PNG images. */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + i * 16;
    head[at] = head[at + 1] = size === 256 ? 0 : size;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.png)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(out, name), content);
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const render = async (source, size) => {
    const url = `data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}`;
    const data = await win.webContents.executeJavaScript(`new Promise((ok, no) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size}; c.getContext('2d').drawImage(i, 0, 0, ${size}, ${size}); ok(c.toDataURL('image/png')); }; i.onerror = no; i.src = '${url}'; })`);
    return Buffer.from(data.split(',')[1], 'base64');
  };
  const images = [];
  for (const size of [16, 24, 32, 48, 64, 128, 256]) images.push({ size, png: await render(files[size < 48 ? 'favicon.svg' : 'app-icon.svg'], size) });
  fs.writeFileSync(path.join(out, 'icon.ico'), ico(images));
  fs.writeFileSync(path.join(out, 'app-icon-512.png'), await render(files['app-icon.svg'], 512));
  fs.writeFileSync(path.join(out, 'favicon-32.png'), images.find((i) => i.size === 32).png);
  // Contact sheet to check every version at once.
  const sheet = new BrowserWindow({ show: false, width: 1100, height: 520, useContentSize: true });
  const img = (n, h) => `<img style="height:${h}px" src="data:image/svg+xml;base64,${Buffer.from(files[n]).toString('base64')}">`;
  const row = (bg, inner) => `<div style="background:${bg};display:flex;gap:48px;align-items:center;padding:28px 40px">${inner}</div>`;
  await sheet.loadURL(`data:text/html;base64,${Buffer.from(`<body style="margin:0">${row(BLACK, img('logo.svg', 72) + img('symbol.svg', 96) + img('app-icon.svg', 96) + img('favicon.svg', 32) + img('favicon.svg', 16))}${row(YELLOW, img('logo-on-yellow.svg', 72) + img('symbol-mono-black.svg', 96))}${row('#1D1D1D', img('logo-mono-white.svg', 48) + img('symbol-mono-white.svg', 48))}${row('#fff', img('logo-mono-black.svg', 48) + img('symbol-mono-black.svg', 48))}`).toString('base64')}`);
  await new Promise((r) => setTimeout(r, 400));
  fs.writeFileSync(path.join(out, 'overview.png'), (await sheet.webContents.capturePage()).toPNG());
  app.quit();
});
