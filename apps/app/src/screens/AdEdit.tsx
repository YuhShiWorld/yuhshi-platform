/**
 * Making an ad (registers/ads.v1.json; the approved boards): where it shows, what kind it is, what it says, who sees it,
 * what it may cost, and every check it has to pass. Sizes, lengths and lowest prices are set by the register. Once it was
 * sent, the last step says where it stands and what it brought.
 */
import { CouldntLoad, useLoaded } from '../components/CouldntLoad';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { languageCodes } from '@yuhshi/registers';
import type { WordKey } from '@yuhshi/i18n';
import { ads as R, missionFrom, adFormat, adGoals, adStarts, adPlaces, formatsAt, formatsForGoal, isAdFormat, lowestCents, paysFor, placesOf, topicsOf, type AdFormat, type AdGoal, type AdPay, type AdPlace, type AdThing } from '@yuhshi/registers/ads';
import { borderWidth, iconSize, parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, FoldField, Icon, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { adProblem, adsOrg, chosenAd, chosenSet, keepAd, practising, stateKey, usd, type AdSaid, type AdsHome, type AdView } from '../ads';
import { CardsEditor, FormEditor, LeadsCard, PlaceResults, PlacesPreview, ShapesEditor, TestCard } from '../components/AdEditParts';
import { amountsStartAgain, bringsWords, LearnAgain, StillLearning, Waiting, wayOf, WayToPay, WhatIsLeft } from '../components/AdMoney';
import { CutVideo, MoreOptions, PairResults, Sentence, useDrafts } from '../components/AdMore';
import { AdWhere } from '../components/AdWhere';
import type { ApiResult } from '../api';
import { HowItGoes } from '../components/AdRunning';
import { AdResults, countHint, WorkedBefore } from '../components/AdResults';
import { AnswerResults } from '../components/AdExtra';
import { AdHead } from '../components/AdHead';
import { AdMark, AdWords } from '../components/AdSlot';
import { GlintPreview, PickCards, PlacePreview, Steps } from '../components/AdParts';
import { DayField } from '../components/DayField';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { languageLabel, languageOptions, placeOptions } from '../lists';
import { groupName } from '../market';
import { pickPicture } from '../pick-picture';
import { isolate } from '../text-breaks';
import { centsOf, plain } from '../money-field';
import type { Navigate } from './Shell';
import { need, needChoice, needWords } from '../needs';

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
  const [start, setStart] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [over, setOver] = useState<Partial<AdView>>({});
  const waiting = useRef<Partial<AdView> | null>(null);
  const flying = useRef<Promise<boolean> | null>(null);
  const freshWords = useDrafts(ad, home?.name ?? '');
  const [f, setF] = useState({ name: '', headline: '', words: '', link: '', lang: w.lang as string, search: '', bid: '', target: '', daily: '', tag: '', reward: '' });
  const fill = useCallback((a: AdView) => {
    setAd(a);
    setFormat(a.format);
    setPlace((p) => p ?? (a.places?.length === 1 ? (a.places[0] as AdPlace) : EVERY));
    if (a.campaign) setGoal(a.campaign.goal);
    setF({ name: a.name, headline: a.headline, words: a.words, link: a.link ?? '', lang: a.lang, search: a.searchWords.join(', '), bid: plain(w, a.later?.bidCents ?? a.bidCents), target: a.targetCents ? plain(w, a.later?.targetCents ?? a.targetCents) : '', daily: plain(w, a.later?.dailyCents ?? a.dailyCents), tag: a.tag ?? '', reward: a.reward });
  }, [w]);
  useEffect(() => {
    // Automatic places from the start: one place is a choice, never a must.
    if (!chosenAd()) setPlace((p) => p ?? EVERY);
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
        setStep(a.data.ad.state === 'draft' && !a.data.ad.ready && a.data.ad.may !== 'look' ? 'content' : 'checks');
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
  const amounts = (): object | null => {
    const way = ad ? wayOf(ad) : 'cap';
    const one = way === 'cap' ? (['bidCents', f.bid] as const) : way === 'target' ? (['targetCents', f.target] as const) : null;
    const [n, dailyCents] = [one && centsOf(one[1]), centsOf(f.daily)];
    if (one && n === null) return setProblem({ field: one[0], message: w.t('market.notAPrice') }), null;
    if (dailyCents === null) return setProblem({ field: 'dailyCents', message: w.t('market.notAPrice') }), null;
    return { ...(one ? { [one[0]]: n } : {}), dailyCents };
  };
  const content = () => ({ ...(spec?.headline ? { headline: f.headline, words: f.words, lang: f.lang } : {}), ...(ad?.thing?.kind === 'link' ? { link: f.link } : {}), ...(spec?.tag ? { tag: f.tag, reward: f.reward } : {}), ...(spec?.searchWords ? { searchWords: f.search.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean) } : {}) });
  const next = () => (step === 'where' ? place && (setFormat((x) => x ?? kinds(goal, place)[0] ?? null), go('format')) : run('next', async () => {
      if (step === 'audience') return (flying.current ? await flying.current : true) && go('budget');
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
          const r = await session.api.post<{ ad: AdView }>('/v1/ads', { ...(practising() || ad?.practice ? { practice: true } : {}), org, format, lang: w.lang, name: w.t(`ads.format.${format}` as WordKey), ...(set ? { set } : {}) });
          if (!took(r)) return;
          // A ready start fills in its button and subject; everything can be changed.
          const from = adStarts.find((x) => x.id === start && x.format === format);
          if (r.ok && from) took(await session.api.put<{ ad: AdView }>(`/v1/ads/${r.data.ad.id}`, { subject: from.subject, ...(from.button ? { button: from.button } : {}) }));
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
  // Where and when: every choice shows at once and is sent in order, one at a time; of quick changes only the last is sent,
  // so an older answer can never come back over a newer choice.
  const pump = async (): Promise<boolean> => {
    let last: ApiResult<{ ad: AdView }> | null = null;
    while (waiting.current) {
      const body = waiting.current;
      waiting.current = null;
      last = await session.api.put<{ ad: AdView }>(`/v1/ads/${ad!.id}`, body);
      if (!last.ok) waiting.current = null;
    }
    flying.current = null;
    setOver({});
    return last ? took(last) : true;
  };
  const moveWhere = (body: Partial<AdView>) => {
    setOver((o) => ({ ...o, ...body }));
    waiting.current = { ...waiting.current, ...body };
    flying.current ??= pump();
  };
  const send = () =>
    run('send', async () => {
      const r = await session.api.post<{ ad: AdView }>(`/v1/ads/${ad!.id}/send`, {});
      if (!took(r) && !r.ok && r.field) setStep(r.field === 'money' ? 'checks' : ['thing', 'headline', 'words', 'picture', 'video', 'tag', 'reward', 'subject', 'searchWords', 'cards', 'items', 'photos', 'form', 'privacy'].includes(r.field) ? 'content' : 'checks');
    });
  // Corrected and sent again in one go: what is typed here is saved, then the ad goes through its checks.
  const sendAgain = () => run('again', async () => {
    const body = step === 'content' ? content() : step === 'budget' ? amounts() : {};
    if (!body || (flying.current && !(await flying.current)) || !(await save(body))) return;
    const r = await session.api.post<{ ad: AdView }>(`/v1/ads/${ad!.id}/send`, {});
    if (took(r)) setStep('checks');
  });
  // A tired ad: a copy with new words to test beside it, for the person to read, change and send.
  const fresh = () => run('fresh', async () => {
    const r = await session.api.post<{ ad: AdView }>(`/v1/ads/${ad!.id}/test`, { keep: true });
    if (!took(r) || !r.ok) return;
    if (adFormat(r.data.ad.format).headline) took(await session.api.put<{ ad: AdView }>(`/v1/ads/${r.data.ad.id}`, { ...freshWords(), lang: w.lang }));
    keepAd(r.data.ad.id);
    setStep('content');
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
  const looks = ad?.may === 'look';
  const makes = ad?.may === 'make';
  const at = STEPS.indexOf(step);
  const reach = ad ? STEPS.length - 1 : format ? 1 : 0;
  const nextWord: Partial<Record<Step, WordKey>> = { where: 'ads.next.format', format: 'ads.next.content', content: 'ads.next.audience', audience: 'ads.next.budget', budget: 'ads.next.checks' };

  return (
    <Page key={step === 'checks' ? `checks-${ad?.state ?? ''}` : step} testID="screen-ads.edit">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.md }}>
          {looks ? null : <Steps label={w.t('ads.steps')} value={step} done={ad?.state === 'running' ? STEPS.length : at} reach={reach} onChange={go} steps={STEPS.map((s, i) => ({ value: s, label: w.t('ads.stepN', { n: w.number(i + 1), step: w.t(`ads.step.${s}`) }) }))} />}
          {looks ? <Text variant="heading.section" accessibilityRole="header">{isolate(ad!.name)}</Text> : <Text variant="heading.section" accessibilityRole="header" testID="ad-step-title">{w.t('ads.stepN', { n: w.number(at + 1), step: w.t(`ads.title.${step}`) })}</Text>}
          {ad?.practice || (!ad && practising()) ? <Banner tone="info" icon="learn" message={w.t('ads.run.practiceSays')} testID="ad-practice" /> : null}
          {problem && (!problem.field || problem.field === 'money') ? <Banner tone="warning" icon="failed" message={problem.message} testID="ad-problem" /> : null}

          {step === 'where' ? (
            <View style={{ gap: space.lg }}>
              {!ad && !chosenSet() ? (
                <View style={{ gap: space.sm }}>
                  <Text variant="heading.card" accessibilityRole="header">{w.t('ads.start.title')}</Text>
                  <Choice flush label={w.t('ads.start.pick')} layout="menu" value={start} onChange={(id) => {
                    const s = adStarts.find((x) => x.id === id)!;
                    setStart(id);
                    setGoal(s.goal);
                    setPlace(EVERY);
                    setFormat(s.format);
                  }} options={adStarts.map((s) => ({ value: s.id, label: w.t(`ads.start.${s.id}` as WordKey) }))} testID="ad-start-from" />
                </View>
              ) : null}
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

          {ad && (step === 'content' || step === 'audience') ? <LearnAgain ad={ad} why={step === 'content' ? 'content' : 'where'} /> : null}
          {step === 'content' && ad ? (
            <Content ad={ad} f={f} set={(x) => setF((o) => ({ ...o, ...x }))} err={err} busy={busy} orgId={org} business={home.name} onSave={(b) => save({ ...content(), ...b })} onChoose={(body) => change({ ...content(), ...body })} onPicture={() => void picture()} onAd={fill} onProblem={(m) => setProblem(m ? { field: 'picture', message: m } : null)} nav={nav} />
          ) : null}
          {step === 'audience' && ad ? (
            <AdWhere ad={ad} over={over} onChange={moveWhere} onAd={(a) => { setOver({}); fill(a); }} error={problem?.field ? problem.message : null} />
          ) : null}
          {ad && (step === 'budget' || step === 'checks') ? <Waiting ad={ad} busy={busy !== null} onChange={(b) => void change(b)} /> : null}
          {step === 'budget' && ad ? <Budget ad={ad} f={f} set={(x) => setF((o) => ({ ...o, ...x }))} err={err} least={home.leastDaily} left={home.money.leftCents} onChange={change} country={country} /> : null}
          {step === 'checks' && ad ? <Checks ad={ad} fresh={looks || makes ? null : () => void fresh()} freshBusy={busy === 'fresh'} busy={busy === 'change'} err={err} onChange={(b) => void change(b)} onFix={go} onOpen={(a) => { fill(a); setStep(a.state === 'draft' ? 'content' : 'checks'); }} /> : null}

          {step !== 'checks' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {at > 0 ? <Button variant="secondary" label={w.t('ads.back1')} onPress={() => go(STEPS[at - 1]!)} testID="ad-back" /> : null}
              {/* Sent before: corrected here and sent again in one go; the steps above lead anywhere else. */}
              {ad?.sent && ['draft', 'fix', 'declined'].includes(ad.state) && (step === 'content' || step === 'audience' || step === 'budget') ? <Button label={w.t(makes && !ad.practice ? 'ads.run.finish' : 'ads.run.saveSend')} loading={busy === 'again'} onPress={() => void sendAgain()} testID="ad-save-send" /> : <Button label={w.t(nextWord[step]!)} loading={busy === 'next'} needs={[step === 'where' && needChoice(w, place), step === 'format' && needChoice(w, format)]} onPress={() => void next()} testID="ad-next" />}
            </View>
          ) : ad && !looks ? (
            <View style={{ gap: space.sm }}>
              {ad.practice && ad.state === 'running' ? <View style={{ alignItems: 'flex-start' }}><Button label={w.t('ads.run.real')} loading={busy === 'real'} onPress={() => void run('real', async () => { if (took(await session.api.post<{ ad: AdView }>(`/v1/ads/${ad.id}/real`, {}))) setStep('content'); })} testID="ad-real" /></View> : null}
              {ad.state === 'draft' || ad.state === 'fix' || ad.state === 'declined' || ad.state === 'ended' ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button variant="secondary" label={w.t('ads.backToContent')} onPress={() => go('content')} testID="ad-to-content" />
                  {makes && ad.ready ? null : <Button label={w.t(makes && !ad.practice ? 'ads.run.finish' : ad.practice ? 'ads.run.try' : ad.state === 'draft' ? 'ads.checkAndRun' : 'ads.sendAgain')} loading={busy === 'send'} needs={[need(!ad.missing.length, w.t('ads.stillMissing', { what: ad.missing.map((m) => w.t(`ads.miss.${m}` as WordKey)).join(', ') }))]} onPress={() => void send()} testID="ad-send" />}
                </View>
              ) : null}
              <View>
                {ad.state === 'running' && !ad.practice && !makes ? <Row icon={ad.paused ? 'play' : 'pause'} action title={w.t(ad.paused ? 'ads.goOn' : 'ads.pause')} onPress={() => void run('pause', async () => took(await session.api.post<{ ad: AdView }>(`/v1/ads/${ad.id}/pause`, { on: !ad.paused })))} testID="ad-pause" /> : null}
                {makes && ['running', 'team', 'checking'].includes(ad.state) && !ad.practice ? null : <Row icon="delete" danger action title={w.t('ads.delete')} onPress={() => setSure(true)} testID="ad-delete" />}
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

type Fields = { name: string; headline: string; words: string; link: string; lang: string; search: string; bid: string; target: string; daily: string; tag: string; reward: string };
type Err = (k: string) => { error?: string };

function Content({ ad, f, set, err, busy, orgId, business, onSave, onChoose, onPicture, onAd, onProblem, nav }: { ad: AdView; f: Fields; set: (x: Partial<Fields>) => void; err: Err; busy: string | null; orgId: string; business: string; /** Saves with what is typed, and says whether it went. */ onSave: (body: object) => Promise<boolean>; onChoose: (body: object) => void; onPicture: () => void; onAd: (a: AdView) => void; onProblem: (m: string | null) => void; nav: Navigate }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const spec = adFormat(ad.format);
  const drafts = useDrafts(ad, business);
  const { data: things, failed: noThings, again: readThings } = useLoaded(useCallback(() => session.api.get<{ things: Thing[] }>(`/v1/ads/things?org=${orgId}`), [orgId, session]), (d) => d.things);
  const [linking, setLinking] = useState(ad.thing?.kind === 'link');
  const { data: videos, failed: noVideos, again: readVideos } = useLoaded(useMemo(() => (spec.video ? () => session.api.get<{ videos: Array<{ id: string; title: string; seconds: number; /** The creator who lent it. */ by?: string | null }> }>(`/v1/ads/videos?org=${orgId}&format=${ad.format}`) : null), [orgId, session, spec.video, ad.format]), (d) => d.videos);
  const mine = things?.filter((t) => spec.things.includes(t.kind)) ?? null;
  const LINK = 'link|';
  const chosen = linking ? LINK : ad.thing?.id ? `${ad.thing.kind}|${ad.thing.id}` : null;
  const bad = (k: string) => (err(k).error ? <Text variant="meta.footnote" color={colors.state.error.text} accessibilityRole="alert">{err(k).error}</Text> : null);
  return (
    <View style={{ gap: space.lg }}>
      {ad.state === 'draft' && !ad.sent ? <WorkedBefore orgId={orgId} format={ad.format} /> : null}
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
          {spec.tag ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="edit" label={w.t('ads.draft.title')} onPress={() => set({ ...drafts(), lang: w.lang })} testID="ad-draft" /></View>}
        </>
      ) : null}
      {ad.format === 'shop' ? <Text variant="body.secondary" tone="secondary" testID="ad-shop-note">{w.t('ads.shopNote')}</Text> : null}
      {ad.format === 'message' ? <Text variant="body.secondary" tone="secondary" testID="ad-message-note">{w.t('ads.messageNote')}</Text> : null}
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
          {noVideos ? <CouldntLoad onRetry={readVideos} testID="ad-videos-problem" /> : videos === null ? <Skeleton shape="list" rows={1} /> : !videos.length && !ad.video ? <Text variant="body.primary" testID="ad-no-video">{w.t(ad.format === 'glint' ? 'ads.noVideoUpright' : 'ads.noVideoWide', { min: w.number(R.video.minSeconds), max: w.number(R.cut.longest) })}</Text> : (
            <Choice flush label={w.t('ads.f.video')} layout="menu" value={ad.video?.id ?? (spec.video === 'optional' ? EVERY : null)} first={[EVERY]} onChange={(v) => onChoose({ video: v === EVERY ? null : v })} options={[...(spec.video === 'optional' ? [{ value: EVERY, label: w.t('ads.photoInstead') }] : []), ...videos.map((v) => ({ value: v.id, label: isolate(v.title || w.t('search.video')), hint: [v.by ? isolate(`@${v.by}`) : null, w.tn('ads.seconds', v.seconds, { count: w.number(v.seconds) })].filter(Boolean).join(' · ') }))]} testID="ad-video-choose" />
          )}
          <Text variant="meta.footnote" tone="secondary">{w.t('ads.videoHint', { min: w.number(R.video.minSeconds), max: w.number(R.video.maxSeconds) })}</Text>
          {ad.video ? <CutVideo ad={ad} onCut={(cut) => onChoose({ cut })} /> : null}
          {bad('video')}{bad('cut')}
        </View>
      ) : null}
      {spec.headline ? (
        <View style={{ gap: space.sm }}>
          {spec.video === 'needed' || ad.video || spec.cards || spec.photos ? null : spec.shapes ? <ShapesEditor ad={ad} onAd={onAd} onProblem={onProblem} /> : <><View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="photo" label={w.t(ad.picture ? 'ads.changePicture' : 'ads.addPicture')} loading={busy === 'picture'} onPress={onPicture} testID="ad-picture-choose" /></View>
          <Text variant="meta.footnote" tone="secondary">{w.t('ads.pictureHint', { shape: isolate(spec.shape), n: w.number(R.picture.minWidth) })}</Text></>}
          {bad('picture')}
          <MoreOptions ad={ad} lang={f.lang} onLang={(lang) => set({ lang })} save={(b) => onSave(b)} err={err} />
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
      ) : <MoreOptions ad={ad} lang={f.lang} onLang={(lang) => set({ lang })} save={(b) => onSave(b)} err={err} />}
    </View>
  );
}

export { Many } from '../components/AdWhere';

function Budget({ ad, f, set, err, least, left, onChange, country }: { ad: AdView; f: Fields; set: (x: Partial<Fields>) => void; err: Err; least: number; left: number; onChange: (body: object) => void; country: string | null }) {
  const { w } = useApp();
  // A local pack (registers/ads.v1.json local): your own country, the least a day, for 7 days.
  const localPack = () => {
    if (!country) return;
    const end = dayKey(R.local.days - 1);
    set({ daily: plain(w, least) });
    onChange({ countries: [country], dailyCents: least, startsOn: dayKey(0), endsOn: end });
  };
  const daily = centsOf(f.daily) ?? 0;
  const way = wayOf(ad);
  const brings = bringsWords(w, ad, { bid: centsOf(f.bid) ?? 0, target: centsOf(f.target) ?? 0, daily });
  const typedDaily = centsOf(f.daily) !== null ? { dailyCents: centsOf(f.daily) } : {};
  const [paying, setPaying] = useState(false);
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <TextField label={w.t('ads.b.daily')} hint={w.t('ads.b.dailyHint', { low: usd(w, least) })} value={f.daily} onChangeText={(t) => set({ daily: t })} keyboardType="decimal-pad" maxLength={8} {...err('dailyCents')} testID="ad-daily" />
        {brings ? <Text variant="body.primary" testID="ad-most">{brings}</Text> : null}
        {ad.campaign?.dailyCents ? <Text variant="body.secondary" tone="secondary" testID="ad-campaign-budget">{w.t('ads.b.campaignShared', { price: usd(w, ad.campaign.dailyCents) })}</Text> : null}
        <Text variant="body.secondary" tone="secondary">{w.t(left ? 'ads.b.left' : 'ads.b.none', { price: usd(w, left) })}</Text>
        {ad.payBy !== 'done' && country ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('ads.localPack')} accessibilityLabel={`${w.t('ads.localPack')}. ${w.t('ads.localPackHint')}`} onPress={localPack} testID="ad-local-pack-use" /></View> : null}
      </View>
      {amountsStartAgain(ad, { bid: centsOf(f.bid), target: centsOf(f.target), daily: centsOf(f.daily) }) ? <LearnAgain ad={ad} why="amount" /> : null}
      <DayField today={dayKey(0)} fields={[
        { label: w.t('ads.b.start'), value: ad.startsOn, onChange: (startsOn) => onChange({ startsOn, ...(ad.endsOn && ad.endsOn < startsOn ? { endsOn: null } : {}) }), min: dayKey(0), max: dayKey(R.limits.aheadDays), testID: 'ad-start' },
        { label: w.t('ads.b.end'), value: ad.endsOn, onChange: (endsOn) => onChange({ endsOn }), min: ad.startsOn > dayKey(0) ? ad.startsOn : dayKey(0), max: dayKey(R.limits.aheadDays), none: { label: w.t('ads.b.noEnd'), onPress: () => onChange({ endsOn: null }) }, testID: 'ad-end' },
      ]} />
      {ad.payBy === 'done' ? <Text variant="body.primary" testID="ad-done-price">{w.t('ads.b.done', { price: usd(w, lowestCents('done')), from: usd(w, missionFrom) })}</Text> : (
        <FoldField label={w.t('ads.way.title')} text={`${w.t(`ads.b.${ad.payBy}` as WordKey)} · ${w.t(`ads.way.${way}` as WordKey)}`} open={paying} onPress={() => setPaying(!paying)} testID="ad-how" />
      )}
      {ad.payBy !== 'done' && (paying || !!err('bidCents').error || !!err('targetCents').error) ? (
        <View style={{ gap: space.md }}>
          {paysFor(ad.format, ad.campaign?.goal ?? null).length > 1 ? <View style={{ gap: space.sm }}>
            <Text variant="label.control" aria-hidden>{w.t('ads.b.pay')}</Text>
            <PickCards<AdPay> label={w.t('ads.b.pay')} value={ad.payBy} onChange={(payBy) => {
              const targetCents = Math.max(centsOf(f.target) ?? 0, lowestCents(payBy));
              set({ bid: plain(w, lowestCents(payBy)) });
              onChange({ payBy, ...(way === 'cap' ? { bidCents: lowestCents(payBy) } : way === 'target' ? { targetCents } : {}), ...typedDaily });
            }} options={paysFor(ad.format, ad.campaign?.goal ?? null).map((p) => ({ value: p, label: w.t(`ads.b.${p}` as WordKey), hint: w.t(`ads.b.${p}Hint` as WordKey) }))} testID="ad-pay" />
          </View> : null}
          <WayToPay ad={ad} bid={f.bid} target={f.target} daily={daily} err={err} onBid={(t) => set({ bid: t })} onTarget={(t) => set({ target: t })} onWay={(bidWay) =>
            onChange({ bidWay, ...(bidWay === 'cap' ? { bidCents: ad.bidCents } : bidWay === 'target' ? { targetCents: Math.max(centsOf(f.target) ?? 0, ad.payBy === 'views' || ad.payBy === 'clicks' ? ad.bidCents : lowestCents(ad.payBy)) } : {}), ...typedDaily })} />
        </View>
      ) : null}
    </View>
  );
}

const STEP_OF: Record<string, Step> = { words: 'content', scams: 'content', landing: 'content', claims: 'content', sizes: 'content', countries: 'audience', audience: 'audience' };

function Checks({ ad, fresh, freshBusy, busy, err, onChange, onFix, onOpen }: { ad: AdView; /** A fresh version of a tired ad, for those who may. */ fresh: (() => void) | null; freshBusy: boolean; busy: boolean; err: Err; onChange: (body: object) => void; onFix: (s: Step) => void; onOpen: (a: AdView) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const fixes = ad.checks.filter((c) => c.state === 'fix').length;
  // Passed checks are one line; only what needs something is opened out.
  const [all, setAll] = useState(false);
  const today = dayKey(0);
  const say = (c: AdSaid): string => (c.why ? w.t(`ads.why.${c.why}${c.why.startsWith('takenOut') && !c.said ? 'Thing' : ''}` as WordKey, { said: isolate(c.why === 'closed' && c.said ? c.said.split(',').map((x) => (x.length === 2 ? w.country(x) : x)).join(', ') : (c.said ?? '')) }) : w.t(`ads.fine.${c.id}` as WordKey));
  const tone = ad.state === 'running' ? 'success' : ad.state === 'fix' || ad.state === 'declined' ? 'warning' : 'info';
  return (
    <View style={{ gap: space.lg }}>
      <Card testID="ad-state">
        <View style={{ gap: space.xs }}>
          <Text variant="heading.card" accessibilityRole="header">{ad.state === 'fix' ? w.tn('ads.needs', fixes, { count: w.number(fixes) }) : w.t(stateKey(ad, today))}</Text>
          <Text variant="body.primary">{ad.missing.length ? w.t('ads.stillMissing', { what: ad.missing.map((m) => w.t(`ads.miss.${m}` as WordKey)).join(', ') }) : ad.state === 'declined' ? w.t(`ads.reason.${ad.reason ?? 'misleading'}` as WordKey) : ad.state === 'ended' && (ad.reason === 'gone' || ad.reason === 'rights' || ad.reason === 'yes') ? w.t(ad.reason === 'gone' ? 'ads.endedGone' : ad.reason === 'yes' ? 'ads.endedYes' : 'ads.endedRights') : ad.soldOut ? w.t('ads.soldOut') : ad.ready ? w.t(ad.may === 'make' ? 'ads.run.readyMade' : 'ads.run.readySend') : ad.practice && ad.state === 'running' ? w.t('ads.run.practiced') : w.t(`ads.stateSays.${ad.state === 'running' && ad.paused ? 'paused' : ad.state}` as WordKey)}</Text>
          <StillLearning ad={ad} />
          {ad.note ? <Banner tone={tone} icon="text" message={isolate(ad.note)} testID="ad-note" /> : null}
        </View>
      </Card>
      <HowItGoes ad={ad} onFresh={fresh} busy={freshBusy} />
      {!ad.missing.length && ad.state !== 'running' && ad.state !== 'team' && ad.state !== 'checking' ? <Sentence ad={ad} brings={bringsWords(w, ad, { bid: ad.bidCents, target: ad.targetCents ?? 0, daily: ad.dailyCents })} /> : null}
      {ad.checks.length && !fixes && !ad.checks.some((c) => c.state === 'team') ? <FoldField label={w.t('ads.checksTitle')} text={w.t('ads.checksPassed')} open={all} onPress={() => setAll(!all)} testID="ad-checks-all" /> : null}
      {ad.checks.length && (all || fixes || ad.checks.some((c) => c.state === 'team')) ? (
        <Card testID="ad-checks">
          <View>
            {ad.checks.filter((c) => all || c.state !== 'ok').map((c, i) => {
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
                  {c.state === 'fix' && ad.may !== 'look' ? <Button size="sm" variant="secondary" label={w.t('ads.fix')} accessibilityLabel={`${w.t('ads.fix')}: ${w.t(`ads.check.${c.id}` as WordKey)}`} onPress={() => onFix(STEP_OF[c.id] ?? 'content')} testID={`ad-fix-${c.id}`} /> : null}
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}
      {ad.results.views ? (
        <Card testID="ad-results">
          <View style={{ gap: space.xs }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t(ad.practice ? 'ads.run.sample' : 'ads.col.results')}</Text>
            {([...(ad.payBy === 'done' ? [[w.t('ads.finished'), w.number(ad.results.done)] as const] : []), ...(adFormat(ad.format).form ? [[w.t('ads.r.leads'), w.number(ad.results.leads ?? 0)] as const] : []), ...(ad.format === 'message' || ad.results.messages ? [[w.t('ads.r.messages'), w.number(ad.results.messages ?? 0)] as const] : []), ...(ad.thing?.kind === 'app' ? [[w.t('ads.r.installs'), w.number(ad.results.installs ?? 0)] as const] : []), ...(ad.video && ad.results.watched !== undefined ? [[w.t('ads.r.watched'), w.number(ad.results.watched)] as const] : []), ...(['event', 'experience', 'course'].includes(ad.thing?.kind ?? '') && ad.results.places !== undefined ? [[w.t('ads.r.places'), ad.results.places === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(ad.results.places)] as const] : []), ...(ad.results.saves === undefined ? [] : [[w.t('ads.r.saves'), ad.results.saves === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(ad.results.saves)] as const]), [w.t('ads.viewsWord'), w.number(ad.results.views)], [w.t('ads.reached'), ad.results.reached === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(ad.results.reached)], [w.t('ads.clicks'), w.number(ad.results.clicks)], ...(ad.results.sales === undefined ? [] : [[w.t('ads.r.sales'), ad.results.sales === null ? w.t('ads.r.salesFew') : w.number(ad.results.sales)] as const]), [w.t('ads.spent'), usd(w, ad.results.spentCents)], [w.t('ads.spentToday'), usd(w, ad.results.todayCents)]] as const).map(([k, v]) => (
              <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                <Text variant="body.primary" tone="secondary">{k}</Text>
                <Text variant="body.primary" style={{ fontWeight: '700' }}>{v}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
      {ad.results.views && ad.thing && ad.thing.kind !== 'link' ? <Text variant="meta.footnote" tone="secondary">{countHint(w)}</Text> : null}
      {ad.results.views && !ad.practice ? <AdResults key={`see-${ad.id}`} ad={ad} /> : null}
      <WhatIsLeft key={ad.id} ad={ad} busy={busy} onChange={onChange} err={err} />
      <AnswerResults ad={ad} />
      <PairResults ad={ad} />
      {ad.practice ? <PlaceResults ad={ad} /> : null}
      {adFormat(ad.format).form && !ad.practice && ad.may !== 'look' && ad.may !== 'make' && (ad.state === 'running' || ad.state === 'ended') ? <LeadsCard ad={ad} /> : null}
      {ad.state !== 'draft' && !ad.practice && ad.may !== 'look' && ad.may !== 'make' && ad.format !== 'mission' && ad.format !== 'today' && ad.format !== 'letter' ? <TestCard ad={ad} onOpen={onOpen} /> : null}
      {(ad.state === 'running' || ad.state === 'ended') && !ad.practice && ad.may !== 'look' && ad.may !== 'make' ? <Asks ad={ad} /> : null}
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
                <View><Button size="sm" label={w.t('ads.answerSend')} needs={[needWords(w, draft[k.id])]} loading={busy === k.id} onPress={() => void answer(k)} testID={`ad-answer-send-${k.id}`} /></View>
              </>
            )}
          </View>
        ))}
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-asks-problem" /> : null}
      </View>
    </Card>
  );
}
