/**
 * YuhKin (MVP2; owner 2026-12-16: "YuhShi's list + proposals", "Discover › YuhInterests", "Feed + linked spaces and
 * events"; registers/kin.v1.json): worldwide interest groups, distinct from YuhSpace. YuhInterests opens them; a group
 * has one worldwide feed (the docked writing bar, rule 24), the YuhSpaces that link to it and public YuhEvents on its
 * interest. Members propose more groups; YuhShi's content team answers. No counts, no ranking.
 */
import { ThingAlertsButton } from '../components/ThingAlerts';
import { linkWhileWriting, RowLink } from '../components/LinkPreview';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { kin as K, kinInterests } from '@yuhshi/registers/kin';
import { meet } from '@yuhshi/registers/meet';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Composer, IconButton, Row, Skeleton, Text, TextField, useInputKind } from '@yuhshi/ui';
import { useApp } from '../context';
import { AdSlot } from '../components/AdSlot';
import { adSpots } from '@yuhshi/registers/ads';
import { AppSheet } from '../components/AppSheet';
import { Picker } from '../components/Picker';
import { Padded, Page, Section } from '../components/Chrome';
import { useWritingBar } from '../typing';
import { requestWatch } from '../viewer-bus';
import { eventWhen, openEvent } from './Events';
import { openSpace } from './Spaces';
import type { Navigate } from './Shell';

type Person = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type KinGroup = { id: string; interest: string; core: boolean; name: string | null; about: string | null; joined: boolean };
type KinPost = { id: string; author: Person; body: string; at: string; yours: boolean };
type Linked = { spaces: { id: string; name: string; type: string; access: string }[]; events: { id: string; title: string; startsAt: string; live: boolean }[] };
type ReasonId = (typeof safety.reasons)[number]['id'];

let chosenKin: string | null = null;
export function openKin(nav: Navigate, id: string): void {
  chosenKin = id;
  nav.open('discover.kin');
}

/** People's names and words keep their own direction inside any line. */
const isolate = (t: string) => `⁨${t}⁩`;
const AUTO_DIR = { dir: 'auto' } as object;
const nameOf = (w: { t: (k: WordKey) => string }, p: Person | null | undefined) => isolate(p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone')));
const problemOf = (w: { t: (k: WordKey) => string }, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('kin.offline') : (r.message ?? w.t('common.somethingWrong')));
/** A core group is named by its interest, in the reader's language; members' groups by the name they gave. */
export const kinName = (w: { t: (k: WordKey) => string }, g: Pick<KinGroup, 'core' | 'interest' | 'name'>) => (g.core ? w.t(`interest.${g.interest}` as WordKey) : isolate(g.name ?? ''));
const feedChanged = new Set<() => void>();

export function KinGroupPage({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenKin;
  const [g, setG] = useState<(KinGroup & Linked) | null>(null);
  const [posts, setPosts] = useState<KinPost[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState<KinPost | null>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const load = useCallback(() => {
    if (!id) return;
    void session.api.get<{ group: KinGroup } & Linked>(`/v1/kin/${id}`).then((r) => (r.ok ? setG({ ...r.data.group, spaces: r.data.spaces, events: r.data.events }) : setProblem(problemOf(w, r))));
    void session.api.get<{ posts: KinPost[] }>(`/v1/kin/${id}/posts`).then((r) => setPosts(r.ok ? r.data.posts : []));
  }, [id, session, w]);
  useEffect(load, [load]);
  useEffect(() => {
    feedChanged.add(load);
    return () => void feedChanged.delete(load);
  }, [load]);
  const join = async (on: boolean) => {
    if (!g) return;
    setBusy(true);
    const r = await session.api.post(`/v1/kin/${g.id}/${on ? 'join' : 'leave'}`);
    setBusy(false);
    setNote(r.ok ? (on ? w.t('kin.joined', { name: kinName(w, g) }) : null) : problemOf(w, r));
    load();
  };
  const report = async () => {
    if (!g || !item || !reason) return;
    const r = await session.api.post(`/v1/kin/${g.id}/posts/${item.id}/report`, { reason });
    setItem(null);
    setNote(r.ok ? w.t('kin.reported') : problemOf(w, r));
  };
  const remove = async () => {
    if (!g || !item) return;
    const r = await session.api.post(`/v1/kin/${g.id}/posts/${item.id}/delete`);
    setItem(null);
    setNote(r.ok ? w.t('kin.deleted') : problemOf(w, r));
    load();
  };
  if (!g)
    return (
      <Page testID="screen-discover.kin">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} testID="kin-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const topics = meet.interests.find((i) => i.id === g.interest)?.topics ?? [];
  return (
    <Page testID="screen-discover.kin" footer={g.joined ? <KinBar group={g} /> : undefined}>
      <Padded>
        <View style={{ gap: space.sm, paddingTop: space.md }}>
          <Text variant="heading.section" testID="kin-name">
            {kinName(w, g)}
          </Text>
          <Text variant="body.secondary" tone="secondary" {...AUTO_DIR} testID="kin-about">
            {g.core ? w.t('kin.coreAbout', { interest: kinName(w, g) }) : (g.about ?? w.t('kin.memberGroup', { interest: w.t(`interest.${g.interest}` as WordKey) }))}
          </Text>
          {problem ? <Banner tone="info" icon="offline" message={problem} testID="kin-problem" /> : null}
          {note ? <Banner tone="success" icon="check" message={note} testID="kin-note" /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {g.joined ? (
              <Button size="sm" variant="secondary" icon="check" label={w.t('kin.member')} accessibilityLabel={w.t('kin.leaveLabel', { name: kinName(w, g) })} loading={busy} onPress={() => void join(false)} testID="kin-leave" />
            ) : (
              <Button size="sm" icon="friends" label={w.t('kin.join')} loading={busy} onPress={() => void join(true)} testID="kin-join" />
            )}
            {g.joined ? <ThingAlertsButton target="kin" id={g.id} name={kinName(w, g)} /> : null}
            {topics.length ? (
              <Button size="sm"
                variant="secondary"
                icon="play"
                label={w.t('kin.watch')}
                onPress={() => {
                  requestWatch({ kind: 'topic', topics });
                  nav.switchTo('discover');
                }}
                testID="kin-watch"
              />
            ) : null}
          </View>
          {g.joined ? null : (
            <Text variant="meta.footnote" tone="secondary" testID="kin-join-note">
              {w.t('kin.joinNote')}
            </Text>
          )}
        </View>
      </Padded>
      {g.spaces.length ? (
        <Section title={w.t('kin.spacesTitle')}>
          {g.spaces.map((s) => (
            <Row key={s.id} icon="friends" title={isolate(s.name)} detail={w.t(`spaces.access.${s.access}` as WordKey)} onPress={() => openSpace(nav, s.id)} testID={`kin-space-${s.id}`} />
          ))}
        </Section>
      ) : null}
      {g.events.length ? (
        <Section title={w.t('kin.eventsTitle')}>
          {g.events.map((e) => (
            <Row key={e.id} icon={e.live ? 'live' : 'events'} title={isolate(e.title)} detail={e.live ? w.t('events.liveNow') : eventWhen(w, e.startsAt)} onPress={() => openEvent(nav, e.id)} testID={`kin-event-${e.id}`} />
          ))}
        </Section>
      ) : null}
      {posts === null ? (
        <Padded>
          <Skeleton shape="list" rows={3} />
        </Padded>
      ) : posts.length ? (
        <Section title={w.t('kin.feedTitle')}>
          {posts.map((p, k) => (
            <Fragment key={p.id}>
              {/* One promoted post now and then, matched to the group's YuhInterest (registers/ads.v1.json places.kin). */}
              {adSpots('kin', posts.length).includes(k) ? <Padded><AdSlot nav={nav} place="kin" topic={g.interest} /></Padded> : null}
              <Row title={isolate(p.body)} detail={`${nameOf(w, p.author)} · ${w.ago(p.at).short}`} accessibilityHint={w.t('spaces.itemHint')} onPress={() => { setReason(null); setItem(p); }} testID={`kin-post-${p.id}`} />
              <RowLink words={p.body} testID={`kin-post-link-${p.id}`} />
            </Fragment>
          ))}
        </Section>
      ) : (
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="kin-no-posts">
            {w.t('kin.noPosts')}
          </Text>
        </Padded>
      )}
      <AppSheet open={item !== null} title={w.t('spaces.itemTitle')} onClose={() => setItem(null)} testID="kin-item-sheet">
        <View style={{ gap: space.md }}>
          {item?.yours ? (
            <Button fullWidth variant="destructive" icon="delete" label={w.t('kin.delete')} onPress={() => void remove()} testID="kin-item-delete" />
          ) : (
            <>
              <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="kin-item-reason" flush />
              <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} disabled={!reason} onPress={() => void report()} testID="kin-item-report" />
            </>
          )}
        </View>
      </AppSheet>
    </Page>
  );
}

/** The docked bar for the group's feed (rule 24). */
function KinBar({ group }: { group: KinGroup }) {
  const { w, session, snap } = useApp();
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [emoji, setEmoji] = useState(false);
  const touch = !useInputKind().buttons;
  useWritingBar();
  const me = snap.me?.displayName ?? snap.me?.username ?? null;
  const send = async () => {
    setEmoji(false);
    const r = await session.api.post(`/v1/kin/${group.id}/posts`, { body: words });
    setNote(problemOf(w, r));
    if (r.ok) {
      setWords('');
      feedChanged.forEach((f) => f());
    }
  };
  return (
    <Composer
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      label={me ? w.t('spaces.postAs', { name: me }) : w.t('spaces.writePost')}
      hint={w.t('spaces.postHint', { n: K.posts.max })}
      value={words}
      onChangeText={setWords}
      link={linkWhileWriting(words, 'kin-post-link-writing')}
      onSend={() => void send()}
      sendLabel={w.t('spaces.post')}
      maxLength={K.posts.max}
      note={note}
      tools={<IconButton icon={emoji && touch ? 'keyboard' : 'add'} accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')} selected={emoji && !touch} onPress={() => setEmoji((x) => !x)} testID="kin-post-emoji" />}
      panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="kin-post-emojis" /> : null}
      onPanelClose={() => setEmoji(false)}
      panelCloseLabel={w.t('composer.backToTyping')}
      testID="kin-post"
      sendTestID="kin-post-send"
    />
  );
}

/** Propose a group under an interest; YuhShi's content team answers in Notifications. */
export function KinPropose({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [interest, setInterest] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const options = useMemo(() => kinInterests.map((i) => ({ value: i, label: w.t(`interest.${i}` as WordKey) })), [w]);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post('/v1/kin/proposals', { interest, name, about });
    setBusy(false);
    if (r.ok) {
      kinProposed = true;
      nav.back();
      return;
    }
    setProblem({ field: r.field, message: problemOf(w, r)! });
  };
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  return (
    <Page testID="screen-discover.kin-propose">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">
            {w.t('kin.proposeIntro')}
          </Text>
          <Choice label={w.t('kin.proposeInterest')} value={interest} onChange={setInterest} options={options} layout="menu" flush testID="kin-propose-interest" />
          <TextField label={w.t('kin.proposeName')} hint={w.t('kin.proposeNameHint')} value={name} onChangeText={setName} maxLength={K.proposals.nameMax} counter error={err('name')} testID="kin-propose-name" />
          <TextField label={w.t('kin.proposeAbout')} value={about} onChangeText={setAbout} maxLength={K.proposals.aboutMax} multiline counter error={err('about')} testID="kin-propose-about" />
          {problem && (!problem.field || problem.field === 'interest') ? <Banner tone="info" icon="friends" message={problem.message} testID="kin-propose-problem" /> : null}
          <Button fullWidth icon="send" label={w.t('kin.proposeSend')} disabled={!interest || name.trim().length < K.proposals.nameMin} loading={busy} onPress={() => void send()} testID="kin-propose-send" />
        </View>
      </Padded>
    </Page>
  );
}
/** Set after a proposal is sent, so YuhInterests can say so once. */
export let kinProposed = false;
export function takeKinProposed(): boolean {
  const was = kinProposed;
  kinProposed = false;
  return was;
}
