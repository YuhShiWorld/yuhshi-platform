/**
 * For all of a business's ads at once (registers/ads.v1.json needs, rules, always, together, file, copy): what needs the
 * business, the rules that look after its ads, choices for every ad, several ads changed in one go, the results to keep,
 * and a copy of one ad. Each is one small sheet from More.
 */
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { adPlaces, ads as R, isAdFormat, ruleDos, ruleWhens, topicsOf, topicWord, type AdFormat, type AdGoal, type AdNeed, type RuleDo, type RuleWhen } from '@yuhshi/registers/ads';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { adProblem, dayWords, needsOf, openAd, stateKey, usd, type AdsHome, type AdView } from '../ads';
import { useApp } from '../context';
import { placeOptions } from '../lists';
import { centsOf } from '../money-field';
import { need, needChange, needChoice, needOnline } from '../needs';
import { saveFile } from '../save/save-file';
import type { Navigate } from '../screens/Shell';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { CouldntLoad, useLoaded } from './CouldntLoad';
import { DayField, dayHere } from './DayField';

const today = () => new Date().toISOString().slice(0, 10);

/** What needs the business now: at most three lines, each opening the place to do it. Nothing when nothing does. */
export function WhatNeedsYou({ data, nav, onMoney, onAnswers, onCampaign }: { data: AdsHome; nav: Navigate; onMoney: () => void; onAnswers: () => void; onCampaign: (id: string) => void }) {
  const { w } = useApp();
  const all = needsOf(data).slice(0, R.needs.most);
  if (!all.length) return null;
  const open = (n: { need: AdNeed; id: string | null }, a: AdView | undefined) => {
    if (n.need === 'money') onMoney();
    else if (n.need === 'answer') onAnswers();
    else if (n.need === 'total' && a?.campaign) onCampaign(a.campaign.id);
    else if (n.id) openAd(nav, data.orgId, n.id);
  };
  return (
    <Card testID="ads-needs">
      <View style={{ gap: space.xs }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.need.title')}</Text>
        {all.map((n) => {
          const a = data.ads.find((x) => x.id === n.id);
          const says = w.t(`ads.need.${n.need}` as WordKey);
          return <Row key={`${n.need}-${n.id}`} title={a ? isolate(a.name) : says} {...(a ? { detail: says } : {})} onPress={() => open(n, a)} testID={`ads-need-${n.need}`} />;
        })}
      </View>
    </Card>
  );
}

// ---- Rules ----

type Rule = { id: string; campaign: { id: string; name: string | null } | null; when: RuleWhen; cents: number | null; days: number; does: RuleDo; mostCents: number | null; on: boolean };
type Did = { adId: string; name: string; day: string; did: RuleDo; wasCents: number | null; nowCents: number | null };
type RulesOf = { rules: Rule[]; done: Did[] };
/** A rule in one sentence. */
export function ruleWords(w: Words, r: Pick<Rule, 'when' | 'cents' | 'days' | 'does' | 'mostCents'>): string {
  const days = w.tn('ads.rule.days', r.days, { count: w.number(r.days) });
  const price = usd(w, r.cents ?? 0);
  const when = r.when === 'tired' ? w.t('ads.rule.tired') : r.when === 'used' ? w.t('ads.rule.sayUsed', { price }) : w.t(r.when === 'costOver' ? 'ads.rule.sayCostOver' : 'ads.rule.sayCostUnder', { price, days });
  const does = r.does === 'more' ? w.t('ads.rule.sayMore', { price: usd(w, r.mostCents ?? 0) }) : w.t(r.does === 'less' ? 'ads.rule.sayLess' : r.does === 'pause' ? 'ads.rule.sayPause' : 'ads.rule.sayTell');
  return w.t('ads.rule.say', { when, does });
}
export function RulesSheet({ data, nav, onClose }: { data: AdsHome; nav: Navigate; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const { data: loaded, failed, again } = useLoaded(useCallback(() => session.api.get<RulesOf>(`/v1/ads/rules?org=${data.orgId}`), [session, data.orgId]), (d) => d);
  const [now, setNow] = useState<RulesOf | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [f, setF] = useState<{ when: RuleWhen; cents: string; days: number; does: RuleDo; most: string; campaign: string }>({ when: 'costOver', cents: '', days: 3, does: 'pause', most: '', campaign: '*' });
  const got = now ?? loaded;
  const timed = f.when === 'costOver' || f.when === 'costUnder';
  const did = async (what: string, r: Promise<Awaited<ReturnType<typeof session.api.get<RulesOf>>>>) => {
    setBusy(what);
    const x = await r;
    setBusy(null);
    if (!x.ok) return setProblem({ field: x.field, message: adProblem(w, x)! }), false;
    setProblem(null);
    setNow(x.data);
    return true;
  };
  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  const save = async () => {
    const ok = await did('save', session.api.post<RulesOf>('/v1/ads/rules', { org: data.orgId, when: f.when, days: f.days, does: f.does, ...(f.when === 'tired' ? {} : { cents: centsOf(f.cents) }), ...(f.does === 'more' ? { mostCents: centsOf(f.most) } : {}), ...(f.campaign === '*' ? {} : { campaign: f.campaign }) }));
    if (ok) setAdding(false);
  };
  const campaigns = (data.campaigns ?? []).filter((c) => !c.bring);
  const amount = (label: WordKey, value: string, on: (t: string) => void, field: string, id: string) => <TextField label={w.t(label)} value={value} onChangeText={on} keyboardType="decimal-pad" maxLength={8} {...err(field)} testID={id} />;
  return (
    <AppSheet open title={w.t(adding ? 'ads.rule.add' : 'ads.rule.title')} onClose={onClose} closesWithKeyboard={false} testID="ads-rules" footer={adding ? (
      <View style={{ gap: space.sm }}>
        <Button fullWidth label={w.t('ads.left.save')} loading={busy === 'save'} needs={[f.when !== 'tired' && need(centsOf(f.cents) !== null, w.t('need.amount'), 'ads-rule-cents'), f.does === 'more' && need(centsOf(f.most) !== null, w.t('need.amount'), 'ads-rule-most'), needOnline(w, snap.connection)]} onPress={() => void save()} testID="ads-rule-save" />
        <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => { setAdding(false); setProblem(null); }} testID="ads-rule-cancel" />
      </View>
    ) : <Button fullWidth icon="add" label={w.t('ads.rule.add')} onPress={() => setAdding(true)} testID="ads-rule-add" />}>
      <View style={{ gap: space.md }}>
        {problem && !['cents', 'mostCents'].includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="ads-rules-problem" /> : null}
        {adding ? (
          <>
            <View style={{ gap: space.sm }}>
              <Text variant="label.control" aria-hidden>{w.t('ads.rule.when')}</Text>
              <Choice<RuleWhen> flush label={w.t('ads.rule.when')} layout="menu" value={f.when} onChange={(when) => setF({ ...f, when, does: ruleDos(when).includes(f.does) ? f.does : ruleDos(when)[0]! })} options={ruleWhens.map((x) => ({ value: x, label: w.t(`ads.rule.${x}` as WordKey) }))} testID="ads-rule-when" />
            </View>
            {f.when === 'tired' ? null : amount(`ads.rule.cents.${f.when}` as WordKey, f.cents, (cents) => setF({ ...f, cents }), 'cents', 'ads-rule-cents')}
            {timed ? <View style={{ gap: space.sm }}><Text variant="label.control" aria-hidden>{w.t('ads.rule.over')}</Text><Choice<string> flush label={w.t('ads.rule.over')} order={{ fixed: 'amounts' }} value={String(f.days)} onChange={(d) => setF({ ...f, days: Number(d) })} options={(R.rules.days as number[]).map((d) => ({ value: String(d), label: w.tn('ads.rule.days', d, { count: w.number(d) }) }))} testID="ads-rule-days" /></View> : null}
            <View style={{ gap: space.sm }}>
              <Text variant="label.control" aria-hidden>{w.t('ads.rule.does')}</Text>
              <Choice<RuleDo> flush label={w.t('ads.rule.does')} layout="menu" value={f.does} onChange={(does) => setF({ ...f, does })} options={ruleDos(f.when).map((x) => ({ value: x, label: w.t(`ads.rule.${x}` as WordKey) }))} testID="ads-rule-does" />
            </View>
            {f.does === 'more' ? amount('ads.rule.most', f.most, (most) => setF({ ...f, most }), 'mostCents', 'ads-rule-most') : null}
            {campaigns.length > 1 ? <View style={{ gap: space.sm }}><Text variant="label.control" aria-hidden>{w.t('ads.rule.which')}</Text><Choice<string> flush label={w.t('ads.rule.which')} layout="menu" value={f.campaign} onChange={(campaign) => setF({ ...f, campaign })} first={['*']} options={[{ value: '*', label: w.t('ads.rule.all') }, ...campaigns.map((c) => ({ value: c.id, label: isolate(c.name) }))]} testID="ads-rule-campaign" /></View> : null}
          </>
        ) : !got ? (failed ? <CouldntLoad onRetry={again} testID="ads-rules-no-load" /> : <Skeleton shape="list" rows={2} />) : (
          <>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.rule.about')}</Text>
            {!got.rules.length ? <Text variant="body.primary" testID="ads-rules-none">{w.t('ads.rule.none')}</Text> : got.rules.map((r) => (
              <Card key={r.id} testID={`ads-rule-${r.id}`}>
                <View style={{ gap: space.sm }}>
                  <Text variant="body.primary">{ruleWords(w, r)}</Text>
                  {r.campaign ? <Text variant="body.secondary" tone="secondary">{isolate(r.campaign.name ?? '')}</Text> : null}
                  <Check flush label={w.t('ads.rule.on')} checked={r.on} onChange={(on) => void did(r.id, session.api.put<RulesOf>(`/v1/ads/rules/${r.id}`, { on }))} testID={`ads-rule-on-${r.id}`} />
                  <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="delete" label={w.t('common.remove')} accessibilityLabel={`${w.t('common.remove')}: ${ruleWords(w, r)}`} loading={busy === r.id} onPress={() => void did(r.id, session.api.del<RulesOf>(`/v1/ads/rules/${r.id}`))} testID={`ads-rule-remove-${r.id}`} /></View>
                </View>
              </Card>
            ))}
            {got.done.length ? (
              <View testID="ads-rules-did">
                <Text variant="heading.card" accessibilityRole="header">{w.t('ads.rule.did')}</Text>
                {got.done.map((d, i) => <Row key={i} title={isolate(d.name)} detail={`${dayWords(w, d.day)} · ${d.did === 'pause' ? w.t('ads.rule.didPause') : d.did === 'tell' ? w.t('ads.rule.didTell') : w.t('ads.rule.didDaily', { was: usd(w, d.wasCents ?? 0), now: usd(w, d.nowCents ?? 0) })}`} onPress={() => { onClose(); openAd(nav, data.orgId, d.adId); }} testID={`ads-rule-did-${i}`} />)}
              </View>
            ) : null}
          </>
        )}
      </View>
    </AppSheet>
  );
}

// ---- For every ad ----

type Always = { countriesOut: string[]; avoid: string[]; privacyUrl: string | null };
/** Every YuhTopic an ad can be beside, with its name in the reader's language. */
function everyTopic(w: Words): Array<{ value: string; label: string }> {
  const out = new Map<string, string>();
  for (const f of Object.keys(R.formats).filter(isAdFormat) as AdFormat[]) for (const t of topicsOf(f)) {
    const key = topicWord(f, t);
    if (key && !out.has(t)) out.set(t, w.t(key as WordKey));
  }
  return [...out].map(([value, label]) => ({ value, label }));
}
/** One more from a list, and the ones chosen as buttons that take them away again. */
function Out({ label, options, value, onChange, id }: { label: string; options: ReadonlyArray<{ value: string; label: string; keywords?: string }>; value: readonly string[]; onChange: (v: string[]) => void; id: string }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.sm }}>
      <Choice<string> flush label={label} layout="menu" value={null} onChange={(v) => onChange([...value, v])} options={options.filter((o) => !value.includes(o.value))} search={{ label, empty: (query) => w.t('country.noResults', { query }) }} testID={id} />
      {value.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{value.map((v) => {
        const name = options.find((o) => o.value === v)?.label ?? v;
        return <Button key={v} size="sm" variant="secondary" icon="close" label={name} accessibilityLabel={w.t('market.removeName', { name })} onPress={() => onChange(value.filter((x) => x !== v))} testID={`${id}-${v}`} />;
      })}</View> : null}
    </View>
  );
}
export function AlwaysSheet({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const { data, failed, again } = useLoaded(useCallback(() => session.api.get<{ always: Always }>(`/v1/ads/always?org=${orgId}`), [session, orgId]), (d) => d.always);
  const [mine, setMine] = useState<Partial<Always>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const topics = useMemo(() => everyTopic(w), [w]);
  const countries = useMemo(() => placeOptions(w, w.lang), [w]);
  const at = data ? { ...data, ...mine } : null;
  const isPlace = (x: string) => (adPlaces as readonly string[]).includes(x);
  const save = async () => {
    setBusy(true);
    const r = await session.api.put('/v1/ads/always', { org: orgId, ...mine });
    setBusy(false);
    if (r.ok) return onClose();
    setProblem({ field: r.field, message: adProblem(w, r)! });
  };
  return (
    <AppSheet open title={w.t('ads.always.title')} onClose={onClose} closesWithKeyboard={false} testID="ads-always" footer={at ? <Button fullWidth label={w.t('ads.left.save')} loading={busy} needs={[needChange(w, Object.keys(mine).length), needOnline(w, snap.connection)]} onPress={() => void save()} testID="ads-always-save" /> : undefined}>
      {!at ? failed ? <CouldntLoad onRetry={again} testID="ads-always-no-load" /> : <Skeleton shape="list" rows={3} /> : (
        <View style={{ gap: space.lg }}>
          <Text variant="body.secondary" tone="secondary">{w.t('ads.always.about')}</Text>
          {problem && problem.field !== 'privacy' ? <Banner tone="warning" icon="failed" message={problem.message} testID="ads-always-problem" /> : null}
          <Out id="ads-always-countries" label={w.t('ads.always.countries')} options={countries} value={at.countriesOut} onChange={(countriesOut) => setMine({ ...mine, countriesOut })} />
          <Out id="ads-always-places" label={w.t('ads.always.places')} options={adPlaces.map((p) => ({ value: p, label: w.t(`ads.place.${p}`) }))} value={at.avoid.filter(isPlace)} onChange={(v) => setMine({ ...mine, avoid: [...v, ...at.avoid.filter((x) => !isPlace(x))] })} />
          <Out id="ads-always-topics" label={w.t('ads.always.topics')} options={topics} value={at.avoid.filter((x) => !isPlace(x))} onChange={(v) => setMine({ ...mine, avoid: [...at.avoid.filter(isPlace), ...v] })} />
          <TextField label={w.t('ads.always.privacy')} hint={w.t('ads.always.privacyHint')} value={at.privacyUrl ?? ''} onChangeText={(t) => setMine({ ...mine, privacyUrl: t.trim() || null })} autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url" {...(problem?.field === 'privacy' ? { error: problem.message } : {})} testID="ads-always-privacy" />
        </View>
      )}
    </AppSheet>
  );
}

// ---- Several ads at once ----

type Do = 'pause' | 'go' | 'daily' | 'ends' | 'copy' | 'delete';
export function ManySheet({ data, onClose, onChanged }: { data: AdsHome; onClose: () => void; onChanged: () => void }) {
  const { w, session, snap } = useApp();
  // The formats of one ad share an amount and go together: they are changed there.
  const ads = data.ads.filter((a) => !a.practice && !data.campaigns?.some((c) => c.bring && c.id === a.campaign?.id)).slice(0, R.together.most);
  const [ids, setIds] = useState<string[]>([]);
  const [what, setWhat] = useState<Do | null>(null);
  const [daily, setDaily] = useState('');
  const [endsOn, setEnds] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [done, setDone] = useState<{ done: number; not: Array<{ id: string; name: string; message: string }> } | null>(null);
  const day = dayHere();
  const go = async () => {
    if (what === 'delete' && !sure) return setSure(true);
    setBusy(true);
    const r = await session.api.post<{ done: number; not: Array<{ id: string; name: string; message: string }> }>('/v1/ads/together', { org: data.orgId, ids, do: what, ...(what === 'daily' ? { dailyCents: centsOf(daily) } : {}), ...(what === 'ends' ? { endsOn } : {}) });
    setBusy(false);
    setSure(false);
    if (!r.ok) return setProblem({ field: r.field, message: adProblem(w, r)! });
    setProblem(null);
    setDone(r.data);
    setIds([]);
    onChanged();
  };
  return (
    <AppSheet open title={w.t('ads.many.title')} onClose={onClose} closesWithKeyboard={false} testID="ads-many" footer={!ads.length ? undefined : sure ? (
      <View style={{ gap: space.sm }}>
        <Button fullWidth variant="destructive" loading={busy} label={w.t('ads.many.delete')} onPress={() => void go()} testID="ads-many-yes" />
        <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="ads-many-no" />
      </View>
    ) : <Button fullWidth label={w.t('ads.many.do')} loading={busy} needs={[needChoice(w, ids.length, { label: w.t('ads.many.which') }), needChoice(w, what, { label: w.t('ads.many.what'), field: 'ads-many-what' }), what === 'daily' && need(centsOf(daily) !== null, w.t('need.amount'), 'ads-many-daily'), needOnline(w, snap.connection)]} onPress={() => void go()} testID="ads-many-do" />}>
      {!ads.length ? <Text variant="body.primary">{w.t('ads.many.none')}</Text> : sure ? <Text variant="body.primary" testID="ads-many-sure">{w.tn('ads.many.deleteSure', ids.length, { count: w.number(ids.length) })}</Text> : (
        <View style={{ gap: space.md }}>
          {problem && problem.field !== 'dailyCents' ? <Banner tone="warning" icon="failed" message={problem.message} testID="ads-many-problem" /> : null}
          {done ? <Banner tone={done.not.length ? 'info' : 'success'} icon="check" message={[w.tn('ads.many.done', done.done, { count: w.number(done.done) }), ...done.not.map((n) => `${isolate(n.name)}: ${isolate(n.message)}`)].join('\n')} testID="ads-many-done" /> : null}
          <Choice<Do> flush label={w.t('ads.many.what')} layout="menu" value={what} onChange={(x) => { setWhat(x); setDone(null); }} options={(R.together.dos as Do[]).map((x) => ({ value: x, label: w.t(`ads.many.${x}`), ...(x === 'delete' ? { danger: true } : {}) }))} testID="ads-many-what" />
          {what === 'daily' ? <TextField label={w.t('ads.b.daily')} hint={w.t('ads.b.dailyHint', { low: usd(w, data.leastDaily) })} value={daily} onChangeText={setDaily} keyboardType="decimal-pad" maxLength={8} {...(problem?.field === 'dailyCents' ? { error: problem.message } : {})} testID="ads-many-daily" /> : null}
          {what === 'ends' ? <DayField today={day} fields={[{ label: w.t('ads.b.end'), value: endsOn, onChange: setEnds, min: day, max: new Date(Date.now() + R.limits.aheadDays * 86_400_000).toISOString().slice(0, 10), none: { label: w.t('ads.b.noEnd'), onPress: () => setEnds(null) }, testID: 'ads-many-end' }]} /> : null}
          <View accessibilityRole="none" accessibilityLabel={w.t('ads.many.which')} style={{ gap: space.xs }}>
            <Text variant="label.control" accessibilityRole="header">{w.t('ads.many.which')}</Text>
            {ads.length > 1 ? <Check flush label={w.t('ads.many.all')} checked={ids.length === ads.length} onChange={(on) => setIds(on ? ads.map((a) => a.id) : [])} testID="ads-many-all" /> : null}
            {ads.map((a) => <Check key={a.id} flush label={isolate(a.name)} hint={`${w.t(stateKey(a, today()))} · ${w.t('ads.aDay', { price: usd(w, a.dailyCents) })}`} checked={ids.includes(a.id)} onChange={(on) => { setDone(null); setIds(on ? [...ids, a.id] : ids.filter((x) => x !== a.id)); }} testID={`ads-many-${a.id}`} />)}
          </View>
        </View>
      )}
    </AppSheet>
  );
}

// ---- The results to keep ----

type FileRow = { name: string; campaign: string | null; format: AdFormat; goal: AdGoal; views: number; clicks: number; spentCents: number; results: number | null };
/** The table as text for any spreadsheet: what someone wrote can never become a formula there. */
export function fileText(w: Words, rows: readonly FileRow[]): string {
  const cell = (v: string | number) => `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)).replace(/"/g, '""')}"`;
  const head = [w.t('ads.col.name'), w.t('ads.file.campaign'), w.t('ads.title.format'), w.t('ads.file.goal'), w.t('ads.viewsWord'), w.t('ads.clicks'), w.t('ads.file.result'), `${w.t('ads.spent')} (USD)`, `${w.t('ads.file.each')} (USD)`];
  const lines = rows.map((r) => [r.name, r.campaign ?? '', w.t(`ads.format.${r.format}`), w.t(`ads.goal.${r.goal}` as WordKey), r.views, r.clicks, r.results ?? w.t('ads.file.few', { n: String(R.few) }), (r.spentCents / 100).toFixed(2), r.results ? (r.spentCents / 100 / (r.goal === 'awareness' ? r.results / 1000 : r.results)).toFixed(2) : '']);
  return `\uFEFF${[head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}
export function FileSheet({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const end = today();
  const [from, setFrom] = useState(new Date(Date.now() - 27 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(end);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'warning' | 'info'; words: string } | null>(null);
  const first = new Date(Date.now() - (R.file.daysMost - 1) * 86_400_000).toISOString().slice(0, 10);
  const get = async () => {
    setBusy(true);
    const r = await session.api.get<{ rows: FileRow[] }>(`/v1/ads/file?org=${orgId}&from=${from}&to=${to}`);
    setBusy(false);
    if (!r.ok) return setNote({ tone: 'warning', words: adProblem(w, r)! });
    if (!r.data.rows.length) return setNote({ tone: 'info', words: w.t('ads.file.none') });
    const url = URL.createObjectURL(new Blob([fileText(w, r.data.rows)], { type: 'text/csv' }));
    const went = await saveFile({ url, name: `yuhads-${from}-${to}.csv` });
    setNote(went === 'failed' ? { tone: 'warning', words: w.t('common.somethingWrong') } : { tone: 'success', words: w.t('ads.file.done') });
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return (
    <AppSheet open title={w.t('ads.file.title')} onClose={onClose} testID="ads-file" footer={<Button fullWidth icon="download" label={w.t('ads.file.get')} loading={busy} needs={[needOnline(w, snap.connection)]} onPress={() => void get()} testID="ads-file-get" />}>
      <View style={{ gap: space.md }}>
        <DayField today={end} fields={[
          { label: w.t('ads.b.start'), value: from, onChange: (d) => { setFrom(d); setNote(null); if (d > to) setTo(d); }, min: first, max: end, testID: 'ads-file-from' },
          { label: w.t('ads.b.end'), value: to, onChange: (d) => { setTo(d); setNote(null); }, min: from, max: end, testID: 'ads-file-to' },
        ]} />
        {note ? <Banner tone={note.tone} icon={note.tone === 'success' ? 'check' : note.tone === 'info' ? 'pending' : 'failed'} message={note.words} testID="ads-file-note" /> : null}
      </View>
    </AppSheet>
  );
}

// ---- A copy ----

export function CopyAd({ ad, campaigns, onDone }: { ad: AdView; campaigns: ReadonlyArray<{ id: string; name: string }>; onDone: (a: AdView) => void }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<string>(ad.campaign?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    const r = await session.api.post<{ ad: AdView }>(`/v1/ads/${ad.id}/copy`, to && to !== ad.campaign?.id ? { campaign: to } : {});
    setBusy(false);
    if (!r.ok) return setProblem(adProblem(w, r));
    setOpen(false);
    onDone(r.data.ad);
  };
  return (
    <>
      <Row icon="copy" action title={w.t('ads.copy.title')} onPress={() => setOpen(true)} testID="ad-copy" />
      <AppSheet open={open} title={w.t('ads.copy.title')} onClose={() => setOpen(false)} testID="ad-copy-sheet" footer={<Button fullWidth label={w.t('ads.copy.go')} loading={busy} onPress={() => void go()} testID="ad-copy-go" />}>
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('ads.copy.body')}</Text>
          {campaigns.length > 1 ? <View style={{ gap: space.sm }}><Text variant="label.control" aria-hidden>{w.t('ads.copy.where')}</Text><Choice<string> flush label={w.t('ads.copy.where')} layout="menu" value={to} onChange={setTo} first={ad.campaign ? [ad.campaign.id] : []} options={campaigns.map((c) => ({ value: c.id, label: isolate(c.name) }))} testID="ad-copy-where" /></View> : null}
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-copy-problem" /> : null}
        </View>
      </AppSheet>
    </>
  );
}
