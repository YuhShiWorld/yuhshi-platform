/**
 * What a browser records a video as, the one order for every recorder in YuhShi (the ＋ camera, YuhDrop, cuts): H.264
 * in MP4 where the browser names that codec, else WebM, and a plain `video/mp4` only last. A browser that can't record
 * H.264 may still say yes to `video/mp4` and fill it with VP9, which YuhEdit and many phones can't open (M4, 2026-12-24),
 * so the plain one never comes before WebM. The same order as YuhDuet's (`duet-record.ts`).
 */
const WITH_SOUND = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'] as const;
const PICTURE_ONLY = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'] as const;

export const browserCan = (t: string): boolean => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t) === true;

/** The type to record a video with its sound in, or null when the browser can record none of them. */
export const recordType = (can: (t: string) => boolean = browserCan): string | null => WITH_SOUND.find(can) ?? null;

/** The type to record a picture without sound in (YuhDrop's blurred, silent copy). */
export const pictureType = (can: (t: string) => boolean = browserCan): string | null => PICTURE_ONLY.find(can) ?? null;

export const RECORD_ORDER = { withSound: WITH_SOUND, pictureOnly: PICTURE_ONLY };
