/**
 * Kind Words on the screen (registers/kind-words.v1.json; owner, 2026-12-08 and 2026-12-29): the card before a hurtful
 * message goes, with the rule and what happens next; the pause when it goes on; the cover for the person who gets it;
 * and every step in one sheet. One card for YuhChat, YuhYarn replies, YuhSupport, YuhComments and YuhKin.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { kindRule, kindWords as K, pauseAfter, stepSent, type KindFlag, type KindRule, type KindSteps } from '@yuhshi/registers/kind-words';
import { parts, space } from '@yuhshi/tokens';
import { Button, Check, Icon, IconButton, Row, Text, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { coverFor, hurtful } from '../kind-words';
import { AppSheet } from './AppSheet';

type W = ReturnType<typeof useApp>['w'];
export const ruleName = (w: W, rule: KindRule) => w.t(`kw.rule.${rule}` as WordKey);
/** "10 minutes", "1 hour", "1 day". */
export const longWords = (w: W, minutes: number) => minutes >= 1440 ? w.t('kw.day') : minutes >= 60 ? w.t('kw.hour') : w.t('kw.minutes', { n: w.number(minutes) });

/** The writer's own words with the hurtful part underlined, so nobody has to guess. */
function Marked({ words, flag }: { words: string; flag: KindFlag }) {
  const i = words.toLowerCase().indexOf(flag.word);
  const short = (x: string, end = false) => (x.length > 60 ? (end ? `…${x.slice(-60)}` : `${x.slice(0, 60)}…`) : x);
  if (i < 0) return <Text variant="body.secondary" tone="secondary" numberOfLines={2}>{words}</Text>;
  return (
    <Text variant="body.secondary" tone="secondary" numberOfLines={3}>
      {short(words.slice(0, i), true)}
      <Text variant="body.secondary" style={[{ fontWeight: '700', textDecorationLine: 'underline' }, { textDecorationStyle: 'wavy' } as object]}>{words.slice(i, i + flag.word.length)}</Text>
      {short(words.slice(i + flag.word.length))}
    </Text>
  );
}

/** Little room (very small screens, very large text, a phone on its side): the card is a sheet, so the writing bar is never cut. */
export function useKindInSheet(): boolean {
  const { height, fontScale } = useWindowDimensions();
  return useSpacing().compact || fontScale >= 1.6 || height < 560;
}

export type KindPlace = 'chat' | 'support' | 'public';

export function KindAsk({ flag, words, place, name = '', steps, warned = null, onChange, onAnyway, onSwap, testID }: {
  flag: KindFlag; words: string; place: KindPlace; name?: string; steps?: KindSteps | undefined; warned?: string | null;
  onChange: () => void; onAnyway: () => void;
  /** Puts calmer words in the box; what was written comes back with one tap. */
  onSwap?: (words: string) => void; testID: string;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const inSheet = useKindInSheet();
  // On a phone the card keeps to what is needed, so the messages above stay in sight.
  const roomy = useWindowDimensions().width >= 600 || inSheet;
  const [sheet, setSheet] = useState(false);
  const mild = flag.level === 1;
  const now = Date.now();
  const pause = place === 'chat' && !mild ? pauseAfter(steps, flag, now) : 0;
  const next = place === 'chat' && !mild && !pause ? pauseAfter(stepSent(steps, flag, 'next', now), flag, now) : 0;
  const stopped = !mild && place === 'chat' && warned !== null;
  const line = stopped ? w.t('kw.warned', { date: w.date(warned!, { day: 'numeric', month: 'long' }) })
    : mild ? w.t('kw.mild')
    : place === 'support' ? w.t('kw.support')
    : place === 'public' ? w.t(flag.level === 3 ? 'kw.publicHeld' : 'kw.publicCovered')
    : pause ? w.t('kw.pauses', { name, time: longWords(w, pause) })
    : next ? w.t('kw.coveredNext', { name, time: longWords(w, next) })
    : w.t('kw.covered', { name });
  const calm = flag.rule === 'B1' || flag.rule === 'T1' || flag.rule === 'H1' ? w.t(place === 'support' ? 'kw.calmUpset' : flag.rule === 'T1' ? 'kw.calmLater' : 'kw.calmHurt') : null;
  const title = mild ? ruleName(w, flag.rule) : w.t('kw.may', { rule: ruleName(w, flag.rule) });
  const card = (
    <View style={{ gap: inSheet ? space.md : space.xs, padding: space.md, borderRadius: parts.card.radius, backgroundColor: colors.background.secondary, borderStartWidth: 3, borderStartColor: mild ? colors.state.info.bright : colors.state.warning.bright }} accessibilityRole="alert" accessibilityLiveRegion="assertive" testID={testID}>
      {inSheet ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text variant="body.secondary" style={{ flex: 1, fontWeight: '700' }}>{title}</Text>
          {mild ? null : <View style={{ marginVertical: -space.sm }}><IconButton icon="yuh-faq" accessibilityLabel={w.t('kw.what')} onPress={() => setSheet(true)} testID={`${testID}-what`} /></View>}
        </View>
      )}
      {mild ? null : <Marked words={words} flag={flag} />}
      <Text variant="meta.footnote" tone="secondary" testID={`${testID}-next`}>{line}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" variant="secondary" label={w.t('kw.change')} onPress={onChange} testID={`${testID}-edit`} />
        {stopped ? null : <Button size="sm" variant="ghost" label={w.t(place === 'public' ? 'kind.post' : 'kw.anyway')} onPress={onAnyway} testID={`${testID}-send`} />}
        {calm && onSwap && roomy ? <Button size="sm" variant="ghost" label={w.t('kw.try', { words: calm })} onPress={() => onSwap(calm)} testID={`${testID}-calm`} /> : null}
        {mild || !inSheet ? null : <Button size="sm" variant="ghost" label={w.t('kw.what')} onPress={() => setSheet(true)} testID={`${testID}-what`} />}
      </View>
      <KindSheet open={sheet} place={place} name={name} onClose={() => setSheet(false)} />
    </View>
  );
  return inSheet ? <AppSheet open title={title} onClose={onChange} testID={`${testID}-sheet`}>{card}</AppSheet> : card;
}

/** Every step, in order, in plain words: what this phone does by itself and what only a person at YuhShi decides. */
export function KindSheet({ open, place, name, onClose }: { open: boolean; place: KindPlace; name?: string; onClose: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const who = name || w.t('kw.them');
  const first = place === 'chat'
    ? [w.t('kw.step.covered', { name: who }), w.t('kw.step.pause', { name: who, a: longWords(w, K.chat.pauseMinutes[0]!), b: longWords(w, K.chat.pauseMinutes[1]!), c: longWords(w, K.chat.pauseMinutes[2]!) }), w.t('kw.step.threat')]
    : place === 'support' ? [w.t('kw.step.helper'), w.t('kw.step.open'), w.t('kw.step.danger')] : [w.t('kw.step.publicCovered'), w.t('kw.step.publicHeld'), w.t('kw.step.publicCounts')];
  const people = K.people.lines.map((s) => w.t(`kw.people.${s}` as WordKey));
  const list = (items: string[], start: number) => items.map((x, i) => (
    <View key={x} style={{ flexDirection: 'row', gap: space.sm }}>
      <Text variant="body.primary" color={colors.brand.text} style={{ fontWeight: '700', minWidth: space.lg }}>{w.number(start + i)}</Text>
      <Text variant="body.primary" style={{ flex: 1 }}>{x}</Text>
    </View>
  ));
  return (
    <AppSheet open={open} title={w.t('kw.what')} onClose={onClose} testID="kind-sheet">
      <View style={{ gap: space.lg }}>
        <View style={{ gap: space.sm }}>
          <Text variant="heading.card" accessibilityRole="header">{w.t(place === 'support' ? 'kw.inSupport' : place === 'chat' ? 'kw.inChat' : 'kw.inPublic')}</Text>
          {list(first, 1)}
        </View>
        {place === 'support' ? null : (
          <View style={{ gap: space.sm }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('kw.ifReported')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('kw.peopleDecide')}</Text>
            {list(people, 1)}
          </View>
        )}
        <Text variant="body.secondary" tone="secondary">{w.t(place === 'chat' ? 'kw.private' : place === 'support' ? 'kw.supportSees' : 'kw.appeal')}</Text>
        {place === 'chat' ? <Text variant="body.secondary" tone="secondary">{w.t('kw.appeal')}</Text> : null}
      </View>
    </AppSheet>
  );
}

/** In the place of the writing bar while writing to one person is paused. Reading, Report, Block and help go on. */
export function KindPaused({ until, name, kept, testID }: { until: number; name: string; /** Words not sent are still there. */ kept: boolean; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [sheet, setSheet] = useState(false);
  const day = new Date(until).toDateString() !== new Date().toDateString();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.sm }} accessibilityLiveRegion="polite" testID={testID}>
      <Icon name="pause" color={colors.text.secondary} />
      <View style={{ flex: 1, gap: space.xs }}>
        <Text variant="body.secondary" style={{ fontWeight: '700' }}>{w.t('kw.pausedUntil', { name, time: w.date(new Date(until).toISOString(), day ? { weekday: 'long', hour: 'numeric', minute: '2-digit' } : { timeStyle: 'short' }) })}</Text>
        <Text variant="meta.footnote" tone="secondary">{[w.t('kw.pausedWhy'), kept ? w.t('kw.pausedKept') : null].filter(Boolean).join(' ')}</Text>
      </View>
      <IconButton icon="yuh-faq" accessibilityLabel={w.t('kw.what')} onPress={() => setSheet(true)} testID={`${testID}-what`} />
      <KindSheet open={sheet} place="chat" name={name} onClose={() => setSheet(false)} />
    </View>
  );
}

/** What the reader sees in the place of hurtful words: the rule, and the choice. Nothing of the words. */
export function Covered({ flag, onShow, onReport, onHelp, testID }: { flag: KindFlag; onShow: () => void; onReport?: (() => void) | undefined; onHelp?: (() => void) | undefined; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs, borderRadius: parts.chat.bubbleRadius, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border.control, paddingHorizontal: parts.chat.bubbleInline, paddingVertical: parts.chat.bubbleBlock }} testID={testID}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <Icon name="hide" size={18} color={colors.text.secondary} />
        <Text variant="body.secondary" style={{ flexShrink: 1, fontWeight: '700' }}>{flag.level === 1 ? ruleName(w, flag.rule) : w.t('kw.may', { rule: ruleName(w, flag.rule) })}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        <Button size="sm" variant="ghost" label={w.t('kw.show')} accessibilityHint={w.t('kw.showHint')} onPress={onShow} testID={`${testID}-show`} />
        {onReport && flag.level > 1 ? <Button size="sm" variant="ghost" label={w.t('kw.report')} onPress={onReport} testID={`${testID}-report`} /> : null}
        {onHelp && flag.level === 3 ? <Button size="sm" variant="ghost" icon="safety" label={w.t('help.title')} onPress={onHelp} testID={`${testID}-help`} /> : null}
      </View>
    </View>
  );
}

/** Any public writing bar: the rule is named before hurtful words go, in the place above the box. */
export function useKindFirst(words: string, send: () => void, testID: string): { send: () => void; above: ReactNode } {
  const [ask, setAsk] = useState<KindFlag | null>(null);
  useEffect(() => setAsk(null), [words]);
  return {
    send: () => {
      const flag = hurtful(words);
      if (!flag) return send();
      // The question takes the keyboard's room, so it and its buttons show whole on small screens too.
      Keyboard.dismiss();
      setAsk(flag);
    },
    above: ask ? <KindAsk flag={ask} words={words.trim()} place="public" onChange={() => setAsk(null)} onAnyway={() => {
      setAsk(null);
      send();
    }} testID={testID} /> : null,
  };
}

/** What the server says about public words: whose rule, and whether a person has looked (registers/violations.v1.json covered). */
export type WordsCover = { rule: KindRule; level: number; state: 'may' | 'held' | 'clear' | 'breaks' };
/**
 * Words anyone can read, with their cover: held ones aren't there at all, hurtful ones wait for Show, and their own
 * writer sees them as written with what others see. `children` is the words with everything that hangs on them.
 */
export function PublicWords({ cover, words, mine, onReport, children, testID }: { cover?: WordsCover | undefined; words: string; mine: boolean; onReport?: (() => void) | undefined; children: ReactNode; testID: string }) {
  const { w, prefs } = useApp();
  const [shown, setShown] = useState(false);
  if (mine) {
    const line = !cover || cover.state === 'clear' ? null : cover.state === 'held' ? 'kw.mineHeld' : cover.state === 'breaks' ? 'kw.mineBreaks' : 'kw.mineCovered';
    return (
      <>
        {children}
        {line ? (
          <Text variant="meta.footnote" tone="secondary" testID={`${testID}-mine`}>{w.t(line)}</Text>
        ) : null}
      </>
    );
  }
  if (cover?.state === 'held') return <Text variant="body.secondary" tone="secondary" style={{ fontStyle: 'italic' }} testID={`${testID}-held`}>{w.t('kw.held')}</Text>;
  // A person looked and it is fine: never covered here either, whatever this device thinks. Swearing alone is the reader's own choice.
  const flag: KindFlag | null = cover?.state === 'clear' ? null : cover ? (prefs.kindCover === false ? null : { rule: cover.rule, level: cover.level as 1 | 2 | 3, word: '' }) : prefs.kindMask ? coverFor(words, { cover: false, mask: true }) : null;
  if (!flag) return <>{children}</>;
  if (!shown) return <Covered flag={flag} onShow={() => setShown(true)} onReport={onReport} testID={testID} />;
  return (
    <>
      {children}
      <View style={{ alignSelf: 'flex-start', marginStart: -space.sm }}><Button size="sm" variant="ghost" label={w.t('kw.hideAgain')} onPress={() => setShown(false)} testID={`${testID}-again`} /></View>
    </>
  );
}
/** The same in one line, where only a line fits (a row, a live chat). */
export function useOneLine() {
  const { w, prefs } = useApp();
  return (words: string, cover: WordsCover | undefined, mine: boolean): { text: string; covered: boolean } =>
    mine || !cover || cover.state === 'clear' ? { text: words, covered: false } : cover.state === 'held' ? { text: w.t('kw.held'), covered: true } : prefs.kindCover === false ? { text: words, covered: false } : { text: w.t('kw.may', { rule: ruleName(w, cover.rule) }), covered: true };
}
export const reasonFor = (f: KindFlag) => kindRule(f.rule).report;

/** Settings › Safety: what you see covered, and what happens after hurtful words. */
export function KindChoices() {
  const { w, prefs, setPrefs } = useApp();
  const [sheet, setSheet] = useState(false);
  return (
    <View testID="kind-choices">
      <Check label={w.t('kw.set.cover')} hint={w.t('kw.set.coverHint')} checked={prefs.kindCover !== false} onChange={(kindCover) => setPrefs({ kindCover })} testID="kind-cover" />
      <Check label={w.t('kw.set.mask')} hint={w.t('kw.set.maskHint')} checked={prefs.kindMask === true} onChange={(kindMask) => setPrefs({ kindMask })} testID="kind-mask" />
      <Row icon="safety" action title={w.t('kw.what')} onPress={() => setSheet(true)} testID="kind-steps" />
      <KindSheet open={sheet} place="chat" onClose={() => setSheet(false)} />
    </View>
  );
}
