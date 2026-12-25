import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import type { SoundSection } from '@yuhshi/registers/rights';
import { space } from '@yuhshi/tokens';
import { Button, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import type { VideoEdit } from './timeline';

/**
 * The copyright check in the video editor (owner, 2026-12-10; registers/rights.v1.json fixes): each section of the
 * sound that matched a registered song, with Mute this part, Replace this part (silent there, with a track from
 * YuhShi's music library) and Cut this part, and Replace the whole sound. A fixed section says how it was fixed. The
 * server checks the finished video again when it is sent; nothing is decided here.
 */
export type SectionFix = 'open' | 'muted' | 'replaced' | 'cut';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// A section's end rounds up, so a short section never reads as starting and ending in the same second.
const clockEnd = (s: number) => clock(Math.ceil(s));

/** How a section stands in an edit: cut when no part plays any of it, muted where the sound is silent over it. */
export function sectionFix(e: VideoEdit, m: Pick<SoundSection, 'from' | 'to'>): SectionFix {
  if (!e.sound) return e.added ? 'replaced' : 'muted';
  const plays = e.parts.some((p) => p.start < m.to - 0.05 && p.end > m.from + 0.05);
  if (!plays) return 'cut';
  const silent = (e.quiet ?? []).some((q) => q.from <= m.from + 0.05 && q.to >= m.to - 0.05);
  if (!silent) return 'open';
  return e.added?.kind === 'library' || e.added?.kind === 'partner' ? 'replaced' : 'muted';
}

export function SoundCheck({ edit, marks, onSeek, onFix, onReplaceAll }: {
  edit: VideoEdit;
  marks: readonly SoundSection[];
  onSeek: (t: number) => void;
  onFix: (how: 'mute' | 'replace' | 'cut', m: SoundSection) => void;
  onReplaceAll: () => void;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const open = marks.filter((m) => sectionFix(edit, m) === 'open').length;
  return (
    <View style={{ gap: space.xs }} testID="sound-check">
      <Text variant="label.control" accessibilityRole="header" accessibilityLiveRegion="polite" testID="sound-check-title">
        {open ? w.tn('soundCheck.open', open) : w.t('soundCheck.allFixed')}
      </Text>
      {marks.map((m, i) => {
        const fix = sectionFix(edit, m);
        return (
          <View key={`${m.song}-${m.from}`} style={{ gap: space.xxs }} testID={`sound-check-${i}`}>
            <Button
              size="sm"
              variant="ghost"
              label={w.t('soundCheck.section', { title: m.title, artist: m.artist, from: clock(m.from), to: clockEnd(m.to) })}
              accessibilityHint={w.t('soundCheck.seek')}
              onPress={() => onSeek(m.from)}
              testID={`sound-check-${i}-seek`}
            />
            {fix === 'open' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <Button size="sm" variant="secondary" icon="sound-off" label={w.t('soundCheck.mute')} onPress={() => onFix('mute', m)} testID={`sound-check-${i}-mute`} />
                <Button size="sm" variant="secondary" icon="music" label={w.t('soundCheck.replace')} onPress={() => onFix('replace', m)} testID={`sound-check-${i}-replace`} />
                <Button size="sm" variant="secondary" icon="trim" label={w.t('soundCheck.cut')} onPress={() => onFix('cut', m)} testID={`sound-check-${i}-cut`} />
              </View>
            ) : (
              <Text variant="meta.footnote" color={colors.state.success.text} testID={`sound-check-${i}-done`}>{w.t(`soundCheck.fixed.${fix}` as WordKey)}</Text>
            )}
          </View>
        );
      })}
      {open ? <Button size="sm" variant="ghost" icon="music" label={w.t('soundCheck.replaceAll')} onPress={onReplaceAll} testID="sound-check-replace-all" /> : null}
    </View>
  );
}
