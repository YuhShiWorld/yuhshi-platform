/**
 * YuhStore's screens for people who use apps (approved preview, 2026-12-08): an app's page with what it can use, what it
 * can never use, its privacy label and reviews; Connected apps, where each app's switches and Remove live; and the page
 * where a connected app asks to sign someone in. Buying is the one checkout (`pay.ts`); an app bought once can wait in
 * YuhCart, a monthly one is bought on its own, and a trial never charges.
 */
import { need, needChoice, needOnline, needWords } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { yuhstoreRules } from '@yuhshi/contracts';
import { safety } from '@yuhshi/registers';
import { store as S, type AppUse } from '@yuhshi/registers/store';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, EmptyState, Row, Skeleton, StarRating, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import { BringButton } from '../components/BringHost';
import { AppSheet } from '../components/AppSheet';
import { ShopButton } from '../components/ShopButton';
import { Padded, Page, Section } from '../components/Chrome';
import { MarketTag } from '../components/ListingCard';
import { PictureImage } from '../components/Still';
import { AddToCart } from '../components/CartButton';
import { AppIcon, NeverUses, UseSwitch, UsesSheet } from '../components/StoreParts';
import { useShopWords } from '../components/ShopWords';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { isolate, openOrder, useSay } from '../market';
import { allowAsk, appName, appPriceWords, chosenApp, daysFrom, forgetAsk, kindWords, openApp, openMade, runApp, starSpoken, starWords, storeProblem, usedWords, useList, useWords, type StoreApp as AppView, type StoreCard, type StoreInstall, type StoreReview, type YourApp } from '../store';
import { buy } from '../pay';
import type { Navigate } from './Shell';
import { TeamAppSheet } from './StoreTeam';
import { ContinueCompanies } from './Continue';
import { openOutside } from '../outside';

type ReasonId = (typeof safety.reasons)[number]['id'];
const outside = (url: string) => openOutside(url);

export function StoreAppPage({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const cost = useSay();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const id = chosenApp();
  const [a, setApp] = useState<AppView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ words: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [panel, setPanel] = useState<'review' | 'report' | null>(null);
  const [about, setAbout] = useState<StoreReview | null>(null);
  const [sure, setSure] = useState(false);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const load = useCallback(async () => {
    if (!id) return setError(w.t('store.gone'));
    const r = await session.api.get<{ app: AppView }>(`/v1/store/apps/${id}`);
    if (r.ok) {
      setApp(r.data.app);
      setError(null);
    } else setError(storeProblem(w, r));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const words = useShopWords(a && !a.mine ? `/v1/store/apps/${a.id}` : null, `${a?.version ?? 0}`);
  const day = (at: string) => w.date(at, { day: 'numeric', month: 'short', year: 'numeric' });
  const say = (words: string | null, good = true) => setNote(words ? { words, good } : null);
  const post = async (what: string, path: string, body: Record<string, unknown> = {}): Promise<boolean> => {
    setBusy(what);
    say(null);
    const r = await session.api.post(path, body);
    setBusy(null);
    if (!r.ok) say(r.code === 'ageCheckNeeded' ? w.t('store.ageFirst') : storeProblem(w, r), false);
    return r.ok;
  };
  const readyWords = (i: StoreInstall | null) => w.t(!a!.uses.length ? 'store.readyPlain' : i?.allowed.length ? 'store.ready' : 'store.readyNothing', { name: appName(a!) });
  const add = async (trial: boolean, from?: string) => {
    if (!(await post('add', from ? `/v1/store/teams/${from}/apps/${a!.id}/take` : `/v1/store/apps/${a!.id}/add`, trial ? { trial: true } : {}))) return;
    await load();
    // What it may use is asked straight after getting it, each thing on its own.
    if (a!.uses.length) setAsking(true);
    else say(readyWords(null));
  };
  const pay = async () => {
    if (!a) return;
    const how = await buy({ kind: 'app', id: a.id });
    if (how === 'closed') return;
    await load();
    if (how === 'waiting') return say(w.t('store.payWaiting'));
    if (a.uses.length) setAsking(true);
    else say(w.t('store.readyPlain', { name: appName(a) }));
  };
  const share = async (on: boolean) => {
    if (busy) return;
    setBusy('family');
    say(null);
    const r = await session.api.post<{ install: StoreInstall }>(`/v1/store/apps/${a!.id}/family`, { on });
    setBusy(null);
    if (r.ok) setApp({ ...a!, install: r.data.install });
    else say(storeProblem(w, r), false);
  };
  const open = async () => {
    if (!a) return;
    // Something new in a new version is asked about before it opens.
    if (a.install?.toAsk.length) return setAsking(true);
    if (a.kind === 'mini-app') return runApp(nav, a);
    void session.api.post(`/v1/store/apps/${a.id}/opened`);
    outside(`https://${a.site}`);
  };

  if (!a) return <Page testID="screen-discover.store-app"><Padded>{error ? <Banner tone="info" icon="offline" message={error} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="store-app-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const i = a.install;
  const has = Boolean(i) || a.mine;
  const mayOpen = has && a.running && (a.mine || Boolean(i?.mayUse));
  const offline = snap.connection === 'offline';
  const facts: [string, string][] = [
    [w.t('store.fact.lite'), w.t(a.lite ? 'store.yes' : 'store.liteNo')],
    [w.t('store.fact.offline'), w.t(`store.${a.offline}` as WordKey)],
    [w.t('store.fact.languages'), a.languages.map((l) => languageLabel(l, w.lang)).join(', ')],
    ...(a.bytes ? [[w.t('store.fact.size'), w.size(a.bytes)] as [string, string]] : []),
    ...(a.price !== null ? [[w.t('store.fact.price'), a.priceCountry ? w.t('market.priceHere', { country: w.country(a.priceCountry) }) : w.t('market.taxNote')] as [string, string]] : []),
    ...(a.family && a.price !== null ? [[w.t('store.fact.family'), w.t('store.family.fact')] as [string, string]] : []),
    [w.t('store.fact.age'), w.t('store.years', { n: w.number(a.age) })],
  ];
  return (
    <Page testID="screen-discover.store-app">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'center' }}>
            <AppIcon app={a} size={parts.store.iconLarge} />
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: space.xxs }}>
              <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto' } as object)}>{appName(a)}</Text>
              <Text variant="body.secondary" tone="secondary" {...({ dir: 'auto' } as object)}>{words.say(a.id, 'line', a.line)}</Text>
              <Text variant="body.secondary" testID="store-app-dev">{`${isolate(a.dev.name)}${a.dev.verified ? ` · ${w.t('store.verified')}` : ''}`}</Text>
              <Text variant="meta.footnote" tone="secondary" accessibilityLabel={`${starSpoken(w, a)}. ${kindWords(w, a.kind)}`} testID="store-app-stars">{`${starWords(w, a)} · ${kindWords(w, a.kind)}`}</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row' }}><MarketTag label={appPriceWords(w, cost, a)} free={a.price === null} testID="store-app-price" /></View>
          <View style={{ flexDirection: 'row' }}><ShopButton userId={a.dev.id} nav={nav} /></View>
          {a.offReason ? <Banner tone="warning" icon="block" message={w.t('store.off', { why: isolate(a.offReason) })} testID="store-app-off" /> : !a.running ? <Banner tone="info" icon="pause" message={w.t('store.notNow')} testID="store-app-not-now" /> : null}
          {i?.trialUntil ? <Text variant="body.secondary" testID="store-app-trial">{i.mayUse ? w.t('store.trialUntil', { day: day(i.trialUntil) }) : w.t('store.trialEnded')}</Text> : null}
          {a.notForWork.map((name) => <Banner key={name} tone="info" icon="block" message={w.t('store.team.notForWork', { business: isolate(name) })} testID="store-not-for-work" />)}
          {i?.team && i.mayUse ? <Text variant="body.secondary" testID="store-app-team">{w.t('store.team.has', { business: isolate(i.team) })}</Text> : i?.fromFamily ? <Text variant="body.secondary" testID="store-app-family">{w.t('store.family.has')}</Text> : familyEnded(a) ? <Banner tone="info" icon="lock" message={w.t('store.family.ended')} testID="store-family-ended" /> : null}
          {i?.ended ? <Banner tone="info" icon="lock" message={w.t('store.accessEnded', { days: w.number(yuhstoreRules.unusedAccessDays) })} testID="store-app-ended" /> : null}
          {mayOpen ? (
            <View style={{ gap: space.xs }}>
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon={a.kind === 'mini-app' ? 'play' : 'link'} label={a.kind === 'mini-app' ? w.t('store.open') : w.t('store.openSite', { site: isolate(a.site ?? '') })} onPress={() => void open()} testID="store-open" />
              {a.kind === 'connected-app' ? <Text variant="meta.footnote" tone="secondary">{w.t('store.opensSite')}</Text> : null}
            </View>
          ) : a.running && a.price === null ? (
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="add" label={w.t('store.getFree')} loading={busy === 'add'} onPress={() => void add(false)} testID="store-get" />
          ) : a.running && a.teamHas ? (
            <View style={{ gap: space.xs }}>
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="add" label={w.t('store.team.get', { business: isolate(a.teamHas.name) })} loading={busy === 'add'} onPress={() => void add(false, a.teamHas!.id)} testID="store-team-get" />
              <Text variant="meta.footnote" tone="secondary">{w.t('store.team.getHint')}</Text>
            </View>
          ) : a.running && a.familyHas ? (
            <View style={{ gap: space.xs }}>
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="add" label={w.t('store.family.get')} loading={busy === 'add'} onPress={() => void add(false)} testID="store-family-get" />
              <Text variant="meta.footnote" tone="secondary">{w.t('store.family.getHint')}</Text>
            </View>
          ) : a.running ? (
            <View style={{ gap: space.sm }}>
              {a.trialDays && !i?.trialUntil ? <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="add" label={w.tn('store.trialGo', a.trialDays)} loading={busy === 'add'} onPress={() => void add(true)} testID="store-trial" /> : null}
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant={a.trialDays && !i?.trialUntil ? 'secondary' : 'primary'} icon="wallet" label={w.t(a.monthly ? 'store.buyMonth' : 'store.buy', { price: cost(a.price!, a.currency) })} onPress={() => void pay()} testID="store-buy" />
              {a.monthly ? null : <AddToCart fullWidth kind="app" id={a.id} title={a.name} testID="store-cart" />}
            </View>
          ) : null}
          {has ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {i && a.uses.length ? <Button size="sm" variant="secondary" icon="safety" label={w.t('store.whatUses')} onPress={() => setAsking(true)} testID="store-manage" /> : null}
              {a.mine ? <Button size="sm" variant="secondary" icon="edit" label={w.t('store.editTitle')} onPress={() => openMade(nav, a.id)} testID="store-edit-mine" /> : null}
              {a.mine ? <BringButton kind="app" id={a.id} title={a.name} /> : null}
              {i?.orderId ? <Button size="sm" variant="secondary" label={w.t('market.seeOrder')} onPress={() => openOrder(nav, i.orderId!)} testID="store-order" /> : null}
            </View>
          ) : null}
          {a.teams.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {a.teams.map((t) => <Button key={t.id} size="sm" variant="secondary" icon="friends" label={a.teams.length > 1 ? w.t('store.team.for', { business: isolate(t.name) }) : w.t('store.team.choose')} onPress={() => setTeam(t)} testID={`store-team-${t.id}`} />)}
            </View>
          ) : null}
          {a.canShare ? <Check flush label={w.t('store.family.share')} hint={w.t('store.family.shareHint')} checked={Boolean(i?.shared)} onChange={(on) => void share(on)} testID="store-family-share" /> : null}
          {note ? <Banner tone={note.good ? 'success' : 'warning'} icon={note.good ? 'check' : 'failed'} message={note.words} testID="store-app-note" /> : null}
          <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="store-about">{isolate(words.say(a.id, 'about', a.about))}</Text>
          {a.whatsNew ? <Text variant="body.secondary" testID="store-new">{`${w.t('store.whatsNew')} · ${isolate(words.say(a.id, 'whatsNew', a.whatsNew))}`}</Text> : null}
          {words.line(a.id)}
          <View style={{ gap: space.xs }} testID="store-facts">
            {facts.map(([k, v]) => <Fact key={k} name={k} value={v} />)}
          </View>
          {a.pictures.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={w.t('store.field.pictures')} {...({ dataSet: { part: 'scroll-row' }, tabIndex: 0 } as object)} style={{ flexGrow: 0, marginHorizontal: -edge }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: edge }} testID="store-pictures">
              {a.pictures.map((p, n) => {
                const h = parts.store.picture;
                return (
                  <View key={p.id} accessible accessibilityRole="image" accessibilityLabel={w.t('market.pageOf', { n: w.number(n + 1), total: w.number(a.pictures.length) })} style={{ height: h, width: Math.min(300, Math.round((h * p.width) / p.height)), borderRadius: parts.store.iconRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
                    <PictureImage path={`/v1/store/apps/${a.id}/pictures/${p.id}?w=640`} />
                  </View>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      </Padded>
      <Section title={w.t('store.canUse')}>
        {a.uses.length ? a.uses.map((u) => <Row key={u} icon={i?.allowed.includes(u) ? 'check' : 'lock'} title={useWords(w, u)} detail={w.t(`store.useHint.${u}` as WordKey)} testID={`store-asks-${u}`} />) : <Row icon="safety" title={w.t('store.usesNothing')} testID="store-asks-nothing" />}
      </Section>
      <Padded>
        <View style={{ gap: space.sm }}>
          <Text variant="heading.card" accessibilityRole="header">{w.t('store.never')}</Text>
          <NeverUses />
        </View>
        <View style={{ gap: space.xs }} testID="store-privacy">
          <Text variant="heading.card" accessibilityRole="header">{w.t('store.privacy')}</Text>
          <Fact name={w.t('store.keeps')} value={isolate(words.say(a.id, 'keeps', a.keeps))} />
          <Fact name={w.t('store.sold')} value={w.t('store.neverWord')} />
        </View>
        <View style={{ gap: space.md }} testID="store-reviews">
          <Text variant="heading.card" accessibilityRole="header">{w.t('store.reviews')}</Text>
          {a.stars === null ? <Text variant="body.secondary" tone="secondary">{w.t('store.starsLater', { n: w.number(yuhstoreRules.starsFromReviews) })}</Text> : null}
          {a.canReview ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="edit" label={w.t('store.review')} onPress={() => { setAbout(null); setPanel('review'); }} testID="store-review" /></View> : null}
          {a.reviewList.length ? null : <Text variant="body.secondary" tone="secondary">{w.t('store.noReviews')}</Text>}
          {a.reviewList.map((r) => (
            <Card key={r.id} testID={`store-review-${r.id}`}>
              <View style={{ gap: space.xs }}>
                <Text variant="body.primary" color={colors.brand.text} accessibilityLabel={w.t('store.starWords', { n: w.number(r.stars) })}>{'★'.repeat(r.stars) + '☆'.repeat(5 - r.stars)}</Text>
                <Text variant="meta.footnote" tone="secondary">{[r.mine ? w.t('store.reviewYours') : null, usedWords(w, r.usedDays)].filter(Boolean).join(' · ')}</Text>
                {r.words ? <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(r.words)}</Text> : null}
                {r.reply ? (
                  <View style={{ borderStartWidth: 2, borderStartColor: colors.border.control, paddingStart: space.md, gap: space.xxs }}>
                    <Text variant="meta.footnote" tone="secondary">{w.t('store.replied', { name: isolate(a.dev.name) })}</Text>
                    <Text variant="body.secondary" {...({ dir: 'auto' } as object)}>{isolate(r.reply)}</Text>
                  </View>
                ) : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {r.mine ? (
                    <Button size="sm" variant="secondary" icon="delete" label={w.t('store.reviewDelete')} loading={busy === 'unreview'} onPress={() => { setBusy('unreview'); void session.api.del(`/v1/store/apps/${a.id}/review`).then(async (x) => { setBusy(null); say(x.ok ? w.t('store.reviewDeleted') : storeProblem(w, x), x.ok); await load(); }); }} testID="store-review-delete" />
                  ) : a.mine ? (
                    <>
                      {r.reply ? null : <Button size="sm" variant="secondary" icon="reply" label={w.t('store.reply')} onPress={() => { setAbout(r); setPanel('review'); }} testID={`store-reply-${r.id}`} />}
                      <Button size="sm" variant="secondary" icon="report" label={w.t('store.reviewReport')} onPress={() => { setAbout(r); setPanel('report'); }} testID={`store-review-report-${r.id}`} />
                    </>
                  ) : (
                    <Button size="sm" variant="secondary" icon="report" label={w.t('store.reviewReport')} onPress={() => { setAbout(r); setPanel('report'); }} testID={`store-review-report-${r.id}`} />
                  )}
                </View>
              </View>
            </Card>
          ))}
        </View>
        {a.refundUntil ? (
          <View style={{ gap: space.sm }} testID="store-refund">
            <Text variant="body.secondary">{w.t(sure ? 'store.askBackSure' : 'store.moneyBack', { day: day(a.refundUntil) })}</Text>
            <Button fullWidth variant={sure ? 'destructive' : 'secondary'} icon="undo" label={w.t('store.askBack')} loading={busy === 'refund'} onPress={() => (sure ? void post('refund', `/v1/store/apps/${a.id}/refund`).then(async (ok) => { setSure(false); await load(); if (ok) say(w.t('store.backAsked')); }) : setSure(true))} testID="store-refund-go" />
            {sure ? <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="store-refund-no" /> : null}
          </View>
        ) : null}
      </Padded>
      {a.mine ? null : <Section><Row danger action icon="report" title={w.t('store.report')} onPress={() => { setAbout(null); setPanel('report'); }} testID="store-report" /></Section>}
      {words.sheet(() => a.about)}
      {team ? <TeamAppSheet org={team} appId={a.id} nav={nav} onClose={() => { setTeam(null); void load(); }} /> : null}
      <UsesSheet app={asking ? a : null} first={!i || i.toAsk.length > 0} onClose={() => setAsking(false)} onDone={(install) => { setAsking(false); setApp({ ...a, install }); say(readyWords(install)); }} />
      <ReviewSheet app={a} reply={panel === 'review' ? about : null} open={panel === 'review'} onClose={() => setPanel(null)} onDone={(words) => { setPanel(null); say(words); void load(); }} />
      <ReportSheet open={panel === 'report'} title={w.t(about ? 'store.reviewReport' : 'store.report')} onClose={() => setPanel(null)} onSend={(reason) => void post('report', `/v1/store/apps/${a.id}/report`, { reason, ...(about ? { review: about.id } : {}) }).then((ok) => { setPanel(null); if (ok) say(w.t('store.reported')); })} />
    </Page>
  );
}

/** They had it through their family, and nobody shares it now. */
const familyEnded = (a: { price: number | null; mine: boolean; install: StoreInstall | null }) => a.price !== null && !a.mine && Boolean(a.install) && !a.install!.mayUse && !a.install!.orderId && !a.install!.trialUntil;

function Fact({ name, value }: { name: string; value: string }) {
  return (
    <View accessible style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
      <Text variant="body.secondary" style={{ fontWeight: '700' }}>{name}</Text>
      <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{value}</Text>
    </View>
  );
}

/** A review from someone who uses the app, or the developer's one reply to it. */
function ReviewSheet({ app, reply, open, onClose, onDone }: { app: AppView; reply: StoreReview | null; open: boolean; onClose: () => void; onDone: (words: string) => void }) {
  const { w, session } = useApp();
  const [stars, setStars] = useState<number | null>(null);
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setStars(null);
    setWords('');
    setProblem(null);
  }, [open]);
  const send = async () => {
    setBusy(true);
    const r = reply ? await session.api.post(`/v1/store/apps/${app.id}/reviews/${reply.id}/reply`, { words }) : await session.api.post(`/v1/store/apps/${app.id}/review`, { stars, words });
    setBusy(false);
    if (!r.ok) return setProblem(storeProblem(w, r));
    onDone(w.t(reply ? 'store.replySent' : 'store.reviewSent'));
  };
  return (
    <AppSheet open={open} title={w.t(reply ? 'store.reply' : 'store.review')} onClose={onClose} testID="store-review-sheet">
      <View style={{ gap: space.md }}>
        {reply ? <Text variant="body.secondary" tone="secondary">{isolate(reply.words)}</Text> : <StarRating value={stars} onChange={setStars} label={w.t('store.reviewHow')} words={[1, 2, 3, 4, 5].map((n) => w.t(`store.star.${n}` as WordKey)) as [string, string, string, string, string]} testID="store-review-stars" />}
        <TextField label={w.t(reply ? 'store.replyLabel' : 'store.reviewWords')} hint={w.t(reply ? 'store.replyHint' : 'store.reviewHint')} value={words} onChangeText={setWords} multiline counter maxLength={reply ? S.reviews.replyMax : S.reviews.wordsMax} error={problem ?? undefined} testID="store-review-words" />
        <Button fullWidth icon="send" label={w.t(reply ? 'store.replySend' : 'store.reviewSend')} needs={[reply ? needWords(w, words, {}, 2) : need(!!stars, w.t('need.stars'))]} loading={busy} onPress={() => void send()} testID="store-review-send" />
      </View>
    </AppSheet>
  );
}

export function ReportSheet({ open, title, onClose, onSend }: { open: boolean; title: string; onClose: () => void; onSend: (reason: ReasonId) => void }) {
  const { w } = useApp();
  const [reason, setReason] = useState<ReasonId | null>(null);
  useEffect(() => void (open && setReason(null)), [open]);
  return (
    <AppSheet open={open} title={title} onClose={onClose} testID="store-report-sheet">
      <View style={{ gap: space.md }}>
        <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="store-report-reason" flush />
        <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'store-report-reason' })]} onPress={() => onSend(reason!)} testID="store-report-send" />
      </View>
    </AppSheet>
  );
}

/** Settings › Connected apps: every app the person has, what each can use, and Remove. */
export function ConnectedApps({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { compact } = useSpacing();
  const [items, setItems] = useState<YourApp[] | null>(null);
  const [family, setFamily] = useState<StoreCard[]>([]);
  const [teams, setTeams] = useState<{ id: string; name: string; items: StoreCard[] }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState<YourApp | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ items: YourApp[]; family?: StoreCard[]; teams?: { id: string; name: string; items: StoreCard[] }[] }>('/v1/store/mine');
    if (!r.ok) return setProblem(storeProblem(w, r));
    setProblem(null);
    setItems(r.data.items);
    setFamily(r.data.family ?? []);
    setTeams(r.data.teams ?? []);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  const remove = async (a: YourApp) => {
    setBusy(true);
    const r = await session.api.post(`/v1/store/apps/${a.id}/remove`);
    setBusy(false);
    setRemoving(null);
    setNote(r.ok ? w.t('store.removed', { name: appName(a) }) : storeProblem(w, r));
    await load();
  };
  const now = Date.now();
  const days = w.number(yuhstoreRules.unusedAccessDays);
  const state = (a: YourApp): string | null => {
    const i = a.install;
    if (a.offReason) return w.t('store.off', { why: isolate(a.offReason) });
    if (!a.running) return w.t('store.notNow');
    if (i.ended) return w.t('store.accessEnded', { days });
    if (i.endsAt) return `${w.tn('store.notOpened', daysFrom(new Date(i.openedAt).getTime(), now))} ${w.tn('store.endsIn', daysFrom(now, new Date(i.endsAt).getTime()))}`;
    if (i.trialUntil) return i.mayUse ? w.t('store.trialUntil', { day: w.date(i.trialUntil, { day: 'numeric', month: 'short', year: 'numeric' }) }) : w.t('store.trialEnded');
    if (familyEnded(a)) return w.t('store.family.ended');
    if (i.team && i.mayUse) return w.t('store.team.has', { business: isolate(i.team) });
    if (i.fromFamily) return w.t('store.family.has');
    return null;
  };
  return (
    <Page testID="screen-settings.apps">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {items?.length ? <Text variant="body.secondary" tone="secondary">{w.t('store.connectedHint', { days })}</Text> : null}
          {note ? <Banner tone="info" icon="safety" message={note} testID="store-connected-note" /> : null}
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="store-connected-problem" /> : null}
          {!items && !problem ? <Skeleton shape="list" rows={3} /> : null}
          {/* Continue with YuhShi (M2): companies' apps and sites people signed in to, with Change and Disconnect. */}
          <ContinueCompanies />
          {items?.map((a) => {
            const said = state(a);
            const can = a.install.allowed;
            return (
              <Card key={a.id} testID={`store-connected-${a.id}`}>
                <View style={{ gap: space.md }}>
                  <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
                    {compact ? null : <AppIcon app={a} />}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text variant="heading.card" {...({ dir: 'auto' } as object)}>{appName(a)}</Text>
                      <Text variant="body.secondary" tone="secondary">{can.length ? w.t('store.canUseLine', { what: useList(w, can) }) : w.t('store.canUseNothing')}</Text>
                    </View>
                  </View>
                  {said ? <Banner tone={a.offReason || a.install.endsAt ? 'warning' : 'info'} icon={a.offReason ? 'block' : a.install.trialUntil ? 'timer' : a.install.mayUse && (a.install.fromFamily || a.install.team) ? 'friends' : 'lock'} message={said} testID={`store-state-${a.id}`} /> : null}
                  {removing === a.id ? (
                    <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
                      <Text variant="body.primary">{`${w.t('store.removeSure', { name: appName(a) })}${a.install.orderId ? ` ${w.t('store.removePaid')}` : ''}${a.install.shared ? ` ${w.t('store.family.removeShared')}` : ''}`}</Text>
                      <Button fullWidth variant="destructive" icon="delete" label={w.t('store.removeTitle')} accessibilityLabel={w.t('store.removeName', { name: a.name })} loading={busy} onPress={() => void remove(a)} testID={`store-remove-yes-${a.id}`} />
                      <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setRemoving(null)} testID={`store-remove-no-${a.id}`} />
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      <Button size="sm" label={w.t('store.open')} accessibilityLabel={`${w.t('store.open')}. ${a.name}`} onPress={() => (a.kind === 'mini-app' && a.running && a.install.mayUse && !a.install.toAsk.length ? runApp(nav, a) : openApp(nav, a.id))} testID={`store-connected-open-${a.id}`} />
                      {a.uses.length && a.running ? <Button size="sm" variant="secondary" icon="safety" label={w.t('store.whatUses')} accessibilityLabel={`${w.t('store.whatUses')}. ${a.name}`} onPress={() => setAsking(a)} testID={`store-connected-uses-${a.id}`} /> : null}
                      <Button size="sm" variant="secondary" icon="delete" label={w.t('store.removeTitle')} accessibilityLabel={w.t('store.removeName', { name: a.name })} onPress={() => { setNote(null); setRemoving(a.id); }} testID={`store-remove-${a.id}`} />
                    </View>
                  )}
                </View>
              </Card>
            );
          })}
        </View>
      </Padded>
      {teams.map((t) => (
        <Section key={t.id} title={w.t('store.team.from', { business: isolate(t.name) })}>
          {t.items.map((a) => <Row key={a.id} icon="friends" title={appName(a)} detail={a.line} onPress={() => openApp(nav, a.id)} testID={`store-offer-${a.id}`} />)}
        </Section>
      ))}
      {family.length ? (
        <Section title={w.t('store.family.title')}>
          {family.map((a) => <Row key={a.id} icon="friends" title={appName(a)} detail={a.line} onPress={() => openApp(nav, a.id)} testID={`store-family-${a.id}`} />)}
        </Section>
      ) : null}
      {items && !items.length && !family.length && !teams.length ? <EmptyState kind="first-use" icon="link" title={w.t('store.noneYours')} body={w.t('store.noneYoursBody')} action={{ label: w.t('store.browse'), onPress: () => nav.open('discover.market') }} testID="store-connected-none" /> : null}
      {/* Continue with YuhShi (M2): the way to a company's own apps, at app.yuhshi.com/developers/continue. */}
      <Section>
        <Row icon="link" title={w.t('continueDev.title')} onPress={() => nav.open('settings.developers')} testID="open-developers" />
      </Section>
      <UsesSheet app={asking} onClose={() => setAsking(null)} onDone={() => { setNote(w.t('store.changed', { name: appName(asking!) })); setAsking(null); void load(); }} />
    </Page>
  );
}

type Allow = { app: { id: string; name: string; line: string; keeps: string; icon: string | null; category: string }; want: AppUse[]; allowed: AppUse[]; has: boolean; free: boolean; site: string };
/** Sign in with YuhShi: a connected app asks, the person switches on what they want, and only then does it learn anything. */
export function StoreAllow({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const { compact } = useSpacing();
  const [ask] = useState(allowAsk);
  const [a, setA] = useState<Allow | null>(null);
  const [on, setOn] = useState<AppUse[]>([]);
  const [problem, setProblem] = useState<string | null>(ask ? null : w.t('store.allowBad'));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ask) return;
    void session.api.get<Allow>(`/v1/store/allow?${new URLSearchParams(ask)}`).then((r) => {
      if (!r.ok) return setProblem(storeProblem(w, r));
      setProblem(null);
      setA(r.data);
      setOn(r.data.allowed.filter((u) => r.data.want.includes(u)));
    });
  }, [ask, session, w]);
  const go = async () => {
    setBusy(true);
    const r = await session.api.post<{ to: string }>('/v1/store/allow', { ...ask, allow: on });
    setBusy(false);
    if (!r.ok) return setProblem(r.code === 'ageCheckNeeded' ? w.t('store.ageFirst') : storeProblem(w, r));
    forgetAsk();
    platform.location.open(r.data.to);
  };
  const no = () => {
    // The address was checked with the app before anything was shown, so going back to it is safe.
    const to = new URL(ask!.back);
    to.searchParams.set('error', 'access_denied');
    if (ask!.state) to.searchParams.set('state', ask!.state);
    forgetAsk();
    platform.location.open(to.toString());
  };
  const priced = a && !a.free && !a.has;
  return (
    <Page testID="screen-discover.store-allow">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="store-allow-problem" /> : null}
          {!a && !problem ? <Skeleton shape="record" /> : null}
          {a ? (
            <>
              <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
                {compact ? null : <AppIcon app={a.app} />}
                <Text variant="body.primary" style={{ flex: 1, minWidth: 0 }} testID="store-allow-intro">{w.t('store.allowIntro', { name: appName(a.app), site: isolate(a.site) })}</Text>
              </View>
              {priced ? (
                <>
                  <Banner tone="info" icon="wallet" message={w.t('store.allowPriced')} testID="store-allow-priced" />
                  <Button fullWidth label={w.t('store.seePage')} onPress={() => openApp(nav, a.app.id)} testID="store-allow-page" />
                </>
              ) : (
                <>
                  {a.want.length ? (
                    <View>
                      <Text variant="heading.card" accessibilityRole="header">{w.t('store.askTitle', { name: appName(a.app) })}</Text>
                      <Text variant="body.secondary" tone="secondary">{w.t('store.askHint')}</Text>
                      {a.want.map((u) => <UseSwitch key={u} use={u} on={on.includes(u)} onChange={(yes) => setOn((x) => (yes ? [...x, u] : x.filter((y) => y !== u)))} />)}
                    </View>
                  ) : null}
                  <Fact name={w.t('store.keeps')} value={isolate(a.app.keeps)} />
                  <Text variant="body.secondary">{w.t('store.neverShort')}</Text>
                  <Button fullWidth label={w.t('store.allowGo')} loading={busy} onPress={() => void go()} testID="store-allow-go" />
                </>
              )}
              <Button fullWidth variant="secondary" label={w.t('store.allowNo')} onPress={no} testID="store-allow-no" />
            </>
          ) : null}
        </View>
      </Padded>
    </Page>
  );
}
