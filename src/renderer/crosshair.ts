import { crosshairSvg, HALF, type Crosshair } from '../shared/crosshair';

interface Placed { style: Crosshair; x: number; y: number }
const { hc } = window as unknown as { hc: { on: (name: string, f: (data: Placed) => void) => void } };
const root = document.getElementById('root')!;
document.body.style.cssText = 'margin:0;overflow:hidden;background:transparent';
let last: Placed | null = null;

function draw() {
  if (!last) return;
  root.innerHTML = crosshairSvg(last.style);
  // Sizes are real screen pixels, whatever the Windows scaling.
  const px = (n: number) => `${n / devicePixelRatio}px`;
  (root.firstElementChild as SVGElement).style.cssText = `position:absolute;overflow:visible;width:${px(HALF * 2)};height:${px(HALF * 2)};left:${px(last.x - HALF)};top:${px(last.y - HALF)}`;
}
hc.on('crosshair', (data) => { last = data; draw(); });
addEventListener('resize', draw);
