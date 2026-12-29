/**
 * One creator in one campaign, the page the business and the creator share: what comes next and who does it, the videos,
 * what was agreed, and their messages in the one docked bar (rule 24). Choosing a creator is paying for them, in the one
 * checkout. Anything that sends money back or can't be taken back is asked about once more first.
 */
import { needOnline, needWords } from '../needs';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { campaign as R } from '@yuhshi/registers/campaign';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Composer, IconButton, Row, Skeleton, Text, TextField, useInputKind, useSpacing } from '@yuhshi/ui';
import { usd } from '../ads';
import { campaignProblem, chosenPlace, openBrief, otherName, placeState, postWords, type MadeVideo, type PlaceView, type SomeVideo } from '../campaign';
import { AppSheet } from '../components/AppSheet';
import { LendVideo } from '../components/CampaignAd';
import { LookAt, StoryLine } from '../components/CampaignParts';
import { PaidLabel } from '../components/PaidLabel';
import { Padded, Page, Section } from '../components/Chrome';
import { Picker } from '../components/Picker';
import { PersonLine } from '../components/WorkParts';
import { useApp } from '../context';
import { openOrder, useSay } from '../market';
import { buy } from '../pay';
import { isolate } from '../text-breaks';
import { useWritingBar } from '../typing';
import { requestCreate } from '../viewer-bus';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';

type Ask = 'stop' | 'withdraw' | 'no' | 'post' | 'accept' | 'changes' | 'add';

export function CampaignPlace({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const say = useSay();
  const id = chosenPlace();
  const [p, setPlace] = useState<PlaceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ words: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [reporting, setReporting] = useState(false);
  const load = useCallback(async () => {
    if (!id) return setError(w.t('camp.placeGone'));
    const r = await session.api.get<{ place: PlaceView }>(`/v1/campaigns/places/${id}`);
    if (r.ok) {
      setPlace(r.data.place);
      setError(null);
    } else setError(r.kind === 'offline' ? w.t('camp.offline') : w.t('camp.placeGone'));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const over = !p || ['done', 'no', 'withdrawn', 'stopped'].includes(p.state);
  // What the other side does shows by itself while this is open on the screen.
  useEffect(() => {
    if (over) return;
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [over, load]);
  const act = async (what: string, path = what, body: Record<string, unknown> = {}): Promise<string | null> => {
    setBusy(what);
    setNote(null);
    const r = await session.api.post<{ place: PlaceView }>(`/v1/campaigns/places/${id}/${path}`, body);
    setBusy(null);
    if (!r.ok) return campaignProblem(w, r);
    setPlace(r.data.place);
    setAsking(null);
    return null;
  };
  const tap = (what: string) => void act(what).then((bad) => bad && setNote({ words: bad, good: false }));
  if (!p) return <Page testID="screen-campaign.place"><Padded>{error ? <Banner tone="info" icon="offline" message={error} action={id ? { label: w.t('common.tryAgain'), onPress: () => void load() } : { label: w.t('camp.title'), onPress: () => nav.open('campaign.home') }} testID="place-problem" /> : <Skeleton shape="record" />}</Padded></Page>;

  const brand = p.role === 'brand';
  const c = p.campaign;
  const offline = snap.connection === 'offline';
  const day = (at: string) => w.date(at, { day: 'numeric', month: 'short' });
  const name = otherName(w, p);
  const missing = c.post.count - p.videos.length;
  const working = ['chosen', 'shown', 'ok', 'posting', 'posted'].includes(p.state);
  const choose = async () => {
    const how = await buy({ kind: 'campaign', id: p.id });
    if (how === 'closed') return;
    setNote({ words: w.t(how === 'paid' ? 'camp.chosenNow' : 'work.payWaiting', { name }), good: true });
    await load();
  };
  const line = (key: string, o: Record<string, string> = {}) => <Text variant="body.primary" testID="place-next-words">{w.t(`camp.next.${key}` as 'camp.next.done', { name, ...o })}</Text>;
  const next = () => {
    if (p.state === 'posted' && p.step === 'in-dispute') return line('problem');
    if (brand)
      switch (p.state) {
        case 'applied':
          return !c.open || !c.placesLeft ? line(c.placesLeft ? 'over' : 'full') : (
            <>
              {line('choose', { price: say(p.costCents ?? 0, 'USD') })}
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="wallet" label={w.t('camp.choose', { price: say(p.costCents ?? 0, 'USD') })} onPress={() => void choose()} testID="place-choose" />
              <Button fullWidth variant="secondary" label={w.t('camp.notThem')} onPress={() => setAsking('no')} testID="place-no" />
              <Text variant="meta.footnote" tone="secondary">{w.t('camp.chooseNote', { fee: say(p.feeCents ?? 0, 'USD') })}</Text>
            </>
          );
        case 'chosen': return line(p.late ? 'brandLate' : p.videos.length ? 'brandWaits' : 'brandStarted', { day: p.dueAt ? day(p.dueAt) : '' });
        case 'shown':
          return (
            <>
              {line('look', { day: p.answerBy ? day(p.answerBy) : '' })}
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="check" label={w.t('camp.looksGood')} loading={busy === 'ok'} onPress={() => tap('ok')} testID="place-ok" />
              {p.changesLeft > 0 ? <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant="secondary" icon="edit" label={w.t('camp.askChanges')} onPress={() => setAsking('changes')} testID="place-changes" /> : <Text variant="body.secondary" tone="secondary">{w.t('camp.noChangesLeft')}</Text>}
            </>
          );
        case 'ok': return line('brandOk');
        case 'posting': return line('posting');
        case 'posted':
          return (
            <>
              {line('accept', { day: p.reviewUntil ? day(p.reviewUntil) : '' })}
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="check" label={w.t('camp.accept')} onPress={() => setAsking('accept')} testID="place-accept" />
            </>
          );
        default: return line(p.state === 'done' ? 'brandDone' : p.state === 'no' ? 'brandNo' : 'stopped');
      }
    switch (p.state) {
      case 'applied': return line('waiting');
      case 'no': return line('no');
      case 'withdrawn': return line('withdrawn');
      case 'chosen':
        return (
          <>
            {p.late ? <Banner tone="warning" icon="timer" message={w.t('camp.lateNow', { day: day(p.dueAt!) })} testID="place-late" /> : null}
            {missing > 0 ? line('make', { what: postWords(w, c.post), day: p.dueAt ? day(p.dueAt) : '' }) : line('show')}
            {missing > 0 ? (
              <>
                <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="add" label={w.t('camp.addMade')} onPress={() => setAsking('add')} testID="place-add" />
                <Button fullWidth variant="secondary" icon="video" label={w.t('camp.makeOne')} onPress={() => requestCreate(c.post.kind === 'yarns' ? 'yarns' : 'glints')} testID="place-make" />
              </>
            ) : <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="send" label={w.t('camp.show', { name })} loading={busy === 'show'} onPress={() => tap('show')} testID="place-show" />}
          </>
        );
      case 'shown': return p.mayPost ? <>{line('noAnswer')}{postButton}</> : line('shown', { day: p.answerBy ? day(p.answerBy) : '' });
      case 'ok': return <>{line('post')}{missing > 0 ? <Button fullWidth icon="add" label={w.t('camp.addMade')} onPress={() => setAsking('add')} testID="place-add" /> : postButton}</>;
      case 'posting': return line('posting');
      case 'posted': return line('posted', { day: p.reviewUntil ? day(p.reviewUntil) : '' });
      default: return p.state === 'done' ? (
        <>
          {line('done')}
          <Button fullWidth variant="secondary" icon="wallet" label={w.t('payouts.title')} onPress={() => nav.open('profile.getting-paid')} testID="place-paid" />
        </>
      ) : line('stopped');
    }
  };
  const postButton = <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="world" label={w.t('camp.post')} onPress={() => setAsking('post')} testID="place-post" />;

  return (
    <Page testID="screen-campaign.place" footer={p.closedToWords ? undefined : <TalkBar place={p} name={name} onSent={setPlace} />}>
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {brand ? <PersonLine person={p.person} detail={p.person?.country ? w.country(p.person.country) : w.t('camp.creator')} /> : <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '700' }}>{isolate(c.brand)}</Text>}
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto', lang: c.lang } as object)}>{isolate(c.title)}</Text>
            <Text variant="body.primary" accessibilityLiveRegion="polite" testID="place-state">{placeState(w, p, p.role)}</Text>
          </View>
          {note ? <Banner tone={note.good ? 'success' : 'warning'} icon={note.good ? 'check' : 'failed'} message={note.words} testID="place-note" /> : null}
          <Card testID="place-next">
            <View style={{ gap: space.md }}>{next()}</View>
          </Card>
          {p.videos.length ? (
            <View style={{ gap: space.md }} testID="place-videos">
              <Text variant="heading.card" accessibilityRole="header">{w.t('camp.made')}</Text>
              {p.videos.map((v) => <Made key={v.id} v={v} p={p} lend={<LendVideo v={v} p={p} name={name} nav={nav} act={(path, body) => act('lend', path, body)} />} onOut={() => void session.api.del<{ place: PlaceView }>(`/v1/campaigns/places/${p.id}/videos/${v.id}`).then((r) => (r.ok ? setPlace(r.data.place) : setNote({ words: campaignProblem(w, r)!, good: false })))} />)}
            </View>
          ) : null}
        </View>
      </Padded>
      <Section title={w.t('camp.agreed')}>
        <Row title={`${postWords(w, c.post)} · ${brand ? usd(w, p.costCents ?? 0) : w.t('work.youGet', { price: usd(w, p.youGetCents ?? 0) })}`} detail={[p.dueAt ? w.t('camp.due', { day: day(p.dueAt) }) : w.tn('camp.days', c.post.days, { count: w.number(c.post.days) }), w.tn('camp.rounds', p.changesLeft, { count: w.number(p.changesLeft) })].join(' · ')} testID="place-agreed" />
        <Row icon="text" title={w.t('camp.readBrief')} onPress={() => openBrief(nav, c.id)} testID="place-brief" />
        {p.orderId ? <Row icon="wallet" title={w.t('camp.order', { number: isolate(p.number ?? '') })} detail={w.t(p.state === 'posted' ? (brand ? 'camp.orderProblem' : 'camp.orderSee') : 'camp.orderSee')} onPress={() => openOrder(nav, p.orderId!)} testID="place-order" /> : null}
      </Section>
      <Padded>
        <View style={{ gap: space.md }}>
          <View style={{ gap: space.xs }} testID="place-application">
            <Text variant="heading.card" accessibilityRole="header">{w.t('camp.application')}</Text>
            <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(p.words)}</Text>
          </View>
          {p.samples.map((s) => <View key={s.id} style={{ gap: space.xs }}><LookAt at={`/v1/videos/${s.id}`} title={s.title || w.t('search.video')} aspect={s.aspect} testID={`place-sample-${s.id}`} />{s.title ? <Text variant="body.secondary">{isolate(s.title)}</Text> : null}</View>)}
          <View style={{ gap: space.md }} testID="place-talk">
            <Text variant="heading.card" accessibilityRole="header">{w.t('work.talk')}</Text>
            {p.notes.map((n) => <StoryLine key={n.id} note={n} other={name} />)}
            {p.closedToWords ? <Text variant="body.secondary" tone="secondary" testID="place-closed">{w.t('camp.talkClosed')}</Text> : null}
          </View>
        </View>
      </Padded>
      <Section>
        {p.state === 'applied' && !brand ? <Row action icon="undo" title={w.t('camp.takeBack')} onPress={() => setAsking('withdraw')} testID="place-withdraw" /> : null}
        {p.maySelfStop && working ? <Row action icon="close" title={w.t('camp.stop')} onPress={() => setAsking('stop')} testID="place-stop" /> : null}
        <Row danger action icon="report" title={w.t(brand ? 'camp.reportCreator' : 'camp.report')} onPress={() => setReporting(true)} testID="place-report" />
      </Section>
      {asking ? <AskSheet key={asking} what={asking} p={p} name={name} busy={busy !== null} onClose={() => setAsking(null)} onAct={act} /> : null}
      <ReportSheet open={reporting} title={w.t(brand ? 'camp.reportCreator' : 'camp.report')} onClose={() => setReporting(false)} onSend={(reason) => void session.api.post(`/v1/campaigns/${p.id}/report`, { reason }).then((r) => { setReporting(false); setNote(r.ok ? { words: w.t('camp.reported'), good: true } : { words: campaignProblem(w, r)!, good: false }); })} />
    </Page>
  );
}

/** One video made for the campaign, with the label it carries and who can watch it now. */
function Made({ v, p, lend, onOut }: { v: MadeVideo; p: PlaceView; /** Using it as an ad. */ lend: ReactNode; onOut: () => void }) {
  const { w } = useApp();
  const title = v.title || w.t('search.video');
  const waits = v.status === 'checking' || v.status === 'held';
  return (
    <Card testID={`made-${v.id}`}>
      <View style={{ gap: space.sm }}>
        {p.role === 'brand' && p.state === 'chosen' ? null : waits || v.status === 'removed' ? null : <LookAt at={`/v1/campaigns/places/${p.id}/videos/${v.id}`} title={title} aspect={v.aspect} testID={`made-look-${v.id}`} />}
        <View style={{ gap: space.xxs }}>
          <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>{isolate(title)}</Text>
          <PaidLabel brand={p.campaign.brand} />
          <Text variant="body.secondary" tone="secondary">{w.t(v.status === 'removed' ? 'camp.v.removed' : v.up ? 'camp.v.everyone' : waits || v.status === 'review' ? 'camp.v.checking' : 'camp.v.private')}</Text>
        </View>
        {lend}
        {p.role === 'creator' && p.state === 'chosen' ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="delete" label={w.t('camp.takeOut')} accessibilityLabel={`${w.t('camp.takeOut')}: ${title}`} onPress={onOut} testID={`made-out-${v.id}`} /></View> : null}
      </View>
    </Card>
  );
}

/** One question before what can't be taken back, or a few words, or a video to choose. */
function AskSheet({ what, p, name, busy, onClose, onAct }: { what: Ask; p: PlaceView; name: string; busy: boolean; onClose: () => void; onAct: (what: string, path?: string, body?: Record<string, unknown>) => Promise<string | null> }) {
  const { w, session } = useApp();
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [videos, setVideos] = useState<SomeVideo[] | null>(null);
  useEffect(() => {
    if (what === 'add') void session.api.get<{ videos: SomeVideo[] }>(`/v1/campaigns/videos?place=${p.id}`).then((r) => (r.ok ? setVideos(r.data.videos) : setProblem(campaignProblem(w, r))));
  }, [what, p.id, session, w]);
  const go = (path: string, body: Record<string, unknown> = {}) => void onAct(what, path, body).then(setProblem);
  const bad = problem ? <Banner tone="warning" icon="failed" message={problem} testID="place-act-problem" /> : null;
  return (
    <AppSheet open title={w.t(`camp.ask.${what}`)} onClose={onClose} testID="place-act">
      <View style={{ gap: space.md }}>
        {what === 'add' ? (
          <>
            <Text variant="body.primary">{w.t('camp.addHow')}</Text>
            {bad}
            {videos === null ? (problem ? null : <Skeleton shape="list" rows={2} />) : !videos.length ? <Text variant="body.secondary" tone="secondary" testID="place-add-none">{w.t('camp.addNone')}</Text> : (
              <View>{videos.map((v) => <Row key={v.id} action icon="video" title={isolate(v.title || w.t('search.video'))} detail={w.t(v.everyone ? 'camp.v.everyone' : 'camp.v.onlyYou')} onPress={() => go('videos', { video: v.id })} testID={`place-add-${v.id}`} />)}</View>
            )}
          </>
        ) : what === 'changes' ? (
          <>
            <TextField label={w.t('camp.changesWords')} hint={w.tn('camp.rounds', p.changesLeft, { count: w.number(p.changesLeft) })} value={words} onChangeText={setWords} multiline counter maxLength={1000} error={problem ?? undefined} testID="place-act-words" />
            <Button fullWidth icon="send" label={w.t('work.askSend')} needs={[needWords(w, words, { label: w.t('camp.changesWords'), field: 'place-act-words' }, 5)]} loading={busy} onPress={() => go('changes', { words })} testID="place-act-yes" />
          </>
        ) : (
          <>
            <Text variant="body.primary">{w.t(`camp.sure.${what === 'stop' ? (p.role === 'brand' ? 'stopBrand' : 'stopCreator') : what}`, { name, brand: isolate(p.campaign.brand) })}</Text>
            {bad}
            <Button fullWidth {...(what === 'post' || what === 'accept' ? {} : { variant: 'destructive' as const })} label={w.t(`camp.yes.${what}`)} loading={busy} onPress={() => go(what)} testID="place-act-yes" />
            <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={onClose} testID="place-act-no" />
          </>
        )}
      </View>
    </AppSheet>
  );
}

/** The docked bar for their messages (rule 24). Unsent words stay when they are refused, to be changed. */
function TalkBar({ place, name, onSent }: { place: PlaceView; name: string; onSent: (p: PlaceView) => void }) {
  const { w, session } = useApp();
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [emoji, setEmoji] = useState(false);
  const touch = !useInputKind().buttons;
  useWritingBar();
  const send = async () => {
    const said = words.trim();
    if (!said) return;
    setEmoji(false);
    setWords('');
    setNote(null);
    const r = await session.api.post<{ place: PlaceView }>(`/v1/campaigns/places/${place.id}/say`, { words: said });
    if (r.ok) return onSent(r.data.place);
    setWords((now) => now || said);
    setNote(campaignProblem(w, r));
  };
  const { edge } = useSpacing();
  return (
    <View style={{ paddingHorizontal: Math.max(0, space.md - edge) }}>
      <Composer
        draftLabel={w.t('composer.draft')}
        foldedLabel={w.t('composer.folded')}
        label={w.t('work.write', { name })}
        hint={w.t('camp.writeHint')}
        value={words}
        onChangeText={setWords}
        onSend={() => void send()}
        sendLabel={w.t('video.send')}
        maxLength={R.talk.wordsMax}
        note={note}
        tools={<IconButton icon={emoji && touch ? 'keyboard' : 'add'} accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')} selected={emoji && !touch} onPress={() => setEmoji((x) => !x)} testID="place-talk-emoji" />}
        panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="place-talk-emojis" /> : null}
        onPanelClose={() => setEmoji(false)}
        panelCloseLabel={w.t('composer.backToTyping')}
        testID="place-talk-bar"
        sendTestID="place-talk-send"
      />
    </View>
  );
}
