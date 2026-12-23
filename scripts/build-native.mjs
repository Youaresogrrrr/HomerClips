// Compiles the audio helper with the C# compiler included in Windows.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
if (!fs.existsSync('vendor/ffmpeg/ffmpeg.exe')) console.warn('FFmpeg manque dans vendor/ffmpeg : voir docs/DEVELOPPEMENT.md.');
const csc = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
fs.mkdirSync('vendor/audio', { recursive: true });
process.stdout.write(execFileSync(csc, ['-nologo', '-optimize+', '-platform:x64', '-target:exe', '-out:vendor\\audio\\homerclips-audio.exe', 'native\\AudioTap.cs']));
