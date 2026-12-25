/**
 * YuhAssist (registers/assist.v1.json; build session M1): ask how something works or say what you want to open. The
 * answer is found on the phone; the question is never sent or kept. It only suggests: a screen opens, or YuhFeedback
 * fills in, when the person taps. With no answer it says so and never guesses.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Linking, Platform, View } from 'react-native';
import type { ScrollView } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { assist as A, assistFind, assistPosts, type AssistFact } from '@yuhshi/registers/assist';
import { keepRequest } from '@yuhshi/registers/assist-keep';
import { edits } from '@yuhshi/registers/edits';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Button, Check, KeyboardScroll, Row, Text, useInputKind, useSpacing, useTheme } from '@yuhshi/ui';
import type { KeepUpPreset } from '@yuhshi/registers/keepup';
import { useApp } from '../context';
import { takeQuestion, useAssistTips } from '../assist';
import { AssistFace } from '../components/AssistFace';
import { ChatBar } from '../components/ChatBar';
import { openKeepUpSettings } from '../components/KeepUp';
import { SheetRows } from '../components/ChatRows';
import { buzz } from '../haptics';
import { writeToSupport } from '../support';
import { useWritingBar } from '../typing';
import type { KeptPerson } from './KeepUps';
import type { Navigate } from './Shell';
import { useOnce } from '../use-once';

const P = parts.chat;
type Post = { slug: string; title: string; summary: string; publishedAt: string | null };
type Turn =
  | { id: number; mine: true; words: string }
  | { id: number; mine: false; words: string; fact?: AssistFact; also?: AssistFact[]; posts?: Post[]; none?: string; /** Somebody's alerts, filled in to check. */ keep?: { person: KeptPerson; name: string; preset: KeepUpPreset | null } };

export function Assist({ nav }: { nav: Navigate }) {
  const { w, session, prefs, setPrefs } = useApp();
  const once = useOnce();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const tips = useAssistTips();
  const touch = !useInputKind().buttons;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [words, setWords] = useState('');
  // YuhShi's newest posts, fetched without the question (null: not here yet, or no connection).
  const [posts, setPosts] = useState<Post[] | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  /** The two looks that bring an answer into place; a finger already on the screen ends them, so nothing moves under it. */
  const settling = useRef<ReturnType<typeof setTimeout>[]>([]);
  const touched = () => settling.current.forEach(clearTimeout);
  const next = useRef(0);
  const questionY = useRef(0);
  useWritingBar();
  const t = useCallback((key: string) => w.t(key as WordKey, { minutes: edits.words.editMinutes, times: edits.words.maxEdits, hours: edits.deleting.forEveryoneHours }), [w]);

  const loadPosts = useCallback(async () => {
    const r = await session.api.get<{ posts: Post[] }>(`${A.posts.path}?lang=${encodeURIComponent(w.lang)}`);
    if (r.ok) setPosts(r.data.posts ?? []);
    return r.ok ? (r.data.posts ?? []) : null;
  }, [session, w.lang]);
  useEffect(() => void loadPosts(), [loadPosts]);
  // Who you keep up with, so "only when Ama goes live" is understood here, on the phone.
  const people = useRef<KeptPerson[]>([]);
  useEffect(() => void session.api.get<{ keepingUpWith: KeptPerson[] }>('/v1/me/keep-up').then((r) => r.ok && (people.current = r.data.keepingUpWith)), [session]);

  const say = (question: string, answer: Omit<Extract<Turn, { mine: false }>, 'id' | 'mine'>) => {
    setTurns((l) => [...l, { id: (next.current += 1), mine: true, words: question }, { id: (next.current += 1), mine: false, ...answer }]);
    setWords('');
    // The keyboard steps aside on touch screens, so the whole answer and its buttons can be seen.
    if (touch) Keyboard.dismiss();
  };
  const answer = (f: AssistFact, also: AssistFact[] = [], found: Post[] = []) => ({ words: t(`assist.a.${f.id}`), fact: f, ...(also.length ? { also } : {}), ...(found.length ? { posts: found } : {}) });
  const ask = (question: string) => {
    const q = question.trim();
    if (!q) return;
    buzz(8);
    const found = assistFind(q, t);
    const written = assistPosts(q, w.t('jump.askingWords'), posts ?? []);
    const [best, ...rest] = found;
    const keep = best && A.safetyFirst.includes(best.id) ? null : keepRequest(q, people.current, (p) => [p.displayName, p.username], t);
    if (keep) {
      const name = keep.person.displayName ?? `@${keep.person.username ?? ''}`;
      return say(q, { words: keep.preset ? w.t('assist.keep.said', { name, what: w.t(`keepUpAlerts.${keep.preset}` as WordKey) }) : w.t('assist.keep.who', { name }), keep: { ...keep, name } });
    }
    if (best) return say(q, answer(best, rest.slice(0, A.alsoMax), written));
    if (written.length) return say(q, { words: w.t('assist.posts'), posts: written });
    say(q, { words: w.t('assist.none'), none: q });
  };
  const askFact = (f: AssistFact) => {
    buzz(8);
    say(t(`assist.q.${f.id}`), answer(f));
  };
  const news = () => once('news', async () => {
    const list = await loadPosts();
    const q = w.t('assist.news');
    if (!list) return say(q, { words: w.t('assist.newsOffline') });
    const since = prefs.assistNewsAt ?? 0;
    const fresh = list.filter((p) => p.publishedAt && Date.parse(p.publishedAt) > since).slice(0, A.posts.news);
    setPrefs({ assistNewsAt: Date.now() });
    say(q, fresh.length ? { words: w.t('assist.newsSaid'), posts: fresh } : { words: w.t('assist.newsNone') });
  });
  // Opened with a question (a search that found nothing): answered at once.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const q = takeQuestion();
    if (q) ask(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lastId = turns[turns.length - 1]?.id;
  useEffect(() => {
    if (!lastId) return;
    // Your question goes to the top and its answer reads down from it; once more when the keyboard has gone.
    const timers = [60, 400].map((ms) => setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, questionY.current - space.xs), animated: false }), ms));
    settling.current = timers;
    return () => timers.forEach(clearTimeout);
  }, [lastId]);

  const openPost = (slug: string) => {
    const url = `${ORIGIN}${siteFolder(w.lang)}/blog/${slug}`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
    else void Linking.openURL(url).catch(() => undefined);
  };
  const facts = new Map(A.facts.map((f) => [f.id, f]));
  const bubble = (m: Turn) => ({ alignSelf: m.mine ? ('flex-end' as const) : ('flex-start' as const), maxWidth: P.bubbleShare, borderRadius: P.bubbleRadius, paddingHorizontal: P.bubbleInline, paddingVertical: P.bubbleBlock, backgroundColor: m.mine ? colors.selected.fill : colors.background.card, ...(m.mine ? {} : { borderWidth: 1, borderColor: colors.border.subtle }) });
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.canvas }} onTouchStart={touched} onPointerDown={touched} testID="assist">
      <KeyboardScroll ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: edge, paddingVertical: space.md }} testID="assist-list">
        <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center', gap: space.md }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            <AssistFace size={48} />
            <View style={{ flexShrink: 1 }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t('assist.name')}</Text>
              <Text variant="meta.footnote" tone="secondary">{w.t('assist.who')}</Text>
            </View>
          </View>
          <View style={bubble({ id: 0, mine: false, words: '' })}><Text variant="body.primary">{w.t('assist.hello')}</Text></View>
          {turns.length ? null : (
            <View style={{ gap: space.sm }} testID="assist-try">
              <Text variant="label.control" tone="secondary">{w.t('assist.try')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {A.starters.map((id) => <Button key={id} size="sm" variant="secondary" label={t(`assist.q.${id}`)} onPress={() => askFact(facts.get(id)!)} testID={`assist-try-${id}`} />)}
                <Button size="sm" variant="secondary" icon="notifications" label={w.t('assist.news')} onPress={() => void news()} testID="assist-news" />
              </View>
            </View>
          )}
          {turns.map((m) => m.mine ? (
            <View key={m.id} onLayout={(e) => (questionY.current = e.nativeEvent.layout.y)} accessible accessibilityLabel={w.t('assist.you', { words: m.words })} style={bubble(m)}><Text variant="body.primary">{m.words}</Text></View>
          ) : (
            <View key={m.id} style={{ gap: space.sm }} testID={`assist-answer-${m.keep ? 'keep' : m.fact?.id ?? (m.none !== undefined ? 'none' : 'posts')}`}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs, width: '100%' }}>
                <AssistFace size={32} />
                <View accessible accessibilityLiveRegion="polite" accessibilityLabel={w.t('assist.said', { words: m.words })} style={{ ...bubble(m), flexShrink: 1 }}><Text variant="body.primary">{m.words}</Text></View>
              </View>
              {m.keep ? (
                <View style={{ flexDirection: 'row' }}>
                  <Button size="sm" label={w.t(m.keep.preset ? 'assist.keep.open' : 'news.change', { name: m.keep.name })} onPress={() => openKeepUpSettings({ target: 'person', targetId: m.keep!.person.userId, name: m.keep!.name, ...(m.keep!.preset ? { proposed: m.keep!.preset } : {}), hide: () => undefined, restore: () => undefined })} testID="assist-keep-open" />
                </View>
              ) : null}
              {m.fact?.screen ? (
                <View style={{ flexDirection: 'row' }}>
                  <Button size="sm" label={w.t('assist.open', { screen: t(`assist.screen.${m.fact.id}`) })} onPress={() => nav.open(m.fact!.screen!)} testID={`assist-open-${m.fact.id}`} />
                </View>
              ) : null}
              {m.posts?.length ? (
                <SheetRows testID="assist-posts">
                  {m.posts.map((p) => <Row key={p.slug} icon="text" title={p.title} detail={p.summary} accessibilityHint={w.t('assist.openPost')} onPress={() => openPost(p.slug)} testID={`assist-post-${p.slug}`} />)}
                </SheetRows>
              ) : null}
              {m.also?.length ? (
                <View style={{ gap: space.xs }}>
                  <Text variant="meta.footnote" tone="secondary">{w.t('assist.also')}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {m.also.map((f) => <Button key={f.id} size="sm" variant="secondary" label={t(`assist.q.${f.id}`)} onPress={() => askFact(f)} testID={`assist-also-${f.id}`} />)}
                  </View>
                </View>
              ) : null}
              {m.none !== undefined ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" variant="secondary" icon="text" label={w.t('assist.person')} accessibilityHint={w.t('assist.personHint')} onPress={() => writeToSupport(nav, { words: m.none! })} testID="assist-person" />
                  <Button size="sm" variant="secondary" icon="search" label={w.t('assist.search')} onPress={() => nav.search()} testID="assist-search" />
                  <Button size="sm" variant="secondary" icon="idea" label={w.t('assist.tell')} onPress={() => nav.feedback('suggest', { kind: 'hard', words: m.none! })} testID="assist-tell" />
                </View>
              ) : null}
            </View>
          ))}
          {turns.length ? null : (
            <View style={{ borderRadius: parts.card.radius, borderWidth: 1, borderColor: colors.border.subtle, backgroundColor: colors.background.card, overflow: 'hidden' }}>
              <Check label={w.t('assist.tips')} hint={w.t('assist.tipsHint')} checked={prefs.assistTips !== false} onChange={tips.set} testID="assist-tips" />
            </View>
          )}
        </View>
      </KeyboardScroll>
      <View style={{ backgroundColor: colors.background.card, borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle, paddingHorizontal: space.md, paddingVertical: space.sm }} testID="assist-foot">
        <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center' }}>
          <ChatBar to="" wordsOnly person={false} quick={false} label={w.t('assist.ask')} hint={w.t('assist.askHint', { n: A.questionMaxChars })} words={words} onWords={setWords} attachment={null} onAttachment={() => undefined} onSend={(o) => ask(o.words)} maxLength={A.questionMaxChars} testID="assist" />
        </View>
      </View>
    </View>
  );
}
