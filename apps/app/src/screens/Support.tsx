/**
 * YuhSupport, the Help centre and live help (registers/support.v1.json; build session M1): answers first, also without
 * a connection; then a person from YuhShi, now if somebody is there and later if not, always said plainly.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { View, type ScrollView } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { languageInfo, words as wordsIn } from '@yuhshi/i18n';
import { chat as C } from '@yuhshi/registers/chat';
import { edits } from '@yuhshi/registers/edits';
import { helpFind, helpGroups, support as S, type CaseState, type SupportLine } from '@yuhshi/registers/support';
import { assistFind, type AssistFact } from '@yuhshi/registers/assist';
import { borderWidth, brand, parts, space } from '@yuhshi/tokens';
import { Banner, Bridge, Button, Check, DoingNow, KeyboardGroup, KeyboardScroll, MenuGroup, NewLine, NewSpark, Row, Skeleton, StarRating, Text, TextField, useSpacing, useTheme, type BridgeState } from '@yuhshi/ui';
import { useApp } from '../context';
import { ChatBar } from '../components/ChatBar';
import { AssistFace } from '../components/AssistFace';
import { AssistWait, Lines, SupportBar, type Live } from '../components/SupportLive';
import { SupportFace } from '../components/SupportFace';
import { AboutFields, aboutWord, type Asked } from '../components/SupportAbout';
import { AppSheet } from '../components/AppSheet';
import { buzz } from '../haptics';
import { Padded, Page, Section } from '../components/Chrome';
import { PhotoButton, TurnPhoto } from '../components/TurnMedia';
import { lookingNow, onLook, signWords } from '../chat-signs';
import { onSupportCase, openCase, startAsked, supportCase, takeStart, writeToSupport } from '../support';
import { useTaken } from '../use-taken';
import { useWritingBar } from '../typing';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { useOnce } from '../use-once';
import { needChoice, needOnline, needWords } from '../needs';

const P = parts.chat;
type W = ReturnType<typeof useApp>['w'];
const factWords = (w: W) => (key: string) => w.t(key as WordKey, { minutes: edits.words.editMinutes, times: edits.words.maxEdits, hours: edits.deleting.forEveryoneHours });
/** YuhAssist's English words, also tried in YuhSupport when nothing is found in the person's own language. */
const enFacts = (key: string) => wordsIn('en').t(key as WordKey, { minutes: edits.words.editMinutes, times: edits.words.maxEdits, hours: edits.deleting.forEveryoneHours });
type Listed = { id: string; number: string; topic: string; service?: string | null; area?: string | null; state: CaseState; at: string; unread: boolean; last: string; theirs: boolean };

export function Support({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [data, setData] = useState<{ here: boolean; cases: Listed[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    const r = await session.api.get<{ here: boolean; cases: Listed[] }>('/v1/me/support');
    if (r.ok) setData(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    setFailed(!r.ok);
  }, [session]);
  useEffect(() => {
    if (offline) return;
    void load();
    const t = setInterval(() => lookingNow() && void load(), S.live.beatSeconds * 1000);
    return () => clearInterval(t);
  }, [load, offline]);
  const away = offline || failed;
  return (
    <Page testID="support">
      <Padded>
        <Text variant="body.primary" tone="secondary">{w.t('support.intro')}</Text>
      </Padded>
      <Section>
        <Row icon="safety" title={w.t('support.danger')} detail={w.t('support.dangerOpen')} onPress={() => nav.open('settings.safety.help')} testID="support-danger" />
      </Section>
      <Section>
        <Row icon="search" title={w.t('support.centre')} detail={w.t('support.centreHint')} onPress={() => nav.open('profile.help')} testID="support-centre" />
        <Row leading={<AssistFace size={24} />} title={w.t('assist.row')} detail={w.t('support.assistHint')} onPress={() => nav.open('profile.assist')} testID="support-assist" />
      </Section>
      {away ? (
        <Padded><Banner icon="offline" tone="warning" message={w.t(offline ? 'support.offline' : 'common.unreachable')} {...(offline ? {} : { action: { label: w.t('common.tryAgain'), onPress: () => void load() } })} testID="support-offline" /></Padded>
      ) : !data ? <Padded><Skeleton shape="form" rows={3} /></Padded> : (
        <>
          <Section title={w.t('support.liveTitle')} flat>
            <Padded>
              <Banner icon={data.here ? 'check' : 'text'} tone={data.here ? 'success' : 'info'} message={w.t(data.here ? 'support.liveHere' : 'support.liveAway')} testID={data.here ? 'support-here' : 'support-away'} />
              <Button label={w.t(data.here ? 'support.chatNow' : 'support.write')} icon="text" onPress={() => writeToSupport(nav)} testID="support-write" />
            </Padded>
          </Section>
          {data.cases.length ? (
            <Section title={w.t('support.yours')}>
              {data.cases.map((c) => {
                const ago = w.ago(c.at);
                const last = c.theirs ? c.last : w.t('support.you', { words: c.last });
                return (
                  <Row
                    key={c.id}
                    leading={<SupportFace />}
                    title={aboutWord(w, c)}
                    detail={`${w.t(`support.state.${c.state}` as WordKey)} · ${last.length > C.lastWordsMax ? `${last.slice(0, C.lastWordsMax).trimEnd()}…` : last}`}
                    accessibilityLabel={[w.t('support.rowSpoken', { topic: aboutWord(w, c), number: c.number }), c.unread ? w.t('support.new') : null, w.t(`support.state.${c.state}` as WordKey), last, ago.spoken].filter(Boolean).join('. ')}
                    action
                    trailing={<View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}><Text variant="meta.footnote" tone="secondary">{ago.short}</Text>{c.unread ? <NewSpark testID="support-new" /> : null}</View>}
                    onPress={() => openCase(nav, c.id)}
                    testID={`support-case-${c.id}`}
                  />
                );
              })}
            </Section>
          ) : null}
        </>
      )}
    </Page>
  );
}

/** One question that opens its answer in place, with the way to the right screen. */
function Answer({ f, open, onToggle, nav }: { f: AssistFact; open: boolean; onToggle: () => void; nav: Navigate }) {
  const { w } = useApp();
  const t = factWords(w);
  return (
    <View>
      <Row title={t(`assist.q.${f.id}`)} action trailing={<Text variant="body.primary" tone="secondary" accessible={false} aria-hidden>{open ? '−' : '+'}</Text>} accessibilityHint={w.t(open ? 'support.hide' : 'support.show')} onPress={onToggle} testID={`help-${f.id}`} />
      {open ? (
        <Padded>
          <View style={{ gap: space.sm, paddingVertical: parts.row.paddingBlock }} testID={`help-answer-${f.id}`}>
            <Text variant="body.primary" accessibilityLiveRegion="polite">{t(`assist.a.${f.id}`)}</Text>
            {f.screen ? <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" label={w.t('assist.open', { screen: t(`assist.screen.${f.id}`) })} onPress={() => nav.open(f.screen!)} testID={`help-open-${f.id}`} /></View> : null}
          </View>
        </Padded>
      ) : null}
    </View>
  );
}

export function HelpCentre({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const t = useMemo(() => factWords(w), [w]);
  const q = query.trim();
  const found = useMemo(() => (q ? helpFind(q, t) : []), [q, t]);
  const list = (facts: AssistFact[]) => facts.map((f) => <Answer key={f.id} f={f} open={open === f.id} onToggle={() => setOpen((x) => (x === f.id ? null : f.id))} nav={nav} />);
  return (
    <Page testID="help-centre">
      <KeyboardGroup>
        <Padded><TextField label={w.t('support.find')} value={query} onChangeText={setQuery} autoCorrect={false} testID="help-find" /></Padded>
        {q ? (
          <View style={{ marginTop: parts.page.stackGap }}>
            {found.length ? <Section>{list(found)}</Section> : <Padded><Text variant="body.primary" accessibilityLiveRegion="polite" testID="help-none">{w.t('support.findNone', { words: q })}</Text></Padded>}
          </View>
        ) : null}
      </KeyboardGroup>
      {q ? null : helpGroups.map((g) => <Section key={g.id} title={w.t(`support.group.${g.id}` as WordKey)}>{list(g.facts)}</Section>)}
      <Padded><Button variant="secondary" icon="text" label={w.t('support.stillStuck')} onPress={() => writeToSupport(nav, q ? { words: q } : {})} testID="help-write" /></Padded>
    </Page>
  );
}

function PhotoSlot({ photo, onPhoto }: { photo: string | null; onPhoto: (id: string | null) => void }) {
  const { w } = useApp();
  if (photo) return <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" icon="close" label={w.t('support.photoAdded')} accessibilityLabel={w.t('support.photoRemove')} onPress={() => onPhoto(null)} testID="support-photo-added" /></View>;
  return <PhotoButton exchangeId="support" base="/v1/me/support" onAdded={(id) => onPhoto(id)} />;
}

export function SupportWrite({ nav }: { nav: Navigate }) {
  const { w, session, snap, lang, country, platform } = useApp();
  const once = useOnce();
  const from = useTaken(startAsked, takeStart);
  const [about, setAbout] = useState<Asked>({ service: from.service ?? null, area: from.area ?? null, item: from.item ?? null });
  /** Their open conversations, and what YuhShi knows about already: said before they write it all again. */
  const [had, setHad] = useState<{ cases: Listed[]; known: string[] }>({ cases: [], known: [] });
  const [words, setWords] = useState(from.words ?? '');
  const [photo, setPhoto] = useState<string | null>(null);
  const [details, setDetails] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  const t = useMemo(() => factWords(w), [w]);
  // Found on the phone, as in YuhAssist: nothing is sent while writing.
  const maybe = useMemo(() => (words.trim() ? assistFind(words, t).filter((f) => !S.helpCentre.notHere.includes(f.id)).slice(0, 2) : []), [words, t]);
  const danger = maybe.some((f) => f.id === 'safety');
  useEffect(() => {
    if (!offline) void session.api.get<{ cases: Listed[]; known?: string[] }>('/v1/me/support').then((r) => r.ok && setHad({ cases: r.data.cases, known: r.data.known ?? [] }));
  }, [session, offline]);
  const same = about.area ? had.cases.find((c) => c.state !== 'closed' && c.service === about.service && c.area === about.area && c.id !== from.follows) : undefined;
  const known = Boolean(about.area && had.known.includes(`${about.service}/${about.area}`));
  const mine = { device: platform.kind, language: lang, ...(country ? { country } : {}) };
  const send = () => once('send', async () => {
    setBusy(true);
    setProblem(null);
    const r = await session.api.post<{ id: string }>('/v1/me/support', { ...about, words: words.trim(), photo, lang, details: details ? mine : {}, ...(from.follows ? { follows: from.follows } : {}) });
    setBusy(false);
    if (r.ok) return openCase(nav, r.data.id);
    if (r.kind === 'signed-out') return void session.ended();
    setProblem(r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')));
  });
  return (
    <Page testID="support-write-screen">
      <Padded>
        <AboutFields value={about} onChange={(a) => { setAbout(a); setProblem(null); }} {...(danger ? {} : { words, t, ...(lang === 'en' ? {} : { also: enFacts }) })} />
        {same ? <Banner icon="text" tone="info" message={w.t('support.sameOpen', { number: isolate(same.number.replace(/-/g, '\u2011')) })} action={{ label: w.t('support.sameOpenGo'), onPress: () => openCase(nav, same.id) }} testID="support-same-open" /> : null}
        {known ? <Banner icon="pending" tone="info" message={w.t('support.live.known')} testID="support-write-known" /> : null}
        {about.service === 'yuhcart' ? <Text variant="body.secondary" tone="secondary" testID="support-cart-note">{w.t('support.cartSeen')}</Text> : null}
        <TextField label={w.t('support.words')} hint={w.t('support.wordsHint')} value={words} onChangeText={setWords} multiline maxLength={S.words.maxChars} counter testID="support-words" />
        {danger ? <Banner icon="safety" tone="error" message={w.t('support.urgent')} action={{ label: w.t('support.dangerOpen'), onPress: () => nav.open('settings.safety.help') }} testID="support-urgent" /> : null}
      </Padded>
      {maybe.length && !danger ? (
        <Section title={w.t('support.maybe')}>
          {maybe.map((f) => <Answer key={f.id} f={f} open={open === f.id} onToggle={() => setOpen((x) => (x === f.id ? null : f.id))} nav={nav} />)}
        </Section>
      ) : null}
      <Padded><PhotoSlot photo={photo} onPhoto={setPhoto} /></Padded>
      <Section>
        <Check label={w.t('support.details')} hint={w.t('support.detailsHint', { details: [w.t(`support.device.${platform.kind}` as WordKey), languageInfo(lang).autonym, country ? w.country(country) : null].filter(Boolean).join(' · ') })} checked={details} onChange={setDetails} testID="support-details" />
      </Section>
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('support.never')}</Text>
        {offline ? <Banner icon="offline" tone="warning" message={w.t('support.offline')} testID="support-write-offline" /> : null}
        {problem ? <Banner icon="text" tone="warning" message={problem} testID="support-problem" /> : null}
        <Button needs={[needOnline(w, offline ? 'offline' : 'online'), needChoice(w, about.service, { label: w.t('support.service'), field: 'support-service' }), !!about.service && needChoice(w, about.area, { label: w.t('support.area'), field: 'support-area' }), needWords(w, words.trim() || (photo ? '1' : ''), { label: w.t('support.words'), field: 'support-words' })]} label={w.t('support.send')} onPress={() => void send()} loading={busy} testID="support-send" />
      </Padded>
    </Page>
  );
}

type Msg = { id: string; mine: boolean; by?: string | null; words: string; original?: string; translated: boolean; photo: string | null; checking: boolean; at: string; fresh: boolean; sign?: BridgeState };
type Thread = { id: string; number: string; topic: string; service?: string | null; area?: string | null; item?: { id: string; title: string; number: string | null } | null; state: CaseState; stars: number | null; here: boolean; writing: boolean; reopen: boolean; solvedBy?: 'assist' | null; follows?: string | null; merged: { id: string; number: string } | null; live?: Live; events?: SupportLine[]; known?: boolean; messages: Msg[] };

export function SupportCase({ nav }: { nav: Navigate }) {
  const [id, setId] = useState(supportCase);
  useEffect(() => onSupportCase(() => setId(supportCase())), []);
  // Opened straight from its address: your conversations.
  return id ? <Conversation key={id} id={id} nav={nav} /> : <Support nav={nav} />;
}

function Conversation({ id, nav }: { id: string; nav: Navigate }) {
  const { w, session, snap, lang } = useApp();
  const once = useOnce();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const [data, setData] = useState<Thread | null>(null);
  const [failed, setFailed] = useState(false);
  const [words, setWords] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [danger, setDanger] = useState(false);
  const [rated, setRated] = useState(false);
  const [openAnswer, setOpenAnswer] = useState(true);
  const [more, setMore] = useState(false);
  /** "Change what it's about", while nobody is with them yet. */
  const [sort, setSort] = useState<Asked | null>(null);
  const [asWritten, setAsWritten] = useState<string[]>([]);
  /** When the connection came back while this was open: a line of its own, in its place. */
  const [back, setBack] = useState<string | null>(null);
  /** Changes later than this are new here: read aloud, and one light tap when a helper joins. */
  const [seenTo, setSeenTo] = useState<string | null>(null);
  const newFrom = useRef<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offline = snap.connection === 'offline';
  const t = useMemo(() => factWords(w), [w]);
  // The writing bar is there while the conversation is open; a closed one offers Reopen instead.
  const writable = !data || (data.state !== 'closed' && !data.merged);
  useWritingBar(writable);
  const load = useCallback(async () => {
    const r = await session.api.get<Thread>(`/v1/me/support/${id}`);
    if (r.ok) {
      newFrom.current ??= r.data.messages.find((m) => m.fresh)?.id ?? null;
      setData(r.data);
    } else if (r.kind === 'signed-out') void session.ended();
    setFailed(!r.ok);
  }, [session, id]);
  useEffect(() => {
    if (offline) return;
    const look = () => lookingNow() && void load();
    look();
    const off = onLook(look);
    const timer = setInterval(look, S.live.lookEverySeconds * 1000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [load, offline]);
  const wasOffline = useRef(false);
  useEffect(() => {
    if (offline) wasOffline.current = true;
    else if (wasOffline.current) {
      wasOffline.current = false;
      setBack(new Date().toISOString());
    }
  }, [offline]);
  const newest = data?.events?.at(-1);
  useEffect(() => {
    if (!data) return;
    if (seenTo === null) return setSeenTo(newest?.at ?? new Date(0).toISOString());
    if (newest && newest.at > seenTo && ['joined', 'fresh', 'senior', 'specialist'].includes(newest.kind)) buzz(8);
  }, [data === null, newest?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = `${data?.messages.at(-1)?.id}${newest?.id}`;
  useEffect(() => {
    if (last) setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 60);
  }, [last, data?.writing, data?.state]);
  // They see that you are writing, never what; told at most every few seconds.
  const told = useRef(0);
  const type = (x: string | ((y: string) => string)) => {
    setWords(x);
    if (Date.now() - told.current < C.signs.tellEverySeconds * 1000) return;
    told.current = Date.now();
    void session.api.post(`/v1/me/support/${id}/writing`, { on: true });
  };
  const send = async (text: string) => {
    if (!text && !photo) return;
    setProblem(null);
    const had = { text, photo };
    setWords('');
    setPhoto(null);
    const r = await session.api.post<{ urgent: boolean }>(`/v1/me/support/${id}/messages`, { words: text, photo });
    if (!r.ok) {
      // What was written is never lost.
      setWords(had.text);
      setPhoto(had.photo);
      return setProblem(r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')));
    }
    if (r.data.urgent) setDanger(true);
    await load();
  };
  const reopen = () => once('state', async () => {
    setProblem(null);
    const r = await session.api.post(`/v1/me/support/${id}/reopen`, {});
    if (!r.ok) setProblem(r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')));
    await load();
  });
  const close = (stars?: number, assist = false) => once(stars ? 'rate' : 'state', async () => {
    const r = await session.api.post(`/v1/me/support/${id}/close`, assist ? { solvedBy: 'assist' } : stars ? { stars } : {});
    if (r.ok && stars) setRated(true);
    if (!r.ok) setProblem(w.t('common.unreachable'));
    await load();
  });
  const act = (what: 'other' | 'leave' | 'tell') => once(what, async () => {
    setMore(false);
    setProblem(null);
    const r = await session.api.post(`/v1/me/support/${id}/${what}`, {});
    if (!r.ok) setProblem(r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')));
    await load();
  });
  const sorted = () => once('about', async () => {
    if (!sort?.area) return;
    const r = await session.api.post(`/v1/me/support/${id}/about`, sort);
    setSort(null);
    if (!r.ok) setProblem(r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')));
    await load();
  });
  const bubble = (mine: boolean) => ({ maxWidth: P.bubbleShare, borderRadius: P.bubbleRadius, paddingHorizontal: P.bubbleInline, paddingVertical: P.bubbleBlock, backgroundColor: mine ? colors.selected.fill : colors.background.card, ...(mine ? {} : { borderWidth: borderWidth.hairline, borderColor: colors.border.subtle }) });
  const newestMine = data?.messages.filter((m) => m.mine).at(-1)?.id;
  const answered = data?.messages.some((m) => !m.mine);
  const live = data?.live;
  // YuhAssist helps on this phone until a person is there, with everything they wrote since; never about danger.
  const theirWords = data?.messages.filter((m) => m.mine && m.words).map((m) => m.words).join(' ') ?? '';
  const assisting = data?.state === 'open' && !answered && !danger && live?.state !== 'on' && live?.state !== 'passing';
  // Messages and changes in the order they happened; changes in a row are one group, so they can fold.
  const lines: SupportLine[] = [...(data?.events ?? []), ...(back && data?.state !== 'closed' ? [{ id: 'back', kind: 'back', name: null, to: null, team: null, at: back }] : [])];
  const rows: Array<{ m: Msg } | { lines: SupportLine[] }> = [];
  for (const x of [...(data?.messages ?? []).map((m) => ({ at: m.at, m })), ...lines.map((l) => ({ at: l.at, l }))].sort((a, b) => a.at.localeCompare(b.at))) {
    const group = rows.at(-1);
    if ('m' in x) rows.push({ m: x.m });
    else if (group && 'lines' in group) group.lines.push(x.l);
    else rows.push({ lines: [x.l] });
  }
  const shown = (m: Msg) => (m.original && asWritten.includes(m.id) ? m.original : m.words);
  const helperNow = live?.names[0] ?? null;
  const menu = data && !data.merged && !offline ? [
    live?.other ? <Row key="other" icon="friends" action title={w.t('support.live.other')} detail={w.t('support.live.otherHint', { name: helperNow ?? w.t('support.name') })} onPress={() => void act('other')} testID="support-other" /> : null,
    data.state === 'open' && live?.state !== 'on' && live?.state !== 'passing' ? <Row key="about" icon="edit" action title={w.t('support.changeAbout')} detail={w.t('support.changeAboutHint')} onPress={() => { setMore(false); setSort({ service: data.service ?? null, area: data.area ?? null, item: data.item?.id ?? null }); }} testID="support-change-about" /> : null,
    live?.tell ? <Row key="tell" icon="notifications" action title={w.t('support.live.tell')} onPress={() => void act('tell')} testID="support-tell" /> : null,
    data.state !== 'closed' ? <Row key="solved" icon="check" action title={w.t('support.solved')} onPress={() => { setMore(false); void close(); }} testID="support-more-solved" /> : null,
    live?.leave ? <Row key="leave" icon="leave" action leaving title={w.t('support.live.leave')} detail={w.t('support.live.leaveHint')} onPress={() => void act('leave')} testID="support-leave" /> : null,
  ].filter(Boolean) : [];
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.canvas }} testID="support-conversation">
      <SupportBar live={live} reconnecting={offline || failed} {...(menu.length ? { onMore: () => setMore(true) } : {})} />
      <KeyboardScroll ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: edge, paddingVertical: space.md }} testID="support-messages">
        <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center', gap: space.md }}>
          {data ? (
            <View style={{ gap: space.xs }}>
              <Text variant="meta.footnote" tone="secondary">{[aboutWord(w, data), data.item ? isolate(data.item.title) : null, data.number, live ? null : w.t(`support.state.${data.state}` as WordKey), data.follows ? w.t('support.follows', { number: data.follows }) : null].filter(Boolean).join(' · ')}</Text>
              <Text variant="meta.footnote" tone="secondary">{w.t('support.never')}</Text>
            </View>
          ) : null}
          {offline || failed ? <Banner icon="offline" tone="warning" message={w.t(offline ? 'support.offline' : 'common.unreachable')} {...(offline ? {} : { action: { label: w.t('common.tryAgain'), onPress: () => void load() } })} testID="support-case-offline" /> : null}
          {!data && !offline && !failed ? <Skeleton shape="form" rows={4} /> : null}
          {rows.map((x) => 'lines' in x ? <Lines key={x.lines[0]!.id} lines={x.lines} seen={seenTo} /> : [x.m].map((m) => (
            <View key={m.id} style={{ gap: space.xxs, alignItems: m.mine ? 'flex-end' : 'flex-start' }}>
              {m.id === newFrom.current ? <View style={{ alignSelf: 'stretch' }}><NewLine label={w.t('support.new')} testID="support-new-line" /></View> : null}
              {m.words ? (
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs, width: '100%', justifyContent: m.mine ? 'flex-end' : 'flex-start' }}>
                  {m.mine ? null : <SupportFace size={32} />}
                  <View accessible accessibilityLabel={`${m.mine ? w.t('support.you', { words: m.words }) : m.by ? w.t('support.live.said', { name: m.by, words: shown(m) }) : w.t('support.team', { words: shown(m) })}. ${w.ago(m.at).spoken}`} style={{ ...bubble(m.mine), flexShrink: 1 }} {...({ dataSet: { part: 'support-message' } } as object)}><Text variant="body.primary">{shown(m)}</Text></View>
                </View>
              ) : null}
              {m.photo ? <View style={{ width: P.mediaMax, maxWidth: '100%' }}><TurnPhoto exchangeId="support" base={`/v1/me/support/${id}`} photo={{ id: m.photo, status: m.checking ? 'checking' : 'shown' }} own checkingOwn={w.t('support.photoChecking')} /></View> : null}
              {m.mine ? (m.id === newestMine && m.sign ? <Bridge state={m.sign} label={signWords(w, m.sign as never)} testID="support-sign" /> : null) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                  <Text variant="meta.footnote" tone="secondary">{[m.by ? w.t('support.live.by', { name: m.by }) : w.t('support.name'), m.translated ? w.t('support.translated') : null, w.ago(m.at).short].filter(Boolean).join(' · ')}</Text>
                  {m.original ? <Button size="sm" variant="ghost" label={w.t(asWritten.includes(m.id) ? 'support.live.translation' : 'support.live.original')} onPress={() => setAsWritten((l) => (l.includes(m.id) ? l.filter((y) => y !== m.id) : [...l, m.id]))} testID="support-original" /> : null}
                </View>
              )}
            </View>
          )))}
          {data?.known ? <Banner icon="pending" tone="info" message={w.t('support.live.known')} testID="support-known" /> : null}
          {assisting ? <AssistWait caseId={id} words={theirWords} t={t} {...(lang === 'en' ? {} : { also: enFacts })} draw={(f) => <Answer f={f} open={openAnswer} onToggle={() => setOpenAnswer((x) => !x)} nav={nav} />} onSolved={() => void close(undefined, true)} /> : null}
          {data?.writing ? <DoingNow words={helperNow ? w.t('support.live.writing', { name: helperNow }) : w.t('support.writing')} hue={brand.spirit} testID="support-writing"><SupportFace size={32} /></DoingNow> : null}
          {danger ? <Banner icon="safety" tone="error" message={w.t('support.urgent')} action={{ label: w.t('support.dangerOpen'), onPress: () => nav.open('settings.safety.help') }} testID="support-case-urgent" /> : null}
          {data && !data.events?.length && data.state === 'open' && !data.here ? <Text variant="body.secondary" tone="secondary" testID="support-case-away">{w.t('support.liveAway')}</Text> : null}
          {data && !data.events?.length && data.state === 'open' && data.here ? <Text variant="body.secondary" tone="secondary" testID="support-case-here">{w.t('support.liveHere')}</Text> : null}
          {data?.state === 'answered' ? <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" icon="check" label={w.t('support.solved')} onPress={() => void close()} testID="support-solved" /></View> : null}
          {data?.merged ? (
            <View style={{ gap: space.sm }} testID="support-merged">
              <Text variant="body.secondary" tone="secondary">{w.t('support.merged', { number: data.merged.number })}</Text>
              <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" label={w.t('support.mergedOpen', { number: data.merged.number })} onPress={() => openCase(nav, data.merged!.id)} testID="support-merged-open" /></View>
            </View>
          ) : data?.state === 'closed' ? (
            <View style={{ gap: space.sm }} testID="support-closed">
              <Text variant="body.secondary" tone="secondary">{data.solvedBy === 'assist' ? w.t('support.solvedAssist') : w.t(data.reopen ? 'support.closed' : 'support.closedOld', { days: S.desk.reopenDays })}</Text>
              <View style={{ flexDirection: 'row' }}>
                {data.reopen
                  ? <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} size="sm" variant="secondary" icon="text" label={w.t('support.reopen')} onPress={() => void reopen()} testID="support-reopen" />
                  : <Button size="sm" variant="secondary" icon="text" label={w.t('support.startNew')} onPress={() => writeToSupport(nav, { service: data.service ?? null, area: data.area ?? null, follows: data.id })} testID="support-start-new" />}
              </View>
              {problem ? <Banner icon="text" tone="warning" message={problem} testID="support-reopen-problem" /> : null}
              {!answered ? null : rated || data.stars ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="support-rated">{w.t('support.rated')}</Text> : (
                <View style={{ gap: space.xs }}>
                  <Text variant="label.control">{w.t('support.rate')}</Text>
                  <Text variant="meta.footnote" tone="secondary">{w.t('support.rateHint')}</Text>
                  <StarRating value={null} onChange={(n) => void close(n)} label={w.t('support.rate')} words={[1, 2, 3, 4, 5].map((n) => w.t(`support.star.${n}` as WordKey)) as [string, string, string, string, string]} testID="support-stars" />
                </View>
              )}
            </View>
          ) : null}
        </View>
      </KeyboardScroll>
      {writable ? <View style={{ backgroundColor: colors.background.card, borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle, paddingHorizontal: space.md, paddingVertical: space.sm }} testID="support-foot">
        <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center' }}>
          <ChatBar to="" wordsOnly person={false} helper quick={false} label={w.t('support.message')} hint={w.t('support.messageHint', { n: S.words.maxChars })} words={words} onWords={type} attachment={photo ? { kind: 'photo', id: photo } : null} onAttachment={(a) => !a && setPhoto(null)} onSend={(o) => void send(o.words)} maxLength={S.words.maxChars} note={problem} extra={photo ? undefined : <PhotoSlot photo={null} onPhoto={setPhoto} />} testID="support" />
        </View>
      </View> : null}
      <AppSheet open={more} title={w.t('support.live.name')} onClose={() => setMore(false)} testID="support-sheet">
        <MenuGroup testID="support-menu">{menu}</MenuGroup>
      </AppSheet>
      <AppSheet open={sort !== null} title={w.t('support.changeAbout')} onClose={() => setSort(null)} testID="support-about-sheet">
        {sort ? (
          <View style={{ gap: parts.page.stackGap }}>
            <Text variant="body.secondary" tone="secondary">{w.t('support.changeAboutHint')}</Text>
            <AboutFields value={sort} onChange={setSort} />
            <Button label={w.t('support.changeAboutSave')} onPress={() => void sorted()} needs={[needChoice(w, sort.area)]} testID="support-about-save" />
          </View>
        ) : null}
      </AppSheet>
    </View>
  );
}
