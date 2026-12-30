/**
 * Offering a service: the rules once, the services with how far each has come, the seller checks (the same as
 * YuhMarket's), and the form. People keep seeing the approved version while a change waits for its check.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { plainDigits } from '@yuhshi/registers/market';
import { work as W } from '@yuhshi/registers/work';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, EmptyState, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { OnSite } from '../components/OnSite';
import { Padded, Page, Section } from '../components/Chrome';
import { PictureImage } from '../components/Still';
import { useApp } from '../context';
import { languageLabel, languageOptions } from '../lists';
import { isolate } from '../market';
import { pickPreviewPicture } from '../market-upload';
import { chosenOffer, kindWords, openOffer, workProblem, type MyService, type WorkSeller } from '../work';
import { centsOf, plain } from '../money-field';
import type { Navigate } from './Shell';
import { need, needChoice, needTick, needWords } from '../needs';

const L = W.service;
type Offers = { seller: WorkSeller; services: MyService[] };
const stateWords = (w: Words, s: MyService) => w.t(`work.st.${s.takenDown ? 'takenDown' : s.state === 'declined' ? 'declined' : s.state === 'waiting' ? (s.hasLive ? 'updateWaiting' : 'waiting') : s.paused ? 'paused' : s.state === 'draft' && s.hasLive ? 'changing' : s.state}` as WordKey);

export function WorkOffers({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [data, setData] = useState<Offers | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<Offers>('/v1/work/offers');
    if (!r.ok) return setProblem(workProblem(w, r));
    setProblem(null);
    setData(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  const post = async (path: string, said?: WordKey) => {
    setBusy(true);
    const r = await session.api.post(path);
    setBusy(false);
    setNote(r.ok ? (said ? w.t(said) : null) : workProblem(w, r));
    if (r.ok) await load();
  };
  const s = data?.seller;
  return (
    <Page testID="screen-discover.work-offers">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="work-offers-problem" /> : null}
          {note ? <Banner tone="info" icon="services" message={note} testID="work-offers-note" /> : null}
          {!data && !problem ? <Skeleton shape="list" rows={3} /> : null}
          {s && !s.ageChecked ? (
            <EmptyState kind="first-use" icon="safety" title={w.t('work.offer')} body={w.t('work.ageFirst')} action={{ label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="work-offers-age" />
          ) : s && !s.rulesRead ? (
            <Card testID="work-rules">
              <View style={{ gap: space.md }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t('work.rulesTitle')}</Text>
                {(['own', 'never', 'inside', 'date', 'check'] as const).map((k) => <Text key={k} variant="body.primary">{w.t(`work.rule.${k}` as WordKey)}</Text>)}
                <Check flush label={w.t('work.rulesRead')} checked={read} onChange={setRead} testID="work-rules-read" />
                <Button fullWidth label={w.t('work.startOffering')} needs={[needTick(w, read, { label: w.t('work.rulesRead'), field: 'work-rules-read' })]} loading={busy} onPress={() => void post('/v1/work/offers/rules')} testID="work-rules-go" />
              </View>
            </Card>
          ) : s ? (
            <>
              {s.paused !== null ? <Banner tone="warning" icon="pause" message={w.t('market.sellerPaused', { why: s.paused })} testID="work-offers-paused" /> : null}
              <Button fullWidth icon="add" label={w.t('work.newService')} needs={[need(!(s.paused !== null), w.t('need.paused')), need(!(data!.services.length >= L.maxServices), w.t('need.full', { n: w.number(L.maxServices) }))]} onPress={() => openOffer(nav, null)} testID="work-new" />
              {data!.services.length ? null : <Text variant="body.secondary" tone="secondary" testID="work-no-services">{w.t('work.noServices')}</Text>}
            </>
          ) : null}
        </View>
      </Padded>
      {s?.rulesRead ? (
        <>
          {data!.services.length ? (
            <Section title={w.t('work.offers')}>
              {data!.services.map((x) => <Row key={x.id} icon={x.takenDown || x.state === 'declined' ? 'failed' : x.state === 'waiting' ? 'pending' : x.paused ? 'hide' : x.state === 'listed' ? 'check' : 'edit'} title={isolate(x.title || kindWords(w, x.category))} detail={`${stateWords(w, x)} · ${kindWords(w, x.category)}`} onPress={() => openOffer(nav, x.id)} testID={`work-mine-${x.id}`} />)}
            </Section>
          ) : null}
          <Section title={w.t('market.checks')} hint={w.t(s.approved ? 'market.checksDone' : 'market.checksHint')}>
            {(['identity', 'payout'] as const).map((k) => <Row key={k} icon={s[k] ? 'check' : 'pending'} title={w.t(`market.check.${k}` as WordKey)} detail={w.t(s[k] ? 'market.checkPassed' : 'market.checkGo')} {...(s[k] ? {} : { onPress: () => nav.open('profile.getting-paid') })} testID={`work-check-${k}`} />)}
            <Row icon={s.approved ? 'check' : 'pending'} title={w.t('market.check.people')} detail={w.t(s.approved ? 'market.checkPassed' : 'market.checkPeopleHint')} testID="work-check-people" />
          </Section>
          <Padded>
            <View style={{ gap: space.sm }}>
              {s.approved || s.asked ? null : <Button fullWidth variant="secondary" icon="safety" label={w.t('market.askChecks')} loading={busy} onPress={() => void post('/v1/work/offers/checks', 'market.checksAsked')} testID="work-ask-checks" />}
              <Text variant="body.secondary" tone="secondary" testID="work-keeps">{w.t('work.keeps', { percent: w.number(s.keepsPercent / 100, { style: 'percent' }) })}</Text>
            </View>
          </Padded>
        </>
      ) : null}
    </Page>
  );
}

export function WorkEdit({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const id = useRef<string | null>(chosenOffer());
  const [s, setService] = useState<MyService | null>(null);
  const [loading, setLoading] = useState(id.current !== null);
  const [f, setF] = useState({ category: null as string | null, title: '', about: '', languages: [] as string[], from: '', days: '' });
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const set = (over: Partial<typeof f>) => setF((x) => ({ ...x, ...over }));
  useEffect(() => {
    if (!id.current) return;
    void session.api.get<Offers>('/v1/work/offers').then((r) => {
      setLoading(false);
      const mine = r.ok ? r.data.services.find((x) => x.id === id.current) : undefined;
      if (!mine) return setProblem({ message: workProblem(w, r) ?? w.t('work.gone') });
      setService(mine);
      setF({ category: mine.category, title: mine.title, about: mine.about, languages: mine.languages, from: mine.from === null ? '' : plain(w, mine.from), days: mine.days === null ? '' : w.number(mine.days) });
    });
  }, [session]);
  const err = (k: string) => (problem?.field === k ? problem.message : undefined);
  const save = async (): Promise<MyService | null> => {
    if (!f.category) return setProblem({ field: 'category', message: w.t('work.chooseKind') }), null;
    const from = f.from.trim() ? centsOf(f.from) : null;
    if (f.from.trim() && from === null) return setProblem({ field: 'from', message: w.t('market.notAPrice') }), null;
    const days = f.days.trim() ? Number(plainDigits(f.days)) : null;
    if (days !== null && !Number.isInteger(days)) return setProblem({ field: 'days', message: w.t('work.q.notNumber') }), null;
    const body = { category: f.category, title: f.title, about: f.about, languages: f.languages, from, days };
    const r = id.current ? await session.api.put<{ service: MyService }>(`/v1/work/offers/${id.current}`, body) : await session.api.post<{ service: MyService }>('/v1/work/offers', body);
    if (!r.ok) return setProblem({ field: r.field, message: workProblem(w, r)! }), null;
    setProblem(null);
    id.current = r.data.service.id;
    setService(r.data.service);
    return r.data.service;
  };
  const run = async (what: string, go: () => Promise<void>) => {
    setBusy(what);
    setNote(null);
    try {
      await go();
    } finally {
      setBusy(null);
    }
  };
  const addPicture = () =>
    run('picture', async () => {
      const mine = await save();
      const p = mine && (await pickPreviewPicture());
      if (!mine || !p) return;
      if (typeof p === 'string') return setProblem({ field: 'pictures', message: w.t(p === 'small' ? 'market.pictureSmall' : 'market.pictureUnreadable') });
      const r = await session.api.post<{ service: MyService }>(`/v1/work/offers/${mine.id}/pictures`, p);
      if (!r.ok) return setProblem({ field: 'pictures', message: workProblem(w, r)! });
      setProblem(null);
      setService(r.data.service);
    });
  const change = (what: string, go: () => Promise<{ ok: boolean; data?: { service?: MyService }; message?: string | null }>) =>
    run(what, async () => {
      const r = await go();
      if (!r.ok) return setProblem({ message: workProblem(w, r)! });
      if (r.data?.service) setService(r.data.service);
    });
  const send = () =>
    run('send', async () => {
      if (!(await save())) return;
      const r = await session.api.post<{ service: MyService }>(`/v1/work/offers/${id.current}/send`);
      if (!r.ok) return setProblem({ field: r.field, message: r.field === 'checks' ? w.t('market.checksFirst') : workProblem(w, r)! });
      setService(r.data.service);
      setNote(w.t('work.sent'));
    });
  if (loading) return <Page testID="screen-discover.work-edit"><Padded><Skeleton shape="record" /></Padded></Page>;
  const fields = ['category', 'title', 'about', 'languages', 'from', 'days', 'pictures'];
  return (
    <Page testID="screen-discover.work-edit">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <Text variant="body.secondary" tone="secondary" testID="work-edit-state">{s ? stateWords(w, s) : w.t('work.editIntro')}</Text>
          {s?.reason && (s.state === 'declined' || s.takenDown) ? <Banner tone="warning" icon="failed" message={w.t('market.putRight', { why: isolate(s.reason) })} testID="work-edit-reason" /> : null}
          <View style={{ gap: space.xs }}>
            {/* The menu says it itself until something is chosen. */}
            {f.category ? <Text variant="label.control" aria-hidden>{w.t('work.f.kind')}</Text> : null}
            <Choice flush label={w.t('work.f.kind')} value={f.category} onChange={(c) => set({ category: c })} options={W.categories.map((c) => ({ value: c.id, label: kindWords(w, c.id), keywords: `${c.label.en} ${c.search.join(' ')}` }))} layout="menu" testID="work-edit-kind" />
            {err('category') ? <Text variant="meta.footnote" color={colors.state.error.text}>{err('category')}</Text> : null}
          </View>
          <TextField label={w.t('work.f.title')} hint={w.t('work.f.titleHint')} value={f.title} onChangeText={(t) => set({ title: t })} maxLength={L.titleMax} counter error={err('title')} testID="work-edit-title" />
          <TextField label={w.t('work.f.about')} hint={w.t('work.f.aboutHint')} value={f.about} onChangeText={(t) => set({ about: t })} multiline counter maxLength={L.aboutMax} error={err('about')} testID="work-edit-about" />
          <View style={{ gap: space.sm }}>
            <Text variant="label.control" aria-hidden>{w.t('work.f.languages')}</Text>
            <Choice flush label={w.t('work.f.addLanguage')} value={null} onChange={(c) => set({ languages: f.languages.includes(c) ? f.languages : [...f.languages, c].slice(0, L.maxLanguages) })} options={languageOptions(w.lang, f.languages)} layout="menu" search={{ label: w.t('work.f.addLanguage'), empty: (query) => w.t('country.noResults', { query }) }} testID="work-edit-language" />
            {f.languages.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {f.languages.map((c) => <Button key={c} size="sm" variant="secondary" icon="close" label={languageLabel(c, w.lang)} accessibilityLabel={w.t('market.removeName', { name: languageLabel(c, w.lang) })} onPress={() => set({ languages: f.languages.filter((x) => x !== c) })} testID={`work-edit-language-${c}`} />)}
              </View>
            ) : null}
            {err('languages') ? <Text variant="meta.footnote" color={colors.state.error.text}>{err('languages')}</Text> : null}
          </View>
          <TextField label={w.t('work.f.from')} hint={w.t('work.f.fromHint')} value={f.from} onChangeText={(t) => set({ from: t })} keyboardType="decimal-pad" maxLength={8} error={err('from')} testID="work-edit-from" />
          <TextField label={w.t('work.f.days')} value={f.days} onChangeText={(t) => set({ days: t })} keyboardType="number-pad" maxLength={2} error={err('days')} testID="work-edit-days" />
          <View style={{ gap: space.sm }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('work.f.pictures')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('work.f.picturesHint')}</Text>
            {s?.pictures.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {s.pictures.map((p, i) => (
                  <View key={p.id} style={{ minWidth: parts.work.thumb, maxWidth: parts.work.thumb * 1.5, gap: space.xs }} testID={`work-edit-picture-${p.id}`}>
                    <View accessible accessibilityRole="image" accessibilityLabel={w.t('work.example', { n: w.number(i + 1), total: w.number(s.pictures.length) })} style={{ height: parts.work.thumb, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
                      <PictureImage path={`/v1/work/services/${s.id}/pictures/${p.id}`} />
                    </View>
                    {p.status === 'shown' ? null : <Text variant="meta.footnote" tone="secondary">{w.t('market.pictureChecking')}</Text>}
                    <Button size="sm" variant="secondary" label={w.t('common.remove')} accessibilityLabel={w.t('market.removePicture', { n: w.number(i + 1) })} disabled={busy !== null} onPress={() => void change('drop', () => session.api.put(`/v1/work/offers/${s.id}`, { pictures: s.pictures.filter((x) => x.id !== p.id).map((x) => x.id) }))} testID={`work-edit-picture-${p.id}-remove`} />
                  </View>
                ))}
              </View>
            ) : null}
            <Button fullWidth variant="secondary" icon="photo" label={w.t('market.addPicture')} loading={busy === 'picture'} needs={[need(!((s?.pictures.length ?? 0) >= L.maxPictures), w.t('need.full', { n: w.number(L.maxPictures) }))]} disabled={busy !== null} onPress={() => void addPicture()} testID="work-edit-picture" />
            {err('pictures') ? <Text variant="meta.footnote" color={colors.state.error.text}>{err('pictures')}</Text> : null}
          </View>
          {s ? <OnSite kind="work" id={s.id} /> : null}
          {s?.missing.length ? <Banner tone="info" icon="pending" message={w.t('market.stillNeeds', { what: s.missing.map((m) => w.t(`work.missing.${m}` as WordKey)).join(' · ') })} testID="work-edit-missing" /> : null}
          {problem && !fields.includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="work-edit-problem" /> : null}
          {note ? <Banner tone="success" icon="check" message={note} testID="work-edit-note" /> : null}
          <View style={{ gap: space.sm }}>
            <Button fullWidth icon="send" label={w.t('market.sendCheck')} loading={busy === 'send'} disabled={busy !== null} needs={[need(s?.state !== 'waiting', w.t('need.beingChecked')), needChoice(w, f.category, { label: w.t('work.f.kind'), field: 'work-edit-kind' }), ...(f.category ? [needWords(w, f.title, { label: w.t('work.f.title'), field: 'work-edit-title' }, L.titleMin), needWords(w, f.about, { label: w.t('work.f.about'), field: 'work-edit-about' }, L.aboutMin), needChoice(w, f.languages.length, { label: w.t('work.f.languages'), field: 'work-edit-language' })] : [])]} onPress={() => void send()} testID="work-edit-send" />
            <Button fullWidth variant="secondary" label={w.t('market.saveDraft')} loading={busy === 'save'} disabled={busy !== null} needs={[needChoice(w, f.category, { label: w.t('work.f.kind'), field: 'work-edit-kind' })]} onPress={() => void run('save', async () => { if (await save()) setNote(w.t('market.saved')); })} testID="work-edit-save" />
            <Text variant="meta.footnote" tone="secondary">{w.t('market.checkedBy')}</Text>
            {s?.hasLive && !s.takenDown ? <Button fullWidth variant="secondary" icon={s.paused ? 'show' : 'hide'} label={w.t(s.paused ? 'work.show' : 'work.hide')} loading={busy === 'pause'} disabled={busy !== null} onPress={() => void change('pause', () => session.api.post(`/v1/work/offers/${s.id}/pause`, { on: !s.paused }))} testID="work-edit-pause" /> : null}
            {s ? (
              asking ? (
                <>
                  <Text variant="body.primary">{w.t('work.removeSure')}</Text>
                  <Button fullWidth variant="destructive" icon="delete" label={w.t('market.removeYes')} loading={busy === 'remove'} onPress={() => void run('remove', async () => { const r = await session.api.del(`/v1/work/offers/${s.id}`); if (r.ok) nav.back(); else setProblem({ message: workProblem(w, r)! }); })} testID="work-edit-remove-yes" />
                  <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setAsking(false)} testID="work-edit-remove-no" />
                </>
              ) : (
                <Button fullWidth variant="destructive" icon="delete" label={w.t('work.remove')} disabled={busy !== null} onPress={() => setAsking(true)} testID="work-edit-remove" />
              )
            ) : null}
          </View>
        </View>
      </Padded>
    </Page>
  );
}
