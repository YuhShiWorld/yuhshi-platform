/**
 * The thumbnail in YuhStudio (NEW UPDATE, owner 2026-12-18: "option to upload thumbnail for both vertical and
 * horizontal videos across the entire YuhShi ecosystem and if thumbnail not upload automatic thumbnail is used generated
 * by the system. Again you can chose from the suggestions from your video"): Automatic (YuhShi picks the clearest
 * frame), A moment (one of the suggested frames) or Your photo (cropped to the video's shape in the photo editor and
 * checked like every picture). Used when posting and from Your videos.
 */
import { online } from '../needs';
import { useEffect, useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import type { WordKey } from '@yuhshi/i18n';
import { pickedOk } from '@yuhshi/registers/media';
import { borderWidth, parts, radius, space } from '@yuhshi/tokens';
import { Button, Choice, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { editPhoto } from '../create/host';
import { watchChooser } from '../pick-file';
import { suggestFrames, type SuggestedFrame } from '../thumbnail-frames';

export type ThumbnailChoice = { kind: 'auto' } | { kind: 'frame'; at: number } | { kind: 'photo'; id: string; preview: string };

/** What the server is sent for a choice. */
export function thumbnailPayload(c: ThumbnailChoice): 'auto' | { at: number } | { photo: string } {
  return c.kind === 'auto' ? 'auto' : c.kind === 'frame' ? { at: c.at } : { photo: c.id };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function ThumbnailPicker({ blob, seconds, shape, value, onChange, testID = 'thumbnail' }: { blob: Blob | null; seconds: number; shape: 'vertical' | 'wide'; value: ThumbnailChoice; onChange: (c: ThumbnailChoice) => void; testID?: string }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const [frames, setFrames] = useState<SuggestedFrame[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mode = value.kind;
  useEffect(() => {
    let live = true;
    setFrames(null);
    if (!(seconds > 0)) return;
    void suggestFrames(blob, seconds).then((f) => live && setFrames(f));
    return () => {
      live = false;
    };
  }, [blob, seconds]);

  async function choosePhoto() {
    setNote(null);
    const stop = Platform.OS === 'web' ? watchChooser(() => setNote(w.t('comments.filesBlocked'))) : () => {};
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    stop();
    const a = picked.canceled ? null : picked.assets[0];
    if (!a) return;
    const named = { type: a.mimeType ?? null, name: a.fileName ?? a.uri.split('?')[0]!.split('/').pop() ?? null };
    if ((a.mimeType || a.fileName) && !pickedOk('photo', named)) return setNote(w.t('turn.photoWrongType'));
    const big = Math.max(a.width, a.height);
    let start: { uri: string };
    try {
      start = big > 2048 || /hei[cf]/i.test(`${named.type ?? ''} ${named.name ?? ''}`) ? await manipulateAsync(a.uri, big > 2048 ? [{ resize: a.width >= a.height ? { width: 2048 } : { height: 2048 } }] : [], { compress: 0.92, format: SaveFormat.JPEG }) : { uri: a.uri };
    } catch {
      return setNote(w.t('turn.photoWrongType'));
    }
    // Cropped to the video's own shape: upright for Glints, wide for YuhVista.
    const edited = await editPhoto(start.uri, shape === 'wide' ? 'thumbnailWide' : 'thumbnailUpright');
    if (!edited) return;
    setBusy(true);
    const r = await session.api.post<{ id: string; status: 'shown' | 'held' | 'checking' | 'refused'; reason?: string }>('/v1/videos/thumbnails', { data: edited });
    setBusy(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    if (r.data.status === 'refused') return setNote(w.t(`turn.refused.${r.data.reason === 'contact-details' || r.data.reason === 'payment-details' ? r.data.reason : 'other'}` as WordKey));
    onChange({ kind: 'photo', id: r.data.id, preview: `data:image/jpeg;base64,${edited}` });
    setNote(r.data.status === 'shown' ? null : w.t('thumbnail.checking'));
  }

  const tileW = shape === 'wide' ? 128 : 72;
  const tileH = shape === 'wide' ? 72 : 128;
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <Choice<ThumbnailChoice['kind']>
        label={w.t('thumbnail.title')}
        flush
        value={mode}
        onChange={(k) => {
          setNote(null);
          if (k === 'auto') onChange({ kind: 'auto' });
          else if (k === 'frame') onChange({ kind: 'frame', at: (frames?.find((f) => f.best) ?? frames?.[0])?.at ?? Math.min(1, seconds / 3) });
          else if (value.kind !== 'photo') void choosePhoto();
        }}
        order={{ fixed: 'steps' }}
        options={[
          { value: 'auto', label: w.t('thumbnail.auto') },
          { value: 'frame', label: w.t('thumbnail.frame') },
          { value: 'photo', label: w.t('thumbnail.photo') },
        ]}
        testID={`${testID}-mode`}
      />
      {mode === 'auto' ? <Text variant="meta.footnote" tone="secondary">{w.t('thumbnail.autoHint')}</Text> : null}
      {mode === 'frame' ? (
        frames ? (
          // The suggested moments wrap onto rows, so all of them are in view without sideways scrolling.
          <View accessibilityRole="radiogroup" accessibilityLabel={w.t('thumbnail.frame')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID={`${testID}-frames`}>
            {frames.map((f) => {
              const on = value.kind === 'frame' && Math.abs(value.at - f.at) < 0.05;
              return (
                <Pressable
                  key={f.at}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={f.best ? w.t('thumbnail.momentBest', { time: mmss(f.at) }) : w.t('thumbnail.moment', { time: mmss(f.at) })}
                  onPress={() => onChange({ kind: 'frame', at: f.at })}
                  style={{ alignItems: 'center', gap: space.xxs }}
                  testID={`${testID}-frame-${f.at}`}
                >
                  <View style={{ width: tileW, height: tileH, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.background.secondary, borderWidth: on ? borderWidth.focus : borderWidth.hairline, borderColor: on ? colors.brand.fill : colors.border.subtle, alignItems: 'center', justifyContent: 'center' }}>
                    {f.uri ? <Image source={{ uri: f.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessible={false} /> : <Text variant="label.control">{mmss(f.at)}</Text>}
                  </View>
                  <Text variant="meta.footnote" tone={f.best ? 'primary' : 'secondary'} style={f.best ? { fontWeight: parts.mainAction.weight } : undefined}>{f.best ? w.t('thumbnail.suggested') : mmss(f.at)}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t('thumbnail.finding')}</Text>
        )
      ) : null}
      {mode === 'photo' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
          {value.kind === 'photo' ? <Image source={{ uri: value.preview }} style={{ width: tileW, height: tileH, borderRadius: radius.sm }} resizeMode="cover" accessibilityLabel={w.t('thumbnail.yourPhoto')} testID={`${testID}-photo`} /> : null}
          <Button size="sm" variant="secondary" icon="photo" label={value.kind === 'photo' ? w.t('thumbnail.photoAnother') : w.t('thumbnail.photoChoose')} needs={[online(w, snap.connection === 'offline')]} disabled={busy} onPress={() => void choosePhoto()} testID={`${testID}-choose-photo`} />
        </View>
      ) : null}
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID={`${testID}-note`}>{note}</Text> : null}
    </View>
  );
}
