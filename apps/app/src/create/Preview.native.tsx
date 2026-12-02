import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { ColorMatrix } from 'react-native-color-matrix-image-filters';
import { manipulateAsync, FlipType, SaveFormat } from 'expo-image-manipulator';
import { captureRef } from 'react-native-view-shot';
import { brand, radius } from '@yuhshi/tokens';
import { useTheme } from '@yuhshi/ui';
import { editColour, IDENTITY } from './color';
import { cropRect, ratio, type Edit } from './edits';
import { TEXT_STYLES } from './text-styles';

/**
 * The editor's live picture on phones, in the same order as the web: turn, flip and crop with the image manipulator;
 * straighten as a turn of the view; colour through the phone's colour matrix; overlays, blur and text as views.
 * export() captures exactly what is shown, at the finished size, as a fresh JPEG.
 */
export interface PreviewHandle {
  export(maxSide: number): Promise<string>;
}

export const Preview = forwardRef<PreviewHandle, { uri: string; edit: Edit; original: boolean; label: string }>(function Preview({ uri, edit, original, label }, ref) {
  const { colors } = useTheme();
  const [cut, setCut] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const shot = useRef<never>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const dims = await new Promise<{ width: number; height: number }>((resolve) => Image.getSize(uri, (width, height) => resolve({ width, height })));
      const c = cropRect(dims.width, dims.height, { ...edit, straighten: 0 });
      const actions = [
        ...(edit.rotate ? [{ rotate: edit.rotate }] : []),
        ...(edit.flip ? [{ flip: FlipType.Horizontal }] : []),
        { crop: { originX: Math.round(c.x), originY: Math.round(c.y), width: Math.round(c.w), height: Math.round(c.h) } },
      ];
      const out = await manipulateAsync(uri, actions, { format: SaveFormat.JPEG, compress: 0.95 });
      if (live) setCut({ uri: out.uri, width: out.width, height: out.height });
    })();
    return () => {
      live = false;
    };
  }, [uri, edit.aspect, edit.zoom, edit.panX, edit.panY, edit.rotate, edit.flip]);
  useImperativeHandle(ref, () => ({
    async export(maxSide: number) {
      const want = ratio(edit.aspect);
      const width = Math.round(want >= 1 ? maxSide : maxSide * want);
      return captureRef(shot.current as never, { format: 'jpg', quality: 0.85, width, height: Math.round(width / want), result: 'base64' });
    },
  }));
  const { matrix, overlay } = editColour(edit.light, edit.filter, edit.strength);
  const shown = !original;
  // Straightening turns the picture and zooms just enough to fill the frame (as cropRect does on the web).
  const rad = (Math.abs(edit.straighten) * Math.PI) / 180;
  const want = ratio(edit.aspect);
  const cover = Math.cos(rad) + Math.sin(rad) * Math.max(want, 1 / want);
  return (
    <View style={{ width: '100%', aspectRatio: want, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
      <View ref={shot} collapsable={false} style={{ flex: 1, overflow: 'hidden' }} onLayout={(ev) => setSize(ev.nativeEvent.layout)}>
        {cut ? (
          <ColorMatrix matrix={(shown ? matrix : IDENTITY) as unknown as Parameters<typeof ColorMatrix>[0]['matrix']} style={{ flex: 1 }}>
            <Image
              source={{ uri: cut.uri }}
              accessibilityLabel={label}
              style={{ width: '100%', height: '100%', transform: [{ rotate: `${shown ? edit.straighten : 0}deg` }, { scale: shown && edit.straighten ? cover : 1 }] }}
            />
          </ColorMatrix>
        ) : null}
        {shown && size.width ? (
          <>
            <Svg width={size.width} height={size.height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
              <Defs>
                {overlay ? (
                  <LinearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0" stopColor={overlay.from} stopOpacity={overlay.alpha} />
                    <Stop offset="1" stopColor={overlay.to} stopOpacity={overlay.alpha} />
                  </LinearGradient>
                ) : null}
                <RadialGradient id="vignette" cx="50%" cy="50%" r="70%">
                  <Stop offset="0.5" stopColor={brand.universe} stopOpacity={0} />
                  <Stop offset="1" stopColor={brand.universe} stopOpacity={edit.light.vignette} />
                </RadialGradient>
              </Defs>
              {overlay ? <Rect x="0" y="0" width={size.width} height={size.height} fill="url(#wash)" /> : null}
              {edit.light.vignette > 0 ? <Rect x="0" y="0" width={size.width} height={size.height} fill="url(#vignette)" /> : null}
            </Svg>
            {cut
              ? edit.blurs.map((a) => (
                  <View key={a.id} style={{ position: 'absolute', left: a.x * size.width, top: a.y * size.height, width: a.w * size.width, height: a.h * size.height, overflow: 'hidden' }}>
                    <Image source={{ uri: cut.uri }} blurRadius={24} style={{ position: 'absolute', left: -a.x * size.width, top: -a.y * size.height, width: size.width, height: size.height }} />
                  </View>
                ))
              : null}
            {edit.texts.map((t) => {
              const s = TEXT_STYLES[t.style];
              const fontSize = Math.max(12, t.size * size.width);
              return (
                <View key={t.id} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: t.y * size.height - fontSize, alignItems: 'center' }}>
                  <Text style={{ fontSize, fontWeight: '700', color: s.ink, textAlign: 'center', ...(t.box ? { backgroundColor: s.box, borderRadius: fontSize * 0.4, paddingHorizontal: fontSize / 2 } : {}) }}>{t.text}</Text>
                </View>
              );
            })}
          </>
        ) : null}
      </View>
    </View>
  );
});
