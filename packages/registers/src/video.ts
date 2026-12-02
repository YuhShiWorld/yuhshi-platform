// Yuhshi Video (Master Blueprint L28): YuhGlints, YuhYarns and YuhLessons. Its own entry point so the app's first
// download stays small: video screens load it when they open.
import videoRegister from '../../../registers/video.v1.json';

export const video = videoRegister;
export type VideoFormatId = (typeof videoRegister.formats)[number]['id'];
export type VideoFormat = (typeof videoRegister.formats)[number];
export type QualitySetting = (typeof videoRegister.quality.settings)[number]['id'];
export type RenditionId = (typeof videoRegister.renditions)[number]['id'];

/** One format by id; throws for an id that is not in the register. */
export function videoFormat(id: string): VideoFormat {
  const f = videoRegister.formats.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown video format: ${id}`);
  return f;
}

/** Why a length can't be posted in a format, or null when it can. Suggested lengths are only tips. */
export function lengthProblem(format: VideoFormatId, seconds: number): { reason: 'too-short' | 'too-long'; limit: number } | null {
  const f = videoFormat(format);
  if (seconds < f.minSeconds) return { reason: 'too-short', limit: f.minSeconds };
  if (seconds > f.maxSeconds + 0.5) return { reason: 'too-long', limit: f.maxSeconds };
  return null;
}

/** The formats a video of this length can be posted as, shortest first. */
export function formatsFor(seconds: number): VideoFormatId[] {
  return videoRegister.formats.filter((f) => !lengthProblem(f.id, seconds)).map((f) => f.id);
}

/** The setting for anyone who has not chosen: Data Saver. */
export function defaultQuality(): QualitySetting {
  return videoRegister.quality.settings.find((s) => s.default)!.id;
}

/**
 * The size a player asks for: never above the setting's limit for the connection, Lite's own default on Lite, and
 * only a size that exists (sizes made on demand fall back to the next one down until they are made).
 */
export function renditionFor(opts: { setting: QualitySetting; mobileData: boolean; lite: boolean; made?: readonly RenditionId[] }): RenditionId {
  const made = opts.made ?? videoRegister.renditions.filter((r) => r.made === 'at-first').map((r) => r.id);
  const sized = videoRegister.renditions.filter((r) => r.height > 0).sort((a, b) => b.height - a.height);
  const want = opts.lite
    ? Number(videoRegister.quality.lite.default.replace('p', ''))
    : (() => {
        const s = videoRegister.quality.settings.find((x) => x.id === opts.setting)!;
        return opts.mobileData ? s.maxHeightOnMobileData : s.maxHeight;
      })();
  const pick = sized.find((r) => r.height <= want && made.includes(r.id)) ?? sized.filter((r) => made.includes(r.id)).at(-1)!;
  return pick.id;
}

/** About how many megabytes a video uses at a size, said before it plays (rounded up to a tenth). */
export function dataEstimateMb(seconds: number, rendition: RenditionId): number {
  const r = videoRegister.renditions.find((x) => x.id === rendition)!;
  return Math.ceil(((r.streamMbps * seconds) / 8) * 10) / 10;
}

/** About how many megabytes a whole set uses, for "This set uses about 18 MB". */
export function setEstimateMb(lengths: readonly number[], rendition: RenditionId): number {
  return Math.ceil(lengths.reduce((n, s) => n + dataEstimateMb(s, rendition), 0));
}
