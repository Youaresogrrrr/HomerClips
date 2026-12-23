import type { Settings } from '../shared/types';

type Config = Settings['audio'] & { fallback: boolean };
interface Open { stream: MediaStream; nodes: AudioNode[]; key: string }
const bridge = (window as unknown as { hc: { on: (n: string, f: (d: Config) => void) => void; audio: { pcm: (id: string, d: ArrayBuffer) => void; status: (s: unknown) => void } } }).hc;

async function startAudio(first: Config) {
  const context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  await context.audioWorklet.addModule('./tap.js');
  await context.resume();
  let mic: Open | null = null;
  let system: Open | null = null;

  function open(id: string, stream: MediaStream, key: string): Open {
    const source = context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    const tap = new AudioWorkletNode(context, 'tap', { numberOfInputs: 1, numberOfOutputs: 1 });
    tap.port.onmessage = ({ data }) => bridge.audio.pcm(id, data);
    source.connect(tap).connect(context.destination); // The tap outputs silence; this only keeps it running.
    return { stream, nodes: [source, tap], key };
  }
  function close(item: Open | null) { item?.nodes.forEach((n) => n.disconnect()); item?.stream.getTracks().forEach((t) => t.stop()); }

  async function apply(config: Config) {
    let error: string | undefined;
    const micKey = config.mic ? `${config.micDevice}|${config.noiseSuppression}` : '';
    if (micKey !== (mic?.key ?? '')) {
      close(mic);
      mic = null;
      if (micKey) {
        try {
          const constraints = { echoCancellation: false, noiseSuppression: config.noiseSuppression, autoGainControl: false };
          const wanted = config.micDevice !== 'default' ? { deviceId: { exact: config.micDevice }, ...constraints } : constraints;
          // The chosen microphone may be unplugged: use the Windows default instead.
          mic = open('mic', await navigator.mediaDevices.getUserMedia({ audio: wanted }).catch(() => navigator.mediaDevices.getUserMedia({ audio: constraints })), micKey);
        } catch (e) { error = `Microphone : ${(e as Error).message}.`; }
      }
    }
    if (config.fallback !== !!system) {
      close(system);
      system = null;
      if (config.fallback) {
        try {
          const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: { width: 16, height: 16, frameRate: 1 } });
          stream.getVideoTracks().forEach((track) => { track.enabled = false; });
          system = open('system', stream, 'system');
        } catch (e) { error = `Son du PC : ${(e as Error).message}.`; }
      }
    }
    bridge.audio.status({ mic: !!mic, error });
  }

  let work = apply(first);
  bridge.on('audio:config', (next) => { work = work.then(() => apply(next)); });
  await work;
}

(window as unknown as { startAudio: typeof startAudio }).startAudio = startAudio;
