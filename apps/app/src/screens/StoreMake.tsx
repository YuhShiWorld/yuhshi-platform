/**
 * Making apps for YuhStore: the rules once, the developer's apps, and one form for each. A person at YuhShi checks every
 * app and every new version; what people already have keeps running while a change waits. A price needs YuhMarket's
 * seller checks; free apps need nothing more.
 */
import type { TogetherWay } from '@yuhshi/registers/together';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { appKept, openKinds, store as S, usesFor, type AppKind, type AppPrice, type AppUse, type AppWay } from '@yuhshi/registers/store';
import { priceIn } from '@yuhshi/registers/market';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, EmptyState, Row, Segmented, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { FileCheckLine } from '../components/MarketFileCheck';
import { OnSite } from '../components/OnSite';
import { Padded, Page, Section } from '../components/Chrome';
import { PictureImage } from '../components/Still';
import { AppIcon } from '../components/StoreParts';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { languageLabel, languageOptions } from '../lists';
import { isolate, money } from '../market';
import { pickItemFile, pickPreviewPicture } from '../market-upload';
import { appName, chosenMade, kindWords, openApp, openMade, runApp, storeProblem, useWords, type Developer, type MadeApp } from '../store';
import { centsOf, plain } from './MarketSell';
import type { Navigate } from './Shell';

const L = S.listing;
type Making = { developer: Developer; apps: MadeApp[] };
const stateWords = (w: Words, a: MadeApp) => w.t(`store.state.${a.off ? 'off' : a.paused ? 'paused' : a.state === 'draft' && a.hasLive ? 'changing' : a.state === 'waiting' && a.hasLive ? 'updateWaiting' : a.state}` as WordKey);

export function StoreMaking({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [data, setData] = useState<Making | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<Making>('/v1/store/making');
    if (!r.ok) return setProblem(storeProblem(w, r));
    setProblem(null);
    setData(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  const start = async () => {
    setBusy(true);
    const r = await session.api.post('/v1/store/making/rules', { name });
    setBusy(false);
    if (!r.ok) return setNameProblem(storeProblem(w, r));
    await load();
  };
  const d = data?.developer;
  return (
    <Page testID="screen-discover.store-making">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="store-making-problem" /> : null}
          {!data && !problem ? <Skeleton shape="list" rows={3} /> : null}
          {d && !d.ageChecked ? (
            <EmptyState kind="first-use" icon="safety" title={w.t('store.makeAge')} body={w.t('store.makeAgeBody')} action={{ label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="store-make-age" />
          ) : d && !d.rulesRead ? (
            <Card testID="store-rules">
              <View style={{ gap: space.md }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t('store.rulesTitle')}</Text>
                {(['ask', 'data', 'honest', 'pay', 'everyone', 'check'] as const).map((k) => <Text key={k} variant="body.primary">{w.t(`store.rule.${k}` as WordKey)}</Text>)}
                <TextField label={w.t('store.devName')} value={name} onChangeText={setName} maxLength={60} error={nameProblem ?? undefined} testID="store-dev-name" />
                <Check flush label={w.t('store.rulesRead')} checked={read} onChange={setRead} testID="store-rules-read" />
                <Button fullWidth label={w.t('store.start')} needs={[name.trim().length < 2 && { say: w.t('need.nameMin', { n: w.number(2) }), field: 'store-dev-name' }, !read && { say: w.t('need.rules'), field: 'store-rules-read' }]} loading={busy} onPress={() => void start()} testID="store-rules-go" />
              </View>
            </Card>
          ) : d ? (
            <>
              {d.paused !== null ? <Banner tone="warning" icon="pause" message={w.t('market.sellerPaused', { why: d.paused })} testID="store-dev-paused" /> : null}
              <Button fullWidth icon="add" label={w.t('store.newApp')} needs={[d.paused !== null && w.t('need.paused'), data!.apps.length >= L.maxApps && w.t('need.full', { n: w.number(L.maxApps) })]} onPress={() => openMade(nav, null)} testID="store-new" />
            </>
          ) : null}
        </View>
      </Padded>
      {d?.rulesRead ? (
        <>
          {data!.apps.length ? (
            <Section>
              {data!.apps.map((a) => <Row key={a.id} leading={<AppIcon app={{ ...a, name: a.name || '?' }} size={40} path={a.icon ? `/v1/store/apps/${a.id}/pictures/${a.icon.id}?w=160` : undefined} />} title={a.name ? appName(a) : w.t('store.untitled')} detail={`${kindWords(w, a.kind)} · ${stateWords(w, a)}`} onPress={() => openMade(nav, a.id)} testID={`store-made-${a.id}`} />)}
            </Section>
          ) : <Padded><Text variant="body.secondary" tone="secondary" testID="store-no-apps">{w.t('store.noApps')}</Text></Padded>}
          <Section title={w.t('store.checks')} hint={w.t(d.maySell ? 'market.checksDone' : 'store.checksHint')}>
            <Row icon={d.maySell ? 'check' : 'pending'} title={w.t('market.checks')} detail={w.t(d.maySell ? 'market.checkPassed' : 'store.checksGo')} onPress={() => nav.open('discover.market-selling')} testID="store-seller-checks" />
          </Section>
        </>
      ) : null}
    </Page>
  );
}

type Form = { together: TogetherWay; kind: AppKind | null; category: string | null; name: string; line: string; about: string; uses: AppUse[]; keeps: string; languages: string[]; lite: boolean; family: boolean; offline: 'yes' | 'partly' | 'no'; free: 'free' | 'price'; way: AppWay; amount: string; trialDays: number; bands: Record<'B' | 'C' | 'D', string>; address: string; returns: string; whatsNew: string };
const EMPTY: Form = { together: 'no', kind: null, category: null, name: '', line: '', about: '', uses: [], keeps: '', languages: [], lite: false, family: false, offline: 'no', free: 'free', way: 'once', amount: '', trialDays: 0, bands: { B: '', C: '', D: '' }, address: '', returns: '', whatsNew: '' };
/** Every place on the form where a problem from the server can be shown beside its field. */
const SHOWN = ['kind', 'category', 'name', 'line', 'about', 'icon', 'pictures', 'data', 'code', 'address', 'returns', 'uses', 'keeps', 'languages', 'price', 'whatsNew'];

export function StoreEdit({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const id = useRef<string | null>(chosenMade());
  const [a, setMade] = useState<MadeApp | null>(null);
  const [loading, setLoading] = useState(id.current !== null);
  const [f, setF] = useState<Form>(EMPTY);
  const [lower, setLower] = useState(false);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const copySecret = async () => {
    setCopied(w.t((await copyText(secret!)) ? 'store.secretCopied' : 'store.secretCantCopy'));
  };
  const [busy, setBusy] = useState<string | null>(null);
  const set = (more: Partial<Form>) => setF((x) => ({ ...x, ...more }));
  const fill = useCallback((x: MadeApp) => {
    setMade(x);
    const bands = x.price.bands ?? {};
    setLower(Object.keys(bands).length > 0);
    setF({ kind: x.kind, category: x.category, name: x.name, line: x.line, about: x.about, uses: x.uses, keeps: x.keeps, languages: x.languages, lite: x.lite, together: x.together ?? 'no', family: x.family, offline: x.offline, free: x.price.amount ? 'price' : 'free', way: x.price.way ?? 'once', amount: x.price.amount ? plain(w, x.price.amount) : '', trialDays: x.price.trialDays ?? 0, bands: { B: bands.B ? plain(w, bands.B) : '', C: bands.C ? plain(w, bands.C) : '', D: bands.D ? plain(w, bands.D) : '' }, address: x.address ?? '', returns: x.returns.join('\n'), whatsNew: x.whatsNew ?? '' });
  }, [w]);
  useEffect(() => {
    if (!id.current) return;
    void session.api.get<Making>('/v1/store/making').then((r) => {
      setLoading(false);
      const mine = r.ok ? r.data.apps.find((x) => x.id === id.current) : undefined;
      if (mine) fill(mine);
      else setProblem({ message: storeProblem(w, r) ?? w.t('store.gone') });
    });
  }, [session, w, fill]);
  const err = (field: string) => (problem?.field === field ? problem.message : undefined);
  const wrong = (field: string) => (err(field) ? <Text variant="meta.footnote" color={colors.state.error.text} testID={`store-edit-${field}-problem`}>{err(field)}</Text> : null);
  const stop = (field: string, message: string) => (setProblem({ field, message }), null);

  /** Everything on the form, sent as it stands; null (with the reason beside its field) when it can't be kept. */
  const save = async (): Promise<MadeApp | null> => {
    if (!f.kind) return stop('kind', w.t('store.field.kind'));
    if (!f.category) return stop('category', w.t('store.field.category'));
    let price: AppPrice = { free: true };
    if (f.free === 'price') {
      const amount = centsOf(f.amount);
      if (amount === null) return stop('price', w.t('market.notAPrice'));
      const bands: AppPrice['bands'] = {};
      for (const b of ['B', 'C', 'D'] as const) {
        if (!lower || !f.bands[b].trim()) continue;
        const cents = centsOf(f.bands[b]);
        if (cents === null) return stop('price', w.t('market.notAPrice'));
        bands[b] = cents;
      }
      price = { amount, way: f.way, trialDays: f.trialDays, bands };
    }
    const body = {
      kind: f.kind, category: f.category, name: f.name, line: f.line, about: f.about, uses: f.uses, keeps: f.keeps, languages: f.languages, lite: f.lite, family: f.family, together: f.kind === 'mini-app' ? f.together : 'no', offline: f.offline, price, whatsNew: f.whatsNew,
      ...(f.kind === 'connected-app' ? { address: f.address.trim(), returns: f.returns.split(/\s+/).filter(Boolean) } : {}),
    };
    const r = id.current ? await session.api.put<{ app: MadeApp }>(`/v1/store/making/apps/${id.current}`, body) : await session.api.post<{ app: MadeApp }>('/v1/store/making/apps', body);
    if (!r.ok) return setProblem({ field: r.field, message: storeProblem(w, r)! }), null;
    setProblem(null);
    id.current = r.data.app.id;
    setMade(r.data.app);
    return r.data.app;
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
  /** Saves first, so what was typed is never lost, then does the one thing. */
  const after = (what: string, field: string, go: (mine: MadeApp) => Promise<{ path: string; body?: Record<string, unknown> } | null>, said?: string) =>
    run(what, async () => {
      const mine = await save();
      const next = mine && (await go(mine));
      if (!next) return;
      const r = await session.api.post<{ app: MadeApp; secret?: string }>(next.path, next.body);
      if (!r.ok) return setProblem({ field: r.field && SHOWN.includes(r.field) && r.field !== 'data' ? r.field : r.field === 'data' ? field : r.field, message: storeProblem(w, r)! });
      setProblem(null);
      setMade(r.data.app);
      if (r.data.secret) { setSecret(r.data.secret); setCopied(null); }
      if (said) setNote(said);
    });
  const picture = (as: 'icon' | 'picture') =>
    after(as, as === 'icon' ? 'icon' : 'pictures', async (mine) => {
      const p = await pickPreviewPicture();
      if (!p) return null;
      if (typeof p === 'string') return stop(as === 'icon' ? 'icon' : 'pictures', w.t(p === 'small' ? 'market.pictureSmall' : 'market.pictureUnreadable'));
      return { path: `/v1/store/making/apps/${mine.id}/pictures`, body: { ...p, ...(as === 'icon' ? { as } : {}) } };
    });
  const file = () =>
    after('code', 'code', async (mine) => {
      const x = await pickItemFile(['html', 'htm']);
      if (!x) return null;
      if (x.size > S.miniApp.maxBytes) return stop('code', w.t('market.fileTooBig', { size: w.size(S.miniApp.maxBytes) }));
      return { path: `/v1/store/making/apps/${mine.id}/code`, body: { page: await new Response(x.blob).text() } };
    });
  const drop = (pid: string) =>
    run('drop', async () => {
      const r = await session.api.put<{ app: MadeApp }>(`/v1/store/making/apps/${a!.id}`, { pictures: a!.pictures.filter((p) => p.id !== pid).map((p) => p.id) });
      if (r.ok) setMade(r.data.app);
      else setProblem({ message: storeProblem(w, r)! });
    });

  if (loading) return <Page testID="screen-discover.store-edit"><Padded><Skeleton shape="record" /></Padded></Page>;
  const amount = centsOf(f.amount);
  const head = (key: WordKey, hint?: string) => (
    <View style={{ gap: space.xxs }}>
      <Text variant="heading.card" accessibilityRole="header">{w.t(key)}</Text>
      {hint ? <Text variant="body.secondary" tone="secondary">{hint}</Text> : null}
    </View>
  );
  return (
    <Page testID="screen-discover.store-edit">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <Text variant="body.secondary" tone="secondary" testID="store-edit-state">{a ? stateWords(w, a) : w.t('store.editIntro')}</Text>
          {a?.reason && (a.state === 'declined' || a.off) ? <Banner tone="warning" icon="failed" message={w.t('market.putRight', { why: isolate(a.reason) })} testID="store-edit-reason" /> : null}
          {a?.people ? <Text variant="body.secondary" testID="store-edit-people">{w.t('store.people', { count: w.number(a.people) })}</Text> : null}
          {a ? null : (
            <View style={{ gap: space.xs }}>
              {head('store.field.kind')}
              <Choice<AppKind> layout="list" label={w.t('store.field.kind')} value={f.kind} onChange={(kind) => set({ kind, uses: f.uses.filter((u) => usesFor(kind).includes(u)) })} options={openKinds.map((k) => ({ value: k, label: kindWords(w, k), hint: w.t(`store.kindHint.${k}` as WordKey) }))} flush testID="store-edit-kind" />
              {wrong('kind')}
            </View>
          )}
          {f.kind ? (
            <>
              <View style={{ gap: space.xs }}>
                {head('store.field.category')}
                <Choice layout="list" label={w.t('store.field.category')} value={f.category} onChange={(category) => set({ category })} options={S.categories.map((c) => ({ value: c, label: w.t(`store.cat.${c}` as WordKey) }))} flush testID="store-edit-category" />
                {wrong('category')}
              </View>
              <TextField label={w.t('store.field.name')} value={f.name} onChangeText={(name) => set({ name })} maxLength={L.nameMax} counter error={err('name')} testID="store-edit-name" />
              <TextField label={w.t('store.field.line')} value={f.line} onChangeText={(line) => set({ line })} maxLength={L.lineMax} counter error={err('line')} testID="store-edit-line" />
              <TextField label={w.t('store.field.about')} hint={w.t('store.field.aboutHint')} value={f.about} onChangeText={(about) => set({ about })} maxLength={L.aboutMax} multiline counter error={err('about')} testID="store-edit-about" />
              <View style={{ gap: space.sm }}>
                {head('store.field.icon', w.t('store.field.iconHint'))}
                {a?.icon ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                    <AppIcon app={{ id: a.id, name: f.name || '?', category: f.category ?? 'tools' }} size={parts.store.iconLarge} path={`/v1/store/apps/${a.id}/pictures/${a.icon.id}?w=320`} />
                    {a.icon.status === 'shown' ? null : <Text variant="meta.footnote" tone="secondary" style={{ flex: 1 }}>{w.t('market.pictureChecking')}</Text>}
                  </View>
                ) : null}
                <Button variant="secondary" fullWidth icon="photo" label={w.t(a?.icon ? 'store.changeIcon' : 'store.addIcon')} loading={busy === 'icon'} disabled={busy !== null} onPress={() => void picture('icon')} testID="store-edit-icon" />
                {wrong('icon')}
              </View>
              <View style={{ gap: space.sm }}>
                {head('store.field.pictures')}
                {a?.pictures.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {a.pictures.map((p, i) => (
                      <View key={p.id} style={{ width: parts.market.thumb, gap: space.xs }} testID={`store-edit-picture-${p.id}`}>
                        <View accessible accessibilityRole="image" accessibilityLabel={w.t('market.pageOf', { n: w.number(i + 1), total: w.number(a.pictures.length) })} style={{ height: parts.market.thumb, borderRadius: parts.market.thumbRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
                          <PictureImage path={`/v1/store/apps/${a.id}/pictures/${p.id}?w=320`} />
                        </View>
                        {p.status === 'shown' ? null : <Text variant="meta.footnote" tone="secondary">{w.t('market.pictureChecking')}</Text>}
                        <Button size="sm" variant="secondary" label={w.t('common.remove')} accessibilityLabel={w.t('market.removePicture', { n: w.number(i + 1) })} disabled={busy !== null} onPress={() => void drop(p.id)} testID={`store-edit-picture-${p.id}-remove`} />
                      </View>
                    ))}
                  </View>
                ) : null}
                <Button variant="secondary" fullWidth icon="photo" label={w.t('market.addPicture')} loading={busy === 'picture'} needs={[(a?.pictures.length ?? 0) >= L.maxPictures && w.t('need.full', { n: w.number(L.maxPictures) })]} disabled={busy !== null} onPress={() => void picture('picture')} testID="store-edit-add-picture" />
                {wrong('pictures')}
              </View>
              {f.kind === 'mini-app' ? (
                <View style={{ gap: space.sm }}>
                  {head('store.field.file', w.t('store.field.fileHint', { size: w.size(S.miniApp.maxBytes) }))}
                  {a?.codeBytes ? <Text variant="body.primary" testID="store-edit-file-ready">{w.t('store.fileReady', { size: w.size(a.codeBytes) })}</Text> : null}
                  {a?.codeBytes ? <FileCheckLine check={a.codeCheck} who="mine" id="code" /> : null}
                  <Button variant="secondary" fullWidth icon="add" label={w.t(a?.codeBytes ? 'store.changeFile' : 'store.addFile')} loading={busy === 'code'} disabled={busy !== null} onPress={() => void file()} testID="store-edit-file" />
                  {a?.codeBytes ? <Button variant="secondary" fullWidth icon="play" label={w.t('store.tryIt')} disabled={busy !== null} loading={busy === 'try'} onPress={() => void run('try', async () => { const mine = await save(); if (mine) runApp(nav, { id: mine.id, name: mine.name || w.t('store.untitled') }, true, mine.together !== undefined && mine.together !== 'no'); })} testID="store-edit-try" /> : null}
                  {wrong('code')}
                </View>
              ) : (
                <>
                  <TextField label={w.t('store.field.address')} hint={w.t('store.field.addressHint')} value={f.address} onChangeText={(address) => set({ address })} autoCapitalize="none" autoCorrect={false} inputMode="url" maxLength={300} error={err('address')} testID="store-edit-address" />
                  <TextField label={w.t('store.field.returns')} hint={w.t('store.field.returnsHint', { n: w.number(S.connectedApp.maxReturnAddresses) })} value={f.returns} onChangeText={(returns) => set({ returns })} autoCapitalize="none" autoCorrect={false} multiline maxLength={1600} error={err('returns')} testID="store-edit-returns" />
                  {a ? (
                    <View style={{ gap: space.sm }}>
                      {head('store.secret', w.t('store.secretHint'))}
                      {/* The ID alone on its line: chosen by hand, nothing invisible comes with it. */}
                      <View>
                        <Text variant="body.secondary" tone="secondary">{w.t('store.appId')}</Text>
                        <Text variant="body.primary" selectable style={{ writingDirection: 'ltr', alignSelf: 'flex-start' }} testID="store-edit-app-id">{a.id}</Text>
                      </View>
                      {secret ? (
                        <Card testID="store-edit-secret">
                          <View style={{ gap: space.sm }}>
                            {/* A field, so the whole secret can be chosen and copied as it is on every device. */}
                            <TextField label={w.t('store.secretYours')} hint={w.t('store.secretOnce')} value={secret} onChangeText={() => undefined} multiline autoCapitalize="none" autoCorrect={false} secret="kept" testID="store-edit-secret-shown" />
                            <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('store.secretCopy')} onPress={() => void copySecret()} testID="store-edit-secret-copy" /></View>
                            <View accessibilityLiveRegion="polite">{copied ? <Text variant="body.secondary" testID="store-edit-secret-copied">{copied}</Text> : null}</View>
                          </View>
                        </Card>
                      ) : null}
                      <Button variant="secondary" fullWidth icon="lock" label={w.t(a.hasSecret ? 'store.secretNew' : 'store.secretMake')} loading={busy === 'secret'} disabled={busy !== null} onPress={() => void after('secret', 'returns', async (mine) => ({ path: `/v1/store/making/apps/${mine.id}/secret` }))} testID="store-edit-secret-make" />
                    </View>
                  ) : null}
                </>
              )}
              <View style={{ gap: space.xs }}>
                {head('store.field.uses', w.t('store.field.usesHint'))}
                {usesFor(f.kind).map((u) => <Check key={u} flush label={useWords(w, u)} hint={w.t(`store.useHint.${u}` as WordKey)} checked={f.uses.includes(u)} onChange={(yes) => set({ uses: yes ? [...f.uses, u] : f.uses.filter((x) => x !== u) })} testID={`store-edit-use-${u}`} />)}
                {wrong('uses')}
              </View>
              <TextField label={w.t('store.field.keeps')} hint={w.t('store.field.keepsHint')} value={f.keeps} onChangeText={(keeps) => set({ keeps })} multiline maxLength={L.keepsMax} counter error={err('keeps')} testID="store-edit-keeps" />
              <View style={{ gap: space.sm }}>
                <Choice label={w.t('market.addLanguage')} value={null} onChange={(c) => set({ languages: f.languages.includes(c) ? f.languages : [...f.languages, c] })} options={languageOptions(w.lang, f.languages)} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} jumpLabel={w.t('market.jump')} flush testID="store-edit-language" />
                {f.languages.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {f.languages.map((c) => <Button key={c} size="sm" variant="secondary" icon="close" label={languageLabel(c, w.lang)} accessibilityLabel={w.t('market.removeName', { name: languageLabel(c, w.lang) })} onPress={() => set({ languages: f.languages.filter((y) => y !== c) })} testID={`store-edit-language-${c}-remove`} />)}
                  </View>
                ) : null}
                {wrong('languages')}
              </View>
              <Segmented label={w.t('store.field.offline')} value={f.offline} onChange={(offline) => set({ offline })} options={(['yes', 'partly', 'no'] as const).map((k) => ({ value: k, label: w.t(`store.off.${k}` as WordKey) }))} testID="store-edit-offline" />
              <Check flush label={w.t('store.field.lite')} checked={f.lite} onChange={(lite) => set({ lite })} testID="store-edit-lite" />
              {f.kind === 'mini-app' ? (
                <View style={{ gap: space.xs }}>
                  {head('store.field.together')}
                  <Text variant="meta.footnote" tone="secondary">{w.t('store.field.togetherHint')}</Text>
                  <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('store.field.together')} value={f.together} onChange={(together) => set({ together })} options={(['no', 'owners', 'everyone'] as const).map((k) => ({ value: k, label: w.t(`store.together.way.${k}` as WordKey), hint: k === 'no' ? undefined : w.t(`store.together.wayHint.${k}` as WordKey) }))} flush testID="store-edit-together" />
                </View>
              ) : null}
              <View style={{ gap: space.md }}>
                <Segmented label={w.t('market.fact.price')} value={f.free} onChange={(free) => set({ free })} options={[{ value: 'free', label: w.t('store.free') }, { value: 'price', label: w.t('store.withPrice') }]} testID="store-edit-free" />
                {f.free === 'price' ? (
                  <>
                    <Segmented label={w.t('store.wayLabel')} value={f.way} onChange={(way) => set({ way })} options={(['once', 'monthly'] as const).map((k) => ({ value: k, label: w.t(`store.way.${k}` as WordKey) }))} testID="store-edit-way" />
                    <TextField label={w.t('store.priceUsd')} hint={amount ? `${w.t('market.youKeep', { amount: money(w, appKept(amount), S.price.currency) })} ${w.t('market.bandsNote', { amount: money(w, priceIn(amount, 'D'), S.price.currency) })}` : w.t('market.notAPrice')} value={f.amount} onChangeText={(t) => set({ amount: t })} inputMode="decimal" maxLength={9} testID="store-edit-price" />
                    <View style={{ gap: space.xs }}>
                    {head('store.trial')}
                    <Choice order={{ fixed: 'amounts' }} layout="list" label={w.t('store.trial')} value={String(f.trialDays)} onChange={(n) => set({ trialDays: Number(n) })} options={S.price.trialDays.map((n) => ({ value: String(n), label: n ? w.tn('store.trialDays', n) : w.t('store.noTrial') }))} flush testID="store-edit-trial" />
                    </View>
                    <Check flush label={w.t('store.lower')} hint={w.t('store.lowerHint')} checked={lower} onChange={setLower} testID="store-edit-lower" />
                    {lower && amount ? (['B', 'C', 'D'] as const).map((b) => <TextField key={b} label={w.t('store.band', { band: b, price: money(w, priceIn(amount, b), S.price.currency) })} value={f.bands[b]} onChangeText={(t) => set({ bands: { ...f.bands, [b]: t } })} inputMode="decimal" maxLength={9} testID={`store-edit-band-${b}`} />) : null}
                    <Check flush label={w.t('store.field.family')} checked={f.family} onChange={(family) => set({ family })} testID="store-edit-family" />
                  </>
                ) : null}
                {wrong('price')}
              </View>
              {a ? <OnSite kind="app" id={a.id} /> : null}
              {a?.hasLive ? <TextField label={w.t('store.whatsNew')} hint={w.t('market.whatChangedHint')} value={f.whatsNew} onChangeText={(whatsNew) => set({ whatsNew })} maxLength={L.whatsNewMax} multiline counter error={err('whatsNew')} testID="store-edit-new" /> : null}
              {a?.missing.length ? <Banner tone="info" icon="pending" message={w.t('store.stillNeeds', { what: a.missing.map((m) => w.t(`store.missing.${m}` as WordKey)).join(' · ') })} testID="store-edit-missing" /> : null}
            </>
          ) : null}
          {problem && !SHOWN.includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.field === 'checks' ? w.t('market.checksFirst') : problem.message} testID="store-edit-problem" /> : null}
          {note ? <Banner tone="success" icon="check" message={note} testID="store-edit-note" /> : null}
          {f.kind ? (
            <View style={{ gap: space.sm }}>
              <Button fullWidth icon="send" label={w.t('store.sendCheck')} loading={busy === 'send'} needs={[f.name.trim().length < L.nameMin && { say: w.t('need.add', { what: w.t('store.missing.name') }), field: 'store-edit-name' }, f.line.trim().length < L.lineMin && { say: w.t('need.add', { what: w.t('store.missing.line') }), field: 'store-edit-line' }, f.about.trim().length < L.aboutMin && { say: w.t('need.add', { what: w.t('store.missing.about') }), field: 'store-edit-about' }, ...(a?.missing ?? []).filter((m) => m === 'icon' || m === 'code').map((m) => ({ say: w.t('need.add', { what: w.t(`store.missing.${m}` as WordKey) }), field: m === 'icon' ? 'store-edit-icon' : 'store-edit-file' })), a?.state === 'waiting' && w.t('need.waiting')]} disabled={busy !== null} onPress={() => void after('send', 'checks', async (mine) => ({ path: `/v1/store/making/apps/${mine.id}/send` }), w.t('store.sent'))} testID="store-edit-send" />
              <Button fullWidth variant="secondary" label={w.t('market.saveDraft')} loading={busy === 'save'} disabled={busy !== null} onPress={() => void run('save', async () => { if (await save()) setNote(w.t('market.draftSaved')); })} testID="store-edit-save" />
              <Text variant="meta.footnote" tone="secondary">{w.t('store.checkedBy')}</Text>
              {a?.hasLive ? <Button fullWidth variant="secondary" label={w.t('store.seePage')} onPress={() => openApp(nav, a.id)} testID="store-edit-page" /> : null}
              {a?.hasLive && !a.off ? <Button fullWidth variant="secondary" icon={a.paused ? 'play' : 'pause'} label={w.t(a.paused ? 'store.resume' : 'store.pause')} loading={busy === 'pause'} disabled={busy !== null} onPress={() => void run('pause', async () => { const r = await session.api.post<{ app: MadeApp }>(`/v1/store/making/apps/${a.id}/pause`, { on: !a.paused }); if (r.ok) setMade(r.data.app); else setProblem({ message: storeProblem(w, r)! }); })} testID="store-edit-pause" /> : null}
            </View>
          ) : null}
        </View>
      </Padded>
    </Page>
  );
}
