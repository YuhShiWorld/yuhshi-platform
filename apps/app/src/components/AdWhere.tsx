/**
 * Where and when an ad shows (registers/ads.v1.json where, chances, choices; owner, 2026-12-26): countries and those left
 * out, languages, topics, towns by subject, days and hours, kinds of device, and what to keep away from. Every choice says
 * about how many chances a day it has to be seen, worked out here at once from the totals the server gave, before it is
 * made; and the whole can be saved under a name and used again.
 */
import { words, type WordKey } from '@yuhshi/i18n';
import { need, needChoice, needTick, needWords } from '../needs';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { languageCodes } from '@yuhshi/registers';
import { ads as R, adDevices, chancesOf, chanceWord, placesOf, readPasted, readWhere, topicsOf, viewsWanted, wherePart, widen, type AdFormat, type ChanceTable, type WhereChoice, type WhereKey, type WhereName, type WhereWords } from '@yuhshi/registers/ads';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, Skeleton, Text, TextField } from '@yuhshi/ui';
import { adProblem, type AdView } from '../ads';
import { useApp } from '../context';
import { languageLabel, languageOptions, placeOptions } from '../lists';
import { groupName } from '../market';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { CouldntLoad, useLoaded } from './CouldntLoad';

const EVERY = '*';

/** Several of a long list: chosen from a menu, shown as buttons that take them out again. */
export function Many({ label, all, every, value, options, search, onChange, testID }: { label: string; all: string; every?: string; value: string[]; options: Array<{ value: string; label: string; keywords?: string; hint?: string }>; search?: string; onChange: (v: string[]) => void; testID: string }) {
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
export const topicWords = (w: ReturnType<typeof useApp>['w'], f: AdFormat, t: string) => {
  const from = f === 'listing' ? 'market' : f === 'event' ? 'events' : f === 'post' ? 'kin' : f === 'lesson' ? 'learn' : (placesOf(f).find((p) => (R.places[p].topics as string[] | undefined)?.includes(t)) ?? 'learn');
  return from === 'market' ? groupName(w, t) : from === 'events' ? w.t(`events.topic.${t}` as WordKey) : from === 'kin' || from === 'space' ? w.t(`interest.${t}` as WordKey) : w.t(`learn.subject.${t}` as WordKey);
};


const DAYS = { all: [], weekdays: [1, 2, 3, 4, 5], weekends: [0, 6] } as const;
const HOURS = { all: [], morning: [6, 12], work: [9, 17], afternoon: [12, 18], evening: [18, 24], night: [0, 6] } as const;
const keyOf = <T extends Record<string, readonly number[]>>(all: T, v: readonly number[]) => (Object.entries(all).find(([, x]) => JSON.stringify(x) === JSON.stringify(v))?.[0] ?? null) as (keyof T & string) | null;
type Words = ReturnType<typeof useApp>['w'];
const NAME: Record<WhereKey, WordKey> = { countries: 'ads.a.countries', countriesOut: 'ads.a.out', languages: 'ads.a.languages', topics: 'ads.a.topics', avoid: 'ads.a.avoid', places: 'ads.a.places', towns: 'ads.a.towns', days: 'ads.a.days', hours: 'ads.a.hours', devices: 'ads.a.devices' };
const LESS = ['countriesOut', 'avoid', 'towns', 'devices', 'places'] as const satisfies readonly WhereKey[];
const hourWords = (w: Words, h: number) => w.date(`2026-01-01T${String(h % 24).padStart(2, '0')}:00:00.000Z`, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const about = (w: Words, n: number, few: WordKey, many: WordKey) => (n < R.estimate.round ? w.t(few, { n: w.number(R.estimate.round) }) : w.t(many, { n: w.number(n) }));

/** About how many chances a day, whether that is too narrow, good or too wide for the amount, and what helps. */
function Chances({ ad, where, table, failed, again, onChange }: { ad: AdView; where: WhereChoice; table: ChanceTable | null; failed: boolean; again: () => void; onChange: (body: Partial<AdView>) => void }) {
  const { w } = useApp();
  const got = table ? chancesOf(table, ad.format, where) : null;
  const wanted = viewsWanted(ad.payBy, ad.bidCents, ad.dailyCents);
  const word = got?.n === null || !got ? null : chanceWord(got.n, wanted);
  const fix = table && word === 'narrow' ? widen(table, ad.format, where) : null;
  return (
    <Card testID="ad-estimate">
      <View style={{ gap: space.xs }} accessibilityLiveRegion="polite">
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.ch.title')}</Text>
        {failed ? <CouldntLoad onRetry={again} testID="ad-estimate-problem" /> : !got ? <Skeleton shape="list" rows={1} /> : got.n === null || !word ? (
          <>
            <Text variant="body.primary" testID="ad-estimate-none">{w.t('ads.ch.none')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.ch.noneHint')}</Text>
          </>
        ) : (
          <>
            <Text variant="body.primary" style={{ fontWeight: '700' }} testID="ad-estimate-n">{`${about(w, got.n, 'ads.ch.few', 'ads.ch.about')} · ${w.t(`ads.ch.${word}` as WordKey)}`}</Text>
            <Text variant="body.secondary" tone="secondary" testID="ad-estimate-says">{fix ? w.t('ads.ch.widen', { what: w.t(NAME[fix.key]), n: w.number(fix.n) }) : w.t(`ads.ch.${word}Hint` as WordKey)}</Text>
            {fix ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('ads.ch.widenDo')} accessibilityLabel={`${w.t('ads.ch.widenDo')}: ${w.t(NAME[fix.key])}`} onPress={() => onChange({ [fix.key]: [] })} testID="ad-estimate-fix" /></View> : null}
            {got.before.map((b) => <Text key={b} variant="body.secondary" tone="secondary" testID={`ad-estimate-${b}`}>{w.t(`ads.ch.${b}` as WordKey)}</Text>)}
          </>
        )}
        <Text variant="meta.footnote" tone="secondary">{w.t('ads.ch.rule')}</Text>
      </View>
    </Card>
  );
}

/** Saved under a name for every ad of the business; a change names the running ads it touches first. */
function Saved({ ad, onAd }: { ad: AdView; onAd: (a: AdView) => void }) {
  const { w, session } = useApp();
  type One = { id: string; name: string; ads: number };
  const { data, again } = useLoaded(useCallback(() => session.api.get<{ choices: One[] }>(`/v1/ads/choices?org=${ad.orgId}`), [session, ad.orgId]), (d) => d.choices);
  const [name, setName] = useState('');
  const [sheet, setSheet] = useState<'save' | 'update' | 'delete' | null>(null);
  const [touches, setTouches] = useState<Array<{ id: string; name: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const uses = ad.choice ?? null;
  const go = async (p: Promise<Parameters<typeof adProblem>[1] & { data?: { ad?: AdView } }>) => {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (!r.ok) return setProblem(adProblem(w, r));
    setProblem(null);
    setSheet(null);
    setName('');
    if (r.data?.ad) onAd(r.data.ad);
    again();
  };
  const update = async () => {
    setProblem(null);
    setTouches(null);
    setSheet('update');
    const r = await session.api.put<{ touches: Array<{ id: string; name: string }> }>(`/v1/ads/choices/${uses!.id}`, { from: ad.id });
    if (r.ok) setTouches(r.data.touches);
    else setProblem(adProblem(w, r));
  };
  return (
    <View style={{ gap: space.sm }} testID="ad-saved-choices">
      {data?.length ? (
        <>
          <Text variant="label.control" aria-hidden>{w.t('ads.sc.title')}</Text>
          <Choice flush label={w.t('ads.sc.use')} layout="menu" value={uses?.id ?? null} onChange={(choice) => void go(session.api.post<{ ad: AdView }>(`/v1/ads/${ad.id}/choice`, { choice }))} options={data.map((c) => ({ value: c.id, label: isolate(c.name), hint: w.tn('ads.sc.usedBy', c.ads, { count: w.number(c.ads) }) }))} testID="ad-choice" />
        </>
      ) : null}
      {uses?.changed ? <Text variant="body.secondary" tone="secondary" testID="ad-choice-changed">{w.t('ads.sc.changed', { name: isolate(uses.name) })}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {uses?.changed ? <Button size="sm" variant="secondary" label={w.t('ads.sc.update', { name: isolate(uses.name) })} onPress={() => void update()} testID="ad-choice-update" /> : null}
        {!uses || uses.changed ? <Button size="sm" variant="ghost" icon="add" label={w.t('ads.sc.save')} onPress={() => { setProblem(null); setSheet('save'); }} testID="ad-choice-save" /> : <Button size="sm" variant="ghost" icon="delete" label={w.t('ads.sc.delete', { name: isolate(uses.name) })} onPress={() => { setProblem(null); setSheet('delete'); }} testID="ad-choice-delete" />}
      </View>
      {problem && !sheet ? <Banner tone="warning" icon="failed" message={problem} testID="ad-choice-problem" /> : null}
      <AppSheet open={sheet === 'save'} title={w.t('ads.sc.save')} onClose={() => setSheet(null)} testID="ad-choice-sheet" footer={<Button fullWidth label={w.t('ads.sc.saveYes')} loading={busy} needs={[needWords(w, name, { label: w.t('ads.sc.name'), field: 'ad-choice-name' })]} onPress={() => void go(session.api.post<{ ad: AdView }>('/v1/ads/choices', { from: ad.id, name }))} testID="ad-choice-save-yes" />}>
        <TextField label={w.t('ads.sc.name')} hint={w.t('ads.sc.nameHint')} value={name} onChangeText={setName} maxLength={R.choices.nameMax} {...(problem ? { error: problem } : {})} testID="ad-choice-name" />
      </AppSheet>
      <AppSheet open={sheet === 'delete'} title={w.t('ads.sc.delete', { name: isolate(uses?.name ?? '') })} onClose={() => setSheet(null)} testID="ad-choice-delete-sheet" footer={
        <View style={{ gap: space.sm }}>
          <Button fullWidth variant="destructive" label={w.t('spaces.deleteYes')} loading={busy} onPress={() => void session.api.del(`/v1/ads/choices/${uses!.id}`).then((r) => go(r.ok ? session.api.get<{ ad: AdView }>(`/v1/ads/${ad.id}`) : Promise.resolve(r)))} testID="ad-choice-delete-yes" />
          <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="ad-choice-delete-no" />
        </View>
      }>
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-choice-delete-problem" /> : null}
        <Text variant="body.primary">{w.t('ads.sc.deleteSure')}</Text>
      </AppSheet>
      <AppSheet open={sheet === 'update'} title={w.t('ads.sc.update', { name: isolate(uses?.name ?? '') })} onClose={() => setSheet(null)} testID="ad-choice-update-sheet" footer={
        <View style={{ gap: space.sm }}>
          <Button fullWidth label={w.t('ads.sc.updateYes')} loading={busy} needs={[needTick(w, !!touches)]} onPress={() => void go(session.api.put<{ ad: AdView }>(`/v1/ads/choices/${uses!.id}`, { from: ad.id, sure: true }))} testID="ad-choice-update-yes" />
          <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="ad-choice-update-no" />
        </View>
      }>
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-choice-update-problem" /> : !touches ? <Skeleton shape="list" rows={2} /> : (
          <View style={{ gap: space.sm }}>
            <Text variant="body.primary" testID="ad-choice-touches">{touches.length ? w.tn('ads.sc.touches', touches.length, { count: w.number(touches.length) }) : w.t('ads.sc.touchesNone')}</Text>
            {touches.map((t) => <Text key={t.id} variant="body.primary" style={{ fontWeight: '700' }}>{isolate(t.name)}</Text>)}
          </View>
        )}
      </AppSheet>
    </View>
  );
}

/** A list of countries pasted in: found by name or code, shown in or left out; what isn't known is said back. */
const SAID = ['not', 'and', 'to', 'morning', 'afternoon', 'evening', 'night', 'work', 'weekdays', 'weekends', 'phone', 'tablet', 'computer'] as const;
/** Said in a sentence: read on this device with fixed words, shown back as choices, and only then used (registers/ads.v1.json running.byWords). */
function Said({ ad, onClose, onUse }: { ad: AdView; onClose: () => void; onUse: (c: Partial<WhereChoice>) => void }) {
  const { w } = useApp();
  const [text, setText] = useState('');
  const names = useMemo<WhereName[]>(() => {
    const english = (type: 'region' | 'language', code: string) => new Intl.DisplayNames('en', { type }).of(code) ?? '';
    return [
      ...placeOptions(w, w.lang).map((o) => ({ kind: 'country' as const, value: o.value, names: [o.label, o.keywords ?? '', english('region', o.value)] })),
      ...languageOptions(w.lang).map((o) => ({ kind: 'language' as const, value: o.value, names: [languageLabel(o.value, w.lang), english('language', o.value)] })),
      ...[...new Set(topicsOf(ad.format))].map((t) => ({ kind: 'topic' as const, value: t, names: [topicWords(w, ad.format, t)] })),
    ];
  }, [w, ad.format]);
  const fixed = useMemo<WhereWords[]>(() => [w, words('en')].map((x) => Object.fromEntries(SAID.map((k) => [k, x.t(`ads.sw.${k}`)])) as WhereWords), [w]);
  const got = useMemo(() => (text.trim() ? readWhere(text, names, fixed) : null), [text, names, fixed]);
  const name = (k: WhereKey, v: string | number): string => (k === 'countries' || k === 'countriesOut' ? w.country(String(v)) : k === 'languages' ? languageLabel(String(v), w.lang) : k === 'devices' ? w.t(`ads.device.${v}` as WordKey) : k === 'days' ? w.date(`2026-01-${String(4 + Number(v)).padStart(2, '0')}T12:00:00.000Z`, { weekday: 'long', timeZone: 'UTC' }) : topicWords(w, ad.format, String(v)));
  const lines = got ? (Object.keys(got) as WhereKey[]).map((k) => ({ k, says: k === 'hours' ? w.t('ads.say.hours', { from: hourWords(w, got.hours![0]!), to: hourWords(w, got.hours![1]!) }) : (got[k] as Array<string | number>).map((v) => name(k, v)).join(', ') })) : [];
  return (
    <AppSheet open title={w.t('ads.run.say')} onClose={onClose} testID="ad-said-sheet" footer={
      <Button fullWidth label={w.t('ads.run.sayUse')} needs={[need(!!got, w.t('ads.run.sayNone'), 'ad-said-text')]} onPress={() => { onUse(got!); onClose(); }} testID="ad-said-use" />
    }>
      <View style={{ gap: space.md }}>
        <TextField label={w.t('ads.run.sayLabel')} {...(text ? {} : { hint: w.t('ads.run.sayHint') })} value={text} onChangeText={setText} maxLength={300} testID="ad-said-text" />
        <View accessibilityLiveRegion="polite" testID="ad-said-got">
          {lines.map((l) => <Text key={l.k} variant="body.primary"><Text variant="body.primary" style={{ fontWeight: '700' }}>{`${w.t(NAME[l.k])}: `}</Text>{l.says}</Text>)}
          {text.trim() && !got ? <Text variant="body.secondary" tone="secondary" testID="ad-said-none">{w.t('ads.run.sayNone')}</Text> : null}
        </View>
      </View>
    </AppSheet>
  );
}

function Paste({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (codes: string[], out: boolean) => void }) {
  const { w } = useApp();
  const [text, setText] = useState('');
  const options = useMemo(() => placeOptions(w, w.lang), [w]);
  const got = useMemo(() => readPasted(text, options), [text, options]);
  const add = (out: boolean) => {
    onAdd(got.found, out);
    setText('');
    onClose();
  };
  return (
    <AppSheet open={open} title={w.t('ads.a.paste')} onClose={onClose} testID="ad-paste-sheet" footer={
      // What was found stays in view above the keyboard.
      <View style={{ gap: space.sm }}>
        {text.trim() ? <Text variant="body.primary" testID="ad-paste-found">{w.tn('ads.a.pasteFound', got.found.length, { count: w.number(got.found.length) })}</Text> : null}
        {got.not.length ? <Text variant="body.secondary" tone="secondary" testID="ad-paste-not">{w.t('ads.a.pasteNot', { names: got.not.slice(0, 10).map((x) => isolate(x)).join(', ') })}</Text> : null}
        <Button fullWidth label={w.t('ads.a.pasteAdd')} needs={[needChoice(w, got.found.length)]} onPress={() => add(false)} testID="ad-paste-add" />
        <Button fullWidth variant="secondary" label={w.t('ads.a.pasteOut')} needs={[needChoice(w, got.found.length)]} onPress={() => add(true)} testID="ad-paste-out" />
      </View>
    }>
      <View style={{ gap: space.sm }}>
        <TextField label={w.t('ads.a.countries')} hint={w.t('ads.a.pasteHint')} value={text} onChangeText={setText} multiline maxLength={R.where.pasteMax} testID="ad-paste-text" />
      </View>
    </AppSheet>
  );
}

export function AdWhere({ ad: saved, over, onChange, onAd, error }: { ad: AdView; /** What was just chosen and is still being kept. */ over: Partial<AdView>; onChange: (body: Partial<AdView>) => void; onAd: (a: AdView) => void; error: string | null }) {
  const { w, session } = useApp();
  const ad = useMemo(() => ({ ...saved, ...over }), [saved, over]);
  const where = useMemo(() => wherePart(ad as Partial<WhereChoice>), [ad]);
  const { data: table, failed, again } = useLoaded(useCallback(() => session.api.get<{ table: ChanceTable }>(`/v1/ads/${saved.id}/estimate`), [session, saved.id]), (d) => d.table);
  const [more, setMore] = useState(() => LESS.some((k) => (wherePart(saved as Partial<WhereChoice>)[k] as unknown[]).length > 0) || (saved.cap ?? R.limits.perPersonADay) !== R.limits.perPersonADay);
  const [pasting, setPasting] = useState(false);
  const [saying, setSaying] = useState(false);
  const [topic, setTopic] = useState('');
  const [town, setTown] = useState('');
  const [ownDays, setOwnDays] = useState(() => keyOf(DAYS, where.days) === null);
  const [ownHours, setOwnHours] = useState(() => keyOf(HOURS, where.hours) === null);
  // What a choice would make of the chances, said on the choice before it is made.
  const hint = useCallback((c: Partial<WhereChoice>): { hint?: string } => {
    const n = table ? chancesOf(table, ad.format, { ...where, ...c }).n : null;
    return n === null ? {} : { hint: about(w, n, 'ads.ch.withFew', 'ads.ch.with') };
  }, [table, ad.format, where, w]);
  const names = useMemo(() => placeOptions(w, w.lang), [w]);
  const places = useMemo(() => names.map((o) => ({ ...o, ...hint({ countries: [...where.countries, o.value] }) })), [names, hint, where.countries]);
  const outs = useMemo(() => names.map((o) => ({ ...o, ...hint({ countriesOut: [...where.countriesOut, o.value] }) })), [names, hint, where.countriesOut]);
  const langs = useMemo(() => (languageCodes.length ? languageOptions(w.lang).map((o) => ({ value: o.value, label: languageLabel(o.value, w.lang), ...(o.keywords ? { keywords: o.keywords } : {}), ...hint({ languages: [...where.languages, o.value] }) })) : []), [w.lang, hint, where.languages]);
  const topics = [...new Set(topicsOf(ad.format))];
  const fit = placesOf(ad.format);
  const pages = ad.format === 'window';
  const awayName = (t: string) => ((fit as string[]).includes(t) ? w.t(`ads.place.${t}` as WordKey) : topics.includes(t) ? topicWords(w, ad.format, t) : `#${t}`);
  const search = { label: w.t('country.search') };
  return (
    <View style={{ gap: space.lg }} testID="ad-where-when">
      <Text variant="body.primary">{w.t('ads.whoSeesBody')}</Text>
      <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="yuh-assist" label={w.t('ads.run.say')} onPress={() => setSaying(true)} testID="ad-said" /></View>
      <Saved ad={saved} onAd={onAd} />
      <Chances ad={ad} where={where} table={table} failed={failed} again={again} onChange={onChange} />
      <View style={{ gap: space.sm }}>
        <Many label={w.t(pages ? 'ads.a.pages' : 'ads.a.countries')} all={w.t(pages ? 'ads.a.everyPage' : 'ads.a.everywhere')} value={where.countries} onChange={(countries) => onChange({ countries })} options={places} search={search.label} testID="ad-countries" />
        <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="add" label={w.t('ads.a.paste')} onPress={() => setPasting(true)} testID="ad-paste" /></View>
      </View>
      <Many label={w.t('ads.a.languages')} all={w.t('ads.a.everyLanguage')} value={where.languages} onChange={(languages) => onChange({ languages })} options={langs} search={w.t('ads.a.languages')} testID="ad-languages" />
      {topics.length ? <Many label={w.t('ads.a.topics')} all={w.t('ads.a.everyTopic')} value={where.topics} onChange={(t) => onChange({ topics: t })} options={topics.map((t) => ({ value: t, label: topicWords(w, ad.format, t), ...hint({ topics: [...where.topics, t] }) }))} testID="ad-topics" /> : <Text variant="body.secondary" tone="secondary">{w.t(ad.format === 'search' ? 'ads.a.searchNote' : 'ads.a.noTopic')}</Text>}
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" aria-hidden>{w.t('ads.a.days')}</Text>
        <Choice flush label={w.t('ads.a.days')} layout="menu" order={{ fixed: 'scale' }} value={ownDays ? 'some' : (keyOf(DAYS, where.days) ?? 'some')} onChange={(k) => { setOwnDays(k === 'some'); if (k !== 'some') onChange({ days: [...DAYS[k as keyof typeof DAYS]] }); }} options={[...(Object.keys(DAYS) as Array<keyof typeof DAYS>).map((k) => ({ value: k as string, label: w.t(`ads.days.${k}` as WordKey), ...hint({ days: [...DAYS[k]] }) })), { value: 'some', label: w.t('ads.days.some') }]} testID="ad-days" />
        {ownDays ? [1, 2, 3, 4, 5, 6, 0].map((d) => <Check key={d} flush label={w.date(`2026-01-${String(4 + d).padStart(2, '0')}T12:00:00.000Z`, { weekday: 'long', timeZone: 'UTC' })} checked={!where.days.length || where.days.includes(d)} onChange={(on) => {
          const was = where.days.length ? where.days : [0, 1, 2, 3, 4, 5, 6];
          const now = on ? [...was, d] : was.filter((x) => x !== d);
          // At least one day; all seven is every day.
          if (now.length) onChange({ days: now.length === 7 ? [] : now.sort((a, b) => a - b) });
        }} testID={`ad-day-${d}`} />) : null}
      </View>
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" aria-hidden>{w.t('ads.a.hours')}</Text>
        <Choice flush label={w.t('ads.a.hours')} layout="menu" order={{ fixed: 'scale' }} value={ownHours ? 'own' : (keyOf(HOURS, where.hours) ?? 'own')} onChange={(k) => { setOwnHours(k === 'own'); if (k !== 'own') onChange({ hours: [...HOURS[k as keyof typeof HOURS]] }); else if (!where.hours.length) onChange({ hours: [8, 20] }); }} options={[...(Object.keys(HOURS) as Array<keyof typeof HOURS>).map((k) => ({ value: k as string, label: w.t(`ads.hours.${k}` as WordKey), ...hint({ hours: [...HOURS[k]] }) })), { value: 'own', label: w.t('ads.hours.own') }]} testID="ad-hours" />
        {ownHours && where.hours.length === 2 ? (['from', 'to'] as const).map((side, i) => (
          <View key={side} style={{ gap: space.xs }}>
            <Text variant="label.control" aria-hidden>{w.t(`ads.a.${side}` as WordKey)}</Text>
            <Choice flush label={w.t(`ads.a.${side}` as WordKey)} layout="menu" order={{ fixed: 'scale' }} value={String(where.hours[i])} onChange={(h) => onChange({ hours: i === 0 ? [Number(h), where.hours[1]!] : [where.hours[0]!, Number(h)] })} options={Array.from({ length: 24 }, (_, h) => h + i).filter((h) => h !== where.hours[1 - i] && Math.abs(h - where.hours[1 - i]!) !== 24).map((h) => ({ value: String(h), label: hourWords(w, h), ...hint({ hours: i === 0 ? [h, where.hours[1]!] : [where.hours[0]!, h] }) }))} testID={`ad-hours-${side}`} />
          </View>
        )) : null}
        <Text variant="meta.footnote" tone="secondary">{w.t('ads.a.clockHint')}</Text>
      </View>
      <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon={more ? 'collapse' : 'expand'} label={w.t(more ? 'ads.a.less' : 'ads.a.more')} onPress={() => setMore(!more)} testID="ad-more-choices" /></View>
      {more ? (
        <View style={{ gap: space.lg }} testID="ad-more">
          <Many label={w.t('ads.a.out')} all={w.t('ads.a.outNone')} value={where.countriesOut} onChange={(countriesOut) => onChange({ countriesOut })} options={outs} search={search.label} testID="ad-countries-out" />
          <View style={{ gap: space.sm }}>
            <Text variant="label.control" accessibilityRole="header">{w.t('ads.a.devices')}</Text>
            {adDevices.map((d) => {
              const on = !where.devices.length || where.devices.includes(d);
              const next = on ? (where.devices.length ? where.devices : adDevices).filter((x) => x !== d) : [...where.devices, d];
              return <Check key={d} flush label={w.t(`ads.device.${d}` as WordKey)} checked={on} onChange={() => next.length && onChange({ devices: next.length === adDevices.length ? [] : next })} testID={`ad-device-${d}`} />;
            })}
          </View>
          <View style={{ gap: space.sm }}>
            <Text variant="label.control" accessibilityRole="header">{w.t('ads.a.towns')}</Text>
            <Text variant="meta.footnote" tone="secondary">{w.t('ads.a.townsHint')}</Text>
            <TextField label={w.t('ads.a.townName')} value={town} onChangeText={setTown} maxLength={R.where.towns.nameMax} testID="ad-town" />
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('ads.a.townAdd')} disabled={where.towns.length >= R.where.towns.max} needs={[needWords(w, town, { field: 'ad-town' }, 2)]} onPress={() => { onChange({ towns: [...where.towns.filter((t) => t.toLowerCase() !== town.trim().toLowerCase()), town.trim()] }); setTown(''); }} testID="ad-town-add" /></View>
            {where.towns.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{where.towns.map((t) => <Button key={t} size="sm" variant="secondary" icon="close" label={isolate(t)} accessibilityLabel={w.t('market.removeName', { name: t })} onPress={() => onChange({ towns: where.towns.filter((x) => x !== t) })} testID={`ad-town-${t}`} />)}</View> : null}
          </View>
          <View style={{ gap: space.sm }}>
            <Text variant="label.control" accessibilityRole="header">{w.t('ads.a.avoid')}</Text>
            <Text variant="meta.footnote" tone="secondary">{w.t('ads.a.avoidHint')}</Text>
            {topics.length ? <Choice flush label={w.t('ads.a.avoidTopic')} layout="menu" value={null} onChange={(t) => onChange({ avoid: [...where.avoid, t] })} options={topics.filter((t) => !where.avoid.includes(t)).map((t) => ({ value: t, label: topicWords(w, ad.format, t), ...hint({ avoid: [...where.avoid, t] }) }))} testID="ad-avoid-pick" /> : null}
            <TextField label={w.t('ads.a.avoidAdd')} value={topic} onChangeText={setTopic} maxLength={40} testID="ad-avoid-topic" />
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('ads.a.avoidAddButton')} needs={[needWords(w, topic, { label: w.t('ads.a.avoidAdd'), field: 'ad-avoid-topic' })]} onPress={() => { onChange({ avoid: [...where.avoid, topic.trim()] }); setTopic(''); }} testID="ad-avoid-add" /></View>
            {where.avoid.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{where.avoid.map((t) => <Button key={t} size="sm" variant="secondary" icon="close" label={awayName(t)} accessibilityLabel={w.t('market.removeName', { name: awayName(t) })} onPress={() => onChange({ avoid: where.avoid.filter((x) => x !== t) })} testID={`ad-avoid-${t}`} />)}</View> : null}
          </View>
          {fit.length > 1 ? <Many label={w.t('ads.a.places')} all={w.t('ads.placesAuto')} value={where.places} onChange={(v) => onChange({ places: v })} options={fit.map((p) => ({ value: p, label: w.t(`ads.place.${p}` as WordKey), ...hint({ places: [...where.places, p] }) }))} testID="ad-places" /> : null}
          <View style={{ gap: space.sm }}>
            <Text variant="label.control" aria-hidden>{w.t('ads.a.cap')}</Text>
            <Choice flush label={w.t('ads.a.cap')} layout="list" order={{ fixed: 'amounts' }} value={String(ad.cap ?? R.limits.perPersonADay)} onChange={(v) => onChange({ cap: Number(v) })} options={Array.from({ length: R.limits.perPersonADay }, (_, i) => ({ value: String(i + 1), label: w.tn('ads.a.capN', i + 1, { count: w.number(i + 1) }) }))} testID="ad-cap" />
          </View>
        </View>
      ) : null}
      {error ? <Banner tone="warning" icon="failed" message={error} testID="ad-audience-problem" /> : null}
      {saying ? <Said ad={ad} onClose={() => setSaying(false)} onUse={(c) => {
        if (LESS.some((k) => c[k]?.length)) setMore(true);
        if (c.days) setOwnDays(keyOf(DAYS, c.days) === null);
        if (c.hours) setOwnHours(keyOf(HOURS, c.hours) === null);
        onChange(c as Partial<AdView>);
      }} /> : null}
      <Paste open={pasting} onClose={() => setPasting(false)} onAdd={(codes, out) => {
        if (out) setMore(true);
        onChange(out ? { countriesOut: [...new Set([...where.countriesOut, ...codes])] } : { countries: [...new Set([...where.countries, ...codes])] });
      }} />
    </View>
  );
}
