import { useEffect, useState } from 'react';
import { Platform as RNPlatform, Pressable, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { feedback as F } from '@yuhshi/registers/feedback';
import { iconSize, radius, space, touchTarget } from '@yuhshi/tokens';
import { Button, Check, Choice, Icon, Row, Segmented, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { Padded, Section } from './Chrome';
import type { WordKey } from '@yuhshi/i18n';
import { need } from '../needs';

/**
 * YuhFeedback (B26, LOCKED; owner 2026-12-17: "Every aspect of YuhShi should have a feedback side ... seen only by
 * YuhShi staff"): the one shared part every service opens, with Suggest or tell us and Rate this. Always skippable;
 * sent through the outbox, so it works offline; the person sees the details that come with it and can remove any.
 */
export type FeedbackStart = 'suggest' | 'rate';

export function FeedbackSheet({ open, onClose, service, serviceName, screen, start = 'suggest', prefill = null, onHelp, onReport }: { open: boolean; onClose: () => void; service: string; serviceName: string; screen: string | null; start?: FeedbackStart; prefill?: { kind: string; words: string } | null; onHelp: (words: string) => void; onReport: () => void }) {
  const { w, session, snap, lang, country, lite } = useApp();
  const { colors } = useTheme();
  const [part, setPart] = useState<FeedbackStart>(start);
  const [kind, setKind] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [stars, setStars] = useState<number | null>(null);
  const [better, setBetter] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<FeedbackStart | null>(null);
  const device = RNPlatform.OS === 'web' ? 'web' : RNPlatform.OS;
  const [context, setContext] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setPart(start);
    setSent(null);
    setProblem(null);
    setContext({ service, device, language: lang, ...(country ? { country } : {}), plan: lite ? 'lite' : 'standard' });
    // Opened from "Hard to find something?": the kind and what was searched are already filled in, and can be changed.
    if (prefill) {
      setKind(prefill.kind);
      setWords(prefill.words);
    }
  }, [open, start, service, device, lang, country, lite, prefill]);
  const me = snap.me?.userId ?? '';

  const sendIdea = () => {
    if (!kind) return;
    setProblem(null);
    void session.queue('feedback.sent', me, { id: newId('feedback'), service, screen, kind, words: words.trim(), lang, anonymous, context }, 'essential');
    setWords('');
    setKind(null);
    setSent('suggest');
  };
  const sendRating = () => {
    if (!stars) return;
    setProblem(null);
    void session.queue('feedback.rated', me, { service, stars, better: better.trim() || null, context }, 'essential');
    setSent('rate');
  };

  return (
    <AppSheet open={open} title={w.t('yuhFeedback.title')} onClose={onClose} testID="feedback-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('yuhFeedback.about', { service: serviceName })}</Text>
        <Segmented label={w.t('yuhFeedback.title')} showLabel={false} options={[{ value: 'suggest', label: w.t('yuhFeedback.suggest') }, { value: 'rate', label: w.t('yuhFeedback.rate') }]} value={part} onChange={(v) => { setPart(v); setSent(null); setProblem(null); }} testID="feedback-part" />
        {sent ? (
          <View style={{ gap: space.sm }} accessibilityLiveRegion="polite" testID="feedback-sent">
            <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t('yuhFeedback.thanks')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t(sent === 'rate' ? 'yuhFeedback.thanksRate' : 'yuhFeedback.thanksIdea')}</Text>
            <Button size="sm" variant="secondary" label={w.t('common.close')} onPress={onClose} testID="feedback-done" />
          </View>
        ) : part === 'suggest' ? (
          <View style={{ gap: space.md }}>
            <Choice flush label={w.t('yuhFeedback.kind')} options={F.kinds.map((k) => ({ value: k.id, label: w.t(`yuhFeedback.kind.${k.id}` as WordKey) }))} value={kind} onChange={setKind} testID="feedback-kind" />
            <TextField label={w.t('yuhFeedback.words')} hint={lite ? w.t('yuhFeedback.wordsHintLite') : w.t('yuhFeedback.wordsHint')} value={words} onChangeText={setWords} multiline maxLength={F.limits.wordsMax} counter testID="feedback-words" />
            <View style={{ gap: space.xs }}>
              <Text variant="label.control">{w.t('yuhFeedback.sentWith')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                {Object.entries(context).map(([k, v]) => (
                  <ContextChip key={k} label={`${w.t(`yuhFeedback.context.${k}` as WordKey)}: ${k === 'country' ? w.country(v) : k === 'service' ? serviceName : v}`} remove={w.t('yuhFeedback.removeDetail', { detail: w.t(`yuhFeedback.context.${k}` as WordKey) })} onRemove={() => setContext((c) => Object.fromEntries(Object.entries(c).filter(([x]) => x !== k)))} testID={`feedback-context-${k}`} />
                ))}
              </View>
            </View>
            <Check flush label={w.t('yuhFeedback.anonymous')} hint={w.t('yuhFeedback.anonymousHint')} checked={anonymous} onChange={setAnonymous} testID="feedback-anonymous" />
            {problem ? <Text variant="body.secondary" color={colors.state.error.text} accessibilityLiveRegion="polite" testID="feedback-problem">{problem}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button label={w.t('yuhFeedback.send')} needs={[need(!!kind, w.t('yuhFeedback.chooseKind'), 'feedback-kind', w.t('yuhFeedback.kind')), need(!!words.trim(), w.t('yuhFeedback.writeIt'), 'feedback-words', w.t('yuhFeedback.words'))]} onPress={sendIdea} testID="feedback-send" />
              <Button variant="secondary" label={w.t('yuhFeedback.notNow')} onPress={onClose} testID="feedback-not-now" />
            </View>
            {/* Where things go instead: faults to Help, safety to the safety report (never the ideas pile). */}
            <View>
              <Row icon="failed" title={w.t('yuhFeedback.notWorking')} detail={w.t('yuhFeedback.notWorkingDetail')} onPress={() => onHelp(words.trim())} testID="feedback-not-working" />
              <Row icon="safety" title={w.t('yuhFeedback.safety')} detail={w.t('yuhFeedback.safetyDetail')} onPress={onReport} testID="feedback-safety" />
            </View>
          </View>
        ) : (
          <View style={{ gap: space.md }}>
            <Stars value={stars} onChange={setStars} />
            <TextField label={w.t('yuhFeedback.better')} value={better} onChangeText={setBetter} multiline maxLength={F.ratings.betterMax} testID="feedback-better" />
            <Text variant="meta.footnote" tone="secondary">{w.t('yuhFeedback.ratingPrivate')}</Text>
            {problem ? <Text variant="body.secondary" color={colors.state.error.text} accessibilityLiveRegion="polite" testID="feedback-problem">{problem}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button label={w.t('yuhFeedback.sendRating')} needs={[need(!!stars, w.t('yuhFeedback.chooseStars'))]} onPress={sendRating} testID="feedback-send-rating" />
              <Button variant="secondary" label={w.t('yuhFeedback.notNow')} onPress={onClose} testID="feedback-rate-not-now" />
            </View>
          </View>
        )}
      </View>
    </AppSheet>
  );
}

/** 1 to 5 stars, each with its word; read as a choice of five. */
function Stars({ value, onChange }: { value: number | null; onChange: (n: number) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <View accessibilityRole="radiogroup" accessibilityLabel={w.t('yuhFeedback.rate')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID="feedback-stars">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value !== null && n <= value;
          return (
            <Pressable
              key={n}
              accessibilityRole="radio"
              accessibilityState={{ checked: value === n }}
              aria-checked={value === n}
              accessibilityLabel={`${n}, ${w.t(`yuhFeedback.star.${n}` as WordKey)}`}
              onPress={() => onChange(n)}
              style={({ pressed }) => ({ width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, opacity: pressed ? 0.7 : 1 })}
              testID={`feedback-star-${n}`}
            >
              <Text variant="heading.section" color={on ? colors.brand.text : colors.text.secondary} accessible={false}>{on ? '★' : '☆'}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite">{value ? w.t(`yuhFeedback.star.${value}` as WordKey) : ' '}</Text>
    </View>
  );
}

function ContextChip({ label, remove, onRemove, testID }: { label: string; remove: string; onRemove: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs, paddingStart: space.sm, borderRadius: radius.full, backgroundColor: colors.background.secondary, minHeight: touchTarget.min - space.sm }} testID={testID}>
      <Text variant="meta.footnote">{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={remove} onPress={onRemove} hitSlop={space.sm} style={{ width: touchTarget.min - space.sm, height: touchTarget.min - space.sm, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="close" size={iconSize.sm} color={colors.text.secondary} />
      </Pressable>
    </View>
  );
}

/** "Your feedback" in Settings: what you sent and where it is now; your ratings; ask or don't ask. */
export function FeedbackScreen({ onOpen }: { onOpen: (start: FeedbackStart) => void }) {
  const { w, session } = useApp();
  const [data, setData] = useState<{ items: { id: string; service: string; kind: string; words: string; status: string; reason: string | null; sentAt: string }[]; ratings: { service: string; stars: number }[]; neverAsk: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    void session.api.get<NonNullable<typeof data>>('/v1/me/feedback').then((r) => (r.ok ? setData(r.data) : setError(r.kind === 'offline' ? w.t('yuhFeedback.offline') : (r.message ?? w.t('common.somethingWrong')))));
  };
  useEffect(load, [session, w]);
  const service = (id: string) => F.services.find((s) => s.id === id)?.name ?? id;
  return (
    <Section>
    <Padded>
    <View style={{ gap: space.lg, paddingVertical: space.md }} testID="feedback-mine">
      <Text variant="body.secondary" tone="secondary">{w.t('yuhFeedback.screenIntro')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" label={w.t('yuhFeedback.suggest')} onPress={() => onOpen('suggest')} testID="feedback-open-suggest" />
        <Button size="sm" variant="secondary" label={w.t('yuhFeedback.rate')} onPress={() => onOpen('rate')} testID="feedback-open-rate" />
      </View>
      {error ? (
        <View style={{ gap: space.sm }}>
          <Text variant="body.secondary">{error}</Text>
          <Button size="sm" variant="secondary" label={w.t('common.tryAgain')} onPress={() => { setError(null); load(); }} />
        </View>
      ) : !data ? (
        <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite">{w.t('common.loading')}</Text>
      ) : (
        <>
          <View style={{ gap: space.sm }}>
            <Text variant="heading.section" accessibilityRole="header">{w.t('yuhFeedback.yours')}</Text>
            {data.items.length === 0 ? <Text variant="body.secondary" tone="secondary">{w.t('yuhFeedback.none')}</Text> : null}
            {data.items.map((i) => (
              <View key={i.id} style={{ gap: space.xxs }} testID={`feedback-item-${i.id}`}>
                <Text variant="body.primary" style={{ fontWeight: '600' }}>{w.t(`yuhFeedback.status.${i.status}` as WordKey)} · {service(i.service)}</Text>
                <Text variant="body.secondary">{i.words}</Text>
                {i.reason ? <Text variant="meta.footnote" tone="secondary">{i.reason}</Text> : null}
              </View>
            ))}
          </View>
          {data.ratings.length ? (
            <View style={{ gap: space.xs }}>
              <Text variant="heading.section" accessibilityRole="header">{w.t('yuhFeedback.yourRatings')}</Text>
              {data.ratings.map((r) => <Text key={r.service} variant="body.secondary">{service(r.service)} · {r.stars} · {w.t(`yuhFeedback.star.${r.stars}` as WordKey)}</Text>)}
            </View>
          ) : null}
          <Check label={w.t('yuhFeedback.neverAsk')} checked={data.neverAsk} onChange={(v) => { setData({ ...data, neverAsk: v }); void session.api.put('/v1/me/feedback/prompts', { neverAsk: v }); }} testID="feedback-never-ask" />
        </>
      )}
    </View>
    </Padded>
    </Section>
  );
}
