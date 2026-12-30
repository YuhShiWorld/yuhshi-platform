/**
 * Notifications (owner, 2026-12-09; registers/notifications.v1.json): replies, mentions, YuhShi turns, stamps and
 * comments waiting for you, never popularity. One row per thing ("Ana and 2 others replied"), unread marked with YuhShi's spark
 * and read aloud as "new". A reply opens its comments right here, so you can answer at once.
 */
import { openSpaceStatus } from '../space-status';
import { isolate } from '../text-breaks';
import { openPerson } from '../person';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { PluralKey, WordKey } from '@yuhshi/i18n';
import { watchPub } from '../calls/pub';
import { alwaysTold, notifications as N, type NotificationKind } from '@yuhshi/registers/notifications';
import type { AlertAction } from '@yuhshi/registers/push';
import { borderWidth, space } from '@yuhshi/tokens';
import { Banner, Button, Check, EmptyState, IconButton, NewSpark, Row, Skeleton, Text, useTheme, type IconName } from '@yuhshi/ui';
import { openAd, openAds } from '../ads';
import { AdTalk } from '../components/AdKinds';
import { AppSheet } from '../components/AppSheet';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { PushCard, PushSettings } from '../components/PushSettings';
import { heardNotices, onUnread, setUnread } from '../dots';
import { useKeptRoundUp } from '../components/KeptRoundUp';
import { CouldntLoad } from '../components/CouldntLoad';
import { Quieter } from '../components/Quieter';
import { QuietHour } from '../components/QuietHour';
import { NoticeTop } from '../components/NoticeTop';
import { groupOf, type NoticeGroup } from '@yuhshi/registers/notice';
import { NoticeMore } from '../components/NoticeMore';
import { chooseNews, KEPT, onNote, takeMore, takeNote } from '../push-open';
import { openAlbum, openCircle } from '../gift-circles';
import { openMoment } from '../passport-bus';
import type { Navigate } from './Shell';
import { CommentsSheet } from '../components/Comments';
import { openChat } from '../chat';
import { openCase } from '../support';
import { openThing, thingName, type Thing } from '../things';
import { openExperience } from '../explore-bus';
import { openTutorLesson } from '../tutoring';
import { openOrder } from '../market';
import { openDropAsk } from '../drops';
import { openCampaignNews } from '../campaign';
import { openInsightNews } from '../insights';
import { openProjectNews } from '../talent';
import { openRequest } from '../licences';
import { openWork } from '../work';
import { openEvent } from './Events';
import { openDiscussion, openSpace } from './Spaces';
import { openKin } from './Kin';
import { troubleKey, TroubleSheet } from '../components/TroubleSheet';
import { requestCreate, requestWatch } from '../viewer-bus';

type Person = { userId: string; displayName: string | null; username: string | null };
export type Note = { id: string; kind: NotificationKind; subject: string; at: string; unread: boolean; others: number; /** What waits because of one cause. */ held?: Note[]; link: { part?: string; back?: string; needs?: boolean; chatWith?: string; videoId?: string; commentId?: string; exchangeId?: string; country?: string; eventId?: string; experienceId?: string; orderId?: string; spaceId?: string; discussionId?: string; kinId?: string; postId?: string; pubId?: string; dropId?: string; supportId?: string; thing?: Thing; live?: 'yes'; circleId?: string }; person: Person | null; /** Several Keep ups Live at once: one line. */ several?: boolean; actions: AlertAction[]; /** Which Keep up setting sent it. */ why: { because: string; what?: string } | null; /** It can come less often. */ fewer?: boolean; remindAt: string | null; /** It comes back on Wi-Fi. */ remindWifi?: boolean };

const MANY: Partial<Record<NotificationKind, PluralKey>> = { reply: 'notifications.replyMany', mention: 'notifications.mentionMany', 'kin-reply': 'notifications.kinReplyMany' };
const ICONS: Partial<Record<NotificationKind, IconName>> = { violation: 'safety', 'space-closed': 'lock', 'space-open-again': 'friends', 'space-violation': 'safety', 'space-appeal': 'mutual-yes', 'space-limit-over': 'check', 'appeal-answered': 'mutual-yes', 'limit-over': 'check', 'words-cleared': 'check', 'licence-moved': 'pay-receipt', 'keep-ask': 'add', 'keep-yes': 'check', 'service-trouble': 'pending', chat: 'text', support: 'text', 'support-joined': 'friends', 'keep-up-new': 'live', 'keep-up-round-up': 'time-capsule', 'keep-up-week': 'time-capsule', 'keep-up-thing': 'friends', 'yarn-reaction': 'rail-react', reply: 'reply', 'kin-reply': 'reply', mention: 'rail-comments', turn: 'exchange', stamp: 'stamp', 'card-asked': 'exchange', 'card-agreed': 'mutual-yes', 'capsule-open': 'time-capsule', 'quilt-finished': 'mission', 'country-open': 'world', welcomed: 'friends', 'welcome-ask': 'friends', 'welcome-thanks': 'mutual-yes', 'welcome-answered': 'friends', 'comments-waiting': 'pending', spotlight: 'play', 'new-sign-in': 'lock', 'account-recovered': 'lock', 'missed-call': 'call-end', 'call-back': 'call', 'pub-live': 'live', 'pub-guest': 'live', 'feedback-moved': 'mutual-yes' };

const PLACES: Record<string, Parameters<Navigate['open']>[0]> = { 'group-answer': 'world.group', 'renew-fix': 'profile.paying', 'survey-finish': 'survey.home' };

export function Notifications({ nav }: { nav: Navigate }) {
  const { w, session, snap, platform } = useApp();
  const { colors } = useTheme();
  const [items, setItems] = useState<Note[] | null>(null);
  const [error, setError] = useState(false);
  const kept = useKeptRoundUp();
  const [thread, setThread] = useState<string | null>(null);
  const [more, setMore] = useState<Note | null>(null);
  // A business's answer to a question asked from its ad (YuhAds, Ask the business).
  const [answer, setAnswer] = useState<string | null>(null);
  // A part of YuhShi that isn't working, with what waits because of it (NOTICE 96).
  const [trouble, setTrouble] = useState<Note | null>(null);
  // One group of what came while you were away.
  const [group, setGroup] = useState<NoticeGroup | null>(null);
  const known = useRef<number | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ items: Note[]; unread: number; gone?: string[] }>('/v1/notifications');
    if (r.ok) {
      setItems(r.data.items);
      known.current = r.data.unread;
      heardNotices(r.data);
      setError(false);
    } else setError(true);
  }, [session]);
  useEffect(() => {
    void load();
  }, [load, snap.outbox.waiting]);

  // Opened on another device while this list is on the screen: it follows.
  useEffect(() => onUnread((n) => {
    if (known.current === null || known.current === n) return;
    known.current = n;
    void load();
  }), [load]);

  const read = async (n: Note) => {
    if (n.unread) {
      setItems((list) => list?.map((x) => (x.id === n.id ? { ...x, unread: false } : x)) ?? null);
      await session.api.post('/v1/notifications/read', { subject: n.subject });
      void load();
    }
  };
  const go = (n: Note) => {
    void read(n);
    // Several Keep ups Live at once: Keep ups opens, with who is Live now at the top.
    if (n.several) return nav.switchTo('keepups');
    // A mention in a video's own words opens the video; in a YuhComment, its comments.
    if (n.kind === 'mention' && n.link.videoId && !n.link.commentId) {
      requestWatch({ kind: 'video', id: n.link.videoId });
      nav.switchTo('discover');
    } else if ((n.kind === 'reply' || n.kind === 'mention') && n.link.videoId) setThread(n.link.videoId);
    // A translation you rated low was made better: back to where you read it.
    else if (n.kind === 'translation-improved') {
      if (n.link.chatWith) openChat({ with: n.link.chatWith });
      else if (n.link.videoId) setThread(n.link.videoId);
    }
    // YuhChat, and a reaction to your YuhYarn, which lands there.
    else if ((n.kind === 'chat' || n.kind === 'yarn-reaction') && n.link.chatWith) openChat({ with: n.link.chatWith });
    // New from your Keep ups, or their round-up: its own page.
    else if (n.kind === 'keep-up-new' || n.kind === 'keep-up-round-up' || n.kind === 'keep-up-week') {
      chooseNews(n.id);
      nav.open('keep-up-news');
    }
    // A YuhKin, a YuhSpace, a YuhShi Course, a shop…: straight to it.
    else if ((n.kind === 'keep-up-thing' || n.kind.startsWith('class-')) && n.link.thing) openThing(n.link.thing);
    else if ((n.kind === 'support' || n.kind === 'support-joined') && n.link.supportId) openCase(nav, n.link.supportId);
    // A new sign-in or a recovery: where that device can be signed out.
    else if (n.kind === 'new-sign-in' || n.kind === 'account-recovered') nav.open('settings.security');
    // A YuhSpace that closed can't be opened any more: the others are there.
    else if (n.kind === 'space-closed') nav.open('world.spaces');
    else if ((n.kind === 'space-violation' || n.kind === 'space-appeal' || n.kind === 'space-limit-over') && n.link.spaceId) openSpaceStatus(nav, n.link.spaceId);
    // A decision about something of theirs, an appeal answered or a limit over: Account status has all of it.
    else if (n.kind === 'violation' || n.kind === 'appeal-answered' || n.kind === 'limit-over') nav.open('settings.safety.decisions');
    else if (n.kind === 'country-open') nav.open('world.days');
    else if (n.kind === 'quilt-finished') nav.open('discover.quilt');
    else if (n.kind === 'welcome-ask' || n.kind === 'welcome-answered') nav.open('world.welcome');
    else if (n.kind === 'capsule-open' || n.kind === 'welcomed' || n.kind === 'welcome-thanks' || n.kind === 'turn' || (n.kind as string) === 'turn-asked') nav.open('world.yuhshi');
    else if (n.kind === 'service-trouble') setTrouble(n);
    else if (n.kind === 'stamp') nav.open('world.passport');
    // Your Fusion Card: a word waits for your yes, or yours was agreed to.
    else if (n.kind === 'card-asked' || n.kind === 'card-agreed') openMoment(nav, n.subject ?? '');
    else if (n.kind === 'keep-ask' || n.kind === 'keep-yes') openPerson({ userId: n.subject });
    else if (n.kind === 'comments-waiting' || n.kind === 'spotlight') nav.open('discover.mine');
    else if (n.kind.startsWith('event-') && n.link.eventId) openEvent(nav, n.link.eventId);
    else if (n.kind.startsWith('tutoring-')) openTutorLesson(nav, n.subject);
    else if (n.kind.startsWith('explore-') && n.link.experienceId) openExperience(nav, n.link.experienceId);
    // YuhHop opened where you live.
    else if (n.kind === 'hop-open') nav.open('world.now');
    // A YuhDuet waits for your yes, or yours was answered.
    else if (n.kind.startsWith('duet-')) nav.open('discover.duets');
    // YuhDrop: may you be shown clearly? The question opens over wherever you are.
    else if (n.kind === 'drop-ask' && n.link.dropId) openDropAsk(n.link.dropId);
    else if (n.kind === 'invite-joined') nav.open('profile.invite');
    else if (n.kind === 'group-ready') nav.open('world.group');
    // YuhShi Day: tomorrow, or today.
    else if (n.kind.startsWith('day-')) nav.open('day.home');
    // YuhMarket: your item was checked, something you have was updated, or an order moved on.
    else if (n.kind === 'market-answered') nav.open('discover.market-selling');
    else if (n.kind === 'market-update' || n.kind === 'market-harmful') nav.open('discover.market-library');
    else if (n.kind === 'order-moved' || (n.kind as string) === 'order-check' || (n.kind as string) === 'order-answer') openOrder(nav, n.subject);
    else if ((n.kind as string) === 'survey-open') openInsightNews(nav, 'survey', n.subject);
    // Waiting on me: what only needs its place.
    else if (PLACES[n.kind as string]) nav.open(PLACES[n.kind as string]!);
    else if (['work-asked', 'work-quoted', 'work-check', 'work-date', 'work-stop'].includes(n.kind)) openWork(nav, n.subject);
    // YuhStore: an app you made was checked, or an app's access changed or was switched off.
    else if (n.kind === 'app-answered') nav.open('discover.store-making');
    else if (n.kind === 'app-access' || n.kind === 'app-off') nav.open('settings.apps');
    // YuhWork: a service was checked, or something moved in a piece of work.
    else if (['licence-moved', 'licence-asked', 'licence-priced'].includes(n.kind)) openRequest(nav, n.subject);
    else if (n.kind === 'work-answered') nav.open('discover.work-mine');
    else if (n.kind === 'work-moved') (n.subject ? openWork(nav, n.subject) : nav.open('discover.work-mine'));
    // Renewals and payouts (M5): your own plan or money, each opens where it is settled.
    else if (n.kind === 'renews-soon' || n.kind === 'ends-soon' || n.kind === 'renewed' || n.kind === 'renew-failed') nav.open('profile.paying');
    else if (n.kind === 'payout-sent' || n.kind === 'payout-stopped' || n.kind === 'sale-asked') nav.open('profile.getting-paid');
    else if (n.kind === 'bank-asked') nav.open('profile.receipts');
    // An invitation into a YuhPass Fam is answered in Plans.
    else if (n.kind === 'family-invite') nav.open('profile.plans');
    // A YuhPass someone gave you, or yours that wasn't used.
    else if (n.kind === 'circle-gift') openAlbum(nav);
    else if (n.kind === 'gift-thanks') openAlbum(nav, 'thanks');
    else if (n.link.circleId) openCircle(nav, n.link.circleId);
    else if (n.kind === 'gift-pass' || n.kind === 'gift-pass-back') nav.open('profile.gift-pass');
    // YuhBusiness: an invitation is answered there, and a business handed to you opens there.
    else if (n.kind === 'org-invite' || n.kind === 'org-owner') nav.open('business.home');
    // YuhAds: an answer opens that ad, the money opens the home of the business's ads.
    else if (n.kind === 'ad-answered' && /^ad:(adv_[^:]+)/.test(n.subject)) openAd(nav, null, n.subject.split(':')[1]!);
    else if (n.kind === 'ad-asked' && /^ad:(adv_[^:]+)/.test(n.subject)) openAd(nav, null, n.subject.split(':')[1]!);
    else if (n.kind === 'ad-lead' && /^ad:(adv_[^:]+)/.test(n.subject)) openAd(nav, null, n.subject.split(':')[1]!);
    else if (n.kind === 'ad-reply' && n.subject.startsWith('ask:')) setAnswer(n.subject.slice(4));
    else if (n.kind === 'ad-answered' || n.kind === 'ad-money') nav.open('ads.home');
    else if (n.kind === 'ad-ready' && /^ad:(adv_[^:]+)/.test(n.subject)) openAd(nav, null, n.subject.split(':')[1]!);
    else if (n.kind === 'ad-held' && n.subject.split(':')[1]) openAds(nav, n.subject.split(':')[1]!);
    // A second person for a big daily amount: YuhAds of that business, where the question stands.
    else if (n.kind === 'ad-second') (n.subject.split(':')[1] ? openAds(nav, n.subject.split(':')[1]!) : nav.open('ads.home'));
    else if (n.kind === 'gift-received') nav.open('profile.wallet');
    // A missed YuhGo, or one you said you'd call back: ＋ opens on Live with the YuhGo list, where Call is one tap away.
    else if (n.kind === 'missed-call' || n.kind === 'call-back') requestCreate('live', null, 'go');
    // A YuhPub: opens over everything; an ended one says so.
    else if ((n.kind === 'pub-live' || n.kind === 'pub-guest') && n.link.pubId) watchPub(n.link.pubId);
    // YuhCampaign: a checked brief opens for its business, anything new opens the campaign it is about.
    else if (n.kind === 'campaign-answered' || n.kind === 'campaign-moved') openCampaignNews(nav, n.subject);
    else if (n.kind === 'project-moved') openProjectNews(nav, n.subject);
    // YuhInsights and YuhSurvey: shared numbers, your business's survey, or a survey you answered.
    else if (n.kind === 'report-shared' || n.kind === 'survey-answered' || n.kind === 'survey-moved') openInsightNews(nav, n.kind, n.subject);
    else if (n.kind === 'shop-answered') nav.open('discover.shop-edit');
    else if (n.kind === 'show-asked' || n.kind === 'show-answered') nav.open('explore.exhibitions-mine');
    else if (n.kind === 'portfolio-answered') nav.open('profile.portfolio');
    else if (n.kind.startsWith('dev-')) nav.open('dev.home');
    else if (n.kind === 'partner-answered' || n.kind === 'partner-share') nav.open('partners.home');
    // Your YuhFeedback moved on (B26): your own list in Settings.
    else if (n.kind === 'feedback-moved') nav.open('settings.feedback');
    else if (n.kind === 'kin-reply' && n.link.kinId) openKin(nav, n.link.kinId, n.link.postId ?? null);
    else if (n.kind === 'kin-answered') n.link.kinId ? openKin(nav, n.link.kinId) : nav.open('discover.interests');
    // Someone answered your discussion: that discussion, with their answer in it.
    else if (n.kind === 'space-reply' && n.link.spaceId && n.link.discussionId) openDiscussion(nav, n.link.spaceId, n.link.discussionId);
    else if (n.kind.startsWith('space-') && n.link.spaceId) openSpace(nav, n.link.spaceId, n.kind === 'space-request' ? 'membership' : n.kind === 'space-reply' ? 'discussions' : null);
  };
  // An alert that was tapped: what it was about opens as if tapped here.
  const alert = useRef<string | null>(null);
  const withMore = useRef(false);
  const [, look] = useState(0);
  useEffect(() => {
    alert.current = platform.location.takeQuery('open') ?? takeNote() ?? alert.current;
    withMore.current = takeMore() || platform.location.takeQuery('more') === '1';
    return onNote(() => {
      alert.current = takeNote();
      withMore.current = takeMore();
      look((n) => n + 1);
      void load();
    });
  }, [platform, load]);
  useEffect(() => {
    if (!alert.current || !items) return;
    const n = items.find((x) => x.id === alert.current);
    alert.current = null;
    const showMore = withMore.current;
    withMore.current = false;
    if (n) (showMore ? setMore(n) : go(n));
  });
  const nameOf = (n: Note) => n.person?.displayName ?? (n.person?.username ? `@${n.person.username}` : w.t('video.someone'));
  const unread = (items ?? []).filter((n) => n.unread).length;

  return (
    <Page testID="notifications">
      <Section>
        <PushCard><Quieter /></PushCard>
        <Padded>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', paddingTop: space.md }}>
            <Text variant="body.secondary" tone="secondary" style={{ flexGrow: 1, flexShrink: 1 }} accessibilityLiveRegion="polite" testID="notifications-unread">
              {items === null ? '' : unread ? w.tn('notifications.unread', unread) : w.t('notifications.allRead')}
            </Text>
            {unread ? (
              <Button
                size="sm"
                variant="ghost"
                icon="check"
                label={w.t('notifications.markAll')}
                onPress={async () => {
                  setItems((list) => list?.map((x) => ({ ...x, unread: false })) ?? null);
                  known.current = 0;
                  setUnread(0);
                  await session.api.post('/v1/notifications/read', { all: true });
                }}
                testID="notifications-read-all"
              />
            ) : null}
            <Button size="sm" variant="ghost" icon="settings" label={w.t('notifications.choose')} onPress={() => nav.open('settings.notifications')} testID="notifications-settings" />
          </View>
        </Padded>
        <QuietHour nav={nav} />
        <NoticeTop<Note> nav={nav} items={items} at={items} group={group} onGroup={setGroup} go={go} />
        {items === null ? (
          error ? (
            <Padded>
              <Banner tone="warning" icon="offline" message={w.t('notifications.needsConnection')} action={{ label: w.t('storage.retry'), onPress: () => void load() }} />
              {/* Kept on this device: the round-up opens without a connection too. */}
              {kept.length ? <Row icon="time-capsule" title={w.t('news.keptRow')} onPress={() => { chooseNews(KEPT); nav.open('keep-up-news'); }} testID="notifications-kept" /> : null}
            </Padded>
          ) : (
            <Skeleton shape="list" />
          )
        ) : items.length === 0 ? (
          <EmptyState kind="first-use" icon="notifications" title={w.t('notifications.noneTitle')} body={w.t('notifications.noneBody')} testID="notifications-none" />
        ) : (
          items.filter((n) => !group || groupOf(n.kind) === group).map((n) => {
            const name = nameOf(n);
            const many = MANY[n.kind];
            // A mention in a video's own words says so ("mentioned you in a video"), not "in a comment".
            const inVideo = n.kind === 'mention' && !n.link.commentId;
            const title = n.kind === 'service-trouble' ? w.t(troubleKey(n)) : n.several ? w.t('notice.severalLive') : inVideo ? w.t('notifications.mentionVideo', { name }) : n.others && many ? w.tn(many, n.others, { name }) : n.kind === 'keep-up-thing' && n.link.thing ? w.t(n.link.live ? 'notice.thingLive' : 'notifications.keep-up-thing', { name: thingName(w, n.link.thing) }) : n.kind === 'space-closed' || n.kind === 'space-open-again' ? w.t(`notifications.${n.kind}`, { name: n.link.thing?.name ? isolate(n.link.thing.name) : w.t('sst.aSpace') }) : n.kind === 'pub-live' && n.link.country ? w.t('notice.liveFrom', { name, place: w.country(n.link.country) }) : w.t(`notifications.${n.kind}` as WordKey, { name, country: n.link.country ? w.country(n.link.country) : '' });
            const when = w.date(n.at, { dateStyle: 'medium', timeStyle: 'short' });
            return (
              <View key={n.id} style={{ flexDirection: 'row', alignItems: 'stretch' }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Row
                    icon={ICONS[n.kind]}
                    title={title}
                    detail={n.remindAt ? w.t('notice.done.remind', { time: w.date(n.remindAt, { timeStyle: 'short' }) }) : n.unread ? `${w.t('notifications.new')} · ${when}` : when}
                    trailing={n.unread ? <NewSpark testID="unread-spark" /> : undefined}
                    // More sits at the end of the row instead of the arrow, so the words keep their room.
                    action={!n.several}
                    onPress={() => go(n)}
                    accessibilityHint={w.t(n.several ? 'notice.open.severalLive' : inVideo ? 'notifications.open.mentionVideo' : (`notifications.open.${n.kind}` as WordKey))}
                    testID={`note-${n.id}`}
                  />
                </View>
                {n.several ? null : (
                  <View style={{ justifyContent: 'center', borderBottomWidth: borderWidth.hairline, borderBottomColor: colors.border.subtle }}>
                    <IconButton icon="more" accessibilityLabel={w.t('notice.moreAbout', { title })} onPress={() => setMore(n)} testID={`note-more-${n.id}`} />
                  </View>
                )}
              </View>
            );
          })
        )}
      </Section>
      {more ? <NoticeMore note={more} name={nameOf(more)} nav={nav} onOpen={() => { const n = more; setMore(null); go(n); }} onDone={() => void load()} onClose={() => setMore(null)} /> : null}
      {thread ? (
        <CommentsSheet videoId={thread} owner={false} onClose={() => { setThread(null); void load(); }} testID="notifications-thread" />
      ) : null}
      {trouble ? <TroubleSheet note={trouble} titleOf={(n) => w.t(`notifications.${n.kind}` as WordKey, { name: nameOf(n), country: '' } as never)} onOpen={(n) => { setTrouble(null); go(n); }} onClose={() => setTrouble(null)} /> : null}
      <AskAnswer id={answer} onClose={() => setAnswer(null)} />
    </Page>
  );
}

/** Settings › Notifications: one switch per kind; never popularity, and what never comes is said plainly. */
export function NotificationSettings({ nav }: { nav?: Navigate }) {
  const { w, session } = useApp();
  const [settings, setSettings] = useState<Record<string, boolean> | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Kinds that stay in YuhShi without an alert (Fewer like this): it stands here, and one tap takes it back.
  const [calm, setCalm] = useState<string[]>([]);
  const alertAgain = async (k: string) => {
    const r = await session.api.post<{ prefs: { calm?: string[] } }>('/v1/me/push/prefs', { calm: calm.filter((x) => x !== k) });
    if (r.ok) setCalm(r.data.prefs.calm ?? []);
    setNote(r.ok ? w.t('edits.saved') : (r.message ?? w.t('notifications.needsConnection')));
  };
  const load = useCallback(() => {
    setNote(null);
    void session.api.get<{ prefs: { calm?: string[] } }>('/v1/me/push').then((r) => r.ok && setCalm(r.data.prefs?.calm ?? []));
    void session.api.get<{ settings: Record<string, boolean> }>('/v1/me/notification-settings').then((r) => (r.ok ? setSettings(r.data.settings) : setNote(w.t('notifications.needsConnection'))));
  }, [session, w]);
  useEffect(load, [load]);
  const change = async (k: string, on: boolean) => {
    setSettings((s) => (s ? { ...s, [k]: on } : s));
    const r = await session.api.post<{ settings: Record<string, boolean> }>('/v1/me/notification-settings', { [k]: on });
    if (r.ok) {
      setSettings(r.data.settings);
      setNote(w.t('edits.saved'));
    } else {
      setSettings((s) => (s ? { ...s, [k]: !on } : s));
      setNote(r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    }
  };
  return (
    <Page testID="notification-settings">
      <PushSettings {...(nav ? { onSounds: () => nav.open('settings.sounds'), onEmails: () => nav.open('settings.emails') } : {})} />
      <Section>
        <Padded>
          <Text variant="body.secondary" tone="secondary" style={{ paddingTop: space.md }}>{w.t('notifications.settingsIntro')}</Text>
        </Padded>
        {settings === null ? (
          note ? <Padded><CouldntLoad onRetry={load} message={note} testID="notification-settings-problem" /></Padded> : <Skeleton shape="list" />
        ) : (
          // What someone must know about their own account has no switch.
          N.kinds.filter((k) => !alwaysTold(k.id)).map((k) => (
            <View key={k.id}>
              <Check label={w.t(`notifications.setting.${k.id}` as WordKey)} hint={w.t(`notifications.settingHint.${k.id}` as WordKey)} checked={settings[k.id] ?? k.default} onChange={(on) => void change(k.id, on)} testID={`notify-${k.id}`} />
              {calm.includes(k.id) && (settings[k.id] ?? k.default) ? <Row title={w.t('notice.calm')} trailing={<Button size="sm" variant="secondary" label={w.t('notice.calmOff')} accessibilityLabel={w.t('notice.calmOffFor', { what: w.t(`notifications.setting.${k.id}` as WordKey) })} onPress={() => void alertAgain(k.id)} testID={`calm-off-${k.id}`} />} testID={`calm-${k.id}`} /> : null}
            </View>
          ))
        )}
        <Padded>
          <View style={{ gap: space.xs, paddingVertical: space.md }}>
            <Text variant="meta.footnote" tone="secondary">{w.t('notifications.never')}</Text>
            {note && settings ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
          </View>
        </Padded>
      </Section>
    </Page>
  );
}

/** The conversation with a business that answered from its ad; the business never saw who asked. */
function AskAnswer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { w } = useApp();
  const [by, setBy] = useState<string | null>(null);
  return (
    <AppSheet open={id !== null} title={by ? w.t('ads.reply', { business: by }) : w.t('ads.asks')} onClose={onClose} closesWithKeyboard={false} testID="ad-reply-sheet">
      {id ? <AdTalk id={id} onOpen={setBy} /> : null}
    </AppSheet>
  );
}
