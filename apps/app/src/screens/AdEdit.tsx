/**
 * Making an ad (registers/ads.v1.json; the approved boards): where it shows, what kind it is, what it says, who sees it,
 * what it may cost, and every check it has to pass. Sizes, lengths and lowest prices are set by the register. Once it was
 * sent, the last step says where it stands and what it brought.
 */
import { CouldntLoad, useLoaded } from '../components/CouldntLoad';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { languageCodes } from '@yuhshi/registers';
import type { WordKey } from '@yuhshi/i18n';
import { ads as R, missionFrom, adFormat, adGoals, adPlaces, formatsAt, formatsForGoal, highestCents, isAdFormat, lowestCents, paysFor, placesOf, topicsOf, type AdFormat, type AdGoal, type AdPay, type AdPlace, type AdThing } from '@yuhshi/registers/ads';
import { borderWidth, iconSize, parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Icon, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { adProblem, adsOrg, chosenAd, chosenSet, dayWords, keepAd, stateKey, usd, type AdSaid, type AdsHome, type AdView } from '../ads';
import { CardsEditor, Estimate, FormEditor, LeadsCard, PlaceResults, PlacesPreview, ShapesEditor, TestCard, WhereWhen } from '../components/AdEditParts';
import type { ApiResult } from '../api';
import { AdHead } from '../components/AdHead';
import { AdMark, AdWords } from '../components/AdSlot';
import { GlintPreview, PickCards, PlacePreview, Steps } from '../components/AdParts';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { languageLabel, languageOptions, placeOptions } from '../lists';
import { groupName } from '../market';
import { pickPicture } from '../pick-picture';
import { isolate } from '../text-breaks';
import { centsOf, plain } from './MarketSell';
import type { Navigate } from './Shell';

const STEPS = ['where', 'format', 'content', 'audience', 'budget', 'checks'] as const;
type Step = (typeof STEPS)[number];
type Thing = { kind: AdThing; id: string; title: string };
type Problem = { field?: string | undefined; message: string } | null;
const EVERY = '*';
const dayKey = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
/** The kinds of ad offered: those that fit the place (every kind for automatic places), the goal's first. */
const kinds = (goal: AdGoal | null, place: AdPlace | typeof EVERY | null): AdFormat[] => {
  const fit = (Object.keys(R.formats) as string[]).filter(isAdFormat).filter((x) => place === null || place === EVERY || formatsAt(place).includes(x));
  const first = goal ? formatsForGoal(goal).filter((x) => fit.includes(x)) : [];
  return [...first, ...fit.filter((x) => !first.includes(x))];
};

export function AdEdit({ nav }: { nav: Navigate }) {
  const { w, session, country } = useApp();
  const [org, setOrg] = useState(adsOrg);
  const [ad, setAd] = useState<AdView | null>(null);
  const [home, setHome] = useState<AdsHome | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<Step>('where');
  // Automatic places (EVERY) or one place to start from; the goal decides the kinds offered first (registers/ads.v1.json goals).
  const [place, setPlace] = useState<AdPlace | typeof EVERY | null>(null);
  const [goal, setGoal] = useState<AdGoal | null>(() => chosenSet()?.goal ?? null);
  const [format, setFormat] = useState<AdFormat | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [f, setF] = useState({ name: '', headline: '', words: '', link: '', lang: w.lang as string, search: '', bid: '', daily: '', tag: '', reward: '' });
  const fill = useCallback((a: AdView) => {
    setAd(a);
    setFormat(a.format);
    setPlace((p) => p ?? (a.places?.length === 1 ? (a.places[0] as AdPlace) : EVERY));
    if (a.campaign) setGoal(a.campaign.goal);
    setF({ name: a.name, headline: a.headline, words: a.words, link: a.link ?? '', lang: a.lang, search: a.searchWords.join(', '), bid: plain(w, a.bidCents), daily: plain(w, a.dailyCents), tag: a.tag ?? '', reward: a.reward });
  }, [w]);
  useEffect(() => {
    if (!org && !chosenAd()) return setLoading(false);
    void (async () => {
      const id = chosenAd();
      const a = id ? await session.api.get<{ ad: AdView }>(`/v1/ads/${id}`) : null;
      const of = org ?? (a?.ok ? a.data.ad.orgId : null);
      if (!of) {
        setProblem({ message: adProblem(w, a!) ?? w.t('ads.offline') });
        return setLoading(false);
      }
      setOrg(of);
      const h = await session.api.get<AdsHome>(`/v1/ads?org=${of}`);
      if (h.ok) setHome(h.data);
      else setProblem({ message: adProblem(w, h)! });
      if (a?.ok) {
        fill(a.data.ad);
        setStep(a.data.ad.state === 'draft' ? 'content' : 'checks');
      } else if (a) setProblem({ message: adProblem(w, a)! });
      setLoading(false);
    })();
    // Once, for the ad that was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  if (loading || !org || !home)
    return (
      <Page testID="screen-ads.edit">
        <Padded>{loading ? <Skeleton shape="record" /> : <Banner tone="info" icon="offline" message={problem?.message ?? w.t('ads.offline')} action={{ label: w.t('ads.title'), onPress: () => nav.open('ads.home') }} testID="ad-problem" />}</Padded>
      </Page>
    );

  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  const took = (r: ApiResult<{ ad: AdView }>): boolean => {
    if (!r.ok) return setProblem({ field: r.field, message: adProblem(w, r)! }), false;
    setProblem(null);
    fill(r.data.ad);
    return true;
  };
  const save = async (body: object): Promise<boolean> => took(await session.api.put<{ ad: AdView }>(`/v1/ads/${ad!.id}`, body));
  const run = async (what: string, go: () => Promise<unknown>) => {
    setBusy(what);
    await go();
    setBusy(null);
  };
  const go = (s: Step) => {
    setProblem(null);
    setStep(s);
  };
  const spec = format ? adFormat(format) : null;
  // Money typed in the reader's own way; an amount nobody can read is said at once.
  const amounts = (): { bidCents: number; dailyCents: number } | null => {
    const [bidCents, dailyCents] = [centsOf(f.bid), centsOf(f.daily)];
    if (bidCents === null) return setProblem({ field: 'bidCents', message: w.t('market.notAPrice') }), null;
    if (dailyCents === null) return setProblem({ field: 'dailyCents', message: w.t('market.notAPrice') }), null;
    return { bidCents, dailyCents };
  };
  const content = () => ({ name: f.name, ...(spec?.headline ? { headline: f.headline, words: f.words, lang: f.lang } : {}), ...(ad?.thing?.kind === 'link' ? { link: f.link } : {}), ...(spec?.tag ? { tag: f.tag, reward: f.reward } : {}), ...(spec?.searchWords ? { searchWords: f.search.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean) } : {}) });
  const next = () => (step === 'where' ? place && go('format') : step === 'audience' ? go('budget') : run('next', async () => {
      if (step === 'format') {
        if (!format) return;
        if (!ad || ad.format !== format) {
          // A campaign first (Facebook's structure): the one it was opened from, else a new one with the chosen goal.
          let set = ad?.setId ?? chosenSet()?.id ?? null;
          if (!set && goal) {
            const c = await session.api.post<{ id: string; set: string }>('/v1/ads/campaigns', { org, goal, name: w.t(`ads.format.${format}` as WordKey) });
            if (!c.ok) return setProblem({ message: adProblem(w, c)! });
            set = c.data.set;
          }
          const r = await session.api.post<{ ad: AdView }>('/v1/ads', { org, format, lang: w.lang, name: w.t(`ads.format.${format}` as WordKey), ...(set ? { set } : {}) });
          if (!took(r)) return;
          if (r.ok && place && place !== EVERY) took(await session.api.put<{ ad: AdView }>(`/v1/ads/${r.data.ad.id}`, { places: [place] }));
          // A new kind of ad starts afresh; the empty one before it isn't kept.
          if (ad?.state === 'draft') void session.api.del(`/v1/ads/${ad.id}`);
          if (r.ok) keepAd(r.data.ad.id);
        }
        return go('content');
      }
      if (step === 'content') return (await save(content())) && go('audience');
      if (step === 'budget') {
        const a = amounts();
        return a && (await save(a)) && go('checks');
      }
    }));
  const change = (body: object) => run('change', () => save(body));
  const send = () =>
    run('send', async () => {
      const r = await session.api.post<{ ad: AdView }>(`/v1/ads/${ad!.id}/send`, {});
      if (!took(r) && !r.ok && r.field) setStep(r.field === 'money' ? 'checks' : ['thing', 'headline', 'words', 'picture', 'video', 'tag', 'reward', 'subject', 'searchWords', 'cards', 'items', 'photos', 'form', 'privacy'].includes(r.field) ? 'content' : 'checks');
    });
  const picture = () =>
    run('picture', async () => {
      if (!(await save(content()))) return;
      const p = await pickPicture(spec!.shape === '16:9' ? 'thumbnailWide' : 'square', () => setProblem({ field: 'picture', message: w.t('comments.filesBlocked') }));
      if (!p) return;
      if (typeof p !== 'string') return setProblem({ field: 'picture', message: w.t('turn.photoWrongType') });
      const r = await session.api.post<{ status: string }>(`/v1/ads/${ad!.id}/picture`, { data: p });
      if (!r.ok) return setProblem({ field: 'picture', message: adProblem(w, r)! });
      took(await session.api.get<{ ad: AdView }>(`/v1/ads/${ad!.id}`));
      if (r.data.status === 'refused') setProblem({ field: 'picture', message: w.t('ads.why.picture') });
    });
  const at = STEPS.indexOf(step);
  const reach = ad ? STEPS.length - 1 : format ? 1 : 0;
  const nextWord: Partial<Record<Step, WordKey>> = { where: 'ads.next.format', format: 'ads.next.content', content: 'ads.next.audience', audience: 'ads.next.budget', budget: 'ads.next.checks' };

  return (
    <Page key={step === 'checks' ? `checks-${ad?.state ?? ''}` : step} testID="screen-ads.edit">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.md }}>
          <Steps label={w.t('ads.steps')} value={step} done={ad?.state === 'running' ? STEPS.length : at} reach={reach} onChange={go} steps={STEPS.map((s, i) => ({ value: s, label: w.t('ads.stepN', { n: w.number(i + 1), step: w.t(`ads.step.${s}`) }) }))} />
          <Text variant="heading.section" accessibilityRole="header" testID="ad-step-title">{w.t('ads.stepN', { n: w.number(at + 1), step: w.t(`ads.title.${step}`) })}</Text>
          {problem && (!problem.field || problem.field === 'money') ? <Banner tone="warning" icon="failed" message={problem.message} testID="ad-problem" /> : null}

          {step === 'where' ? (
            <View style={{ gap: space.lg }}>
              {!ad?.campaign && !chosenSet() ? (
                <View style={{ gap: space.sm }}>
                  <Text variant="heading.card" accessibilityRole="header">{w.t('ads.goalTitle')}</Text>
                  <PickCards<AdGoal> label={w.t('ads.goalTitle')} value={goal} onChange={(g) => {
                    setGoal(g);
                    if (format && !kinds(g, place).includes(format)) setFormat(null);
                  }} options={adGoals.map((g) => ({ value: g, label: w.t(`ads.goal.${g}` as WordKey), hint: w.t(`ads.goalHint.${g}` as WordKey) }))} testID="ad-goal" />
                </View>
              ) : null}
              <View style={{ gap: space.sm }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t('ads.title.where')}</Text>
                <PickCards<AdPlace | typeof EVERY> label={w.t('ads.title.where')} value={place} onChange={(p) => {
                  setPlace(p);
                  if (!format || !kinds(goal, p).includes(format)) setFormat(kinds(goal, p)[0] ?? null);
                }} options={[{ value: EVERY, label: w.t('ads.placesAuto'), hint: w.t('ads.placesAutoHint') }, ...adPlaces.map((p) => ({ value: p, label: w.t(`ads.place.${p}`), hint: w.t(`ads.placeHint.${p}`) }))]} testID="ad-place" />
              </View>
            </View>
          ) : null}

          {step === 'format' && place ? (
            <View style={{ gap: space.md }}>
              <Text variant="body.secondary" tone="secondary">{place === EVERY ? w.t('ads.fitEverywhere') : w.t('ads.fitThere', { place: w.t(`ads.place.${place}`) })}</Text>
              <PickCards<AdFormat> label={w.t('ads.title.format')} value={format} onChange={setFormat} options={kinds(goal, place).map((x) => ({ value: x, label: w.t(`ads.format.${x}`), hint: `${goal && formatsForGoal(goal).includes(x) ? `${w.t('ads.forGoal')} · ` : ''}${w.t(`ads.formatHint.${x}`, { shape: isolate(adFormat(x).shape) })}` }))} testID="ad-format" />
              {format && place !== EVERY ? (
                <>
                  <Text variant="heading.card" accessibilityRole="header">{w.t('ads.previewWhere')}</Text>
                  <Card>
                    <View style={{ gap: space.md }}>
                      <PlacePreview place={place} format={format} />
                      <Text variant="body.secondary" tone="secondary">{w.t('ads.setForYou')}</Text>
                    </View>
                  </Card>
                </>
              ) : null}
            </View>
          ) : null}

          {step === 'content' && ad ? (
            <Content ad={ad} f={f} set={(x) => setF((o) => ({ ...o, ...x }))} err={err} busy={busy} orgId={org} business={home.name} onChoose={(body) => change({ ...content(), ...body })} onPicture={() => void picture()} onAd={fill} onProblem={(m) => setProblem(m ? { field: 'picture', message: m } : null)} nav={nav} />
          ) : null}
          {step === 'audience' && ad ? (
            <View style={{ gap: space.lg }}>
              <Audience ad={ad} onChange={change} error={problem?.field ? problem.message : null} />
              <WhereWhen ad={ad} onChange={change} />
              <Estimate ad={ad} />
            </View>
          ) : null}
          {step === 'budget' && ad ? <Budget ad={ad} f={f} set={(x) => setF((o) => ({ ...o, ...x }))} err={err} least={home.leastDaily} left={home.money.leftCents} onChange={change} country={country} /> : null}
          {step === 'checks' && ad ? <Checks ad={ad} onFix={go} onOpen={(a) => { fill(a); setStep(a.state === 'draft' ? 'content' : 'checks'); }} /> : null}

          {step !== 'checks' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {at > 0 ? <Button variant="secondary" label={w.t('ads.back1')} onPress={() => go(STEPS[at - 1]!)} testID="ad-back" /> : null}
              <Button label={w.t(nextWord[step]!)} loading={busy === 'next'} disabled={step === 'where' ? !place : step === 'format' ? !format : false} onPress={() => void next()} testID="ad-next" />
            </View>
          ) : ad ? (
            <View style={{ gap: space.sm }}>
              {ad.state === 'draft' || ad.state === 'fix' || ad.state === 'declined' || ad.state === 'ended' ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button variant="secondary" label={w.t('ads.backToContent')} onPress={() => go('content')} testID="ad-to-content" />
                  <Button label={w.t(ad.state === 'draft' ? 'ads.checkAndRun' : 'ads.sendAgain')} loading={busy === 'send'} disabled={ad.missing.length > 0} onPress={() => void send()} testID="ad-send" />
                </View>
              ) : null}
              <View>
                {ad.state === 'running' ? <Row icon={ad.paused ? 'play' : 'pause'} action title={w.t(ad.paused ? 'ads.goOn' : 'ads.pause')} onPress={() => void run('pause', async () => took(await session.api.post<{ ad: AdView }>(`/v1/ads/${ad.id}/pause`, { on: !ad.paused })))} testID="ad-pause" /> : null}
                <Row icon="delete" danger action title={w.t('ads.delete')} onPress={() => setSure(true)} testID="ad-delete" />
              </View>
            </View>
          ) : null}
        </View>
      </Padded>
      <AppSheet open={sure} title={w.t('ads.delete')} onClose={() => setSure(false)} testID="ad-delete-sheet" footer={
        <View style={{ gap: space.sm }}>
          <Button fullWidth variant="destructive" loading={busy === 'delete'} label={w.t('ads.delete')} onPress={() => void run('delete', async () => {
            const r = await session.api.del(`/v1/ads/${ad!.id}`);
            setSure(false);
            if (r.ok) nav.back();
            else setProblem({ message: adProblem(w, r)! });
          })} testID="ad-delete-yes" />
          <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="ad-delete-no" />
        </View>
      }>
        <Text variant="body.primary">{w.t('ads.deleteSure')}</Text>
      </AppSheet>
    </Page>
  );
}

type Fields = { name: string; headline: string; words: string; link: string; lang: string; search: string; bid: string; daily: string; tag: string; reward: string };
type Err = (k: string) => { error?: string };

function Content({ ad, f, set, err, busy, orgId, business, onChoose, onPicture, onAd, onProblem, nav }: { ad: AdView; f: Fields; set: (x: Partial<Fields>) => void; err: Err; busy: string | null; orgId: string; business: string; onChoose: (body: object) => void; onPicture: () => void; onAd: (a: AdView) => void; onProblem: (m: string | null) => void; nav: Navigate }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const spec = adFormat(ad.format);
  const { data: things, failed: noThings, again: readThings } = useLoaded(useCallback(() => session.api.get<{ things: Thing[] }>(`/v1/ads/things?org=${orgId}`), [orgId, session]), (d) => d.things);
  const [linking, setLinking] = useState(ad.thing?.kind === 'link');
  const { data: videos, failed: noVideos, again: readVideos } = useLoaded(useMemo(() => (spec.video ? () => session.api.get<{ videos: Array<{ id: string; title: string; seconds: number }> }>(`/v1/ads/videos?org=${orgId}&format=${ad.format}`) : null), [orgId, session, spec.video, ad.format]), (d) => d.videos);
  const mine = things?.filter((t) => spec.things.includes(t.kind)) ?? null;
  const LINK = 'link|';
  const chosen = linking ? LINK : ad.thing?.id ? `${ad.thing.kind}|${ad.thing.id}` : null;
  const bad = (k: string) => (err(k).error ? <Text variant="meta.footnote" color={colors.state.error.text} accessibilityRole="alert">{err(k).error}</Text> : null);
  return (
    <View style={{ gap: space.lg }}>
      <TextField label={w.t('ads.f.name')} hint={w.t('ads.f.nameHint')} value={f.name} onChangeText={(name) => set({ name })} maxLength={R.limits.nameMax} {...err('name')} testID="ad-name" />
      {spec.things.length && !['shop', 'form', 'talk'].includes(spec.things[0]!) ? <View style={{ gap: space.sm }}>
        {noThings ? <CouldntLoad onRetry={readThings} testID="ad-things-problem" /> : null}
        <Text variant="label.control" aria-hidden>{w.t(spec.own ? 'ads.f.promote' : 'ads.f.opens')}</Text>
        {mine === null ? noThings ? null : <Skeleton shape="list" rows={1} /> : !mine.length && spec.own ? (
          <Text variant="body.primary" testID="ad-nothing">{w.t(`ads.nothing.${ad.format}` as WordKey)}</Text>
        ) : (
          <Choice flush label={w.t(spec.own ? 'ads.f.promote' : 'ads.f.opens')} layout="menu" value={chosen} onChange={(v) => {
            if (v === LINK) return setLinking(true);
            setLinking(false);
            const [kind, id] = v.split('|');
            onChoose({ link: undefined, thing: { kind, id } });
          }} options={[...mine.map((t) => ({ value: `${t.kind}|${t.id}`, label: isolate(t.title || w.t('learn.untitled')), hint: w.t(`ads.thing.${t.kind}`) })), ...(spec.things.includes('link') ? [{ value: LINK, label: w.t('ads.thing.link') }] : [])]} testID="ad-thing" />
        )}
        {linking ? <TextField label={w.t('ads.f.link')} hint={w.t('ads.f.linkHint')} value={f.link} onChangeText={(link) => set({ link })} onBlur={() => f.link.trim() && f.link !== ad.link && onChoose({ link: f.link.trim() })} autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url" {...err('link')} testID="ad-link" /> : null}
        {bad('thing')}
      </View> : null}
      {spec.headline ? (
        <>
          <TextField label={w.t(spec.tag ? 'ads.f.missionTitle' : 'ads.f.headline')} value={f.headline} onChangeText={(headline) => set({ headline })} maxLength={spec.headline} counter {...err('headline')} testID="ad-headline" />
          <TextField label={w.t(spec.tag ? 'ads.f.missionWhat' : 'ads.f.words')} value={f.words} onChangeText={(words) => set({ words })} maxLength={spec.text!} counter multiline {...err('words')} testID="ad-words" />
          <View style={{ gap: space.sm }}>
            <Text variant="label.control" aria-hidden>{w.t('ads.f.lang')}</Text>
            <Choice flush label={w.t('ads.f.lang')} layout="menu" value={f.lang} onChange={(lang) => set({ lang })} first={[w.lang]} options={languageOptions(w.lang)} search={{ label: w.t('ads.f.lang'), empty: (query) => w.t('country.noResults', { query }) }} testID="ad-lang" />
          </View>
        </>
      ) : null}
      {ad.format === 'shop' ? <Text variant="body.secondary" tone="secondary" testID="ad-shop-note">{w.t('ads.shopNote')}</Text> : null}
      {ad.format === 'message' ? <Text variant="body.secondary" tone="secondary" testID="ad-message-note">{w.t('ads.messageNote')}</Text> : null}
      {spec.button ? (
        <View style={{ gap: space.sm }}>
          <Text variant="label.control" aria-hidden>{w.t('ads.f.button')}</Text>
          <Choice flush label={w.t('ads.f.button')} layout="menu" value={ad.button ?? null} onChange={(button) => onChoose({ button })} options={(R.buttons as string[]).map((b) => ({ value: b, label: w.t(`ads.button.${b}` as WordKey) }))} testID="ad-button-choose" />
        </View>
      ) : null}
      {spec.cards || spec.items || spec.photos ? <CardsEditor ad={ad} things={things} onAd={onAd} /> : null}
      {spec.form ? <FormEditor ad={ad} onChange={onChoose} err={err} /> : null}
      {spec.tag ? (
        <>
          <TextField label={w.t('ads.f.tag')} hint={w.t('ads.f.tagHint')} value={f.tag} onChangeText={(tag) => set({ tag })} maxLength={spec.tag} {...err('tag')} testID="ad-tag" />
          <TextField label={w.t('ads.f.reward')} hint={w.t('ads.f.rewardHint')} value={f.reward} onChangeText={(reward) => set({ reward })} maxLength={spec.reward!} counter {...err('reward')} testID="ad-reward-words" />
        </>
      ) : null}
      {spec.searchWords ? <TextField label={w.t('ads.f.keywords')} hint={w.t('ads.f.keywordsHint', { n: w.number(spec.searchWords) })} value={f.search} onChangeText={(search) => set({ search })} maxLength={spec.searchWords * (R.limits.searchWordMax + 2)} {...err('searchWords')} testID="ad-search-words" /> : null}
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" aria-hidden>{w.t('ads.f.subject')}</Text>
        <Choice flush label={w.t('ads.f.subject')} layout="menu" value={ad.subject} onChange={(subject) => onChoose({ subject })} options={R.subjects.map((s) => ({ value: s, label: w.t(`ads.subject.${s}` as WordKey) }))} testID="ad-subject" />
        <Text variant="meta.footnote" tone="secondary">{w.t('ads.notAllowed')}</Text>
        {bad('subject')}
      </View>
      {spec.video ? (
        <View style={{ gap: space.sm }}>
          <Text variant="label.control" aria-hidden>{w.t('ads.f.video')}</Text>
          {noVideos ? <CouldntLoad onRetry={readVideos} testID="ad-videos-problem" /> : videos === null ? <Skeleton shape="list" rows={1} /> : !videos.length && !ad.video ? <Text variant="body.primary" testID="ad-no-video">{w.t(ad.format === 'glint' ? 'ads.noVideoUpright' : 'ads.noVideoWide', { min: w.number(R.video.minSeconds), max: w.number(R.video.maxSeconds) })}</Text> : (
            <Choice flush label={w.t('ads.f.video')} layout="menu" value={ad.video?.id ?? (spec.video === 'optional' ? EVERY : null)} first={[EVERY]} onChange={(v) => onChoose({ video: v === EVERY ? null : v })} options={[...(spec.video === 'optional' ? [{ value: EVERY, label: w.t('ads.photoInstead') }] : []), ...videos.map((v) => ({ value: v.id, label: isolate(v.title || w.t('search.video')), hint: w.tn('ads.seconds', v.seconds, { count: w.number(v.seconds) }) }))]} testID="ad-video-choose" />
          )}
          <Text variant="meta.footnote" tone="secondary">{w.t('ads.videoHint', { min: w.number(R.video.minSeconds), max: w.number(R.video.maxSeconds) })}</Text>
          {bad('video')}
        </View>
      ) : null}
      {spec.headline ? (
        <View style={{ gap: space.sm }}>
          {spec.video === 'needed' || ad.video || spec.cards || spec.photos ? null : spec.shapes ? <ShapesEditor ad={ad} onAd={onAd} onProblem={onProblem} /> : <><View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="photo" label={w.t(ad.picture ? 'ads.changePicture' : 'ads.addPicture')} loading={busy === 'picture'} onPress={onPicture} testID="ad-picture-choose" /></View>
          <Text variant="meta.footnote" tone="secondary">{w.t('ads.pictureHint', { shape: isolate(spec.shape), n: w.number(R.picture.minWidth) })}</Text></>}
          {bad('picture')}
          <Text variant="heading.card" accessibilityRole="header">{w.t('ads.preview')}</Text>
          {['photo', 'video', 'carousel', 'collection', 'slideshow', 'lead', 'message', 'yarn', 'instream'].includes(ad.format) ? <PlacesPreview ad={ad} business={business} words={{ headline: f.headline, words: f.words, lang: f.lang }} nav={nav} /> : <Card testID="ad-preview">
            {ad.format === 'glint' ? <GlintPreview video={ad.video?.id ?? null} by={business} headline={f.headline} words={f.words} open={ad.thing?.kind ?? 'link'} /> : <View style={{ gap: space.sm }}>
              <AdHead mark={<AdMark />} by={business}>
              <AdWords video={ad.video?.id ?? null} ad={{ by: business, headline: f.headline, words: f.words, host: null, lang: f.lang }} picture={ad.picture ? `/v1/ads/${ad.id}/picture?w=720&v=${ad.picture}` : null} wide={ad.format === 'window'} />
              </AdHead>
              {spec.reward && f.reward ? <Text variant="body.secondary">{w.t('ads.reward', { reward: isolate(f.reward) })}</Text> : null}
            </View>}
          </Card>}
        </View>
      ) : null}
    </View>
  );
}

/** Several of a long list: chosen from a menu, shown as buttons that take them out again. */
export function Many({ label, all, every, value, options, search, onChange, testID }: { label: string; all: string; every?: string; value: string[]; options: Array<{ value: string; label: string; keywords?: string }>; search?: string; onChange: (v: string[]) => void; testID: string }) {
  const { w } = useApp();
  const name = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label.control" aria-hidden>{label}</Text>
      <Choice flush label={value.length ? w.t('ads.addMore') : all} layout="menu" value={null} onChange={(v) => onChange(v === EVERY ? [] : [...value, v])} first={[EVERY]} options={[...(value.length ? [{ value: EVERY, label: every ?? all }] : []), ...options.filter((o) => !value.includes(o.value))]} {...(search ? { search: { label: search, empty: (query: string) => w.t('country.noResults', { query }) } } : {})} testID={testID} />
      {value.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {value.map((v) => <Button key={v} size="sm" variant="secondary" icon="close" label={name(v)} accessibilityLabel={w.t('market.removeName', { name: name(v) })} onPress={() => onChange(value.filter((x) => x !== v))} testID={`${testID}-${v}`} />)}
        </View>
      ) : null}
    </View>
  );
}

/** A YuhTopic's words by the place it comes from: kinds of ad that show in many places (photo, carousel and the rest) take the topics of each. */
const topicWords = (w: ReturnType<typeof useApp>['w'], f: AdFormat, t: string) => {
  const from = f === 'listing' ? 'market' : f === 'event' ? 'events' : f === 'post' ? 'kin' : f === 'lesson' ? 'learn' : (placesOf(f).find((p) => (R.places[p].topics as string[] | undefined)?.includes(t)) ?? 'learn');
  return from === 'market' ? groupName(w, t) : from === 'events' ? w.t(`events.topic.${t}` as WordKey) : from === 'kin' || from === 'space' ? w.t(`interest.${t}` as WordKey) : w.t(`learn.subject.${t}` as WordKey);
};

function Audience({ ad, onChange, error }: { ad: AdView; onChange: (body: object) => void; error: string | null }) {
  const { w } = useApp();
  const topics = [...new Set(topicsOf(ad.format))];
  return (
    <View style={{ gap: space.lg }}>
      <Text variant="body.primary">{w.t('ads.whoSeesBody')}</Text>
      <Many label={w.t(ad.format === 'window' ? 'ads.a.pages' : 'ads.a.countries')} all={w.t(ad.format === 'window' ? 'ads.a.everyPage' : 'ads.a.everywhere')} value={ad.countries} onChange={(countries) => onChange({ countries })} options={placeOptions(w, w.lang)} search={w.t('country.search')} testID="ad-countries" />
      <Many label={w.t('ads.a.languages')} all={w.t('ads.a.everyLanguage')} value={ad.languages} onChange={(languages) => onChange({ languages })} options={languageCodes.length ? languageOptions(w.lang).map((o) => ({ value: o.value, label: languageLabel(o.value, w.lang) })) : []} search={w.t('ads.a.languages')} testID="ad-languages" />
      {topics.length ? <Many label={w.t('ads.a.topics')} all={w.t('ads.a.everyTopic')} value={ad.topics} onChange={(t) => onChange({ topics: t })} options={topics.map((t) => ({ value: t, label: topicWords(w, ad.format, t) }))} testID="ad-topics" /> : <Text variant="body.secondary" tone="secondary">{w.t(ad.format === 'search' ? 'ads.a.searchNote' : 'ads.a.noTopic')}</Text>}
      {error ? <Banner tone="warning" icon="failed" message={error} testID="ad-audience-problem" /> : null}
    </View>
  );
}

function Budget({ ad, f, set, err, least, left, onChange, country }: { ad: AdView; f: Fields; set: (x: Partial<Fields>) => void; err: Err; least: number; left: number; onChange: (body: object) => void; country: string | null }) {
  const { w } = useApp();
  // A local pack (registers/ads.v1.json local): your own country, the least a day, for 7 days.
  const localPack = () => {
    if (!country) return;
    const end = dayKey(R.local.days - 1);
    set({ daily: plain(w, least) });
    onChange({ countries: [country], dailyCents: least, startsOn: dayKey(0), endsOn: end });
  };
  const bid = centsOf(f.bid) ?? 0;
  const daily = centsOf(f.daily) ?? 0;
  const most = bid ? Math.floor(ad.payBy === 'views' ? (daily / bid) * 1000 : daily / bid) : 0;
  const days = Array.from({ length: R.limits.aheadDays + 1 }, (_, i) => dayKey(i));
  const option = (d: string, i: number) => ({ value: d, label: i === 0 ? w.t('events.today') : dayWords(w, d) });
  return (
    <View style={{ gap: space.lg }}>
      {ad.payBy !== 'done' && country ? (
        <Card testID="ad-local-pack">
          <View style={{ gap: space.sm }}>
            <Text variant="heading.card">{w.t('ads.localPack')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.localPackHint')}</Text>
            <View><Button size="sm" variant="secondary" label={w.t('ads.localPack')} onPress={localPack} testID="ad-local-pack-use" /></View>
          </View>
        </Card>
      ) : null}
      {ad.payBy === 'done' ? <Text variant="body.primary" testID="ad-done-price">{w.t('ads.b.done', { price: usd(w, lowestCents('done')), from: usd(w, missionFrom) })}</Text> : <>
      <Text variant="label.control" aria-hidden>{w.t('ads.b.pay')}</Text>
      <PickCards<AdPay> label={w.t('ads.b.pay')} value={ad.payBy} onChange={(payBy) => {
        set({ bid: plain(w, lowestCents(payBy)) });
        onChange({ payBy, bidCents: lowestCents(payBy), ...(centsOf(f.daily) !== null ? { dailyCents: centsOf(f.daily) } : {}) });
      }} options={paysFor(ad.format, ad.campaign?.goal ?? null).map((p) => ({ value: p, label: w.t(`ads.b.${p}` as WordKey), hint: w.t(`ads.b.${p}Hint` as WordKey) }))} testID="ad-pay" />
      <TextField label={w.t(ad.payBy === 'views' ? 'ads.b.bidViews' : ad.payBy === 'leads' ? 'ads.b.bidLeads' : ad.payBy === 'messages' ? 'ads.b.bidMessages' : 'ads.b.bidClicks')} hint={w.t('ads.b.bidHint', { low: usd(w, lowestCents(ad.payBy)), high: usd(w, highestCents(ad.payBy)) })} value={f.bid} onChangeText={(t) => set({ bid: t })} keyboardType="decimal-pad" maxLength={8} {...err('bidCents')} testID="ad-bid" />
      </>}
      <TextField label={w.t('ads.b.daily')} hint={w.t('ads.b.dailyHint', { low: usd(w, least) })} value={f.daily} onChangeText={(t) => set({ daily: t })} keyboardType="decimal-pad" maxLength={8} {...err('dailyCents')} testID="ad-daily" />
      {most > 0 ? <Text variant="body.primary" testID="ad-most">{w.tn(ad.payBy === 'views' ? 'ads.b.mostViews' : ad.payBy === 'done' ? 'ads.b.mostDone' : ad.payBy === 'leads' ? 'ads.b.mostLeads' : ad.payBy === 'messages' ? 'ads.b.mostMessages' : 'ads.b.mostTaps', most, { count: w.number(most) })}</Text> : null}
      {ad.campaign?.dailyCents ? <Text variant="body.secondary" tone="secondary" testID="ad-campaign-budget">{w.t('ads.b.campaignShared', { price: usd(w, ad.campaign.dailyCents) })}</Text> : null}
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" aria-hidden>{w.t('ads.b.start')}</Text>
        <Choice flush label={w.t('ads.b.start')} layout="menu" order={{ fixed: 'dates' }} value={ad.startsOn} onChange={(startsOn) => onChange({ startsOn, ...(ad.endsOn && ad.endsOn < startsOn ? { endsOn: null } : {}) })} options={[...(days.includes(ad.startsOn) ? [] : [{ value: ad.startsOn, label: dayWords(w, ad.startsOn) }]), ...days.map(option)]} testID="ad-start" />
      </View>
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" aria-hidden>{w.t('ads.b.end')}</Text>
        <Choice flush label={w.t('ads.b.end')} layout="menu" order={{ fixed: 'dates' }} value={ad.endsOn ?? EVERY} onChange={(d) => onChange({ endsOn: d === EVERY ? null : d })} options={[{ value: EVERY, label: w.t('ads.b.noEnd') }, ...days.filter((d) => d >= ad.startsOn).map(option)]} testID="ad-end" />
      </View>
      <Text variant="body.secondary" tone="secondary">{w.t(left ? 'ads.b.left' : 'ads.b.none', { price: usd(w, left) })}</Text>
    </View>
  );
}

const STEP_OF: Record<string, Step> = { words: 'content', scams: 'content', landing: 'content', claims: 'content', sizes: 'content', countries: 'audience', audience: 'audience' };

function Checks({ ad, onFix, onOpen }: { ad: AdView; onFix: (s: Step) => void; onOpen: (a: AdView) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const fixes = ad.checks.filter((c) => c.state === 'fix').length;
  const today = dayKey(0);
  const say = (c: AdSaid): string => (c.why ? w.t(`ads.why.${c.why}` as WordKey, { said: isolate(c.why === 'closed' && c.said ? c.said.split(',').map((x) => (x.length === 2 ? w.country(x) : x)).join(', ') : (c.said ?? '')) }) : w.t(`ads.fine.${c.id}` as WordKey));
  const tone = ad.state === 'running' ? 'success' : ad.state === 'fix' || ad.state === 'declined' ? 'warning' : 'info';
  return (
    <View style={{ gap: space.lg }}>
      <Card testID="ad-state">
        <View style={{ gap: space.xs }}>
          <Text variant="heading.card" accessibilityRole="header">{ad.state === 'fix' ? w.tn('ads.needs', fixes, { count: w.number(fixes) }) : w.t(stateKey(ad, today))}</Text>
          <Text variant="body.primary">{ad.missing.length ? w.t('ads.stillMissing', { what: ad.missing.map((m) => w.t(`ads.miss.${m}` as WordKey)).join(', ') }) : ad.state === 'declined' ? w.t(`ads.reason.${ad.reason ?? 'misleading'}` as WordKey) : ad.state === 'ended' && ad.reason === 'gone' ? w.t('ads.endedGone') : w.t(`ads.stateSays.${ad.state === 'running' && ad.paused ? 'paused' : ad.state}` as WordKey)}</Text>
          {ad.note ? <Banner tone={tone} icon="text" message={isolate(ad.note)} testID="ad-note" /> : null}
        </View>
      </Card>
      {ad.checks.length ? (
        <Card testID="ad-checks">
          <View>
            {ad.checks.map((c, i) => {
              const mark = c.state === 'ok' ? colors.state.success.text : c.state === 'fix' ? colors.state.error.text : colors.text.secondary;
              return (
                <View key={c.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'center', paddingVertical: space.md, borderTopWidth: i ? borderWidth.hairline : 0, borderTopColor: colors.border.subtle }} testID={`ad-check-${c.id}`}>
                  <View style={{ width: parts.ads.check, height: parts.ads.check, borderRadius: radius.full, backgroundColor: c.state === 'ok' ? parts.ads.doneWash : c.state === 'fix' ? parts.ads.wrongWash : colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={c.state === 'ok' ? 'check' : c.state === 'fix' ? 'failed' : 'pending'} size={iconSize.xs} color={mark} />
                  </View>
                  <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xxs }}>
                    <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t(`ads.check.${c.id}` as WordKey)}</Text>
                    <Text variant="body.secondary" tone="secondary">{say(c)}</Text>
                  </View>
                  {c.state === 'fix' ? <Button size="sm" variant="secondary" label={w.t('ads.fix')} accessibilityLabel={`${w.t('ads.fix')}: ${w.t(`ads.check.${c.id}` as WordKey)}`} onPress={() => onFix(STEP_OF[c.id] ?? 'content')} testID={`ad-fix-${c.id}`} /> : null}
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}
      {ad.results.views ? (
        <Card testID="ad-results">
          <View style={{ gap: space.xs }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('ads.col.results')}</Text>
            {([...(ad.payBy === 'done' ? [[w.t('ads.finished'), w.number(ad.results.done)] as const] : []), ...(adFormat(ad.format).form ? [[w.t('ads.r.leads'), w.number(ad.results.leads ?? 0)] as const] : []), ...(ad.format === 'message' || ad.results.messages ? [[w.t('ads.r.messages'), w.number(ad.results.messages ?? 0)] as const] : []), ...(ad.thing?.kind === 'app' ? [[w.t('ads.r.installs'), w.number(ad.results.installs ?? 0)] as const] : []), ...(ad.results.saves === undefined ? [] : [[w.t('ads.r.saves'), ad.results.saves === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(ad.results.saves)] as const]), [w.t('ads.viewsWord'), w.number(ad.results.views)], [w.t('ads.reached'), ad.results.reached === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(ad.results.reached)], [w.t('ads.clicks'), w.number(ad.results.clicks)], ...(ad.results.sales === undefined ? [] : [[w.t('ads.r.sales'), ad.results.sales === null ? w.t('ads.r.salesFew') : w.number(ad.results.sales)] as const]), [w.t('ads.spent'), usd(w, ad.results.spentCents)], [w.t('ads.spentToday'), usd(w, ad.results.todayCents)]] as const).map(([k, v]) => (
              <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                <Text variant="body.primary" tone="secondary">{k}</Text>
                <Text variant="body.primary" style={{ fontWeight: '700' }}>{v}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
      {ad.results.views ? <Text variant="meta.footnote" tone="secondary">{w.t('ads.r.salesHint')}</Text> : null}
      <PlaceResults ad={ad} />
      {adFormat(ad.format).form && (ad.state === 'running' || ad.state === 'ended') ? <LeadsCard ad={ad} /> : null}
      {ad.state !== 'draft' && ad.format !== 'mission' && ad.format !== 'today' && ad.format !== 'letter' ? <TestCard ad={ad} onOpen={onOpen} /> : null}
      {ad.state === 'running' || ad.state === 'ended' ? <Asks ad={ad} /> : null}
    </View>
  );
}

/** Questions people asked from this ad: the words only, never who; an answer reaches them as a notice. */
function Asks({ ad }: { ad: AdView }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  type Ask = { id: string; words: string; lang: string; answer: string | null; askedAt: string };
  const { data: asks, failed, again: load } = useLoaded(useCallback(() => session.api.get<{ asks: Ask[] }>(`/v1/ads/${ad.id}/asks`), [session, ad.id]), (d) => d.asks);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const answer = async (k: Ask) => {
    setBusy(k.id);
    const r = await session.api.post(`/v1/ads/${ad.id}/asks/${k.id}`, { answer: draft[k.id] ?? '' });
    setBusy(null);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
    setProblem(null);
    load();
  };
  return (
    <Card testID="ad-asks">
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.asks')}</Text>
        {asks ? <Text variant="body.secondary" tone="secondary">{w.t(asks.length ? 'ads.asksHint' : 'ads.asksNone')}</Text> : null}
        {failed ? <CouldntLoad onRetry={load} testID="ad-asks-no-load" /> : asks === null ? <Skeleton shape="list" rows={2} /> : null}
        {(asks ?? []).map((k, i) => (
          <View key={k.id} style={{ gap: space.xs, paddingTop: space.sm, borderTopWidth: i ? borderWidth.hairline : 0, borderTopColor: colors.border.subtle }} testID={`ad-ask-${k.id}`}>
            <Text variant="body.primary" {...({ dir: 'auto', lang: k.lang } as object)}>{k.words}</Text>
            {k.answer ? (
              <Text variant="body.secondary" tone="secondary" {...({ dir: 'auto' } as object)}>{`${w.t('ads.answered')}: ${k.answer}`}</Text>
            ) : (
              <>
                <TextField label={w.t('ads.answer')} value={draft[k.id] ?? ''} onChangeText={(t) => setDraft((d) => ({ ...d, [k.id]: t }))} multiline maxLength={R.ask.answerMax} testID={`ad-answer-${k.id}`} />
                <View><Button size="sm" label={w.t('ads.answerSend')} disabled={!(draft[k.id] ?? '').trim()} loading={busy === k.id} onPress={() => void answer(k)} testID={`ad-answer-send-${k.id}`} /></View>
              </>
            )}
          </View>
        ))}
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-asks-problem" /> : null}
      </View>
    </Card>
  );
}
