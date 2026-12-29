/**
 * Someone's profile (registers/profile-modes.v1.json; owner, 2026-12-29). Who they are, what you two can do, and what
 * they show. What is offered comes from YuhShi's server, so a button is there only when it works; what isn't open yet
 * says how it opens. No counts, never their real name, never when they were last here.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { iconSize, parts, radius, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Cover, EmptyState, Flag, handleText, IconButton, PersonName, Row, Skeleton, Text, threadHue, useSpacing, useTheme } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { SheetRows } from '../components/ChatRows';
import { CouldntLoad } from '../components/CouldntLoad';
import { openKeepUpSettings, useKeepUpToggle } from '../components/KeepUp';
import { useKindlyPerson } from '../components/Kindly';
import { ListsSection } from '../components/Lists';
import { PortfolioButton } from '../components/PortfolioParts';
import { ReportSheet } from '../components/Report';
import { ShopButton } from '../components/ShopButton';
import { StillImage } from '../components/Still';
import { YarnCollections } from '../components/YarnCollections';
import { loadChatPeople, openChat } from '../chat';
import { useApp } from '../context';
import { languageName } from '../components/HopChoices';
import { markAsked, usePerson, type ProfileView } from '../person';
import { awayWords } from '../profile-mode';
import { isolate } from '../text-breaks';
import { requestCreate, requestWatch } from '../viewer-bus';
import { openYarns } from '../yarns';
import type { Navigate } from './Shell';
import { needOnline } from '../needs';

type Still = { id: string; title: string | null; seconds: number; still?: boolean; thumb?: unknown };

export function Person({ nav }: { nav: Navigate }) {
  const who = usePerson();
  return who ? <PersonPage key={who} who={who} nav={nav} /> : <Page testID="screen-discover.person"><Nobody nav={nav} /></Page>;
}
function Nobody({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  return (
    <>
      <EmptyState kind="first-use" icon="profile" title={w.t('person.goneTitle')} body={w.t('person.goneBody')} testID="person-missing" />
      <Padded><View style={{ flexDirection: 'row', justifyContent: 'center' }}><Button size="sm" variant="secondary" icon="search" label={w.t('person.search')} onPress={() => nav.search()} testID="person-search" /></View></Padded>
    </>
  );
}

function PersonPage({ who, nav }: { who: string; nav: Navigate }) {
  const { w, session, snap, lite } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const [p, setP] = useState<ProfileView | null>(null);
  const [state, setState] = useState<'loading' | 'gone' | 'failed' | 'here'>('loading');
  const [sheet, setSheet] = useState<'more' | 'report' | 'block' | 'stop-them' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [answering, setAnswering] = useState<'yes' | 'no' | null>(null);
  const keeper = useKeepUpToggle();
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    const key = `person:${who}`;
    const r = await session.api.get<ProfileView>(`/v1/profiles/${/^usr_/.test(who) ? who : `@${encodeURIComponent(who)}`}`);
    if (r.ok) {
      setP(r.data);
      setState('here');
      markAsked(r.data.person.userId, r.data.asked);
      return void session.keep(key, r.data);
    }
    if (r.status === 404) return setState('gone');
    // Without a connection: as it was last time, and it says so.
    const kept = await session.kept<ProfileView>(key);
    if (kept) setP(kept);
    setState(kept ? 'here' : 'failed');
  }, [session, who]);
  useEffect(() => void load(), [load, snap.connection]);
  const name = p?.person.displayName ?? (p?.person.username ? `@${p.person.username}` : '');
  const first = name.split(' ')[0] ?? name;
  const userId = p?.person.userId ?? '';
  const kindly = useKindlyPerson(userId, first, { open: () => setSheet(null) });

  if (state === 'gone') return <Page testID="screen-discover.person"><Nobody nav={nav} /></Page>;
  if (!p)
    return (
      <Page testID="screen-discover.person">
        <Padded>{state === 'failed' ? <CouldntLoad onRetry={() => void load()} testID="person-failed" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );

  const keep = () => {
    setNote(null);
    // A private profile is asked. Asked again: it is taken back.
    if (p.private && !p.keepsUp) {
      const on = !p.asked;
      keeper.ask(userId, on);
      setP({ ...p, asked: on });
      const said = w.t(on ? 'person.askedNote' : 'person.takenBack', { name: first });
      AccessibilityInfo.announceForAccessibility(said);
      return setNote(said);
    }
    keeper.toggle(userId, name, !p.keepsUp, (on) => {
      setP((x) => x && { ...x, keepsUp: on });
      // Writing and calling can open or close with it: the server says which.
      setTimeout(() => void load(), 900);
    });
  };
  const answer = async (yes: boolean) => {
    setAnswering(yes ? 'yes' : 'no');
    const r = await session.api.post(`/v1/me/keep-asks/${userId}`, { yes });
    setAnswering(null);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('need.online') : (r.message ?? w.t('common.somethingWrong')));
    setNote(w.t(yes ? 'person.saidYes' : 'person.saidNo', { name: first }));
    void load();
  };
  const link = p.person.username ? `https://yuhshi.com/@${p.person.username}` : null;
  const share = async (copyOnly: boolean) => {
    setSheet(null);
    if (!link) return;
    try {
      if (!copyOnly && typeof navigator !== 'undefined' && navigator.share) return void (await navigator.share({ title: name, url: link }));
      await navigator.clipboard.writeText(link);
      setNote(w.t('person.copied'));
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setNote(link);
    }
  };
  const block = async () => {
    setSheet(null);
    await session.queue('block.added', newId('block'), { userId });
    void loadChatPeople(session, true);
    nav.back();
  };
  const stopThem = async () => {
    setSheet(null);
    const r = await session.api.post(`/v1/people/${userId}/stop-them`);
    setNote(r.ok ? w.t('person.stoppedThem', { name: first }) : r.kind === 'offline' ? w.t('need.online') : (r.message ?? w.t('common.somethingWrong')));
    void load();
  };
  const relation = p.self ? null : p.keepsUp && p.withYou ? w.t('person.both') : p.withYou ? w.t('person.withYou', { name: first }) : null;
  // What isn't open yet, and how it opens: one line, never a dead button.
  const how = p.self || p.closed ? null : p.write === 'no' ? w.t('person.howOpen', { name: first }) : p.write === 'first' ? w.t('person.howFirst', { name: first }) : p.write === 'waiting' ? w.t('person.howWaiting', { name: first }) : null;
  const writeWords = p.write === 'first' ? 'person.sayHello' : p.write === 'answer' ? 'person.answer' : p.write === 'waiting' ? 'person.sent' : 'person.message';
  return (
    <Page testID="screen-discover.person">
      <Padded>
        {p.self ? <Banner tone="info" icon="profile" message={w.t('person.selfNote')} action={{ label: w.t('pmode.title'), onPress: () => nav.open('settings.profile-mode') }} testID="person-self" /> : null}
        {offline ? <Banner tone="info" icon="offline" message={w.t('person.offline')} testID="person-offline" /> : null}
        <View>
          <Cover picture={{ kind: 'none' } as never} hue={threadHue(userId)} lite={lite} />
          {p.self ? null : (
            <View style={{ position: 'absolute', zIndex: 1, top: space.sm, end: space.sm, borderRadius: radius.full, backgroundColor: colors.background.card }}>
              <IconButton icon="more" accessibilityLabel={w.t('person.more', { name })} onPress={() => setSheet('more')} testID="person-more" />
            </View>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space.lg, marginTop: -parts.profileHeader.overlap, paddingStart: edge }}>
            <View style={{ borderRadius: parts.tile.radius, borderWidth: parts.profileHeader.ring, borderColor: colors.background.main }}>
              <Avatar name={name} size={parts.profileHeader.avatarSize as 72} hue={threadHue(userId)} />
            </View>
            <View style={{ paddingTop: parts.profileHeader.overlap + space.xs, flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, minWidth: 0, gap: space.xxs }}>
              <View accessibilityRole="header"><PersonName displayName={p.person.nameScript ? `${name} · ${isolate(p.person.nameScript)}` : name} username={p.person.username} fallback="" size="section" /></View>
              {p.person.previousUsername ? <Text variant="meta.footnote" tone="secondary">{w.t('edits.wasUsername', { name: handleText(p.person.previousUsername) })}</Text> : null}
              {p.person.changedName ? <Text variant="meta.footnote" tone="secondary">{w.t('edits.changedName')}</Text> : null}
              {p.person.country ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }} testID="person-country">
                  <Flag code={p.person.country} size={iconSize.sm} />
                  <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{w.country(p.person.country)}</Text>
                </View>
              ) : null}
              {relation ? <Text variant="body.secondary" style={{ fontWeight: '600' }} testID="person-relation">{relation}</Text> : null}
            </View>
          </View>
        </View>
        {p.away ? <Banner tone="info" icon="timer" message={awayWords(w, p.away, first)} testID="person-away" /> : null}
        {p.asksYou ? (
          <View style={{ gap: space.sm, padding: parts.card.padding, borderRadius: parts.card.radius, backgroundColor: colors.background.card, borderWidth: 1, borderColor: colors.border.subtle }} testID="person-asks-you">
            <Text variant="body.primary" style={{ fontWeight: '600' }}>{w.t('person.asksYou', { name: first })}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('person.asksYouHint', { name: first })}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" label={w.t('person.yes')} loading={answering === 'yes'} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void answer(true)} testID="person-ask-yes" />
              <Button size="sm" variant="secondary" label={w.t('person.no')} loading={answering === 'no'} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void answer(false)} testID="person-ask-no" />
            </View>
          </View>
        ) : null}
        {p.self ? null : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }} accessibilityRole="toolbar" testID="person-actions">
            <Button
              size="sm"
              variant={p.asked && !p.keepsUp ? 'secondary' : 'primary'}
              icon={p.keepsUp ? 'check' : p.asked ? 'timer' : 'add'}
              selected={p.keepsUp}
              label={p.keepsUp ? w.t('video.rail.keeping') : p.asked ? w.t('person.asked') : p.private ? w.t('person.ask') : w.t('video.rail.keepUp')}
              accessibilityLabel={p.keepsUp ? w.t('video.keepingUpName', { name }) : p.asked ? w.t('person.askedSpoken', { name }) : p.private ? w.t('person.askSpoken', { name }) : w.t('video.keepUpWith', { name })}
              onPress={keep}
              testID="person-keep-up"
            />
            {p.write === 'no' ? null : <Button size="sm" variant="secondary" icon="yuh-chat" label={w.t(writeWords)} onPress={() => openChat({ with: userId })} testID="person-write" />}
            {p.call ? <Button size="sm" variant="secondary" icon="call" label={w.t('go.call')} accessibilityLabel={w.t('go.callLabel', { name })} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => requestCreate('live', null, 'go', { call: userId })} testID="person-call" /> : null}
          </View>
        )}
        <View accessibilityLiveRegion="polite" style={note ? undefined : { marginBottom: -parts.page.stackGap }}>{note ? <Banner tone="info" icon="check" message={note} testID="person-note" /> : null}</View>
        {how ? <Text variant="body.secondary" tone="secondary" testID="person-how">{how}</Text> : null}
        {p.closed ? (
          <View style={{ gap: space.xs, padding: parts.card.padding, borderRadius: parts.card.radius, backgroundColor: colors.background.card, borderWidth: 1, borderColor: colors.border.subtle }} testID="person-closed">
            <Text variant="heading.card" accessibilityRole="header">{w.t('person.closedTitle')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t(p.asked ? 'person.closedAsked' : 'person.closedBody', { name: first })}</Text>
          </View>
        ) : null}
        {p.languages.length ? <Text variant="body.secondary" tone="secondary" testID="person-languages">{w.t('person.speaks', { list: new Intl.ListFormat(w.lang, { type: 'unit' }).format(p.languages.map((l) => languageName(l, w.lang))) })}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <PortfolioButton userId={userId} nav={nav} />
          <ShopButton userId={userId} nav={nav} />
        </View>
      </Padded>
      {p.videos && !p.self ? <Videos userId={userId} name={first} nav={nav} /> : null}
      {p.collections && !p.self ? <Padded><YarnCollections userId={userId} mine={false} testID="person-yarn-collections" /></Padded> : null}
      {p.lists && !p.self ? <ListsSection userId={userId} mine={false} onPlay={() => nav.switchTo('discover')} testID="person-lists" /> : null}

      <AppSheet open={sheet === 'more'} title={name} onClose={() => setSheet(null)} testID="person-more-sheet">
        <SheetRows testID="person-more-rows">
          {link ? <Row icon="share" action title={w.t('person.shareRow')} onPress={() => void share(false)} testID="person-share" /> : null}
          {link ? <Row icon="link" action title={w.t('person.copy')} onPress={() => void share(true)} testID="person-copy" /> : null}
          {p.keepsUp ? <Row icon="settings" action title={w.t('person.alerts', { name: first })} onPress={() => {
            setSheet(null);
            openKeepUpSettings({ target: 'person', targetId: userId, name, hide: () => void load(), restore: () => void load() });
          }} testID="person-keep-settings" /> : null}
          {p.withYou ? <Row icon="friends" action title={w.t('person.stopThem', { name: first })} detail={w.t('person.stopThemHint')} onPress={() => setSheet('stop-them')} testID="person-stop-them" /> : null}
          <Row {...kindly.row} />
          <Row icon="block" danger action title={w.t('chat.block', { name: first })} detail={w.t('person.stopThemHint')} onPress={() => setSheet('block')} testID="person-block" />
          <Row icon="report" danger action title={w.t('chat.reportPerson', { name: first })} onPress={() => setSheet('report')} testID="person-report" />
        </SheetRows>
      </AppSheet>
      <AppSheet open={sheet === 'block' || sheet === 'stop-them'} title={w.t(sheet === 'block' ? 'chat.block' : 'person.stopThem', { name: first })} onClose={() => setSheet(null)} testID="person-sure">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{sheet === 'block' ? w.t('person.blockBody', { name: first }) : w.t('person.stopThemBody', { name: first })}</Text>
          <Button fullWidth variant="destructive" label={w.t(sheet === 'block' ? 'chat.block' : 'person.stopThem', { name: first })} needs={[sheet === 'stop-them' && needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void (sheet === 'block' ? block() : stopThem())} testID="person-sure-yes" />
          <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="person-sure-no" />
        </View>
      </AppSheet>
      {kindly.sheet}
      <ReportSheet nav={nav} about={{ from: { kind: 'person', id: userId } as never, only: { userId, username: p.person.username ?? null, name } }} open={sheet === 'report'} onClose={() => setSheet(null)} testID="person-report-sheet" />
    </Page>
  );
}

/** Their newest videos, a few of each kind; the title opens them all. A kind with nothing in it is left out. */
function Videos({ userId, name, nav }: { userId: string; name: string; nav: Navigate }) {
  const { w, session } = useApp();
  const { edge } = useSpacing();
  const [sets, setSets] = useState<{ glints: Still[]; wide: Still[]; yarns: boolean } | null | false>(null);
  const load = useCallback(() => {
    setSets(null);
    const get = (q: string) => session.api.get<{ set: { items: Still[] } }>(`/v1/videos/sets?kind=from&creator=${userId}&${q}`);
    void Promise.all([get('format=glints&shape=vertical'), get('format=glints&shape=wide'), session.api.get<{ yarns: unknown[] }>(`/v1/yarns?user=${userId}`)]).then(([g, v, y]) =>
      setSets(g.ok && v.ok ? { glints: [...g.data.set.items].reverse(), wide: [...v.data.set.items].reverse(), yarns: y.ok && y.data.yarns.length > 0 } : false),
    );
  }, [session, userId]);
  useEffect(load, [load]);
  const none = useMemo(() => !!sets && !sets.glints.length && !sets.wide.length && !sets.yarns, [sets]);
  if (sets === null) return <Padded><Skeleton shape="record" /></Padded>;
  if (sets === false) return <Padded><CouldntLoad onRetry={load} testID="person-videos-failed" /></Padded>;
  if (none) return <Padded><Text variant="body.secondary" tone="secondary" testID="person-no-videos">{w.t('person.noVideos', { name })}</Text></Padded>;
  const watch = (shape: 'vertical' | 'wide') => {
    requestWatch({ kind: 'from', userId, shape });
    nav.switchTo('discover');
  };
  const row = (list: Still[], shape: 'vertical' | 'wide') => list.length ? (
    <Section title={shape === 'vertical' ? 'YuhGlints' : w.t('profile.wideVideos')} flat action={<Button size="sm" variant="ghost" label={w.t('person.watchAll')} accessibilityLabel={w.t(shape === 'vertical' ? 'person.allGlints' : 'person.allWide', { name })} onPress={() => watch(shape)} testID={`person-all-${shape}`} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: edge }} accessibilityRole="list">
        {list.slice(0, shape === 'vertical' ? 6 : 4).map((v) => <Tile key={v.id} v={v} shape={shape} onPress={() => { requestWatch({ kind: 'video', id: v.id }); nav.switchTo('discover'); }} />)}
      </View>
    </Section>
  ) : null;
  return (
    <>
      {sets.yarns ? <Section><Row icon="yuh-yarns" title={w.t('person.yarns', { name })} detail={w.t('person.yarnsHint')} onPress={() => openYarns({ from: userId })} testID="person-yarns" /></Section> : null}
      {row(sets.glints, 'vertical')}
      {row(sets.wide, 'wide')}
    </>
  );
}
function Tile({ v, shape, onPress }: { v: Still; shape: 'vertical' | 'wide'; onPress: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const T = parts.personPage;
  const title = v.title ?? w.t('person.untitled');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={w.t('person.plays')} onPress={onPress} style={({ pressed }) => ({ flexGrow: 1, flexBasis: shape === 'vertical' ? T.upright : T.wide, maxWidth: shape === 'vertical' ? T.uprightMost : T.wideMost, gap: space.xxs, opacity: pressed ? 0.85 : 1 })} testID={`person-video-${v.id}`}>
      <View style={{ aspectRatio: shape === 'vertical' ? 9 / 14 : 16 / 9, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary, borderWidth: 1, borderColor: colors.border.subtle }}>
        {v.still || v.thumb ? <StillImage id={v.id} cover thumb={!!v.thumb} /> : null}
      </View>
      {v.title ? <Text variant="body.secondary" numberOfLines={2} {...({ dir: 'auto', dataSet: { part: 'read-more' } } as object)}>{isolate(v.title)}</Text> : null}
    </Pressable>
  );
}
