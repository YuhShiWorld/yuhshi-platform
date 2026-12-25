/**
 * YuhShi Day in YuhStudio (Master Blueprint L37): while it is YuhShi Day where the person is, YuhEdit's text tools
 * (pictures and videos alike) offer the Day frame and the Day stickers in one sheet. The rest of the year, and where
 * YuhShi's safety staff paused the Day's "studio" part (Console › YuhShi Day), the button isn't there. A draft that
 * already has them keeps them.
 */
import { useEffect, useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import { parts, radius, space } from '@yuhshi/tokens';
import { Button, Text, pressStyle, useReducedMotion, useTheme } from '@yuhshi/ui';
import { dayFor } from '@yuhshi/registers/yuhshi-day';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { myZone, useDayOn, type DayState } from '../day';
import { dayStickerBox, dayStickers, dayStickerUri, dayStickerWords, readyDayFrame, readyDayStickers } from './day-studio';

const F = parts.dayStudio;

/** The year of the Day going on where this person is, or null: the rest of the year, or while "studio" is paused. */
export function useDayStudio(): number | null {
  const { session, snap } = useApp();
  const on = useDayOn();
  const [paused, setPaused] = useState(false);
  const online = snap.connection !== 'offline';
  useEffect(() => {
    if (!on || !online) return;
    let live = true;
    const zone = myZone();
    void session.api.get<DayState>(`/v1/day?tz=${encodeURIComponent(zone)}`).then((r) => live && r.ok && setPaused(r.data.paused.includes('studio')));
    return () => {
      live = false;
    };
  }, [on, online, session]);
  // The Day works offline (its date comes from one rule); a pause is only known once the server has said so.
  if (!on || paused || Platform.OS !== 'web') return null;
  return dayFor(new Date(), myZone()).year;
}

export function DayStudioButton({ year, frame, onFrame, onSticker }: { year: number; frame: boolean; onFrame: (on: boolean) => void; onSticker: (code: string) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void Promise.all([readyDayStickers(), readyDayFrame(year)]).then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [open, year]);
  const t = (k: 'studio.day.badge' | 'studio.day.globe' | 'studio.day.hello', p?: Record<string, string>) => w.t(k, p);
  return (
    <>
      <Button size="sm" variant="secondary" icon="stamp" label={w.t('studio.day.button')} onPress={() => setOpen(true)} testID="editor-day" />
      <AppSheet open={open} title={w.t('studio.day.title')} onClose={() => setOpen(false)} testID="editor-day-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('studio.day.about')}</Text>
          <Button
            fullWidth
            variant={frame ? 'primary' : 'secondary'}
            selected={frame}
            icon="stamp"
            label={w.t(frame ? 'studio.day.frameOn' : 'studio.day.frame')}
            onPress={() => onFrame(!frame)}
            testID="editor-day-frame"
          />
          <Text variant="label.control">{w.t('studio.day.stickers')}</Text>
          <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: F.tileGap }} testID="editor-day-stickers">
            {dayStickers(year).map((code) => {
              const uri = ready ? dayStickerUri(code) : null;
              const box = dayStickerBox(code, F.tile);
              return (
                <Pressable
                  key={code}
                  accessibilityRole="button"
                  accessibilityLabel={dayStickerWords(code, t)}
                  onPress={() => {
                    setOpen(false);
                    onSticker(code);
                  }}
                  style={({ pressed }) => [{ flexGrow: 1, flexBasis: F.tileBasis, minHeight: F.tile, minWidth: F.tile, padding: space.xs, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.background.secondary }, pressStyle(pressed, reduced)]}
                  testID={`editor-day-${code.split(':')[2]}`}
                >
                  {uri ? <Image source={{ uri }} style={{ width: box.w, height: box.h, maxWidth: '100%' }} resizeMode="contain" accessibilityIgnoresInvertColors /> : <View style={{ width: box.w, height: box.h, borderRadius: radius.md, backgroundColor: colors.border.control, opacity: 0.4 }} />}
                </Pressable>
              );
            })}
          </View>
        </View>
      </AppSheet>
    </>
  );
}
