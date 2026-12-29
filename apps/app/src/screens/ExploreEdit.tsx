/** Offering an experience in YuhExplore, or changing one: what it is, for how many, what to have ready, and its first time. */
import { needChoice, needWords } from '../needs';
import { BeingChanged } from '../components/BeingChanged';
import { useState } from 'react';
import { View } from 'react-native';
import { creatorShares } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { explore as X, type ExploreAudience } from '@yuhshi/registers/explore';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page } from '../components/Chrome';
import { momentOf, WhenFields, type When } from '../components/WhenFields';
import { experienceChanging, openExperience, type ExperienceView } from '../explore-bus';
import { languageOptions, placeOptions } from '../lists';
import type { Navigate } from './Shell';

const NONE = '__none';

export function ExperienceEdit({ nav }: { nav: Navigate }) {
  return <BeingChanged what={experienceChanging} path={(id) => `/v1/explore/experiences/${id}`} pick={(d: { experience: ExperienceView }) => d.experience}>{(was) => <ExperienceForm nav={nav} was={was} />}</BeingChanged>;
}

function ExperienceForm({ nav, was }: { nav: Navigate; was: ExperienceView | null }) {
  const { w, session, snap } = useApp();
  const [title, setTitle] = useState(was?.title ?? '');
  const [about, setAbout] = useState(was?.about ?? '');
  const [kind, setKind] = useState<string | null>(was?.kind ?? null);
  const [place, setPlace] = useState(was ? (was.place ?? NONE) : (snap.me?.country ?? NONE));
  const [language, setLanguage] = useState(was ? (was.language ?? NONE) : w.lang);
  const [minutes, setMinutes] = useState(String(was?.minutes ?? X.defaultMinutes));
  const [group, setGroup] = useState(String(was?.groupSize ?? X.group.default));
  const [ready, setReady] = useState<string[]>(was?.ready ?? []);
  const [audience, setAudience] = useState<ExploreAudience>(was?.audience ?? (X.defaultAudience as ExploreAudience));
  const [paid, setPaid] = useState<'free' | 'paid'>(was?.priceCents ? 'paid' : 'free');
  const [price, setPrice] = useState(was?.priceCents ? String(was.priceCents / 100) : '');
  const [when, setWhen] = useState<When>({ day: null, time: null });
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = ready.length < X.ready.max && ready[ready.length - 1] !== '' ? [...ready, ''] : ready;
  const priceHint = w.t('explore.priceHint', { from: X.paid.minCents / 100, to: X.paid.maxCents / 100, share: w.number(creatorShares.explore, { style: 'percent' }) });
  const send = async () => {
    const cents = paid === 'free' ? null : Math.round(Number(price.replace(',', '.')) * 100);
    if (cents !== null && (!price.trim() || !Number.isFinite(cents))) return setProblem({ field: 'priceCents', message: priceHint });
    setBusy(true);
    setProblem(null);
    const body = { title, about, kind, place: place === NONE ? null : place, language: language === NONE ? null : language, minutes: Number(minutes), groupSize: Number(group), ready, audience, priceCents: cents, ...(was ? {} : { startsAt: momentOf(when) }) };
    const r = was ? await session.api.put<{ experience: ExperienceView }>(`/v1/explore/experiences/${was.id}`, body) : await session.api.post<{ experience: ExperienceView }>('/v1/explore/experiences', body);
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: r.kind === 'offline' ? w.t('explore.offline') : (r.message ?? w.t('common.somethingWrong')) });
    nav.back();
    if (!was) openExperience(nav, r.data.experience.id);
  };
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  return (
    <Page testID="screen-explore.edit" footer={<>{problem ? <Banner tone="warning" icon="failed" message={problem.message} testID="offer-problem" /> : null}<Button fullWidth label={w.t(was ? 'learn.save' : 'explore.create')} needs={[needWords(w, title, { label: w.t('events.field.title'), field: 'offer-title' }, 3), needChoice(w, kind, { label: w.t('events.kind') }), ...(was ? [] : [needChoice(w, when.day, { label: w.t('events.field.day'), field: 'when-day' }), needChoice(w, when.time, { label: w.t('events.field.time'), field: 'when-time' })])]} loading={busy} onPress={() => void send()} testID="offer-save" /></>}>
      <Padded>
        {was ? null : <Text variant="body.secondary" tone="secondary">{w.t('explore.hostHint', { count: w.number(X.group.max) })}</Text>}
        {snap.me && !snap.me.ageChecked ? <Banner tone="info" icon="safety" message={w.t('learn.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="offer-age" /> : null}
        <TextField label={w.t('events.field.title')} value={title} onChangeText={setTitle} maxLength={X.titleMax} counter error={err('title')} testID="offer-title" />
        <TextField label={w.t('events.field.about')} value={about} onChangeText={setAbout} maxLength={X.aboutMax} multiline counter error={err('about')} testID="offer-about" />
        <Choice label={w.t('explore.kind')} value={kind} onChange={setKind} options={X.kinds.map((k) => ({ value: k, label: w.t(`explore.kind.${k}` as WordKey) }))} layout="menu" flush testID="offer-kind" />
        <Choice first={[NONE]} label={w.t('explore.place')} value={place} onChange={setPlace} options={[{ value: NONE, label: w.t('events.noPlace') }, ...placeOptions(w, w.lang)]} layout="menu" search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="offer-place" />
        <Choice first={[NONE]} label={w.t('explore.language')} value={language} onChange={setLanguage} options={[{ value: NONE, label: w.t('events.noLanguage') }, ...languageOptions(w.lang)]} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="offer-language" />
        <Choice order={{ fixed: 'amounts' }} label={w.t('events.field.length')} value={minutes} onChange={setMinutes} options={X.minutes.map((m) => ({ value: String(m), label: w.t('events.minutes', { n: w.number(m) }) }))} layout="menu" flush testID="offer-minutes" />
        <Choice order={{ fixed: 'amounts' }} label={w.t('explore.groupField')} value={group} onChange={setGroup} options={Array.from({ length: X.group.max - X.group.min + 1 }, (_, i) => ({ value: String(X.group.min + i), label: w.number(X.group.min + i) }))} layout="menu" flush testID="offer-group" />
      </Padded>
      {was ? null : (
        <Padded>
          <Text variant="heading.card" accessibilityRole="header">{w.t('explore.firstTime')}</Text>
          <Text variant="body.secondary" tone="secondary">{w.t('explore.firstTimeHint')}</Text>
          <WhenFields value={when} onChange={setWhen} aheadDays={X.times.aheadDays} error={err('startsAt')} />
        </Padded>
      )}
      <Padded>
        <Text variant="heading.card" accessibilityRole="header">{w.t('explore.ready')}</Text>
        <View style={{ gap: space.sm }}>
          {rows.map((r, k) => <TextField key={k} label={w.t('explore.readyN', { n: w.number(k + 1) })} hint={k === 0 ? w.t('explore.readyHint') : undefined} value={r} onChangeText={(t) => setReady(rows.map((x, i) => (i === k ? t : x)))} maxLength={X.ready.maxChars} error={k === 0 ? err('ready') : undefined} testID={`offer-ready-${k + 1}`} />)}
        </View>
      </Padded>
      <Padded>
        <Choice order={{ fixed: 'scale' }} label={w.t('events.whoSees')} value={audience} onChange={setAudience} options={(X.audiences as ExploreAudience[]).map((a) => ({ value: a, label: w.t(`events.audience.${a}` as WordKey), hint: w.t(a === 'public' ? 'explore.publicHint' : 'events.audience.keep-upsHint') }))} flush testID="offer-audience" />
        <Choice order={{ fixed: 'pairs' }} label={w.t('explore.price')} value={paid} onChange={setPaid} options={[{ value: 'free', label: w.t('learn.free') }, { value: 'paid', label: w.t('learn.paid') }]} flush testID="offer-paid" />
        {paid === 'paid' ? (
          <>
            <TextField label={w.t('explore.priceField')} hint={priceHint} value={price} onChangeText={setPrice} keyboardType="decimal-pad" error={err('priceCents')} testID="offer-price" />
            <Text variant="meta.footnote" tone="secondary" testID="offer-paying">{w.t('explore.payHost', { share: w.number(creatorShares.explore, { style: 'percent' }) })}</Text>
          </>
        ) : null}
      </Padded>
    </Page>
  );
}
