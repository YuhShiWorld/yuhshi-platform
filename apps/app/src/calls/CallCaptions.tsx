import { View } from 'react-native';
import { cinemaFor, parts, space } from '@yuhshi/tokens';
import { Text, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import type { CaptionState, TheirLine } from './live-captions';

/**
 * Live captions over a call (registers/calls.v1.json liveCaptions): the newest words of each speaker (one in a
 * two-person call, up to `groupLines` in a room), in your language when your phone can translate them, on dark glass;
 * read out politely to screen readers. Says plainly when this phone can't make captions of your words. `compact` (over
 * a room's pictures) puts the name and the words on one line, so the pictures stay in view; a long name keeps to one
 * line (ending in …) rather than breaking a word at large text.
 */
export function CallCaptions({ state, lines, nameOf, compact = false }: { state: CaptionState; lines: readonly TheirLine[]; nameOf: (from: string) => string; compact?: boolean }) {
  const { w } = useApp();
  const cinema = cinemaFor('dark');
  // On small screens and at large text the name sits above the words, so they take fewer lines.
  const stacked = useSpacing().compact;
  // Over the pictures (compact) the notice is one short line, so it never hides a picture or a name; the whole
  // sentence is still read out to screen readers.
  const note = state === 'no-speech' ? w.t('call.captionsNoSpeech') : state === 'no-mic' ? w.t('call.captionsMicOff') : null;
  const shortNote = state === 'no-speech' ? w.t('call.captionsNoSpeechShort') : state === 'no-mic' ? w.t('call.captionsMicOffShort') : null;
  if (!lines.length && !note) return null;
  return (
    <View style={{ alignSelf: 'center', maxWidth: 560, width: '100%', gap: space.xs, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, borderRadius: parts.card.radius, paddingHorizontal: compact ? space.sm : space.md, paddingVertical: compact ? space.xs : space.sm }} accessibilityLiveRegion="polite" testID="call-captions-lines">
      {lines.map((l, i) => {
        const name = isolate(nameOf(l.from));
        return (
          <View key={l.from} style={{ gap: space.xxs }} testID={i === 0 ? 'call-captions-theirs-line' : `call-captions-line-${i}`}>
            {compact ? (
              // The name and the words side by side, each keeping its own direction (a speaker's English in an Arabic room).
              <View style={stacked ? {} : { flexDirection: 'row', gap: space.xs, alignItems: 'flex-start' }}>
                <Text variant="body.secondary" color={cinema.inkSoft} bold numberOfLines={1} style={stacked ? {} : { flexShrink: 0, maxWidth: '40%' }}>{name}</Text>
                <Text variant="body.secondary" color={cinema.ink} style={stacked ? {} : { flex: 1 }} {...(l.translated ? {} : ({ lang: l.lang } as object))} testID={i === 0 ? 'call-captions-theirs' : undefined}>{l.translated ? l.text : isolate(l.text)}</Text>
              </View>
            ) : (
              <>
                <Text variant="body.primary" color={cinema.ink} {...(l.translated ? {} : ({ lang: l.lang } as object))} testID={i === 0 ? 'call-captions-theirs' : undefined}>{l.translated ? l.text : isolate(l.text)}</Text>
                <Text variant="meta.footnote" color={cinema.inkSoft} testID={i === 0 ? 'call-captions-source' : undefined}>
                  {l.translated && l.text !== l.original ? w.t('call.captionsTranslated', { name }) : l.translated ? name : w.t('call.captionsOwnWords', { name })}
                </Text>
              </>
            )}
          </View>
        );
      })}
      {note ? <Text variant="meta.footnote" color={cinema.inkSoft} numberOfLines={compact ? 1 : undefined} accessibilityLabel={note} testID="call-captions-note">{compact ? shortNote : note}</Text> : null}
    </View>
  );
}
