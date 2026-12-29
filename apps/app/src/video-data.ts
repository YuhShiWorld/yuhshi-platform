import { video } from '@yuhshi/registers/video';

/**
 * Which copy of a video to play and whether to wait for a tap (Video Framework "Data Saver"; registers/video.v1.json
 * quality). Data Saver is the default: on mobile data it never streams more than 360p and shows the video's size
 * before anything downloads. Never above the setting's limit; Lite asks for its own small size.
 */
export type Quality = 'data-saver' | 'balanced' | 'high';
export type Copies = { main: { bytes: number; height: number }; small: { bytes: number; height: number } | null };
export type Plan = { copy: 'main' | 'small'; bytes: number; tapFirst: boolean; /** The highest size their choice allows here. */ limit: number };

export function playPlan(c: Copies, o: { quality: Quality; metered: boolean; lite: boolean; reduced?: boolean }): Plan {
  const s = video.quality.settings.find((x) => x.id === o.quality) ?? video.quality.settings.find((x) => x.default)!;
  const limit = o.lite ? Number(video.quality.lite.default.replace('p', '')) : o.metered ? s.maxHeightOnMobileData : s.maxHeight;
  const copies = [{ copy: 'main' as const, ...c.main }, ...(c.small ? [{ copy: 'small' as const, ...c.small }] : [])].sort((a, b) => b.height - a.height);
  // The largest copy within the limit; otherwise the smallest there is (and then always a tap first on mobile data).
  const fits = copies.find((x) => x.height <= limit);
  const pick = fits ?? copies[copies.length - 1]!;
  // Nothing waits for a tap (owner, 2026-12-03: videos play at once with sound; Data Saver only picks the smaller copy).
  // The device's own reduced data or no-autoplay setting is respected: the still with Play (rule "autoplay-sound").
  return { copy: pick.copy, bytes: pick.bytes, tapFirst: s.stillFirstOnMobileData === true || o.reduced === true, limit };
}

/** About how many megabytes a minute a setting uses at most on mobile data, from the register's sizes. */
export function mbPerMinute(quality: Quality, metered: boolean): number {
  const s = video.quality.settings.find((x) => x.id === quality)!;
  const h = metered ? s.maxHeightOnMobileData : s.maxHeight;
  return video.renditions.find((r) => r.height === h)?.mbPerMinute ?? 0;
}
