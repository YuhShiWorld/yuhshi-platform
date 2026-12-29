import { part } from '../../part';
import type { SoundSection } from '@yuhshi/registers/rights';
import type { LensPick } from '@yuhshi/registers/lenses';
import type { PartnerUse, VideoEdit } from './timeline';
import { Suspense, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { VideoResult } from './VideoEditor';
import { PREVIEW } from '../../settings';

/**
 * Opens the video editor over the whole app (L27, W6.4) and returns the finished video, "as-chosen" to send it
 * untouched, or null when the person cancels. Web only for now: phones edit through the YuhShi encoder module once
 * phone builds run on real devices, and until then send the video as chosen. Loads only the first time it opens.
 */
const VideoEditor = part('VideoEditor.VideoEditor', () => import('./VideoEditor').then((m) => m.VideoEditor));
/** What the camera chose before recording (Speed, Add sound); the editor opens with it, and the person can still change it. */
/**
 * What the editor starts from. `edit` is an earlier edit of the same video to carry on with (a camera draft), and
 * `onEdit` hears every change so the draft keeps it (owner, 2026-12-15: an edit is never lost when the app closes).
 */
/** `marks`: sections of this video's sound that matched a registered song (the copyright check), to fix here. */
/** quick: Quick YuhStudio for YuhComment and YuhTurn videos (NEW UPDATE, owner 2026-12-18): only what a short reply needs, with All tools one tap away. */
export type EditPreset = { speed?: number; sound?: string | PartnerUse; /** Enhance chosen on the ＋ camera's rail: YuhEdit opens with it on. */ enhance?: boolean; lens?: LensPick | null; edit?: VideoEdit | null; onEdit?: (e: VideoEdit) => void; marks?: SoundSection[]; quick?: boolean };
type Request = { file: Blob; preset?: EditPreset; done: (r: VideoResult | null) => void };
let show: ((r: Request) => void) | null = null;

export const videoEditorAvailable = () => Platform.OS === 'web' && typeof window !== 'undefined' && 'VideoEncoder' in window;

export function editVideo(file: Blob, preset?: EditPreset): Promise<VideoResult | null> {
  return new Promise((done) => (show && videoEditorAvailable() ? show({ file, preset, done }) : done('as-chosen')));
}

export function VideoEditorHost({ onOpen }: { onOpen?: (open: boolean) => void }) {
  const [req, setReq] = useState<Request | null>(null);
  useEffect(() => onOpen?.(req !== null), [req, onOpen]);
  useEffect(() => {
    show = setReq;
    // Preview builds only: lets the screen checks open the editor without a file picker.
    if (PREVIEW && typeof window !== 'undefined') {
      const w = window as unknown as { yuhshiEditVideo?: typeof editVideo; yuhshiJoinClips?: (b: Blob[]) => Promise<{ blob: Blob; seconds: number } | null> };
      w.yuhshiEditVideo = editVideo;
      // And join camera clips the way the ＋ camera does before the editor opens.
      w.yuhshiJoinClips = (blobs) => import('./join').then((m) => m.joinOnDevice(blobs));
    }
    return () => {
      show = null;
    };
  }, []);
  if (!req) return null;
  const close = (v: VideoResult | null) => {
    req.done(v);
    setReq(null);
  };
  return (
    <Suspense fallback={null}>
      <VideoEditor file={req.file} preset={req.preset} onDone={close} onCancel={() => close(null)} />
    </Suspense>
  );
}
