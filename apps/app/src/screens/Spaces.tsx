/**
 * YuhSpace part 1 (MVP2 World 5.5, owner 2026-12-16: "Two parts", "Any adult, up to 5", "Age-checked adults",
 * "No member limit"; registers/spaces.v1.json): communities with four access models and eight roles. A list to discover
 * and your own; one page per space whose sections open from one drop-down (rule 20): Home, Feed, Discussions, Events,
 * Library, Members, then About, Rules, Contact, Notifications, Help, Privacy, Report, Settings, Membership and
 * Moderation as the person's role allows; a discussion screen; a form to create or change a space. No numbers anywhere,
 * and who belongs is shown only to members. Chat and Rooms come in part 2.
 */
import type { SpaceLimit } from '@yuhshi/registers/violations';
import { openSpaceStatus } from '../space-status';
import { PublicWords, useKindFirst, useOneLine, type WordsCover } from '../components/KindWords';
import { dayOf, OffBar } from '../components/Violation';
import { useOff } from '../account-status';
import { BeingChanged } from '../components/BeingChanged';
import { CouldntLoad, useLoaded } from '../components/CouldntLoad';
import { changes, keepsThing, oneThing } from '../thing-address';
import { ThingAlertsButton } from '../components/ThingAlerts';
import { HeldRoom } from '../calls/held';
import { LinkPreviewFor, linkWhileWriting, RowLink } from '../components/LinkPreview';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { canGive, spaces as S, type SpaceAccess, type SpaceAction, type SpaceRole, type SpaceType } from '@yuhshi/registers/spaces';
import { space } from '@yuhshi/tokens';
import { Banner, Bridge, Button, Check, Choice, Composer, Flag, IconButton, Row, Skeleton, Text, TextField, useInputKind, MenuGroup } from '@yuhshi/ui';
import { useApp } from '../context';
import { AdSlot } from '../components/AdSlot';
import { adSpots } from '@yuhshi/registers/ads';
import { signWords, type SignState } from '../chat-signs';
import { AppSheet } from '../components/AppSheet';
import { Picker } from '../components/Picker';
import { Padded, Page, Section } from '../components/Chrome';
import { languageOptions, placeOptions } from '../lists';
import { languageName } from '../components/HopChoices';
import { useWritingBar } from '../typing';
import { eventWhen, hostInSpace, openEvent } from './Events';
import { kinName, openKin, type KinGroup } from './Kin';
import type { Navigate } from './Shell';
import { reportedKey } from '../calls/keep-safety';
import { needChoice, needTick, needWords } from '../needs';

const NO_KIN = '__none';


type Person = {
  userId: string;
  username: string | null;
  displayName: string | null;
  country: string | null;
};
export type SpaceView = {
  id: string;
  name: string;
  about: string | null;
  type: SpaceType;
  access: SpaceAccess;
  places: string[];
  languages: string[];
  rules: string[];
  kinId: string | null;
  createdAt: string;
  founder: Person | null;
  yourRole: SpaceRole | null;
  /** Ads in the feed, switched on by the founder or an owner (off by default). */
  adsOn?: boolean;
  can: Record<SpaceAction, boolean>;
  requested: boolean;
  invited: boolean;
  banned: boolean;
  notify: { discussions: boolean; events: boolean } | null;
  /** What is off in the whole YuhSpace now (registers/violations.v1.json spaces). */
  off?: { limit: string; until: string | null }[];
  /** Something counts against it; only those who run it are told. */
  warned?: boolean;
};
type ListItem = {
  id: string;
  name: string;
  type: SpaceType;
  access: SpaceAccess;
  places: string[];
  about: string | null;
  yourRole: SpaceRole | null;
};
type Post = {
  id: string;
  author: Person;
  body: string;
  at: string;
  hidden: boolean;
  waits?: boolean;
  yours: boolean;
  kindWords?: WordsCover;
};
type Discussion = {
  id: string;
  title: string;
  kindWords?: WordsCover;
  author: Person;
  at: string;
  lastAt: string;
  pinned: boolean;
  locked: boolean;
  hidden: boolean;
  waits?: boolean;
};
type Reply = {
  id: string;
  author: Person;
  body: string;
  at: string;
  hidden: boolean;
  yours: boolean;
  kindWords?: WordsCover;
};
type LibraryItem = {
  id: string;
  title: string;
  note: string | null;
  by: Person;
  at: string;
  yours: boolean;
};
type MemberRow = Person & { role: SpaceRole; isYou: boolean };
type SpaceEvent = {
  id: string;
  title: string;
  startsAt: string;
  live: boolean;
};
type Queue = {
  requests: { person: Person; at: string }[];
  reported: {
    kind: 'post' | 'discussion' | 'reply' | 'message';
    id: string;
    text: string;
    author: Person;
  }[];
  /** Posts and discussions a moderator reads first (approve). */
  waiting: { kind: 'post' | 'discussion'; id: string; text: string; author: Person }[];
  messages: { id: string; from: Person; body: string; at: string }[];
};
/** Whether something is off in this YuhSpace now, and until when. */
const offIn = (sp: SpaceView, limit: SpaceLimit) => sp.off?.find((o) => o.limit === limit && (!o.until || o.until > new Date().toISOString()));
type ReasonId = (typeof safety.reasons)[number]['id'];
type SectionId = (typeof S.sections)[number] | (typeof S.more)[number];

// The space and discussion a screen shows (one at a time, like the event page).
let chosenSpace: string | null = null;
let chosenDiscussion: string | null = null;
keepsThing('world.space', oneThing('spc', () => chosenSpace, (id) => (chosenSpace = id)));
keepsThing('world.space-thread', {
  get: () => (chosenSpace && chosenDiscussion ? { id: chosenDiscussion, space: chosenSpace } : null),
  set: (words) => {
    const [id, space] = [words.get('id') ?? '', words.get('space') ?? ''];
    if (!/^dsc_[A-Za-z0-9]{1,40}$/.test(id) || !/^spc_[A-Za-z0-9]{1,40}$/.test(space)) return;
    chosenDiscussion = id;
    chosenSpace = space;
  },
});
const spaceChanging = changes<SpaceView>('world.space-new', 'spc');
let startAt: SectionId | null = null;
export function openSpace(nav: Navigate, id: string, section: SectionId | null = null): void {
  chosenSpace = id;
  startAt = section;
  nav.open('world.space');
}
export function openDiscussion(nav: Navigate, spaceId: string, id: string): void {
  chosenSpace = spaceId;
  chosenDiscussion = id;
  nav.open('world.space-thread');
}

const ALL = '__all';
const EVERYWHERE = '__everywhere';
/** People's own words keep their own direction inside any screen. */
const AUTO_DIR = { dir: 'auto' } as object;
/** A person's name kept in its own direction, so "Kofi Boateng · 7 h" reads right inside Arabic and the other way round. */
const isolate = (t: string) => `\u2068${t}\u2069`;
const nameOf = (w: { t: (k: WordKey) => string }, p: Person | null | undefined) => isolate(p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone')));
/** A list in the reader's own language ("English and French", "الإنجليزية والفرنسية"). */
function listOf(lang: string, items: string[]): string {
  try {
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}
const problemOf = (w: { t: (k: WordKey) => string }, r: { ok: boolean; kind?: string; message?: string | null }) =>
  r.ok ? null : r.kind === 'offline' ? w.t('spaces.offline') : (r.message ?? w.t('common.somethingWrong'));
const kindName = (w: { t: (k: WordKey) => string }, t: string) => w.t(`spaces.type.${t}` as WordKey);
const accessName = (w: { t: (k: WordKey) => string }, a: string) => w.t(`spaces.access.${a}` as WordKey);
const roleName = (w: { t: (k: WordKey) => string }, r: string) => w.t(`spaces.role.${r}` as WordKey);

/** World › YuhSpace: spaces to discover (by kind and place) and your own. */
export function YuhSpaces({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [view, setView] = useState<'discover' | 'mine'>('discover');
  const [kind, setKind] = useState<string>(ALL);
  const [where, setWhere] = useState<string>(EVERYWHERE);
  const [list, setList] = useState<ListItem[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const places = useMemo(() => [{ value: EVERYWHERE, label: w.t('world.everywhere') }, ...placeOptions(w, w.lang)], [w]);
  const kinds = useMemo(() => [{ value: ALL, label: w.t('spaces.allKinds') }, ...S.types.map((t) => ({ value: t, label: kindName(w, t) }))], [w]);
  const load = useCallback(() => {
    setList(null);
    setProblem(null);
    const q = view === 'mine' ? '/v1/spaces?view=mine' : `/v1/spaces?view=discover${kind !== ALL ? `&type=${kind}` : ''}${where !== EVERYWHERE ? `&place=${where}` : ''}`;
    void session.api.get<{ spaces: ListItem[] }>(q).then((r) => {
      if (r.ok) setList(r.data.spaces);
      setProblem(problemOf(w, r));
    });
  }, [view, kind, where, session, w]);
  useEffect(load, [load]);
  return (
    <Page testID="screen-world.spaces">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">
            {w.t('spaces.intro')}
          </Text>
          {/* A form's main button keeps its fill (rule 30). */}
          <Button
            fullWidth
            icon="add"
            label={w.t('spaces.create')}
            onPress={() => {
              spaceChanging.choose(null);
              nav.open('world.space-new');
            }}
            testID="spaces-create"
          />
          <Choice order={{ fixed: 'pairs' }}
            label={w.t('events.show')}
            value={view}
            onChange={setView}
            options={[
              { value: 'discover', label: w.t('spaces.discover') },
              { value: 'mine', label: w.t('spaces.mine') },
            ]}
            flush
            testID="spaces-view"
          />
          {view === 'discover' ? (
            <>
              <Choice label={w.t('spaces.kind')} value={kind} onChange={setKind} options={kinds} layout="menu" flush testID="spaces-kind" />
              <Choice first={[EVERYWHERE]}
                label={w.t('world.from')}
                value={where}
                onChange={setWhere}
                options={places}
                layout="menu"
                search={{
                  label: w.t('country.search'),
                  empty: (query) => w.t('country.noResults', { query }),
                }}
                flush
                testID="spaces-where"
              />
            </>
          ) : null}
          {problem ? <CouldntLoad onRetry={load} message={problem} testID="spaces-problem" /> : null}
        </View>
      </Padded>
      {list === null ? problem ? null : (
        <Padded>
          <Skeleton shape="list" rows={3} />
        </Padded>
      ) : list.length ? (
        <Section>
          {list.map((s) => (
            <Row
              key={s.id}
              icon="friends"
              title={isolate(s.name)}
              detail={`${kindName(w, s.type)} · ${accessName(w, s.access)}${s.yourRole ? ` · ${roleName(w, s.yourRole)}` : ''}`}
              trailing={s.places.length === 1 ? <Flag code={s.places[0]!} size={20} /> : undefined}
              onPress={() => openSpace(nav, s.id)}
              testID={`space-${s.id}`}
            />
          ))}
        </Section>
      ) : (
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="spaces-none">
            {w.t(view === 'mine' ? 'spaces.noneMine' : 'spaces.none')}
          </Text>
        </Padded>
      )}
    </Page>
  );
}

/** Which sections this person sees, in the standard order (MVP2 5.5). */
function sectionsFor(sp: SpaceView): SectionId[] {
  const member = sp.yourRole !== null;
  const out: SectionId[] = member ? [...S.sections] : ['home'];
  for (const m of S.more) {
    if ((m === 'notifications' || m === 'settings') && !member) continue;
    if (m === 'membership' && !sp.can.invite && !sp.can.moderate) continue;
    if (m === 'moderation' && !sp.can.moderate) continue;
    out.push(m);
  }
  return out;
}

/** One space: its header, joining, and the section chosen in the drop-down. */
export function SpacePage({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenSpace;
  const [sp, setSp] = useState<SpaceView | null>(null);
  const [section, setSection] = useState<SectionId>(startAt ?? 'home');
  const [channel, setChannel] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!id) return setProblem(w.t('thing.gone'));
    void session.api.get<{ space: SpaceView }>(`/v1/spaces/${id}`).then((r) => {
      if (r.ok) setSp(r.data.space);
      else setProblem(problemOf(w, r));
    });
  }, [id, session, w]);
  useEffect(load, [load]);
  useEffect(() => {
    startAt = null;
  }, []);

  const join = async () => {
    if (!sp) return;
    setBusy('join');
    const r = await session.api.post<{
      state: 'member' | 'requested';
      space: SpaceView;
    }>(`/v1/spaces/${sp.id}/join`, { acceptRules: agree });
    setBusy(null);
    setJoining(false);
    setProblem(problemOf(w, r));
    if (r.ok) {
      setSp(r.data.space);
      setNote(w.t(r.data.state === 'requested' ? 'spaces.requestSent' : 'spaces.welcome', { name: r.data.space.name }));
    }
  };
  const decline = async () => {
    if (!sp) return;
    const r = await session.api.post(`/v1/spaces/${sp.id}/invites/decline`);
    setProblem(problemOf(w, r));
    if (r.ok) nav.back();
  };

  if (!sp)
    return (
      <Page testID="screen-world.space">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} {...(id ? { action: { label: w.t('common.tryAgain'), onPress: () => { setProblem(null); load(); } } } : {})} testID="space-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const sections = sectionsFor(sp);
  const shown = sections.includes(section) ? section : 'home';
  const shut = offIn(sp, 'write');
  const writing = shown === 'feed' && sp.can.post && !shut;
  const chatting = shown === 'chat' && sp.can.chat && channel !== null && !shut;
  const closedDoor = offIn(sp, 'join');
  return (
    <Page testID="screen-world.space" footer={writing ? <PostBar sp={sp} onPosted={() => setNote(null)} /> : chatting ? <ChatBar sp={sp} channel={channel!} /> : undefined}>
      <Padded>
        <View style={{ gap: space.sm, paddingTop: space.md }}>
          <Text variant="heading.section" {...AUTO_DIR} testID="space-name">
            {sp.name}
          </Text>
          <Text variant="body.secondary" tone="secondary" testID="space-kind">{`${kindName(w, sp.type)} · ${accessName(w, sp.access)}${sp.yourRole ? ` · ${roleName(w, sp.yourRole)}` : ''}`}</Text>
          {problem ? <Banner tone="info" icon="offline" message={problem} testID="space-problem" /> : null}
          {note ? <Banner tone="success" icon="check" message={note} testID="space-note" /> : null}
          <SpaceOffLine sp={sp} nav={nav} />
          {sp.yourRole ? null : sp.banned ? (
            <Banner tone="info" icon="safety" message={w.t('spaces.banned')} testID="space-banned" />
          ) : sp.requested ? (
            <Text variant="body.secondary" tone="secondary" testID="space-requested">
              {w.t('spaces.requested')}
            </Text>
          ) : closedDoor ? null : sp.invited ? (
            <View style={{ gap: space.sm }}>
              <Text variant="body.secondary" testID="space-invited">
                {w.t('spaces.invitedLine')}
              </Text>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: space.sm,
                }}
              >
                <Button size="sm" icon="check" label={w.t('spaces.acceptInvite')} loading={busy === 'join'} onPress={() => (sp.rules.length ? setJoining(true) : void join())} testID="space-accept" />
                <Button size="sm" variant="secondary" icon="close" label={w.t('spaces.declineInvite')} onPress={() => void decline()} testID="space-decline" />
              </View>
            </View>
          ) : S.access[sp.access].join === 'invite' ? null : (
            <Button
              fullWidth
              icon="friends"
              label={w.t(sp.access === 'approval' ? 'spaces.ask' : 'spaces.join')}
              loading={busy === 'join'}
              onPress={() => (sp.rules.length ? setJoining(true) : void join())}
              testID="space-join"
            />
          )}
          <Choice
            label={w.t('spaces.section')}
            value={shown}
            onChange={setSection}
            options={sections.map((s) => ({
              value: s,
              label: w.t(`spaces.section.${s}` as WordKey),
            }))}
            layout="menu"
            flush
            testID="space-section"
          />
        </View>
      </Padded>
      <SectionBody key={`${sp.id}-${shown}`} sp={sp} section={shown} nav={nav} reload={load} go={setSection} say={setNote} channel={channel} setChannel={setChannel} />
      <AppSheet open={joining} title={w.t('spaces.rulesTitle')} onClose={() => setJoining(false)} testID="space-join-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">
            {w.t('spaces.rulesLead')}
          </Text>
          {sp.rules.map((r, i) => (
            <Text key={i} variant="body.primary" {...AUTO_DIR}>{`${w.number(i + 1)}. ${r}`}</Text>
          ))}
          <Check label={w.t('spaces.agree')} checked={agree} onChange={setAgree} testID="space-agree" flush />
          <Button fullWidth icon="friends" label={w.t(sp.access === 'approval' ? 'spaces.ask' : 'spaces.join')} needs={[needTick(w, agree, { label: w.t('spaces.agree'), field: 'space-agree' })]} loading={busy === 'join'} onPress={() => void join()} testID="space-join-yes" />
        </View>
      </AppSheet>
    </Page>
  );
}

/** One quiet line while something is off in the whole YuhSpace: members read what, those who run it also find why. */
function SpaceOffLine({ sp, nav }: { sp: SpaceView; nav: Navigate }) {
  const { w } = useApp();
  const runs = sp.can.moderate;
  const off = (runs ? (['write', 'approve', 'live', 'join', 'find'] as const) : sp.yourRole ? (['write', 'approve', 'live'] as const) : (['join'] as const)).map((l) => offIn(sp, l)).find(Boolean);
  if (!off && !(runs && sp.warned)) return null;
  const words = off ? w.t(`sst.line.${off.limit}` as WordKey, { date: off.until ? dayOf(w, off.until) : '' }) : w.t('sst.is.warned');
  return <Banner tone="info" icon={off ? 'lock' : 'safety'} message={words} {...(runs ? { action: { label: w.t('acct.lim.why'), onPress: () => openSpaceStatus(nav, sp.id) } } : {})} testID="space-off-line" />;
}

/** The docked bar for posting to the feed (rule 24): on the keyboard at the bottom, in place of the bottom bar. */
function PostBar({ sp, onPosted }: { sp: SpaceView; onPosted: () => void }) {
  const { w, session, snap } = useApp();
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [emoji, setEmoji] = useState(false);
  const touch = !useInputKind().buttons;
  const off = useOff('groups');
  useWritingBar();
  const me = snap.me?.displayName ?? snap.me?.username ?? null;
  const send = async () => {
    setEmoji(false);
    const r = await session.api.post<{ id: string }>(`/v1/spaces/${sp.id}/posts`, { body: words });
    setNote(problemOf(w, r));
    if (r.ok) {
      setWords('');
      onPosted();
      feedChanged.forEach((f) => f());
    }
  };
  const kind = useKindFirst(words, () => void send(), 'space-post-kind');
  if (off) return <OffBar feature="groups" testID="space-off" />;
  return (
    <Composer
      above={kind.above}
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      label={me ? w.t('spaces.postAs', { name: me }) : w.t('spaces.writePost')}
      hint={w.t('spaces.postHint', { n: S.limits.postMax })}
      value={words}
      onChangeText={setWords}
      link={linkWhileWriting(words, 'space-post-link-writing')}
      onSend={kind.send}
      sendLabel={w.t('spaces.post')}
      maxLength={S.limits.postMax}
      note={note}
      tools={
        <IconButton
          icon={emoji && touch ? 'keyboard' : 'add'}
          accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')}
          selected={emoji && !touch}
          onPress={() => setEmoji((x) => !x)}
          testID="space-post-emoji"
        />
      }
      panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="space-post-emojis" /> : null}
      onPanelClose={() => setEmoji(false)}
      panelCloseLabel={w.t('composer.backToTyping')}
      testID="space-post"
      sendTestID="space-post-send"
    />
  );
}
const feedChanged = new Set<() => void>();

type Body = {
  sp: SpaceView;
  section: SectionId;
  nav: Navigate;
  reload: () => void;
  go: (s: SectionId) => void;
  say: (s: string | null) => void;
  channel: string | null;
  setChannel: (id: string | null) => void;
};
function SectionBody(p: Body) {
  switch (p.section) {
    case 'home':
      return <HomeSection {...p} />;
    case 'feed':
      return <FeedSection {...p} />;
    case 'discussions':
      return <DiscussionsSection {...p} />;
    case 'chat':
      return <ChatSection {...p} />;
    case 'rooms':
      return <RoomsSection {...p} />;
    case 'events':
      return <EventsSection {...p} />;
    case 'library':
      return <LibrarySection {...p} />;
    case 'members':
      return <MembersSection {...p} />;
    case 'about':
      return <AboutSection {...p} />;
    case 'rules':
      return <RulesSection {...p} />;
    case 'contact':
      return <ContactSection {...p} />;
    case 'notifications':
      return <NotifySection {...p} />;
    case 'help':
      return <HelpSection />;
    case 'privacy':
      return <PrivacySection />;
    case 'report':
      return <ReportSection {...p} />;
    case 'settings':
      return <SettingsSection {...p} />;
    case 'membership':
      return <MembershipSection {...p} />;
    case 'moderation':
      return <ModerationSection {...p} />;
  }
}

/** Loads a member list once per section; offline says so honestly. */
function useList<T>(path: string, pick: (d: Record<string, unknown>) => T): { data: T | null; problem: string | null; reload: () => void } {
  const { w, session } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(() => {
    void session.api.get<Record<string, unknown>>(path).then((r) => {
      if (r.ok) setData(pick(r.data));
      else {
        setProblem(problemOf(w, r));
        setData((d) => d ?? pick({}));
      }
    });
  }, [path, session, w]);
  useEffect(reload, [reload]);
  return { data, problem, reload };
}
function Loading({ problem }: { problem: string | null }) {
  return <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} testID="space-section-problem" /> : <Skeleton shape="list" rows={3} />}</Padded>;
}
function Empty({ k, testID }: { k: WordKey; testID: string }) {
  const { w } = useApp();
  return (
    <Padded>
      <Text variant="body.secondary" tone="secondary" testID={testID}>
        {w.t(k)}
      </Text>
    </Padded>
  );
}

function HomeSection({ sp, go }: Body) {
  const { w } = useApp();
  const member = sp.yourRole !== null;
  return (
    <>
      {sp.about ? (
        <Padded>
          <Text variant="body.primary" {...AUTO_DIR} testID="space-about">
            {sp.about}
          </Text>
        </Padded>
      ) : null}
      {member ? (
        <Section>
        <MenuGroup>
          <Row icon="text" title={w.t('spaces.section.feed')} detail={w.t('spaces.feedHint')} onPress={() => go('feed')} testID="space-go-feed" />
          <Row icon="exchange" title={w.t('spaces.section.discussions')} detail={w.t('spaces.discussionsHint')} onPress={() => go('discussions')} testID="space-go-discussions" />
          <Row icon="events" title={w.t('spaces.section.events')} detail={w.t('spaces.eventsHint')} onPress={() => go('events')} testID="space-go-events" />
          <Row icon="learn" title={w.t('spaces.section.library')} detail={w.t('spaces.libraryHint')} onPress={() => go('library')} testID="space-go-library" />
        </MenuGroup>
        </Section>
      ) : (
        <>
          <Empty k="spaces.membersOnly" testID="space-members-only" />
          {sp.rules.length ? (
            <Section>
              <Row icon="lock" title={w.t('spaces.section.rules')} detail={w.tn('spaces.rulesCount', sp.rules.length)} onPress={() => go('rules')} testID="space-go-rules" />
            </Section>
          ) : null}
        </>
      )}
    </>
  );
}

/** Report or hide one item: a short sheet. */
function ItemActions({
  sp,
  item,
  onClose,
  onDone,
}: {
  sp: SpaceView;
  item: {
    kind: 'post' | 'discussion' | 'reply' | 'message';
    id: string;
    yours: boolean;
    hidden: boolean;
    body?: string;
    kindWords?: WordsCover;
  } | null;
  onClose: () => void;
  onDone: (said: string | null) => void;
}) {
  const { w, session } = useApp();
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!item) return null;
  const hide = async () => {
    setBusy('hide');
    const r = await session.api.post(`/v1/spaces/${sp.id}/moderate`, {
      kind: item.kind,
      itemId: item.id,
      action: 'hide',
      on: !item.hidden,
    });
    setBusy(null);
    onDone(r.ok ? w.t(item.hidden ? 'spaces.shown' : 'spaces.hidden') : problemOf(w, r));
  };
  const remove = async () => {
    setBusy('delete');
    const r = await session.api.post(`/v1/spaces/${sp.id}/messages/${item.id}/delete`);
    setBusy(null);
    onDone(r.ok ? w.t('spaces.chat.deleted') : problemOf(w, r));
  };
  const report = async () => {
    setBusy('report');
    const r = await session.api.post(`/v1/spaces/${sp.id}/report`, {
      kind: item.kind,
      itemId: item.id,
      reason,
    });
    setBusy(null);
    onDone(r.ok ? w.t('spaces.reported') : problemOf(w, r));
  };
  return (
    <AppSheet open title={w.t('spaces.itemTitle')} onClose={onClose} testID="space-item-sheet">
      <View style={{ gap: space.md }}>
        {/* Covered in the list: read here, by choice. */}
        {item.kindWords && item.kindWords.state !== 'clear' ? <PublicWords cover={item.kindWords} words={item.body ?? ''} mine={item.yours} testID="space-covered"><Text variant="body.primary" {...AUTO_DIR}>{item.body}</Text></PublicWords> : null}
        {sp.can.moderate ? (
          <Button
            fullWidth
            variant="secondary"
            icon={item.hidden ? 'show' : 'hide'}
            label={w.t(item.hidden ? 'spaces.show' : 'spaces.hide')}
            loading={busy === 'hide'}
            onPress={() => void hide()}
            testID="space-item-hide"
          />
        ) : null}
        {item.yours && item.kind === 'message' ? (
          <Button fullWidth variant="destructive" icon="delete" label={w.t('spaces.chat.delete')} loading={busy === 'delete'} onPress={() => void remove()} testID="space-item-delete" />
        ) : null}
        {item.yours ? null : (
          <>
            <Choice order={{ fixed: 'scale' }}
              layout="list"
              label={w.t('safety.why')}
              value={reason}
              onChange={setReason}
              options={safety.reasons.map((r) => ({
                value: r.id as ReasonId,
                label: w.t(`safety.reason.${r.id}` as WordKey),
              }))}
              testID="space-item-reason"
              flush
            />
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'space-item-reason' })]} loading={busy === 'report'} onPress={() => void report()} testID="space-item-report" />
          </>
        )}
      </View>
    </AppSheet>
  );
}

function FeedSection({ sp, say, nav }: Body) {
  const { w } = useApp();
  const oneLine = useOneLine();
  const { data, problem, reload } = useList<Post[]>(`/v1/spaces/${sp.id}/posts`, (d) => (d.posts as Post[]) ?? []);
  const [item, setItem] = useState<Post | null>(null);
  useEffect(() => {
    feedChanged.add(reload);
    return () => void feedChanged.delete(reload);
  }, [reload]);
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      {sp.can.post ? null : (
        <Padded>
          <Text variant="meta.footnote" tone="secondary" testID="space-feed-readonly">
            {w.t('spaces.readOnlyLine')}
          </Text>
        </Padded>
      )}
      {data.length ? (
        <Section>
          {data.map((x, k) => (
            <Fragment key={x.id}>
            {/* One marked ad now and then, only where the owner switched ads on (registers/ads.v1.json places.space). */}
            {sp.adsOn && adSpots('space', data.length).includes(k) ? <Padded><AdSlot nav={nav} place="space" space={sp.id} /></Padded> : null}
            <Row
              title={isolate(oneLine(x.body, x.kindWords, x.yours).text)}
              detail={`${nameOf(w, x.author)} · ${w.ago(x.at).short}${x.hidden ? ` · ${w.t('spaces.hiddenShort')}` : x.waits ? ` · ${w.t('sst.waits')}` : ''}`}
              accessibilityHint={w.t('spaces.itemHint')}
              onPress={() => setItem(x)}
              testID={`space-post-${x.id}`}
            />
            <RowLink words={oneLine(x.body, x.kindWords, x.yours).covered ? '' : x.body} testID={`space-post-link-${x.id}`} />
            </Fragment>
          ))}
        </Section>
      ) : (
        <Empty k="spaces.noPosts" testID="space-no-posts" />
      )}
      <ItemActions
        sp={sp}
        item={item ? { kind: 'post', ...item } : null}
        onClose={() => setItem(null)}
        onDone={(s) => {
          setItem(null);
          say(s);
          reload();
        }}
      />
    </>
  );
}

function DiscussionsSection({ sp, nav, say }: Body) {
  const { w, session, snap } = useApp();
  const oneLine = useOneLine();
  const { data, problem, reload } = useList<Discussion[]>(`/v1/spaces/${sp.id}/discussions`, (d) => (d.discussions as Discussion[]) ?? []);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ field?: string; message: string } | null>(null);
  const kind = useKindFirst(`${title}\n${body}`.trim(), () => void start(), 'space-discussion-kind');
  const start = async () => {
    setBusy(true);
    const r = await session.api.post<{ id: string }>(`/v1/spaces/${sp.id}/discussions`, { title, body });
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      setTitle('');
      setBody('');
      say(null);
      reload();
      openDiscussion(nav, sp.id, r.data.id);
    } else setErr({ field: r.field, message: problemOf(w, r)! });
  };
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      {sp.can.post && !offIn(sp, 'write') ? (
        <Padded>
          <Button fullWidth icon="add" label={w.t('spaces.startDiscussion')} onPress={() => setOpen(true)} testID="space-discussion-new" />
        </Padded>
      ) : null}
      {data.length ? (
        <Section>
          {data.map((d) => (
            <Row
              key={d.id}
              icon={d.pinned ? 'stamp' : d.locked ? 'lock' : 'exchange'}
              title={isolate(oneLine(d.title, d.kindWords, d.author.userId === snap.me?.userId).text)}
              detail={[nameOf(w, d.author), w.ago(d.lastAt).short, d.pinned ? w.t('spaces.pinnedShort') : null, d.locked ? w.t('spaces.lockedShort') : null, d.hidden ? w.t('spaces.hiddenShort') : d.waits ? w.t('sst.waits') : null]
                .filter(Boolean)
                .join(' · ')}
              onPress={() => openDiscussion(nav, sp.id, d.id)}
              testID={`space-discussion-${d.id}`}
            />
          ))}
        </Section>
      ) : (
        <Empty k="spaces.noDiscussions" testID="space-no-discussions" />
      )}
      <AppSheet closesWithKeyboard open={open} title={w.t('spaces.startTitle')} onClose={() => setOpen(false)} testID="space-discussion-sheet">
        <View style={{ gap: space.md }}>
          <TextField
            label={w.t('spaces.field.title')}
            value={title}
            onChangeText={setTitle}
            maxLength={S.limits.titleMax}
            counter
            error={err?.field === 'title' ? err.message : undefined}
            testID="space-discussion-title"
          />
          <TextField
            label={w.t('spaces.field.body')}
            value={body}
            onChangeText={setBody}
            maxLength={S.limits.discussionMax}
            multiline
            counter
            error={err?.field === 'body' ? err.message : undefined}
            testID="space-discussion-body"
          />
          {err && !err.field ? <Banner tone="info" icon="offline" message={err.message} testID="space-discussion-problem" /> : null}
          {kind.above}
          <Button fullWidth icon="send" label={w.t('spaces.post')} needs={[needWords(w, title, { label: w.t('spaces.field.title'), field: 'space-discussion-title' }, 3), needWords(w, body, { label: w.t('spaces.field.body'), field: 'space-discussion-body' })]} loading={busy} onPress={kind.send} testID="space-discussion-send" />
        </View>
      </AppSheet>
    </>
  );
}

function EventsSection({ sp, nav }: Body) {
  const { w } = useApp();
  const { data, problem } = useList<SpaceEvent[]>(`/v1/spaces/${sp.id}/events`, (d) => (d.events as SpaceEvent[]) ?? []);
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      {sp.can.events ? (
        <Padded>
          <Button fullWidth icon="add" label={w.t('spaces.createEvent')} onPress={() => hostInSpace(nav, sp.id)} testID="space-event-new" />
        </Padded>
      ) : null}
      {data.length ? (
        <Section>
          {data.map((e) => (
            <Row key={e.id} icon={e.live ? 'live' : 'events'} title={isolate(e.title)} detail={e.live ? w.t('events.liveNow') : eventWhen(w, e.startsAt)} onPress={() => openEvent(nav, e.id)} testID={`space-event-${e.id}`} />
          ))}
        </Section>
      ) : (
        <Empty k="spaces.noEvents" testID="space-no-events" />
      )}
    </>
  );
}

function LibrarySection({ sp, say }: Body) {
  const { w, session } = useApp();
  const { data, problem, reload } = useList<LibraryItem[]>(`/v1/spaces/${sp.id}/library`, (d) => (d.items as LibraryItem[]) ?? []);
  const [adding, setAdding] = useState(false);
  const [item, setItem] = useState<LibraryItem | null>(null);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ field?: string; message: string } | null>(null);
  const add = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/spaces/${sp.id}/library`, {
      title,
      note,
    });
    setBusy(false);
    if (r.ok) {
      setAdding(false);
      setTitle('');
      setNote('');
      reload();
    } else setErr({ field: r.field, message: problemOf(w, r)! });
  };
  const remove = async () => {
    if (!item) return;
    const r = await session.api.post(`/v1/spaces/${sp.id}/library/${item.id}/remove`);
    setItem(null);
    say(r.ok ? w.t('spaces.removedFromLibrary') : problemOf(w, r));
    reload();
  };
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      {sp.can.library ? (
        <Padded>
          <Button fullWidth icon="add" label={w.t('spaces.addToLibrary')} onPress={() => setAdding(true)} testID="space-library-new" />
        </Padded>
      ) : null}
      {data.length ? (
        <Section>
          {data.map((x) => (
            <Row key={x.id} icon="learn" title={isolate(x.title)} detail={`${nameOf(w, x.by)} · ${w.ago(x.at).short}`} onPress={() => setItem(x)} testID={`space-library-${x.id}`} />
          ))}
        </Section>
      ) : (
        <Empty k="spaces.noLibrary" testID="space-no-library" />
      )}
      <AppSheet open={adding} title={w.t('spaces.addTitle')} onClose={() => setAdding(false)} testID="space-library-sheet">
        <View style={{ gap: space.md }}>
          <TextField label={w.t('spaces.field.title')} value={title} onChangeText={setTitle} maxLength={S.limits.titleMax} counter error={err?.field === 'title' ? err.message : undefined} testID="space-library-title" />
          <TextField
            label={w.t('spaces.field.note')}
            value={note}
            onChangeText={setNote}
            maxLength={S.limits.libraryNoteMax}
            multiline
            counter
            error={err?.field === 'note' ? err.message : undefined}
            testID="space-library-note"
          />
          <Button fullWidth icon="add" label={w.t('spaces.add')} needs={[needWords(w, title, { label: w.t('spaces.field.title'), field: 'space-discussion-title' }, 3), needWords(w, note, { label: w.t('spaces.field.note'), field: 'space-library-note' })]} loading={busy} onPress={() => void add()} testID="space-library-send" />
        </View>
      </AppSheet>
      <AppSheet open={item !== null} title={item?.title ?? ''} onClose={() => setItem(null)} testID="space-library-item">
        <View style={{ gap: space.md }}>
          {item?.note ? (
            <Text variant="body.primary" {...AUTO_DIR} testID="space-library-text">
              {item.note}
            </Text>
          ) : null}
          {item && (item.yours || sp.can.moderate) ? <Button fullWidth variant="secondary" icon="delete" label={w.t('spaces.takeOut')} onPress={() => void remove()} testID="space-library-remove" /> : null}
        </View>
      </AppSheet>
    </>
  );
}

function MembersSection({ sp, say }: Body) {
  const { w, session } = useApp();
  const { data, problem, reload } = useList<MemberRow[]>(`/v1/spaces/${sp.id}/members`, (d) => (d.members as MemberRow[]) ?? []);
  const [who, setWho] = useState<MemberRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const mine = sp.yourRole;
  const below = (r: SpaceRole) => mine !== null && S.roles.indexOf(r) > S.roles.indexOf(mine);
  const givable = who && mine ? S.roles.filter((r) => r !== who.role && canGive(mine, who.role, r)) : [];
  const give = async (role: SpaceRole) => {
    if (!who) return;
    setBusy('role');
    const r = await session.api.post(`/v1/spaces/${sp.id}/members/${who.userId}/role`, { role });
    setBusy(null);
    setWho(null);
    say(
      r.ok
        ? w.t('spaces.roleGiven', {
            name: nameOf(w, who),
            role: roleName(w, role),
          })
        : problemOf(w, r),
    );
    reload();
  };
  const remove = async (ban: boolean) => {
    if (!who) return;
    setBusy(ban ? 'ban' : 'remove');
    const r = await session.api.post(`/v1/spaces/${sp.id}/members/${who.userId}/remove`, { ban });
    setBusy(null);
    setWho(null);
    say(r.ok ? w.t('spaces.removedMember', { name: nameOf(w, who) }) : problemOf(w, r));
    reload();
  };
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      <Padded>
        <Text variant="meta.footnote" tone="secondary">
          {w.t('spaces.membersPrivate')}
        </Text>
      </Padded>
      <Section>
        {data.map((m) => {
          const tools = !m.isYou && below(m.role) && (sp.can.moderate || sp.can.manage);
          return (
            <Row
              key={m.userId}
              icon="profile"
              title={m.isYou ? w.t('spaces.you', { name: nameOf(w, m) }) : nameOf(w, m)}
              detail={roleName(w, m.role)}
              trailing={m.country ? <Flag code={m.country} size={20} /> : undefined}
              {...(tools ? { onPress: () => setWho(m) } : {})}
              testID={`space-member-${m.userId}`}
            />
          );
        })}
      </Section>
      <AppSheet open={who !== null} title={who ? nameOf(w, who) : ''} onClose={() => setWho(null)} testID="space-member-sheet">
        <View style={{ gap: space.md }}>
          {givable.length ? (
            <Choice order={{ fixed: 'scale' }}
              label={w.t('spaces.giveRole')}
              value={null}
              onChange={(r) => void give(r as SpaceRole)}
              options={givable.map((r) => ({
                value: r,
                label: roleName(w, r),
                hint: w.t(`spaces.roleHint.${r}` as WordKey),
              }))}
              layout="list"
              flush
              testID="space-member-role"
            />
          ) : null}
          {sp.can.moderate ? (
            <>
              <Button fullWidth variant="secondary" icon="leave" label={w.t('spaces.remove')} loading={busy === 'remove'} onPress={() => void remove(false)} testID="space-member-remove" />
              <Button fullWidth variant="destructive" icon="block" label={w.t('spaces.removeBan')} loading={busy === 'ban'} onPress={() => void remove(true)} testID="space-member-ban" />
            </>
          ) : null}
        </View>
      </AppSheet>
    </>
  );
}

function AboutSection({ sp, nav }: Body) {
  const { w } = useApp();
  return (
    <>
      {sp.about ? (
        <Padded>
          <Text variant="body.primary" {...AUTO_DIR}>
            {sp.about}
          </Text>
        </Padded>
      ) : null}
      <Section>
        <Row icon="idea" title={kindName(w, sp.type)} detail={w.t('spaces.kind')} testID="space-about-kind" />
        <Row icon="lock" title={accessName(w, sp.access)} detail={w.t(`spaces.accessHint.${sp.access}` as WordKey)} testID="space-about-access" />
        {sp.kinId ? <Row icon="friends" title={w.t('spaces.kinGroup')} detail={w.t('spaces.kinGroupHint')} onPress={() => openKin(nav, sp.kinId!)} testID="space-about-kin" /> : null}
        <Row icon="map" title={sp.places.length ? listOf(w.lang, sp.places.map((c) => w.country(c))) : w.t('spaces.international')} detail={w.t('spaces.places')} testID="space-about-places" />
        {sp.languages.length ? <Row icon="translate" title={listOf(w.lang, sp.languages.map((l) => languageName(l, w.lang)))} detail={w.t('spaces.languages')} testID="space-about-languages" /> : null}
        <Row icon="friends" title={nameOf(w, sp.founder)} detail={w.t('spaces.role.founder')} trailing={sp.founder?.country ? <Flag code={sp.founder.country} size={20} /> : undefined} testID="space-about-founder" />
        <Row
          icon="time-capsule"
          title={w.date(sp.createdAt, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
          detail={w.t('spaces.since')}
          testID="space-about-since"
        />
      </Section>
    </>
  );
}

function RulesSection({ sp }: Body) {
  const { w } = useApp();
  if (!sp.rules.length) return <Empty k="spaces.noRules" testID="space-no-rules" />;
  return (
    <Padded>
      <View style={{ gap: space.sm }} testID="space-rules">
        {sp.rules.map((r, i) => (
          <Text key={i} variant="body.primary" {...AUTO_DIR}>{`${w.number(i + 1)}. ${r}`}</Text>
        ))}
        <Text variant="meta.footnote" tone="secondary">
          {w.t('spaces.rulesAndGuidelines')}
        </Text>
      </View>
    </Padded>
  );
}

function ContactSection({ sp, say }: Body) {
  const { w, session } = useApp();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/spaces/${sp.id}/contact`, { body });
    setBusy(false);
    say(r.ok ? w.t('spaces.contactSent') : problemOf(w, r));
    if (r.ok) setBody('');
  };
  return (
    <Padded>
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">
          {w.t('spaces.contactLead')}
        </Text>
        <TextField label={w.t('spaces.field.message')} value={body} onChangeText={setBody} maxLength={S.limits.contactMax} multiline counter testID="space-contact-body" />
        <Button fullWidth icon="send" label={w.t('spaces.send')} needs={[needWords(w, body, { label: w.t('spaces.field.body'), field: 'space-discussion-body' })]} loading={busy} onPress={() => void send()} testID="space-contact-send" />
      </View>
    </Padded>
  );
}

function NotifySection({ sp, reload }: Body) {
  const { w, session } = useApp();
  const n = sp.notify ?? { discussions: true, events: true };
  const set = async (key: 'discussions' | 'events', on: boolean) => {
    await session.api.put(`/v1/spaces/${sp.id}/notify`, { [key]: on });
    reload();
  };
  return (
    <Padded>
      <View style={{ gap: space.md }}>
        <View style={{ alignItems: 'flex-start' }}><ThingAlertsButton target="space" id={sp.id} name={isolate(sp.name)} /></View>
        <Check label={w.t('spaces.notifyDiscussions')} hint={w.t('spaces.notifyDiscussionsHint')} checked={n.discussions} onChange={(on) => void set('discussions', on)} testID="space-notify-discussions" flush />
        <Check label={w.t('spaces.notifyEvents')} hint={w.t('spaces.notifyEventsHint')} checked={n.events} onChange={(on) => void set('events', on)} testID="space-notify-events" flush />
      </View>
    </Padded>
  );
}

function HelpSection() {
  const { w } = useApp();
  return (
    <>
      <Padded>
        <Text variant="body.secondary" tone="secondary">
          {w.t('spaces.helpLead')}
        </Text>
      </Padded>
      <Section title={w.t('spaces.rolesTitle')}>
        {S.roles.map((r) => (
          <Row key={r} title={roleName(w, r)} detail={w.t(`spaces.roleHint.${r}` as WordKey)} testID={`space-help-${r}`} />
        ))}
      </Section>
    </>
  );
}

function PrivacySection() {
  const { w } = useApp();
  return (
    <Padded>
      <View style={{ gap: space.sm }} testID="space-privacy">
        {(['spaces.privacy.members', 'spaces.privacy.numbers', 'spaces.privacy.blocks', 'spaces.privacy.reports'] as const).map((k) => (
          <Text key={k} variant="body.secondary">
            {w.t(k)}
          </Text>
        ))}
      </View>
    </Padded>
  );
}

function ReportSection({ sp, say }: Body) {
  const { w, session } = useApp();
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/spaces/${sp.id}/report`, {
      kind: 'space',
      reason,
    });
    setBusy(false);
    say(r.ok ? w.t('spaces.reported') : problemOf(w, r));
  };
  return (
    <Padded>
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">
          {w.t('spaces.reportLead')}
        </Text>
        <Choice order={{ fixed: 'scale' }}
          layout="list"
          label={w.t('safety.why')}
          value={reason}
          onChange={setReason}
          options={safety.reasons.map((r) => ({
            value: r.id as ReasonId,
            label: w.t(`safety.reason.${r.id}` as WordKey),
          }))}
          testID="space-report-reason"
          flush
        />
        <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'space-item-reason' })]} loading={busy} onPress={() => void send()} testID="space-report-send" />
      </View>
    </Padded>
  );
}

function SettingsSection({ sp, nav, say }: Body) {
  const { w, session } = useApp();
  const [sure, setSure] = useState<null | 'leave' | 'delete'>(null);
  const [busy, setBusy] = useState(false);
  const owns = sp.yourRole === 'founder' || sp.yourRole === 'owner';
  const go = async () => {
    setBusy(true);
    const r = sure === 'delete' ? await session.api.del(`/v1/spaces/${sp.id}`) : await session.api.post(`/v1/spaces/${sp.id}/leave`);
    setBusy(false);
    setSure(null);
    if (r.ok) nav.back();
    else say(problemOf(w, r));
  };
  return (
    <>
      <Section>
        <MenuGroup>
        {sp.can.manage ? (
          <Row
            icon="edit"
            title={w.t('spaces.change')}
            onPress={() => {
              spaceChanging.choose(sp);
              nav.open('world.space-new');
            }}
            testID="space-change"
          />
        ) : null}
        {owns ? null : <Row icon="leave" leaving title={w.t('spaces.leave')} onPress={() => setSure('leave')} testID="space-leave" />}
        </MenuGroup>
        {owns ? <SpaceAds sp={sp} say={say} /> : null}
        <MenuGroup>
        {sp.can.delete ? <Row icon="delete" danger title={w.t('spaces.delete')} onPress={() => setSure('delete')} testID="space-delete" /> : null}
        </MenuGroup>
      </Section>
      {owns ? <Empty k="spaces.ownerLeave" testID="space-owner-leave" /> : null}
      <AppSheet open={sure !== null} title={w.t(sure === 'delete' ? 'spaces.deleteTitle' : 'spaces.leaveTitle')} onClose={() => setSure(null)} testID="space-sure-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">
            {w.t(sure === 'delete' ? 'spaces.deleteLine' : 'spaces.leaveLine', {
              name: sp.name,
            })}
          </Text>
          <Button
            fullWidth
            variant="destructive"
            icon={sure === 'delete' ? 'delete' : 'leave'}
            label={w.t(sure === 'delete' ? 'spaces.deleteYes' : 'spaces.leaveYes')}
            loading={busy}
            onPress={() => void go()}
            testID="space-sure-yes"
          />
        </View>
      </AppSheet>
    </>
  );
}

function MembershipSection({ sp, say }: Body) {
  const { w, session } = useApp();
  const { data, problem, reload } = useList<Queue['requests']>(`/v1/spaces/${sp.id}/moderation`, (d) => (d.requests as Queue['requests']) ?? []);
  const mayInvite = sp.can.invite;
  const { data: people, failed: noPeople, again: readPeople } = useLoaded(useMemo(() => (mayInvite ? () => session.api.get<{ people: Person[] }>('/v1/go/people') : null), [mayInvite, session]), (d) => d.people);
  const [inviting, setInviting] = useState<string | null>(null);
  const [asking, setAsking] = useState<Person | null>(null);
  const answer = async (p: Person, yes: boolean) => {
    setAsking(null);
    const r = await session.api.post(`/v1/spaces/${sp.id}/requests/${p.userId}`, { yes });
    say(
      r.ok
        ? w.t(yes ? 'spaces.accepted' : 'spaces.declined', {
            name: nameOf(w, p),
          })
        : problemOf(w, r),
    );
    reload();
  };
  const invite = async (userId: string) => {
    setInviting(userId);
    const r = await session.api.post(`/v1/spaces/${sp.id}/invites`, { userId });
    setInviting(null);
    const p = people?.find((x) => x.userId === userId);
    say(r.ok ? w.t('spaces.invited', { name: nameOf(w, p) }) : problemOf(w, r));
  };
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      <Section title={w.t('spaces.requestsTitle')}>
        {data.length ? (
          data.map((q) => (
            <Row
              key={q.person.userId}
              icon="profile"
              title={nameOf(w, q.person)}
              detail={`${w.t('spaces.asksToJoin')} · ${w.ago(q.at).short}`}
              trailing={q.person.country ? <Flag code={q.person.country} size={20} /> : undefined}
              onPress={() => setAsking(q.person)}
              testID={`space-request-${q.person.userId}`}
            />
          ))
        ) : (
          <Row title={w.t('spaces.noRequests')} testID="space-no-requests" />
        )}
      </Section>
      {sp.can.invite ? (
        <Padded>
          <View style={{ gap: space.sm }}>
            {noPeople ? <CouldntLoad onRetry={readPeople} testID="space-people-problem" /> : people === null ? (
              <Skeleton shape="list" rows={1} />
            ) : people.length ? (
              <>
                <Choice
                  label={w.t('spaces.inviteSomeone')}
                  value={inviting}
                  onChange={(id) => void invite(id)}
                  options={people.map((p) => ({
                    value: p.userId,
                    label: nameOf(w, p),
                  }))}
                  layout="menu"
                  search={{
                    label: w.t('spaces.searchPeople'),
                    empty: (query) => w.t('country.noResults', { query }),
                  }}
                  flush
                  testID="space-invite"
                />
                <Text variant="meta.footnote" tone="secondary">
                  {w.t('spaces.inviteHint')}
                </Text>
              </>
            ) : (
              <Text variant="body.secondary" tone="secondary" testID="space-invite-none">
                {w.t('spaces.inviteNone')}
              </Text>
            )}
          </View>
        </Padded>
      ) : null}
      <AppSheet open={asking !== null} title={asking ? nameOf(w, asking) : ''} onClose={() => setAsking(null)} testID="space-request-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">
            {w.t('spaces.requestLine', { name: sp.name })}
          </Text>
          <Button fullWidth icon="check" label={w.t('spaces.accept')} onPress={() => asking && void answer(asking, true)} testID="space-request-yes" />
          <Button fullWidth variant="secondary" icon="close" label={w.t('spaces.decline')} onPress={() => asking && void answer(asking, false)} testID="space-request-no" />
        </View>
      </AppSheet>
    </>
  );
}

function ModerationSection({ sp, say, nav }: Body) {
  const { w, session } = useApp();
  const { data, problem, reload } = useList<Queue>(`/v1/spaces/${sp.id}/moderation`, (d) => ({
    requests: (d.requests as Queue['requests']) ?? [],
    reported: (d.reported as Queue['reported']) ?? [],
    waiting: (d.waiting as Queue['waiting']) ?? [],
    messages: (d.messages as Queue['messages']) ?? [],
  }));
  const [msg, setMsg] = useState<Queue['messages'][number] | null>(null);
  const [rep, setRep] = useState<Queue['reported'][number] | null>(null);
  const [wait, setWait] = useState<Queue['waiting'][number] | null>(null);
  const approve = async (kind: string, itemId: string) => {
    setWait(null);
    const r = await session.api.post(`/v1/spaces/${sp.id}/moderate`, { kind, itemId, action: 'approve' });
    say(r.ok ? w.t('sst.approved') : problemOf(w, r));
    reload();
  };
  const hide = async (kind: string, itemId: string) => {
    setRep(null);
    setWait(null);
    const r = await session.api.post(`/v1/spaces/${sp.id}/moderate`, {
      kind,
      itemId,
      action: 'hide',
    });
    say(r.ok ? w.t('spaces.hidden') : problemOf(w, r));
    reload();
  };
  const done = async (id: string) => {
    setMsg(null);
    await session.api.post(`/v1/spaces/${sp.id}/messages/${id}/done`);
    reload();
  };
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      <Padded>
        <Text variant="meta.footnote" tone="secondary">
          {w.t('spaces.moderationLead')}
        </Text>
      </Padded>
      <Section>
        <Row icon="safety" title={w.t('sst.title')} detail={w.t(offIn(sp, 'write') ? 'sst.is.paused' : sp.off?.length ? 'sst.is.limited' : sp.warned ? 'sst.is.warned' : 'sst.is.good')} onPress={() => openSpaceStatus(nav, sp.id)} testID="space-open-status" />
      </Section>
      {data.waiting.length ? (
        <Section title={w.t('sst.waitingTitle')} hint={w.t('sst.waitingHint')}>
          {data.waiting.map((x) => (
            <Row key={x.id} icon="show" title={isolate(x.text)} detail={`${nameOf(w, x.author)} · ${w.t(`spaces.item.${x.kind}` as WordKey)}`} onPress={() => setWait(x)} testID={`space-waiting-${x.id}`} />
          ))}
        </Section>
      ) : null}
      <Section title={w.t('spaces.reportedTitle')}>
        {data.reported.length ? (
          data.reported.map((x) => (
            <Row key={x.id} icon="report" title={isolate(x.text)} detail={`${nameOf(w, x.author)} · ${w.t(`spaces.item.${x.kind}` as WordKey)}`} onPress={() => setRep(x)} testID={`space-reported-${x.id}`} />
          ))
        ) : (
          <Row title={w.t('spaces.noReported')} testID="space-no-reported" />
        )}
      </Section>
      <Section title={w.t('spaces.messagesTitle')}>
        {data.messages.length ? (
          data.messages.map((m) => <Row key={m.id} icon="text" title={isolate(m.body)} detail={`${nameOf(w, m.from)} · ${w.ago(m.at).short}`} onPress={() => setMsg(m)} testID={`space-message-${m.id}`} />)
        ) : (
          <Row title={w.t('spaces.noMessages')} testID="space-no-messages" />
        )}
      </Section>
      <AppSheet open={wait !== null} title={w.t('sst.waitingTitle')} onClose={() => setWait(null)} testID="space-waiting-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" {...AUTO_DIR}>
            {wait?.text ?? ''}
          </Text>
          <Text variant="meta.footnote" tone="secondary">{wait ? `${nameOf(w, wait.author)} · ${w.t(`spaces.item.${wait.kind}` as WordKey)}` : ''}</Text>
          <Button fullWidth icon="check" label={w.t('sst.approve')} onPress={() => wait && void approve(wait.kind, wait.id)} testID="space-approve" />
          <Button fullWidth variant="secondary" icon="hide" label={w.t('spaces.hide')} onPress={() => wait && void hide(wait.kind, wait.id)} testID="space-waiting-hide" />
        </View>
      </AppSheet>
      <AppSheet open={rep !== null} title={w.t('spaces.reportedTitle')} onClose={() => setRep(null)} testID="space-reported-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" {...AUTO_DIR}>
            {rep?.text ?? ''}
          </Text>
          <Text variant="meta.footnote" tone="secondary">
            {rep ? `${nameOf(w, rep.author)} · ${w.t(`spaces.item.${rep.kind}` as WordKey)}` : ''}
          </Text>
          <Button fullWidth variant="secondary" icon="hide" label={w.t('spaces.hide')} onPress={() => rep && void hide(rep.kind, rep.id)} testID="space-reported-hide" />
        </View>
      </AppSheet>
      <AppSheet closesWithKeyboard open={msg !== null} title={msg ? nameOf(w, msg.from) : ''} onClose={() => setMsg(null)} testID="space-message-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" {...AUTO_DIR}>
            {msg?.body ?? ''}
          </Text>
          <Button fullWidth variant="secondary" icon="check" label={w.t('spaces.done')} onPress={() => msg && void done(msg.id)} testID="space-message-done" />
        </View>
      </AppSheet>
    </>
  );
}

// ── Chat (part 2; owner 2026-12-16: "Channels (Recommended)") ──────────────────────────────────────────────────────
type Channel = { id: string; name: string; general: boolean };
type ChatMessage = { id: string; author: Person; body: string; at: string; hidden: boolean; yours: boolean; kindWords?: WordsCover };
const chatChanged = new Set<() => void>();
type ReadBy = { message: string; name: string | null; others: boolean };
/** Messages on their way (signs: Waiting) or not sent, for this visit; the bar is free for the next one at once. */
type Going = { key: number; space: string; channel: string; body: string; state: 'waiting' | 'failed' };
let going: Going[] = [];
let goingKey = 0;
const goingChanged = new Set<() => void>();
const setGoing = (next: Going[]) => {
  going = next;
  goingChanged.forEach((f) => f());
};
/** Sends one; a refusal by the rules gives the words back to the bar with the reason, no connection leaves it Not sent. */
async function sendToSpace(session: ReturnType<typeof useApp>['session'], g: Going): Promise<{ ok: false; kind?: string; message?: string | null } | null> {
  setGoing([...going.filter((x) => x.key !== g.key), { ...g, state: 'waiting' }]);
  const r = await session.api.post(`/v1/spaces/${g.space}/channels/${g.channel}/messages`, { body: g.body });
  if (r.ok || r.kind !== 'offline') setGoing(going.filter((x) => x.key !== g.key));
  else setGoing(going.map((x) => (x.key === g.key ? { ...x, state: 'failed' } : x)));
  if (r.ok) chatChanged.forEach((f) => f());
  return r.ok || r.kind === 'offline' ? null : r;
}

/** One channel at a time, newest at the bottom; new messages arrive every few seconds while the section is open. */
function ChatSection({ sp, say, channel, setChannel }: Body) {
  const { w, session } = useApp();
  const oneLine = useOneLine();
  const [channels, setChannels] = useState<{ list: Channel[]; canWrite: boolean; canManage: boolean } | null>(null);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [readBy, setReadBy] = useState<ReadBy | null>(null);
  const [, redraw] = useState(0);
  useEffect(() => {
    const f = () => redraw((n) => n + 1);
    goingChanged.add(f);
    return () => void goingChanged.delete(f);
  }, []);
  const [problem, setProblem] = useState<string | null>(null);
  const [item, setItem] = useState<ChatMessage | null>(null);
  const [managing, setManaging] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const loadChannels = useCallback(() => {
    void session.api.get<{ channels: Channel[]; canWrite: boolean; canManage: boolean }>(`/v1/spaces/${sp.id}/channels`).then((r) => {
      if (!r.ok) return setProblem(problemOf(w, r));
      setChannels({ list: r.data.channels, canWrite: r.data.canWrite, canManage: r.data.canManage });
      if (!channel || !r.data.channels.some((c) => c.id === channel)) setChannel(r.data.channels[0]?.id ?? null);
    });
  }, [sp.id, session, w, channel, setChannel]);
  useEffect(loadChannels, [sp.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Messages: the newest page, then only what came after the last one, every few seconds.
  useEffect(() => {
    if (!channel) return;
    let live = true;
    let last: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setMessages(null);
    const pull = async () => {
      const r = await session.api.get<{ messages: ChatMessage[]; last: string | null; readBy?: ReadBy | null }>(`/v1/spaces/${sp.id}/channels/${channel}/messages${last ? `?after=${last}` : ''}`);
      if (!live) return;
      if (r.ok) {
        setProblem(null);
        const fresh = r.data.messages;
        setReadBy(r.data.readBy ?? null);
        setMessages((was) => (last && was ? [...was, ...fresh.filter((x) => !was.some((y) => y.id === x.id))] : fresh));
        last = r.data.last ?? last;
      } else {
        setProblem(problemOf(w, r));
      }
      timer = setTimeout(() => void pull(), S.chat.pollMs);
    };
    const again = () => {
      if (timer) clearTimeout(timer);
      void pull();
    };
    chatChanged.add(again);
    void pull();
    return () => {
      live = false;
      chatChanged.delete(again);
      if (timer) clearTimeout(timer);
    };
  }, [sp.id, channel, session, w]);
  const add = async () => {
    setBusy(true);
    const r = await session.api.post<{ channel: Channel }>(`/v1/spaces/${sp.id}/channels`, { name });
    setBusy(false);
    if (!r.ok) return setErr(problemOf(w, r));
    setErr(null);
    setName('');
    setManaging(false);
    setChannel(r.data.channel.id);
    loadChannels();
  };
  const drop = async (c: Channel) => {
    const r = await session.api.del(`/v1/spaces/${sp.id}/channels/${c.id}`);
    say(r.ok ? w.t('spaces.chat.removed', { name: c.name }) : problemOf(w, r));
    if (r.ok && channel === c.id) setChannel(null);
    loadChannels();
  };
  if (!channels) return <Loading problem={problem} />;
  const waiting = going.filter((g) => g.space === sp.id && g.channel === channel);
  const newestMine = messages?.filter((x) => x.yours).at(-1)?.id;
  // Messages show in the order written and in each writer's own direction; times are how long ago on this device.
  return (
    <>
      <Padded>
        <View style={{ gap: space.sm }}>
          <Choice
            label={w.t('spaces.chat.channel')}
            value={channel}
            onChange={setChannel}
            options={channels.list.map((c) => ({ value: c.id, label: c.general ? w.t('spaces.chat.general') : c.name }))}
            layout="menu"
            flush
            testID="space-channel"
          />
          {channels.canManage ? <Button size="sm" variant="secondary" icon="settings" label={w.t('spaces.chat.manage')} onPress={() => setManaging(true)} testID="space-channels-manage" /> : null}
          {channels.canWrite ? null : (
            <Text variant="meta.footnote" tone="secondary" testID="space-chat-readonly">
              {w.t('spaces.chat.readOnly')}
            </Text>
          )}
          {problem ? <Banner tone="info" icon="offline" message={problem} testID="space-chat-problem" /> : null}
        </View>
      </Padded>
      {messages === null ? problem ? null : (
        <Padded>
          <Skeleton shape="list" rows={4} />
        </Padded>
      ) : messages.length || waiting.length ? (
        <Section>
          {messages.map((x) => (
            <Fragment key={x.id}>
            <Row
              title={isolate(oneLine(x.body, x.kindWords, x.yours).text)}
              detail={`${nameOf(w, x.author)} · ${w.ago(x.at).short}${x.hidden ? ` · ${w.t('spaces.hiddenShort')}` : ''}`}
              accessibilityHint={w.t('spaces.itemHint')}
              onPress={() => setItem(x)}
              testID={`space-message-${x.id}`}
            />
            <RowLink words={oneLine(x.body, x.kindWords, x.yours).covered ? '' : x.body} testID={`space-message-link-${x.id}`} />
            {/* Your newest message says how far it has come: Sent, or Read by one name, never how many (rule "signs"). */}
            {x.id === newestMine && !waiting.length ? <SpaceSign state={readBy?.message === x.id ? 'read' : 'sent'} words={readBy?.message === x.id ? w.t(readBy.others ? 'spaces.chat.readByOthers' : 'spaces.chat.readBy', { name: readBy.name ?? w.t('video.someone') }) : signWords(w, 'sent')} /> : null}
            </Fragment>
          ))}
          {waiting.map((g) => (
            <Fragment key={g.key}>
              <Row title={isolate(g.body)} {...(g.state === 'failed' ? { detail: w.t('spaces.chat.tryAgain'), onPress: () => void sendToSpace(session, g) } : {})} testID={`space-going-${g.state}`} />
              <SpaceSign state={g.state} words={signWords(w, g.state)} />
            </Fragment>
          ))}
        </Section>
      ) : (
        <Empty k="spaces.chat.none" testID="space-chat-none" />
      )}
      <ItemActions sp={sp} item={item ? { kind: 'message', ...item } : null} onClose={() => setItem(null)} onDone={(said) => { setItem(null); say(said); chatChanged.forEach((f) => f()); }} />
      <AppSheet open={managing} title={w.t('spaces.chat.manageTitle')} onClose={() => setManaging(false)} testID="space-channels-sheet">
        <View style={{ gap: space.md }}>
          {channels.list.filter((c) => !c.general).map((c) => (
            <Row key={c.id} icon="delete" title={isolate(c.name)} accessibilityLabel={w.t('spaces.chat.removeLabel', { name: c.name })} onPress={() => void drop(c)} testID={`space-channel-drop-${c.id}`} />
          ))}
          {channels.list.length - 1 < S.chat.channelsMax ? (
            <>
              <TextField label={w.t('spaces.chat.newName')} value={name} onChangeText={setName} maxLength={S.chat.channelNameMax} counter error={err ?? undefined} testID="space-channel-name" />
              <Button fullWidth icon="add" label={w.t('spaces.chat.add')} needs={[needWords(w, name, { label: w.t('spaces.chat.newName'), field: 'space-channel-name' }, 2)]} loading={busy} onPress={() => void add()} testID="space-channel-add" />
            </>
          ) : (
            <Text variant="meta.footnote" tone="secondary">{w.t('spaces.chat.full', { n: S.chat.channelsMax })}</Text>
          )}
        </View>
      </AppSheet>
    </>
  );
}

/** The sign under your newest message in a Space. */
function SpaceSign({ state, words }: { state: SignState; words: string }) {
  return (
    <View accessible accessibilityLabel={words} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.xs, paddingHorizontal: space.md, paddingVertical: space.sm }} testID="space-sign">
      <Bridge state={state} />
      <Text variant="meta.footnote" tone="secondary">{words}</Text>
    </View>
  );
}

/** The docked bar for the chosen channel (rule 24). */
function ChatBar({ sp, channel }: { sp: SpaceView; channel: string }) {
  const { w, session, snap } = useApp();
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [emoji, setEmoji] = useState(false);
  const touch = !useInputKind().buttons;
  const off = useOff('groups');
  useWritingBar();
  const me = snap.me?.displayName ?? snap.me?.username ?? null;
  const send = async () => {
    setEmoji(false);
    const body = words.trim();
    if (!body) return;
    setWords('');
    setNote(null);
    const refused = await sendToSpace(session, { key: (goingKey += 1), space: sp.id, channel, body, state: 'waiting' });
    if (!refused) return;
    // Refused by the rules: the words come back to be changed.
    setWords((now) => now || body);
    setNote(problemOf(w, refused));
  };
  const kind = useKindFirst(words, () => void send(), 'space-chat-kind');
  if (off) return <OffBar feature="groups" testID="space-chat-off" />;
  return (
    <Composer
      above={kind.above}
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      label={me ? w.t('spaces.chat.writeAs', { name: me }) : w.t('spaces.chat.write')}
      hint={w.t('spaces.postHint', { n: S.chat.messageMax })}
      value={words}
      onChangeText={setWords}
      link={linkWhileWriting(words, 'space-chat-link-writing')}
      onSend={kind.send}
      sendLabel={w.t('video.send')}
      maxLength={S.chat.messageMax}
      note={note}
      tools={<IconButton icon={emoji && touch ? 'keyboard' : 'add'} accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')} selected={emoji && !touch} onPress={() => setEmoji((x) => !x)} testID="space-chat-emoji" />}
      panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="space-chat-emojis" /> : null}
      onPanelClose={() => setEmoji(false)}
      panelCloseLabel={w.t('composer.backToTyping')}
      testID="space-chat"
      sendTestID="space-chat-send"
    />
  );
}

// ── Rooms (part 2; owner 2026-12-16: "Drop-in live rooms (Recommended)", "Hosts and above (Recommended)") ──────────
type OpenRoom = { id: string; title: string; openedAt: string; openedBy: Person; yours: boolean };

function RoomsSection({ sp, say }: Body) {
  const { w, session } = useApp();
  const { data, problem, reload } = useList<{ canOpen: boolean; rooms: OpenRoom[] }>(`/v1/spaces/${sp.id}/rooms`, (d) => ({ canOpen: Boolean(d.canOpen), rooms: (d.rooms as OpenRoom[]) ?? [] }));
  const [opening, setOpening] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<{ field?: string; message: string } | null>(null);
  const [inside, setInside] = useState<{ id: string; title: string } | null>(null);
  // Who is in a room changes on its own: the list is checked again every half minute.
  useEffect(() => {
    const t = setInterval(reload, 30_000);
    return () => clearInterval(t);
  }, [reload]);
  const open = async () => {
    setBusy('open');
    const r = await session.api.post<{ room: { roomId: string; title: string } }>(`/v1/spaces/${sp.id}/rooms`, { title });
    setBusy(null);
    if (!r.ok) return setErr({ field: r.field, message: problemOf(w, r)! });
    setErr(null);
    setTitle('');
    setOpening(false);
    setInside({ id: r.data.room.roomId, title: r.data.room.title });
  };
  const enter = async (room: OpenRoom) => {
    setBusy(room.id);
    const r = await session.api.post(`/v1/spaces/${sp.id}/rooms/${room.id}/enter`);
    setBusy(null);
    if (r.ok) setInside({ id: room.id, title: room.title });
    else say(problemOf(w, r));
  };
  if (!data) return <Loading problem={problem} />;
  return (
    <>
      <Padded>
        <View style={{ gap: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t('spaces.room.lead')}</Text>
          {data.canOpen && !offIn(sp, 'live') && !offIn(sp, 'write') ? <Button fullWidth icon="live" label={w.t('spaces.room.open')} onPress={() => setOpening(true)} testID="space-room-new" /> : null}
        </View>
      </Padded>
      {data.rooms.length ? (
        <Section>
          {data.rooms.map((x) => (
            <Row key={x.id} icon="live" title={isolate(x.title)} detail={`${nameOf(w, x.openedBy)} · ${w.ago(x.openedAt).short}`} accessibilityHint={w.t('spaces.room.enterHint')} onPress={() => void enter(x)} testID={`space-room-${x.id}`} />
          ))}
        </Section>
      ) : (
        <Empty k="spaces.room.none" testID="space-rooms-none" />
      )}
      <AppSheet open={opening} title={w.t('spaces.room.openTitle')} onClose={() => setOpening(false)} testID="space-room-sheet">
        <View style={{ gap: space.md }}>
          <TextField label={w.t('spaces.room.name')} value={title} onChangeText={setTitle} maxLength={S.rooms.titleMax} counter error={err?.field === 'title' ? err.message : undefined} testID="space-room-title" />
          <Text variant="meta.footnote" tone="secondary">{w.t('spaces.room.openNote', { n: S.rooms.stageMax })}</Text>
          {err && !err.field ? <Banner tone="info" icon="offline" message={err.message} testID="space-room-problem" /> : null}
          <Button fullWidth icon="live" label={w.t('spaces.room.openYes')} needs={[needWords(w, title, { label: w.t('spaces.field.title'), field: 'space-discussion-title' }, 3)]} loading={busy === 'open'} onPress={() => void open()} testID="space-room-open" />
        </View>
      </AppSheet>
      {inside ? (
        // The app holds the room (rule "floating-player"), so it keeps going in the small player on any screen.
        <HeldRoom
          eventId={inside.id}
          title={inside.title}
          base={`/v1/spaces/${sp.id}/rooms/${inside.id}`}
          kind="room"
          onDone={(how) => {
            setInside(null);
            const said: Record<typeof how, WordKey | null> = { left: null, ended: 'spaces.room.closed', report: reportedKey(), block: 'now.blocked', removed: 'spaces.room.removed' };
            const key = said[how];
            say(key ? w.t(key) : null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

/** One discussion: the opening words, replies in the order written, and the docked reply bar (rule 24). */
export function SpaceThread({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const oneLine = useOneLine();
  const spaceId = chosenSpace;
  const did = chosenDiscussion;
  const [sp, setSp] = useState<SpaceView | null>(null);
  const [d, setD] = useState<{
    discussion: Discussion & { body: string; yours: boolean };
    replies: Reply[];
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [item, setItem] = useState<{
    kind: 'discussion' | 'reply';
    id: string;
    yours: boolean;
    hidden: boolean;
    body?: string;
    kindWords?: WordsCover;
  } | null>(null);
  const load = useCallback(() => {
    if (!spaceId || !did) return setProblem(w.t('thing.gone'));
    void session.api.get<{ space: SpaceView }>(`/v1/spaces/${spaceId}`).then((r) => (r.ok ? setSp(r.data.space) : setProblem(problemOf(w, r))));
    void session.api
      .get<{
        discussion: Discussion & { body: string; yours: boolean };
        replies: Reply[];
      }>(`/v1/spaces/${spaceId}/discussions/${did}`)
      .then((r) => (r.ok ? setD(r.data) : setProblem(problemOf(w, r))));
  }, [spaceId, did, session, w]);
  useEffect(load, [load]);
  const flip = async (action: 'pin' | 'lock', on: boolean) => {
    if (!sp || !d) return;
    const r = await session.api.post(`/v1/spaces/${sp.id}/moderate`, {
      kind: 'discussion',
      itemId: d.discussion.id,
      action,
      on,
    });
    setNote(problemOf(w, r));
    load();
  };
  if (!sp || !d)
    return (
      <Page testID="screen-world.space-thread">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} {...(did ? { action: { label: w.t('common.tryAgain'), onPress: () => { setProblem(null); load(); } } } : {})} testID="thread-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const x = d.discussion;
  const canReply = sp.can.reply && !x.locked && !x.hidden;
  return (
    <Page testID="screen-world.space-thread" footer={canReply ? <ReplyBar sp={sp} did={x.id} onSent={load} /> : undefined}>
      <Padded>
        <View style={{ gap: space.sm, paddingTop: space.md }}>
          <Text variant="heading.section" {...AUTO_DIR} testID="thread-title">
            {oneLine(x.title, x.kindWords, x.yours).text}
          </Text>
          <Text variant="meta.footnote" tone="secondary" testID="thread-by">{`${nameOf(w, x.author)} · ${w.ago(x.at).short}${x.pinned ? ` · ${w.t('spaces.pinnedShort')}` : ''}`}</Text>
          <PublicWords cover={x.kindWords} words={x.body} mine={x.yours} testID="thread-covered">
            <Text variant="body.primary" {...AUTO_DIR} testID="thread-body">
              {x.body}
            </Text>
            <LinkPreviewFor words={x.body} testID="thread-body-link" />
          </PublicWords>
          {x.locked ? <Banner tone="info" icon="lock" message={w.t('spaces.lockedLine')} testID="thread-locked" /> : null}
          {x.hidden ? <Banner tone="info" icon="hide" message={w.t('spaces.hiddenLine')} testID="thread-hidden" /> : null}
          {problem || note ? <Banner tone="info" icon="offline" message={(note ?? problem)!} testID="thread-problem" /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {sp.can.moderate ? (
              <>
                <Button size="sm" variant="secondary" icon="stamp" label={w.t(x.pinned ? 'spaces.unpin' : 'spaces.pin')} onPress={() => void flip('pin', !x.pinned)} testID="thread-pin" />
                <Button size="sm" variant="secondary" icon="lock" label={w.t(x.locked ? 'spaces.unlock' : 'spaces.lock')} onPress={() => void flip('lock', !x.locked)} testID="thread-lock" />
              </>
            ) : null}
            {sp.can.moderate || !x.yours ? (
              <Button
                size="sm"
                variant="secondary"
                icon="more"
                label={w.t('spaces.more')}
                onPress={() =>
                  setItem({
                    kind: 'discussion',
                    id: x.id,
                    yours: x.yours,
                    hidden: x.hidden,
                  })
                }
                testID="thread-more"
              />
            ) : null}
          </View>
        </View>
      </Padded>
      {d.replies.length ? (
        <Section title={w.t('spaces.repliesTitle')}>
          {d.replies.map((r) => (
            <Fragment key={r.id}>
            <Row
              title={isolate(oneLine(r.body, r.kindWords, r.yours).text)}
              detail={`${nameOf(w, r.author)} · ${w.ago(r.at).short}${r.hidden ? ` · ${w.t('spaces.hiddenShort')}` : ''}`}
              accessibilityHint={w.t('spaces.itemHint')}
              onPress={() =>
                setItem({
                  kind: 'reply',
                  id: r.id,
                  yours: r.yours,
                  hidden: r.hidden,
                  body: r.body,
                  ...(r.kindWords ? { kindWords: r.kindWords } : {}),
                })
              }
              testID={`thread-reply-${r.id}`}
            />
            <RowLink words={oneLine(r.body, r.kindWords, r.yours).covered ? '' : r.body} testID={`thread-reply-link-${r.id}`} />
            </Fragment>
          ))}
        </Section>
      ) : (
        <Empty k="spaces.noReplies" testID="thread-no-replies" />
      )}
      <ItemActions
        sp={sp}
        item={item}
        onClose={() => setItem(null)}
        onDone={(s) => {
          setItem(null);
          setNote(s);
          load();
          if (item?.kind === 'discussion' && !item.hidden && sp.can.moderate) nav.back();
        }}
      />
    </Page>
  );
}

function ReplyBar({ sp, did, onSent }: { sp: SpaceView; did: string; onSent: () => void }) {
  const { w, session, snap } = useApp();
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [emoji, setEmoji] = useState(false);
  const touch = !useInputKind().buttons;
  const off = useOff('groups');
  useWritingBar();
  const me = snap.me?.displayName ?? snap.me?.username ?? null;
  const send = async () => {
    setEmoji(false);
    const r = await session.api.post(`/v1/spaces/${sp.id}/discussions/${did}/replies`, { body: words });
    setNote(problemOf(w, r));
    if (r.ok) {
      setWords('');
      onSent();
    }
  };
  const kind = useKindFirst(words, () => void send(), 'thread-reply-kind');
  if (off) return <OffBar feature="groups" testID="thread-off" />;
  return (
    <Composer
      above={kind.above}
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      label={me ? w.t('comments.replyAs', { name: me }) : w.t('replies.yourReply')}
      hint={w.t('spaces.postHint', { n: S.limits.replyMax })}
      value={words}
      onChangeText={setWords}
      link={linkWhileWriting(words, 'thread-reply-link-writing')}
      onSend={kind.send}
      sendLabel={w.t('video.send')}
      maxLength={S.limits.replyMax}
      note={note}
      tools={
        <IconButton
          icon={emoji && touch ? 'keyboard' : 'add'}
          accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')}
          selected={emoji && !touch}
          onPress={() => setEmoji((x) => !x)}
          testID="thread-reply-emoji"
        />
      }
      panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="thread-reply-emojis" /> : null}
      onPanelClose={() => setEmoji(false)}
      panelCloseLabel={w.t('composer.backToTyping')}
      testID="thread-reply"
      sendTestID="thread-reply-send"
    />
  );
}

/** Create a space, or change one: name, what it's about, kind, who can join, places, languages and its rules. */
export function NewSpace({ nav }: { nav: Navigate }) {
  return <BeingChanged what={spaceChanging} path={(id) => `/v1/spaces/${id}`} pick={(d: { space: SpaceView }) => d.space}>{(was) => <SpaceForm nav={nav} was={was} />}</BeingChanged>;
}

function SpaceForm({ nav, was }: { nav: Navigate; was: SpaceView | null }) {
  const { w, session } = useApp();
  const [name, setName] = useState(was?.name ?? '');
  const [about, setAbout] = useState(was?.about ?? '');
  const [type, setType] = useState<string | null>(was?.type ?? null);
  const [access, setAccess] = useState<SpaceAccess>(was?.access ?? 'open');
  const [places, setPlaces] = useState<string[]>(was?.places ?? []);
  const [languages, setLanguages] = useState<string[]>(was?.languages ?? []);
  const [rules, setRules] = useState<string[]>(was?.rules.length ? was.rules : ['']);
  const [kinId, setKinId] = useState<string>(was?.kinId ?? NO_KIN);
  const [kinGroups, setKinGroups] = useState<KinGroup[]>([]);
  useEffect(() => {
    void session.api.get<{ groups: KinGroup[] }>('/v1/kin').then((r) => r.ok && setKinGroups(r.data.groups));
  }, [session]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{
    field?: string;
    message: string;
  } | null>(null);
  const placeList = useMemo(() => placeOptions(w, w.lang).filter((o) => !places.includes(o.value)), [w, places]);
  const languageList = useMemo(() => languageOptions(w.lang).filter((o) => !languages.includes(o.value)), [w, languages]);
  const send = async () => {
    const body = {
      name,
      about,
      type,
      access,
      places,
      languages,
      rules: rules.map((r) => r.trim()).filter(Boolean),
      kinId: kinId === NO_KIN ? null : kinId,
    };
    setBusy(true);
    const r = was ? await session.api.put<{ space: SpaceView }>(`/v1/spaces/${was.id}`, body) : await session.api.post<{ space: SpaceView }>('/v1/spaces', body);
    setBusy(false);
    if (r.ok && r.data.space) {
      spaceChanging.choose(null);
      nav.back();
      if (!was) openSpace(nav, r.data.space.id);
      return;
    }
    if (!r.ok)
      setProblem({
        field: r.field,
        message: r.kind === 'offline' ? w.t('spaces.offline') : r.status === 403 && !r.field ? w.t('spaces.ageFirst') : (r.message ?? w.t('common.somethingWrong')),
      });
  };
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  const chips = (list: string[], label: (v: string) => string, drop: (v: string) => void, id: string) =>
    list.length ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID={`${id}-chosen`}>
        {list.map((v) => (
          <Button key={v} size="sm" variant="secondary" icon="close" label={label(v)} accessibilityLabel={w.t('turn.chip.remove', { item: label(v) })} onPress={() => drop(v)} testID={`${id}-drop-${v}`} />
        ))}
      </View>
    ) : null;
  return (
    <Page testID="screen-world.space-new">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">
            {w.t('spaces.createIntro', { count: S.createPerPerson })}
          </Text>
          <TextField label={w.t('spaces.field.name')} value={name} onChangeText={setName} maxLength={S.limits.nameMax} counter error={err('name')} testID="new-space-name" />
          <TextField
            label={w.t('spaces.field.about')}
            hint={w.t('spaces.field.aboutHint')}
            value={about}
            onChangeText={setAbout}
            maxLength={S.limits.aboutMax}
            multiline
            counter
            error={err('about')}
            testID="new-space-about"
          />
          <Choice label={w.t('spaces.kind')} value={type} onChange={setType} options={S.types.map((t) => ({ value: t, label: kindName(w, t) }))} layout="menu" flush testID="new-space-type" />
          <Choice order={{ fixed: 'scale' }}
            label={w.t('spaces.whoJoins')}
            value={access}
            onChange={setAccess}
            options={(Object.keys(S.access) as SpaceAccess[]).map((a) => ({
              value: a,
              label: accessName(w, a),
              hint: w.t(`spaces.accessHint.${a}` as WordKey),
            }))}
            flush
            testID="new-space-access"
          />
          {/* The YuhKin group it belongs to (optional): the group lists it, unless it is invitation-only. */}
          <Choice first={[NO_KIN]}
            label={w.t('spaces.kinGroup')}
            value={kinId}
            onChange={setKinId}
            options={[{ value: NO_KIN, label: w.t('spaces.noKin') }, ...kinGroups.map((g) => ({ value: g.id, label: kinName(w, g) }))]}
            layout="menu"
            flush
            testID="new-space-kin"
          />
          {places.length < S.placesMax ? (
            <Choice
              label={w.t('spaces.addPlace')}
              value={null}
              onChange={(c) => setPlaces((p) => [...p, c])}
              options={placeList}
              layout="menu"
              search={{
                label: w.t('country.search'),
                empty: (query) => w.t('country.noResults', { query }),
              }}
              flush
              testID="new-space-place"
            />
          ) : null}
          {places.length ? null : (
            <Text variant="meta.footnote" tone="secondary">
              {w.t('spaces.addPlaceHint')}
            </Text>
          )}
          {chips(
            places,
            (c) => w.country(c),
            (c) => setPlaces((p) => p.filter((x) => x !== c)),
            'new-space-place',
          )}
          {languages.length < S.languagesMax ? (
            <Choice
              label={w.t('spaces.addLanguage')}
              value={null}
              onChange={(l) => setLanguages((p) => [...p, l])}
              options={languageList}
              layout="menu"
              search={{
                label: w.t('events.languageSearch'),
                empty: (query) => w.t('country.noResults', { query }),
              }}
              flush
              testID="new-space-language"
            />
          ) : null}
          {chips(
            languages,
            (l) => languageName(l, w.lang),
            (l) => setLanguages((p) => p.filter((x) => x !== l)),
            'new-space-language',
          )}
          <Text variant="label.control">{w.t('spaces.section.rules')}</Text>
          {rules.map((r, i) => (
            <TextField
              key={i}
              label={w.t('spaces.field.rule', { n: w.number(i + 1) })}
              value={r}
              onChangeText={(v) => setRules((x) => x.map((y, j) => (j === i ? v : y)))}
              maxLength={S.limits.ruleMax}
              error={i === 0 ? err('rules') : undefined}
              testID={`new-space-rule-${i}`}
            />
          ))}
          {rules.length < S.limits.rulesMax ? <Button variant="secondary" icon="add" label={w.t('spaces.addRule')} onPress={() => setRules((x) => [...x, ''])} testID="new-space-rule-add" /> : null}
          {problem && (!problem.field || ['type', 'access', 'places', 'languages'].includes(problem.field)) ? <Banner tone="info" icon="friends" message={problem.message} testID="new-space-problem" /> : null}
          <Button
            fullWidth
            icon="friends"
            label={w.t(was ? 'spaces.save' : 'spaces.createYes')}
            needs={[needWords(w, name, { label: w.t('spaces.chat.newName'), field: 'space-channel-name' }, S.limits.nameMin), needChoice(w, type, { label: w.t('spaces.kind'), field: 'new-space-type' })]}
            loading={busy}
            onPress={() => void send()}
            testID="new-space-send"
          />
        </View>
      </Padded>
    </Page>
  );
}

/** The founder's or an owner's switch for ads in this space's feed (off by default; YuhAds, places.space). */
function SpaceAds({ sp, say }: { sp: SpaceView; say: (s: string | null) => void }) {
  const { w, session } = useApp();
  const [on, setOn] = useState(sp.adsOn === true);
  return (
    <Padded>
      <Check label={w.t('ads.space.ads')} hint={w.t('ads.space.adsHint')} checked={on} onChange={(v) => {
        setOn(v);
        void session.api.put(`/v1/spaces/${sp.id}/ads`, { on: v }).then((r) => {
          if (!r.ok) {
            setOn(!v);
            say(problemOf(w, r));
          }
        });
      }} testID="space-ads" />
    </Padded>
  );
}
