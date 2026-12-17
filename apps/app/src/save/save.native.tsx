import { useEffect, useRef, useState } from 'react';
import { Image, PixelRatio, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import * as MediaLibrary from 'expo-media-library';
import { create } from '@yuhshi/registers';
import { insideLayout, markLayout, markStyle, type Corner } from './mark';
import { TextCard } from '../components/TextCard';

/**
 * Saves a photo with the still Orbit Mark on phones (L27): the photo and the mark are laid out off screen exactly as
 * on the web, captured as a fresh JPEG (no location, device or account data), and added to the gallery with add-only
 * permission. The capture lives in the cache until it is in the gallery (storage item yuh_save_tmp).
 */
export type SaveResult = 'saved' | 'denied' | 'failed';
export interface SaveRequest {
  uri: string;
  headers?: Record<string, string>;
  username: string | null;
  mark: boolean;
  corner?: Corner;
  rtl?: boolean;
  /** A text YuhYarn: its card is drawn off screen (9:16) and captured, instead of a picture from `uri`. */
  card?: { words: string; card: string };
}

/** The size a text YuhYarn is saved at: a 9:16 story picture. */
export const CARD_PICTURE = { width: 1080, height: 1920 } as const;

type Job = SaveRequest & { size: { width: number; height: number }; done: (r: SaveResult) => void };
let enqueue: ((job: Job) => void) | null = null;

export async function savePhoto(req: SaveRequest): Promise<SaveResult> {
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted) return 'denied';
  if (req.card) return new Promise((done) => (enqueue ? enqueue({ ...req, size: { ...CARD_PICTURE }, done }) : done('failed')));
  const size = await new Promise<{ width: number; height: number } | null>((resolve) =>
    Image.getSizeWithHeaders(req.uri, req.headers ?? {}, (width, height) => resolve({ width, height }), () => resolve(null)),
  );
  if (!size || !enqueue) return 'failed';
  const max = create.save.photo.maxSidePx;
  const scale = Math.min(1, max / Math.max(size.width, size.height));
  return new Promise((done) => enqueue!({ ...req, size: { width: Math.round(size.width * scale), height: Math.round(size.height * scale) }, done }));
}

/** Mounted once in the app: draws one save at a time, off screen. */
export function SaveHost() {
  const [job, setJob] = useState<Job | null>(null);
  const queue = useRef<Job[]>([]);
  const ref = useRef<never>(null);
  useEffect(() => {
    enqueue = (j) => {
      queue.current.push(j);
      setJob((cur) => cur ?? queue.current.shift() ?? null);
    };
    return () => {
      enqueue = null;
    };
  }, []);
  if (!job) return null;
  const pr = PixelRatio.get();
  const { width, height } = job.size;
  const L = markLayout(width, height, { corner: job.corner, rtl: job.rtl, withName: Boolean(job.username) });
  // Phones can't read the pixels before drawing, so the mark uses the logo made for light backgrounds with a soft halo.
  const style = markStyle(1);
  const I = insideLayout(width, height);
  const finish = (r: SaveResult) => {
    job.done(r);
    setJob(queue.current.shift() ?? null);
  };
  const capture = async () => {
    try {
      const uri = await captureRef(ref as never, { format: 'jpg', quality: create.save.photo.quality, width, height, result: 'tmpfile' });
      await MediaLibrary.saveToLibraryAsync(uri);
      finish('saved');
    } catch {
      finish('failed');
    }
  };
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -100000, top: 0, width: width / pr, height: height / pr }} aria-hidden>
      <View ref={ref} collapsable={false} style={{ width: width / pr, height: height / pr }}>
        {job.card ? (
          // A text YuhYarn: the same card the player shows, captured once it has been laid out.
          <View style={{ width: '100%', height: '100%' }} onLayout={() => setTimeout(() => void capture(), 50)}>
            <TextCard value={job.card} room={{ top: 0.12, bottom: 0.18 }} preview />
          </View>
        ) : (
          <Image source={{ uri: job.uri, ...(job.headers ? { headers: job.headers } : {}) }} style={{ width: '100%', height: '100%' }} onLoad={() => void capture()} onError={() => finish('failed')} />
        )}
        {job.mark ? (
          <>
            <View style={{ position: 'absolute', left: I.logo.x / pr, top: I.logo.y / pr, opacity: I.opacity }}>
              <SvgXml xml={style.svg} width={I.logo.width / pr} height={I.logo.height / pr} />
            </View>
            <View style={{ position: 'absolute', left: L.logo.x / pr, top: L.logo.y / pr }}>
              <SvgXml xml={style.svg} width={L.logo.width / pr} height={L.logo.height / pr} />
            </View>
            {job.username ? (
              <Text
                style={{
                  position: 'absolute',
                  top: (L.text.y - L.text.size) / pr,
                  ...(L.text.align === 'right' ? { right: (width - L.text.x) / pr } : { left: L.text.x / pr }),
                  fontSize: L.text.size / pr,
                  fontWeight: '600',
                  color: style.ink,
                  textShadowColor: style.halo,
                  textShadowRadius: 4,
                }}
              >{`@${job.username}`}</Text>
            ) : null}
          </>
        ) : null}
      </View>
    </View>
  );
}
