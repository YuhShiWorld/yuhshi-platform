import { need, needChoice } from '../needs';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { languageLabel } from '../lists';
import { isLow, translation as T } from '@yuhshi/registers/translation';
import { radius, space, touchTarget } from '@yuhshi/tokens';
import { Button, Check, Row, StarRating, Text, TextField, TranslatedText, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { TapAWord } from './Phrases';

/** Language Settings, opened from the rating sheet anywhere; the shell gives the way there. */
let toLanguage: (() => void) | null = null;
export function setLanguageSettingsOpener(f: (() => void) | null) {
  toLanguage = f;
}
export function openLanguageSettings() {
  toLanguage?.();
}

/**
 * RATING (owner, 2026-12-17, LOCKED): the line under translated words and the sheet behind "Rate". The line is the one
 * shared `TranslatedText`; the sheet rates (staff only, through the outbox), switches to the original, shows both,
 * stops translating a language (with Undo) and opens Language Settings. "Offensive" hides the translation for this
 * reader at once and goes to the urgent fix queue.
 */
export function TranslatedLine({ from, showingOriginal, onToggle, onRate, improved = false, testID }: { from: string; showingOriginal: boolean; onToggle: () => void; onRate: () => void; improved?: boolean; testID?: string }) {
  const { w } = useApp();
  return (
    <TranslatedText
      from={languageLabel(from, w.lang)}
      showingOriginal={showingOriginal}
      onToggle={onToggle}
      onRate={onRate}
      words={{ translatedFrom: w.t('translation.from', { language: '{language}' }), original: w.t('translation.original'), seeOriginal: w.t('translation.seeOriginal'), seeTranslation: w.t('translation.seeTranslation'), rate: w.t('translation.rate'), improved: w.t('translation.improved') }}
      improved={improved}
      testID={testID}
    />
  );
}

export function TranslationSheet({ open, onClose, textKind, textId, from, to, original, showingOriginal, onToggle, both, onBoth, onNever, onSettings, onOffensive }: { open: boolean; onClose: () => void; textKind: string; textId: string; from: string; to: string; original?: string; showingOriginal: boolean; onToggle: () => void; both: boolean; onBoth: (on: boolean) => void; onNever: (on: boolean) => void; onSettings: () => void; onOffensive: () => void }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const [stars, setStars] = useState<number | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [better, setBetter] = useState('');
  const [sent, setSent] = useState(false);
  const [never, setNever] = useState(false);
  useEffect(() => {
    if (open) {
      setSent(false);
      setNever(false);
    }
  }, [open]);
  const me = snap.me?.userId ?? '';
  const fromName = languageLabel(from, w.lang);
  const send = () => {
    if (!stars) return;
    void session.queue('translation.rated', me, { textKind, textId, from, to, stars, reason: stars && isLow(stars) ? reason : null, better: better.trim() || null }, 'essential');
    if (reason === 'offensive' && stars && isLow(stars)) onOffensive();
    setSent(true);
  };
  const stopFrom = (on: boolean) => {
    setNever(on);
    onNever(on);
    void session.queue('translation.prefs_set', me, { lang: from, choice: on ? 'never' : 'ask' }, 'essential');
  };
  return (
    <AppSheet open={open} title={w.t('translation.sheetTitle')} onClose={onClose} testID="translation-sheet">
      <View style={{ gap: space.lg }}>
        <Text variant="body.secondary" tone="secondary">{w.t('translation.fromTo', { from: fromName, to: languageLabel(to, w.lang) })}</Text>
        {sent ? (
          <Text variant="body.primary" accessibilityLiveRegion="polite" testID="translation-thanks">{w.t('translation.thanks')}</Text>
        ) : (
          <View style={{ gap: space.md }}>
            <StarRating value={stars} onChange={setStars} label={w.t('translation.sheetTitle')} words={[1, 2, 3, 4, 5].map((n) => w.t(`translation.star.${n}` as WordKey)) as [string, string, string, string, string]} testID="translation-stars" />
            {stars && isLow(stars) ? (
              <View style={{ gap: space.sm }} testID="translation-reasons">
                <Text variant="label.control">{w.t('translation.why')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {T.reasons.map((r) => (
                    <Pressable
                      key={r}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: reason === r }}
                      aria-checked={reason === r}
                      onPress={() => setReason(r)}
                      style={({ pressed }) => ({ minHeight: touchTarget.min - space.sm, paddingHorizontal: space.md, borderRadius: radius.full, justifyContent: 'center', backgroundColor: reason === r ? colors.text.primary : colors.background.secondary, opacity: pressed ? 0.8 : 1 })}
                      testID={`translation-reason-${r}`}
                    >
                      <Text variant="label.control" color={reason === r ? colors.background.main : colors.text.primary}>{w.t(`translation.reason.${r}` as WordKey)}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextField label={w.t('translation.better')} value={better} onChangeText={setBetter} multiline maxLength={T.betterWordingMax} testID="translation-better" />
              </View>
            ) : null}
            <Button label={w.t('translation.send')} needs={[need(!!stars, w.t('need.stars'))]} onPress={send} testID="translation-send" />
          </View>
        )}
        {/* Tap a word: its meaning, a culture note and Save to My phrases (RATING improvements 4, 10, 13). */}
        {original ? <TapAWord original={original} from={from} to={to} /> : null}
        <View>
          <Row icon="translate" title={showingOriginal ? w.t('translation.seeTranslation') : w.t('translation.seeOriginal')} onPress={onToggle} testID="translation-toggle" />
          <View style={{ paddingVertical: space.xs }}>
            <Check label={w.t('translation.showBoth')} checked={both} onChange={onBoth} testID="translation-both" />
            <Check label={w.t('translation.never', { language: fromName })} hint={never ? w.t('translation.neverDone', { language: fromName }) : undefined} checked={never} onChange={stopFrom} testID="translation-never" />
          </View>
          <Row icon="settings" title={w.t('translation.settings')} onPress={onSettings} testID="translation-settings" />
        </View>
      </View>
    </AppSheet>
  );
}
