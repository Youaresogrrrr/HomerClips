import type { EncoderId, Settings } from './types.ts';

type Video = Settings['video'];
export const PRESETS = {
  low: { height: 360, fps: 24, bitrate: 3 },
  standard: { height: 720, fps: 60, bitrate: 15 },
  high: { height: 1080, fps: 60, bitrate: 40 },
} as const satisfies Record<string, Pick<Video, 'height' | 'fps' | 'bitrate'>>;

const VENDORS = { nvidia: 'nvenc', amd: 'amf', intel: 'qsv' } as const;
export type GpuId = keyof typeof VENDORS;
export const gpuOf = (id: EncoderId): GpuId | null => (Object.keys(VENDORS) as GpuId[]).find((v) => id.endsWith(VENDORS[v])) ?? null;

/** Best encoder that works on this PC for the wanted device and codec. */
export function pickEncoder(available: EncoderId[], video: Pick<Video, 'device' | 'gpu' | 'codec'>): EncoderId {
  const prefix = video.codec === 'h265' ? 'hevc_' : 'h264_';
  const cpu: EncoderId = video.codec === 'h265' ? 'libx265' : 'libx264';
  if (video.device === 'cpu') return cpu;
  const matching = available.filter((id) => id.startsWith(prefix));
  return matching.find((id) => gpuOf(id) === video.gpu) ?? matching[0] ?? available.find((id) => gpuOf(id)) ?? cpu;
}
