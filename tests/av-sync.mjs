// Measures the delay between picture and sound in a clip of the stand-in game. Positive: sound is late.
import { execFileSync } from 'node:child_process';
const file = process.argv[2]; const ff = 'vendor/ffmpeg/ffmpeg.exe'; const opt = { maxBuffer: 1e9 };
const v = execFileSync(ff, ['-v', 'error', '-i', file, '-vf', 'fps=60:start_time=0,crop=200:80:900:600,scale=1:1,format=gray', '-f', 'rawvideo', '-'], opt);
const a = execFileSync(ff, ['-v', 'error', '-i', file, '-af', 'aresample=async=1:first_pts=0,bandpass=f=660:width_type=h:w=60,bandpass=f=660:width_type=h:w=60', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], opt);
const pcm = new Int16Array(a.buffer, a.byteOffset, a.length >> 1);
const flashes = []; for (let i = 1; i < v.length; i++) if (v[i] > 160 && v[i - 1] <= 160) flashes.push(i / 60);
const beeps = []; let quiet = 1e9; for (let i = 0; i < pcm.length; i++) { if (Math.abs(pcm[i]) > 600) { if (quiet > 24000) beeps.push(i / 48000); quiet = 0; } else quiet++; }
const gaps = flashes.map((f) => beeps.map((b) => b - f).sort((x, y) => Math.abs(x) - Math.abs(y))[0]).filter((g) => Math.abs(g) < 0.9).map((g) => Math.round(g * 1000));
if (process.argv[3]) console.log('éclairs à', flashes.map((x) => x.toFixed(2)).join(' '), '\nbips à', beeps.map((x) => x.toFixed(2)).join(' '));
console.log('éclairs', flashes.length, 'bips', beeps.length, 'écarts ms', gaps.join(' '), 'médiane', [...gaps].sort((x, y) => x - y)[gaps.length >> 1]);
