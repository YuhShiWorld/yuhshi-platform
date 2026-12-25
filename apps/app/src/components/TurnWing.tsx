/**
 * Wings in a YuhShi (registers/turn-wings.v1.json; Master Blueprint L23): under each of the other person's turns, one
 * quick reaction with its phrase in a language you speak; under yours, theirs, with its meaning in your language. Only
 * the two of you see it. Giving one works offline and goes with everything else that waits.
 */
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { turnWings, wingLanguages, wingPhrase, wingsIn, type Wing } from '@yuhshi/registers/turn-wings';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Button, ChipTabs, IconButton, Text, WingGesture, announcePlayback, threadHue, useMenuSort, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { isolate } from '../text-breaks';

export type { Wing };
type Swap = { id: string; status: string; partner: { username: string | null } | null };
type Words = ReturnType<typeof useApp>['w'];

const speech = () => (Platform.OS === 'web' && typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis ? speechSynthesis : null);
/** The device's own voice for a language; without one there is nothing to hear, so no button shows. */
function useVoice(lang: string): (() => (words: string) => void) | null {
  const find = () => speech()?.getVoices().find((v) => v.lang.toLowerCase().split(/[-_]/)[0] === lang) ?? null;
  const [voice, setVoice] = useState(find);
  useEffect(() => {
    const s = speech();
    const again = () => setVoice(find());
    again();
    s?.addEventListener?.('voiceschanged', again);
    return () => s?.removeEventListener?.('voiceschanged', again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
  return voice
    ? () => (words) => {
        const u = new SpeechSynthesisUtterance(words);
        u.lang = voice.lang;
        u.voice = voice;
        speech()?.cancel();
        speech()?.speak(u);
      }
    : null;
}

const meaningOf = (w: Words, wing: Wing) => w.t(`wing.kind.${wing.kind}` as WordKey);
/** The meaning and the language, unless the phrase is in the reader's own. */
const underOf = (w: Words, wing: Wing) => (wing.lang === w.lang.split('-')[0] ? null : w.t('wing.means', { meaning: meaningOf(w, wing), language: languageLabel(wing.lang, w.lang) }));

export function TurnWing({ x, by, step, wing, who }: { x: Swap; by: 'me' | 'them'; step: 'share' | 'try'; wing: Wing | null; who: string }) {
  if (by === 'me') return wing ? <WingShown id={`${x.id}-${step}`} wing={wing} who={who} hue={threadHue(x.partner?.username ?? who)} /> : null;
  return <Mine x={x} step={step} wing={wing} who={who} />;
}

/** Someone's wing on your turn or clue: it plays once when you see it, and again when you tap it. `named` says whose it is, in a group. */
export function WingShown({ id, wing, who, hue, named }: { id: string; wing: Wing; who: string; hue: string; named?: boolean }) {
  const { w } = useApp();
  const [play, setPlay] = useState(0);
  const voice = useVoice(wing.lang);
  const phrase = wingPhrase(wing);
  if (!phrase) return null;
  const under = underOf(w, wing);
  const said = under ? w.t('wing.said', { name: who, phrase: isolate(phrase), meaning: meaningOf(w, wing), language: languageLabel(wing.lang, w.lang) }) : w.t('wing.saidSame', { name: who, phrase: isolate(phrase) });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      <Pressable accessibilityRole="button" accessibilityLabel={said} onPress={() => setPlay((n) => n + 1)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1, minHeight: parts.wings.size }} testID={`wing-theirs-${id}`}>
        <WingGesture kind={wing.kind} hue={hue} play={play} />
        <View style={{ flexShrink: 1 }}>
          <Text variant="body.primary" style={{ fontWeight: '700' }}>{isolate(phrase)}</Text>
          {under || named ? <Text variant="meta.footnote" tone="secondary">{[named ? isolate(who) : null, under].filter(Boolean).join(' · ')}</Text> : null}
        </View>
      </Pressable>
      {voice ? <IconButton icon="sound" accessibilityLabel={w.t('wing.hear', { phrase: isolate(phrase) })} onPress={() => { setPlay((n) => n + 1); voice()(phrase); }} testID={`wing-hear-${id}`} /> : null}
    </View>
  );
}

/** Your wing on their turn: it works offline and goes with everything else that waits. */
function Mine({ x, step, wing, who }: { x: Swap; step: string; wing: Wing | null; who: string }) {
  const { session, snap } = useApp();
  const sent = snap.outbox.items.filter((o) => o.type === 'turn.reacted' && o.subject === x.id && (o.payload as { step?: string }).step === step).at(-1);
  const refused = sent?.state === 'needs-attention';
  const { kind, lang, form } = (sent?.payload ?? {}) as { kind?: Wing['kind'] | null; lang?: string; form?: number };
  return (
    <WingPick
      id={`${x.id}-${step}`}
      wing={wing}
      who={who}
      can={turnWings.where.includes(x.status)}
      refused={refused}
      waiting={sent && !refused ? { wing: kind ? { kind, lang: lang!, form: form ?? 0 } : null } : null}
      onGive={(next) => session.queue('turn.reacted', x.id, { step, ...(next ?? { kind: null }) }, 'essential').then(Boolean)}
    />
  );
}

/** Giving, changing or taking back a wing: one button, and the choices open in place. */
export function WingPick({ id, wing: kept, who, can, refused = false, waiting = null, onGive }: { id: string; wing: Wing | null; who: string; can: boolean; refused?: boolean; waiting?: { wing: Wing | null } | null; onGive: (next: Wing | null) => Promise<boolean> }) {
  const { w, snap } = useApp();
  const { colors } = useTheme();
  const sort = useMenuSort();
  // What was chosen shows at once and while it waits to be sent (offline too); the server's answer takes over when the
  // list loads. One that YuhShi refused is said so, and what was there before shows again.
  const [now, setNow] = useState<{ wing: Wing | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [play, setPlay] = useState(0);
  const languages = wingLanguages(snap.me?.languages ?? [], w.lang);
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = refused ? null : (waiting ?? now);
  const wing = shown ? shown.wing : kept;
  const lang = chosen ?? (wing && languages.includes(wing.lang) ? wing.lang : languages[0]!);
  const same = (a: Wing | null, b: Wing | null) => a?.kind === b?.kind && a?.lang === b?.lang && a?.form === b?.form;
  useEffect(() => {
    if (now && same(now.wing, kept)) setNow(null);
  }, [kept, now]);
  if (!can && !wing) return null;
  const phrase = wing ? wingPhrase(wing) : null;
  const hue = threadHue(snap.me?.username ?? '');

  async function give(next: Wing | null) {
    setOpen(false);
    setNow({ wing: next });
    setPlay((n) => n + 1);
    const ok = await onGive(next);
    if (!ok) setNow(null);
    setFailed(!ok);
    if (ok) announcePlayback(next ? w.t('wing.sent', { phrase: isolate(wingPhrase(next)!) }) : w.t('wing.taken'));
  }

  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }} testID={`wing-mine-${id}`}>
      {wing && phrase ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={w.t('wing.change', { name: who, phrase: isolate(phrase) })}
          accessibilityState={{ expanded: open }}
          aria-expanded={open}
          onPress={() => setOpen((o) => !o)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: parts.wings.size }}
          testID={`wing-given-${id}`}
        >
          <WingGesture kind={wing.kind} hue={hue} play={play || null} />
          <Text variant="body.primary" style={{ fontWeight: '700', flexShrink: 1 }}>{isolate(phrase)}</Text>
        </Pressable>
      ) : (
        <Button size="sm" variant="ghost" icon="rail-react" label={w.t('wing.react')} accessibilityLabel={w.t('wing.reactTo', { name: who })} onPress={() => setOpen((o) => !o)} testID={`wing-open-${id}`} />
      )}
      {open ? (
        <View style={{ alignSelf: 'stretch', gap: space.sm }} testID={`wing-choices-${id}`}>
          {languages.length > 1 ? <ChipTabs label={w.t('wing.in')} wrap tabs={languages.map((l) => ({ value: l, label: languageLabel(l, w.lang) }))} value={lang} onChange={(l) => l && setChosen(l)} testID="wing-language" /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {sort(wingsIn(lang), (o) => meaningOf(w, o)).map((o) => {
              const on = same(o, wing);
              return (
                <Pressable
                  key={`${o.kind}-${o.form}`}
                  accessibilityRole="button"
                  accessibilityLabel={underOf(w, o) ? w.t('wing.option', { phrase: isolate(o.phrase), meaning: meaningOf(w, o) }) : o.phrase}
                  accessibilityState={{ selected: on }}
                  aria-pressed={on}
                  onPress={() => void give({ kind: o.kind, lang: o.lang, form: o.form })}
                  testID={`wing-${o.kind}-${o.form}`}
                  style={({ pressed }) => ({
                    flexBasis: parts.wings.tileMin,
                    flexGrow: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.xs,
                    padding: space.xs,
                    borderRadius: parts.card.radius,
                    borderWidth: borderWidth.hairline * 2,
                    borderColor: on ? colors.brand.text : colors.border.control,
                    backgroundColor: on ? colors.selected.fill : pressed ? colors.background.secondary : 'transparent',
                  })}
                >
                  <WingGesture kind={o.kind} hue={hue} size={parts.wings.tile} />
                  <View style={{ flexShrink: 1 }}>
                    <Text variant="body.secondary" style={{ fontWeight: '700' }}>{isolate(o.phrase)}</Text>
                    {underOf(w, o) ? <Text variant="meta.footnote" tone="secondary">{meaningOf(w, o)}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
          <Text variant="meta.footnote" tone="secondary">{w.t('wing.private', { name: who })}</Text>
          {wing ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="close" label={w.t('wing.takeBack')} onPress={() => void give(null)} testID={`wing-back-${id}`} /></View> : null}
        </View>
      ) : null}
      {failed || refused ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t('wing.failed')}</Text> : null}
    </View>
  );
}
