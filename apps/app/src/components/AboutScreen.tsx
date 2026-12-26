/**
 * What's this? (registers/screen-help.v1.json): what the screen someone is on is for, and Listen to this screen. Opened only
 * by the person: from Search, the question mark on wide screens, or ? on a keyboard.
 */
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { helpOf } from '@yuhshi/registers/screen-help';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, cardLift, IconButton, Text, useSpacing, useTheme } from '@yuhshi/ui';
import { openAssist } from '../assist';
import { useApp } from '../context';
import { backALittle, canListen, hideNoVoice, nextSpeed, pauseReading, startReading, stopReading, useReading } from '../read-aloud';
import { AppSheet } from './AppSheet';

export function AboutScreen({ id, title, open, onClose }: { id: string; title: string; open: boolean; onClose: () => void }) {
  const { w } = useApp();
  const of = helpOf(id);
  return (
    <AppSheet open={open} title={title} onClose={onClose} testID="about-screen">
      <View style={{ gap: space.md, paddingBottom: space.md }}>
        {of ? <Text variant="body.primary" testID="about-words">{w.t(`help.of.${of}` as WordKey)}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {canListen() ? <Button size="sm" variant="primary" icon="sound" label={w.t('help.listen')} onPress={() => { onClose(); setTimeout(() => startReading(w.lang), 250); }} testID="about-listen" /> : null}
          <Button size="sm" variant="secondary" icon="idea" label={w.t('help.ask')} onPress={() => { onClose(); openAssist(); }} testID="about-ask" />
        </View>
      </View>
    </AppSheet>
  );
}

/** The small bar while a screen is read: where it is shows on the page itself. */
export function ReadingBar({ screenId, bottom }: { screenId: string; bottom: number }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const r = useReading();
  const { compact } = useSpacing();
  // Another screen, a call or a video: the voice stops.
  useEffect(() => () => stopReading(), [screenId]);
  useEffect(() => {
    if (!r.on || Platform.OS !== 'web') return;
    const quiet = (e: Event) => {
      if (e.target instanceof HTMLMediaElement && !e.target.muted) stopReading();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && stopReading();
    document.addEventListener('play', quiet, true);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('play', quiet, true);
      document.removeEventListener('keydown', esc);
    };
  }, [r.on]);
  if (r.noVoice) return <View style={{ position: 'absolute', start: space.md, end: space.md, bottom: bottom + space.sm }}><Banner tone="info" icon="sound" message={w.t('listen.noVoice')} action={{ label: w.t('common.close'), onPress: hideNoVoice }} testID="listen-no-voice" /></View>;
  if (!r.on) return null;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel={w.t('listen.reading')} testID="listen-bar" {...({ dataSet: { unread: '' } } as object)} style={{ position: 'absolute', bottom: bottom + space.sm, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, borderRadius: parts.card.radius, borderWidth: parts.card.border, borderColor: colors.border.subtle, backgroundColor: colors.background.card, ...cardLift(colors.elevation.card) }}>
      {/* Very large text on a small phone: the three that matter most fit. */}
      {compact ? null : <IconButton icon="back" accessibilityLabel={w.t('listen.back')} onPress={backALittle} testID="listen-back" />}
      <IconButton icon={r.paused ? 'play' : 'pause'} accessibilityLabel={w.t(r.paused ? 'listen.go' : 'listen.pause')} onPress={pauseReading} testID="listen-pause" />
      <View style={{ justifyContent: 'center' }}><Button size="sm" variant="ghost" label={`${w.number(r.speed)}×`} accessibilityLabel={w.t('listen.speed', { n: w.number(r.speed) })} onPress={nextSpeed} testID="listen-speed" /></View>
      <IconButton icon="close" accessibilityLabel={w.t('listen.stop')} onPress={stopReading} testID="listen-stop" />
    </View>
  );
}
