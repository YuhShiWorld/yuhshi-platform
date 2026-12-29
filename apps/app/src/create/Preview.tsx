import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { Image, View } from 'react-native';
import { radius } from '@yuhshi/tokens';
import { useTheme } from '@yuhshi/ui';
import { ratio, type Edit } from './edits';
import { changedBack } from './backdrop';
import { loadImage, renderEdit, toJpegBase64 } from './render';
import { readyDayFrame } from './day-studio';

/** The editor's live picture on the web, redrawn from the edit; export() gives the finished JPEG. */
export interface PreviewHandle {
  export(maxSide: number): Promise<string>;
}

const PREVIEW_SIDE = 720;

export const Preview = forwardRef<PreviewHandle, { uri: string; edit: Edit; original: boolean; label: string; children?: ReactNode }>(function Preview({ uri, edit, original, label, children }, ref) {
  const { colors } = useTheme();
  const img = useRef<HTMLImageElement | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [plain, setPlain] = useState<string | null>(null);
  // The Day frame's globe is drawn once it has loaded, so the preview redraws when it arrives.
  const [frameReady, setFrameReady] = useState(0);
  useEffect(() => {
    if (edit.dayFrame) void readyDayFrame(edit.dayFrame).then(() => setFrameReady((n) => n + 1));
  }, [edit.dayFrame]);
  useEffect(() => {
    let live = true;
    void loadImage(uri).then((i) => {
      if (!live) return;
      img.current = i;
      setPlain(renderEdit(i, { ...edit, light: { ...edit.light, brightness: 0, contrast: 0, exposure: 0, saturation: 0, warmth: 0, tint: 0, fade: 0, vignette: 0 }, filter: 'original', lens: null, dayFrame: null, texts: [], lines: [], blurs: [] }, PREVIEW_SIDE).toDataURL('image/jpeg', 0.8));
    });
    return () => {
      live = false;
    };
    // The original only changes with the picture and its shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri, edit.aspect, edit.zoom, edit.panX, edit.panY, edit.rotate, edit.flip, edit.straighten]);
  useEffect(() => {
    if (!img.current) return;
    // The texts, emoji, flags and stickers are drawn over the picture by the text layer, so they can be moved; the saved
    // picture has them painted in (export).
    let live = true;
    const t = setTimeout(() => void changedBack(img.current!, edit.lens).then((i) => live && i && setShown(renderEdit(i, { ...edit, texts: [], lines: [] }, PREVIEW_SIDE).toDataURL('image/jpeg', 0.8))), 40);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [edit.aspect, edit.zoom, edit.panX, edit.panY, edit.rotate, edit.flip, edit.straighten, edit.light, edit.filter, edit.strength, edit.lens, edit.blurs, edit.dayFrame, frameReady, plain]);
  useImperativeHandle(ref, () => ({
    async export(maxSide: number) {
      if (edit.dayFrame) await readyDayFrame(edit.dayFrame);
      const i = await changedBack(img.current ?? (await loadImage(uri)), edit.lens);
      if (!i) throw new Error('background');
      return toJpegBase64(renderEdit(i, edit, maxSide));
    },
  }));
  const src = original ? plain : shown;
  return (
    <View style={{ width: '100%', aspectRatio: ratio(edit.aspect), borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
      {src ? <Image source={{ uri: src }} style={{ width: '100%', height: '100%' }} accessibilityLabel={label} testID="editor-preview" /> : null}
      {children}
    </View>
  );
});
