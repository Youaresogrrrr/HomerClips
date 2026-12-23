import '@fontsource-variable/archivo/standard.css';
import type { OverlayMessage } from '../shared/types';
import './overlay.css';

// The same H as the logo, in three parts: the two trim handles close on the play triangle.
const MARK = `<svg viewBox="0 0 64 64" aria-hidden="true"><path class="left" d="M12 8h7a3 3 0 0 1 3 3v42a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3Z"/><path class="play" d="M21 19.1 42 31a1.2 1.2 0 0 1 0 2L21 44.9Z"/><path class="right" d="M45 8h7a3 3 0 0 1 3 3v42a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3V38.6l5.2-3a4.2 4.2 0 0 0 0-7.2l-5.2-3V11a3 3 0 0 1 3-3Z"/></svg>`;

const { hc } = window as unknown as { hc: { on: <T>(name: string, f: (data: T) => void) => void } };
const root = document.getElementById('root')!;

hc.on<OverlayMessage>('overlay', (message) => {
  const box = document.createElement('div');
  box.className = `box ${message.kind} ${message.corner.endsWith('right') ? 'from-right' : 'from-left'}`;
  const visual = document.createElement('div');
  visual.className = 'visual';
  if (message.thumb) {
    const shot = Object.assign(new Image(), { src: `hc-media://thumb/${message.thumb}`, className: 'shot' });
    shot.onerror = () => shot.remove();
    visual.append(shot);
    visual.classList.add('wide');
  }
  visual.insertAdjacentHTML('beforeend', MARK);
  const text = document.createElement('div');
  text.className = 'text';
  text.append(Object.assign(document.createElement('b'), { textContent: message.title }));
  if (message.body) text.append(Object.assign(document.createElement('span'), { textContent: message.body }));
  const line = Object.assign(document.createElement('i'), { className: 'line' });
  box.append(visual, text, line);
  root.replaceChildren(box);
});

/** Two short rising notes, generated here so no sound file is needed. */
let context: AudioContext | null = null;
hc.on<number>('sound', async (volume) => {
  context ??= new AudioContext();
  await context.resume();
  const start = context.currentTime + 0.02;
  const master = new GainNode(context, { gain: volume * 0.32 });
  master.connect(context.destination);
  [[659.3, 0], [987.8, 0.09]].forEach(([frequency, delay]) => {
    [[1, 1], [2, 0.22]].forEach(([harmonic, level]) => {
      const note = new OscillatorNode(context!, { type: 'sine', frequency: frequency * harmonic });
      const envelope = new GainNode(context!, { gain: 0 });
      envelope.gain.setValueAtTime(0, start + delay);
      envelope.gain.linearRampToValueAtTime(level, start + delay + 0.008);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + delay + 0.42);
      note.connect(envelope).connect(master);
      note.start(start + delay);
      note.stop(start + delay + 0.45);
    });
  });
});
