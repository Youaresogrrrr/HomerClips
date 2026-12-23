import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audioMoments, editGraph, formatFilter, highlights, outputDuration, PeakDetector } from '../src/main/analysis.ts';
import { captionLayout } from '../src/shared/caption.ts';
import { matchGame, prettyName, vdfValues } from '../src/main/game-rules.ts';
import { cleanCrosshair, CROSSHAIRS, crosshairSvg } from '../src/shared/crosshair.ts';
import { pickEncoder } from '../src/shared/quality.ts';
import { audioLayout, gainOf } from '../src/shared/tracks.ts';
import { joinList, bufferedSeconds, groupSegments, outputSize, pickSegments, syncFrames } from '../src/main/segments.ts';

const ctx = (extra = {}) => ({ library: [], windowsList: new Set(), custom: [], ignored: [], hasEngineFiles: () => false, ...extra });

test('reconnaît un jeu connu, un jeu de magasin et un jeu inconnu', () => {
  assert.equal(matchGame('D:\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe', ctx()).name, 'Fortnite');
  const library = [{ key: 'rob run', name: 'ROB RUN', source: 'steam', dir: 'C:/Steam/common/ROB RUN' }];
  assert.equal(matchGame('c:\\steam\\common\\rob run\\game.exe', ctx({ library })).name, 'ROB RUN');
  assert.equal(matchGame('E:\\Jeux\\Neon\\Neon-Win64-Shipping.exe', ctx()).name, 'Neon');
  assert.equal(matchGame('E:\\Jeux\\Truc\\Truc.exe', ctx({ hasEngineFiles: () => true })).source, 'engine');
});
test('ne prend pas un navigateur, un lanceur ou un anti-triche pour un jeu', () => {
  const library = [{ key: 'x', name: 'X', source: 'steam', dir: 'C:\\X' }];
  for (const exe of ['C:\\X\\UnityCrashHandler64.exe', 'C:\\X\\Launcher.exe', 'C:\\X\\EasyAntiCheat_EOS.exe', 'C:\\Brave\\brave.exe', 'C:\\Windows\\explorer.exe', 'C:\\Apps\\notes.exe', ''])
    assert.equal(matchGame(exe, ctx({ library, windowsList: new Set(['c:\\brave\\brave.exe']) })), null, exe);
  assert.equal(matchGame('C:\\XY\\jeu.exe', ctx({ library })), null, 'dossier voisin');
});
test('respecte les jeux ignorés et ajoutés à la main', () => {
  assert.equal(matchGame('C:\\a\\cs2.exe', ctx({ ignored: ['counter-strike 2'] })), null);
  assert.equal(matchGame('C:\\a\\launcher.exe', ctx({ custom: [{ exe: 'c:\\A\\Launcher.exe', name: 'Mon jeu' }] })).name, 'Mon jeu');
});
test('lit les fichiers Steam et nomme proprement un programme', () => {
  assert.deepEqual(vdfValues('"path"\t\t"D:\\\\Steam"\n"path" "E:\\\\S"', 'path'), ['D:\\Steam', 'E:\\S']);
  assert.equal(prettyName('C:\\x\\PixelRush-Win64-Shipping.exe'), 'Pixel Rush');
});
test('choisit les bons morceaux du Replay', () => {
  const s = Array.from({ length: 10 }, (_, i) => ({ file: `${i}`, from: i * 1000, to: (i + 1) * 1000, key: i < 4 ? 'a' : 'b' }));
  assert.deepEqual(pickSegments(s, 6500, 9000).map((x) => x.file), ['6', '7', '8']);
  assert.equal(pickSegments(s, 0, 10000)[0].file, '4', 'ne mélange pas deux formats');
  assert.deepEqual(groupSegments(s).map((g) => g.length), [4, 6]);
  assert.equal(bufferedSeconds(s, 5000, 10000), 5);
});
test('calcule une taille paire sans agrandir', () => {
  assert.deepEqual(outputSize(2560, 1440, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(outputSize(1281, 721, 1080), { width: 1280, height: 720 });
  assert.deepEqual(outputSize(3440, 1440, 0), { width: 3440, height: 1440 });
});
test('garde le son calé sur l’horloge', () => {
  assert.deepEqual(syncFrames(0, 10000, 2048, false), { silence: 7952, drop: 0 });
  assert.deepEqual(syncFrames(9000, 10000, 2048, true), { silence: 0, drop: 0 });
  assert.equal(syncFrames(0, 48000, 2048, true).silence, 45952);
  assert.equal(syncFrames(60000, 48000, 2048, true).drop, 2048);
});
test('détecte un pic sonore, une seule fois par événement', () => {
  const d = new PeakDetector(); let hits = 0;
  for (let i = 0; i < 100; i++) if (d.push(0.01, i * 100, 50, 5000) !== null) hits++;
  assert.equal(hits, 0);
  for (let i = 100; i < 110; i++) if (d.push(0.3, i * 100, 50, 5000) !== null) hits++;
  assert.equal(hits, 1);
});
test('trouve les moments forts sans chevauchement', () => {
  const levels = Array.from({ length: 600 }, (_, i) => ([100, 101, 400, 401].includes(i) ? 0.5 : 0.01));
  const audio = audioMoments(levels, 0.1);
  assert.equal(audio.length, 2);
  const best = highlights(audio, [], 60, 5);
  assert.equal(best.length, 2);
  assert.ok(best[0].end <= best[1].start && best[1].end <= 60);
});
test('construit un export valide', () => {
  const project = { itemId: '', name: '', segments: [{ start: 0, end: 4, speed: 4 }, { start: 5, end: 6, speed: 0.25 }], volume: 1, trackVolumes: [], format: 'square', focusX: 1, text: '', textPosition: 'top' };
  assert.equal(outputDuration(project.segments), 5);
  assert.match(editGraph(project, { width: 1920, height: 1080, fps: 60, hasAudio: true }, null), /atempo=2,atempo=2,.*atempo=0\.5,atempo=0\.5,/s);
  assert.equal(formatFilter('square', 1, 1920, 1080), 'crop=1080:1080:840:0,scale=1080:1080:flags=lanczos');
});
test('un texte long reste dans le cadre', () => {
  for (const [w, h] of [[1080, 1920], [1080, 1080], [1920, 1080]]) {
    const { size, lines } = captionLayout("GG l'équipe, quelle victoire incroyable ! " + 'A'.repeat(60), w, h);
    assert.ok(lines.every((l) => l.length * size * 0.6 <= w * 0.93));
  }
  assert.deepEqual(captionLayout('GG', 1920, 1080).lines, ['GG']);
});
test('refait le mix seulement si une piste a été réglée', () => {
  const project = { itemId: '', name: '', segments: [{ start: 0, end: 1, speed: 1 }], volume: 1, trackVolumes: [1, 1], format: 'source', focusX: 0.5, text: '', textPosition: 'top' };
  const media = { width: 1280, height: 720, fps: 60, hasAudio: true };
  assert.match(editGraph(project, media, null), /\[0:a:0\]asplit/);
  assert.match(editGraph({ ...project, trackVolumes: [1, 0] }, media, null), /\[0:a:2\]volume=0\.00.*amix=inputs=2:normalize=0/);
});
test('choisit l’encodeur selon la carte et le codec', () => {
  const all = ['h264_nvenc', 'hevc_nvenc', 'h264_qsv', 'libx264', 'libx265'];
  assert.equal(pickEncoder(all, { device: 'gpu', gpu: 'auto', codec: 'h265' }), 'hevc_nvenc');
  assert.equal(pickEncoder(all, { device: 'gpu', gpu: 'intel', codec: 'h264' }), 'h264_qsv');
  assert.equal(pickEncoder(all, { device: 'cpu', gpu: 'auto', codec: 'h265' }), 'libx265');
  assert.equal(pickEncoder(['libx264'], { device: 'gpu', gpu: 'auto', codec: 'h264' }), 'libx264');
});
test('liste les pistes choisies et garde le micro à sa place', () => {
  const audio = { mode: 'apps', systemVolume: 1, game: { on: true, volume: 0.5 }, own: { on: false, volume: 1 }, mic: false, micVolume: 1, apps: [{ exe: 'discord.exe', name: 'Discord', on: true, volume: 1.5 }, { exe: 'x.exe', name: 'X', on: false, volume: 1 }] };
  assert.deepEqual(audioLayout(audio).map((t) => t.id), ['game', 'app:discord.exe', 'mic']);
  assert.deepEqual(['game', 'app:discord.exe', 'mic'].map((id) => gainOf(id, audio)), [0.5, 1.5, 0]);
});
test('assemble par paquets sans mélanger deux captures', () => {
  const files = [...Array(61)].map((_, i) => `C:\\l'été\\hc-a-${String(i).padStart(6, '0')}.ts`).concat('C:\\l\'été\\hc-b-000000.ts');
  const lines = joinList(files).split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0].split('|').length, 60);
  assert.equal(lines[2], "file 'concat:C:/l'\\''été/hc-b-000000.ts'");
});
test('viseurs : modèles valides, uniques et valeurs dangereuses refusées', () => {
  assert.equal(new Set(CROSSHAIRS.map((c) => c.id)).size, CROSSHAIRS.length);
  for (const { group, ...c } of CROSSHAIRS) assert.deepEqual(cleanCrosshair(c), c, c.name);
  const bad = crosshairSvg({ ...CROSSHAIRS[0], color: '"/><script>', dot: 1e9, pixels: '<b>' });
  assert.doesNotMatch(bad, /script|<b>/);
  assert.match(crosshairSvg(CROSSHAIRS.find((c) => c.name === 'Classique')), /<rect x="-1" y="-10" width="2" height="6"\/>/);
});
