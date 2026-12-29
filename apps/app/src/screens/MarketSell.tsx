/**
 * Selling on YuhMarket (L18; registers/market.v1.json listing, files): read the seller rules once, make items, and send each
 * one for its check by a person before anyone sees it. Free items need nothing more; a price needs the seller checks first,
 * which say honestly what they wait for. The form saves as you go, shows what you keep of each price, and says what is
 * still missing. What people already see stays on sale while a change waits.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { billing } from '@yuhshi/registers/billing';
import { fileTypesFor, keptOf, market as M, marketCategory, plainDigits, priceIn, waysFor, type Prices, type SaleWay } from '@yuhshi/registers/market';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, EmptyState, IconButton, Row, Segmented, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { FileCheckLine } from '../components/MarketFileCheck';
import { OnSite } from '../components/OnSite';
import { Padded, Page, Section } from '../components/Chrome';
import { PictureImage } from '../components/Still';
import { useApp } from '../context';
import { languageLabel, languageOptions } from '../lists';
import { categoryName, chosenListing, isolate, money, openEditor, openOrder, problemWords, type MyListing, type OrderView, type SellerState } from '../market';
import { pickItemFile, pickPreviewPicture, sendItemFile } from '../market-upload';
import { orderLine } from './MarketLibrary';
import { LicensingSide } from '../components/LicensingSide';
import type { Navigate } from './Shell';
import { need, needChoice, needTick } from '../needs';

const L = M.listing;
/** The least a payment partner takes for one payment, in cents (`smallestChargeCents`). */
const SMALLEST = billing.plans.smallestChargeCents;
/** Where on the form each missing thing is put right. */
const FIELD: Record<string, string> = { title: 'market-edit-title', about: 'market-edit-about', files: 'market-edit-add-file', clip: 'market-edit-add-clip', preview: 'market-edit-add-picture', price: 'market-edit-free', culture: 'market-edit-culture' };
type Selling = { seller: SellerState; listings: MyListing[] };
const stateWords = (w: Words, l: MyListing) => w.t(`market.state.${l.takenDown ? 'takenDown' : l.paused ? 'paused' : l.state === 'draft' && l.hasLive ? 'changing' : l.state === 'waiting' && l.hasLive ? 'updateWaiting' : l.state}` as WordKey);

export function MarketSelling({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [data, setData] = useState<Selling | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<Selling>('/v1/market/selling');
    if (!r.ok) return setProblem(problemWords(w, r));
    setProblem(null);
    setData(r.data);
    const sold = await session.api.get<{ orders: OrderView[] }>('/v1/market/orders?as=seller');
    if (sold.ok) setOrders(sold.data.orders);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  const post = async (path: string, said?: WordKey) => {
    setBusy(true);
    const r = await session.api.post(path);
    setBusy(false);
    if (!r.ok) return setNote(problemWords(w, r));
    setNote(said ? w.t(said) : null);
    await load();
  };
  const s = data?.seller;
  return (
    <Page testID="screen-discover.market-selling">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="market-selling-problem" /> : null}
          {note ? <Banner tone="info" icon="market" message={note} testID="market-selling-note" /> : null}
          {!data && !problem ? <Skeleton shape="list" rows={3} /> : null}
          {s && !s.ageChecked ? (
            <EmptyState kind="first-use" icon="safety" title={w.t('market.sellAge')} body={w.t('market.sellAgeBody')} action={{ label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="market-sell-age" />
          ) : s && !s.rulesRead ? (
            <Card testID="market-rules">
              <View style={{ gap: space.md }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t('market.rulesTitle')}</Text>
                {(['yours', 'never', 'culture', 'honest', 'inside', 'check'] as const).map((k) => (
                  <Text key={k} variant="body.primary">{w.t(`market.rule.${k}` as WordKey)}</Text>
                ))}
                <Check flush label={w.t('market.rulesRead')} checked={read} onChange={setRead} testID="market-rules-read" />
                <Button fullWidth label={w.t('market.startSelling')} needs={[needTick(w, read, { label: w.t('market.rulesRead'), field: 'market-rules-read' })]} loading={busy} onPress={() => void post('/v1/market/selling/rules')} testID="market-rules-go" />
              </View>
            </Card>
          ) : s ? (
            <>
              {s.paused !== null ? <Banner tone="warning" icon="pause" message={w.t('market.sellerPaused', { why: s.paused })} testID="market-seller-paused" /> : null}
              <Button fullWidth icon="add" label={w.t('market.newItem')} needs={[need(!(s.paused !== null), w.t('need.paused'))]} onPress={() => openEditor(nav, null)} testID="market-new" />
            </>
          ) : null}
        </View>
      </Padded>
      {s?.rulesRead ? (
        <>
          {data!.listings.length ? (
            <Section title={w.t('market.yourItems')}>
              {data!.listings.map((l) => <Row key={l.id} icon={l.onSale ? 'check' : l.state === 'declined' ? 'failed' : l.state === 'waiting' ? 'pending' : 'edit'} title={isolate(l.title || w.t('market.untitled'))} detail={`${categoryName(w, l.category)} · ${stateWords(w, l)}`} onPress={() => openEditor(nav, l.id)} testID={`market-listing-${l.id}`} />)}
            </Section>
          ) : (
            <Padded><Text variant="body.secondary" tone="secondary" testID="market-no-items">{w.t('market.noItems')}</Text></Padded>
          )}
          {orders.length ? (
            <Section title={w.t('market.sold')}>
              {orders.map((o) => <Row key={o.id} icon="wallet" title={isolate(o.title)} detail={`${o.number} · ${orderLine(w, o)}`} onPress={() => openOrder(nav, o.id)} testID={`market-sold-${o.id}`} />)}
            </Section>
          ) : null}
          <Section><Row icon="market" title={w.t('shop.yours')} detail={w.t('shop.yoursHint')} onPress={() => nav.open('discover.shop-edit')} testID="market-your-shop" /></Section>
          <Section title={w.t('market.checks')} hint={w.t(s.approved ? 'market.checksDone' : 'market.checksHint')}>
            {(['identity', 'payout'] as const).map((k) => <Row key={k} icon={s[k] ? 'check' : 'pending'} title={w.t(`market.check.${k}` as WordKey)} detail={w.t(s[k] ? 'market.checkPassed' : 'market.checkGo')} {...(s[k] ? {} : { onPress: () => nav.open('profile.getting-paid') })} testID={`market-check-${k}`} />)}
            <Row icon={s.approved ? 'check' : 'pending'} title={w.t('market.check.people')} detail={w.t(s.approved ? 'market.checkPassed' : 'market.checkPeopleHint')} testID="market-check-people" />
          </Section>
          {s.approved || s.asked ? null : <Padded><Button fullWidth variant="secondary" icon="safety" label={w.t('market.askChecks')} loading={busy} onPress={() => void post('/v1/market/selling/checks', 'market.checksAsked')} testID="market-ask-checks" /></Padded>}
        </>
      ) : null}
    </Page>
  );
}

/** "4.99" or "4,99" as cents; null when it isn't an amount. */
export function centsOf(text: string): number | null {
  const m = /^\s*(\d{1,6})(?:\.(\d{1,2}))?\s*$/.exec(plainDigits(text));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0) : null;
}
/** A price ready to edit, in the reader's own digits and decimal mark (geo formats). */
export const plain = (w: Words, cents: number | undefined) => (cents === undefined ? '' : w.number(cents / 100, { minimumFractionDigits: 2, useGrouping: false }));

export function MarketEdit({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const [l, setListing] = useState<MyListing | null>(null);
  const [loading, setLoading] = useState(chosenListing() !== null);
  const [category, setCategory] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [about, setAbout] = useState('');
  const [sample, setSample] = useState('');
  const [whatsNew, setWhatsNew] = useState('');
  const [free, setFree] = useState<'free' | 'price'>('free');
  const [amounts, setAmounts] = useState<Partial<Record<SaleWay, string>>>({});
  const [languages, setLanguages] = useState<string[]>([]);
  const [offline, setOffline] = useState(true);
  const [culture, setCulture] = useState<'mine' | 'advisor' | null>(null);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [share, setShare] = useState(0);
  const [asking, setAsking] = useState(false);
  const id = useRef<string | null>(chosenListing());

  const fill = useCallback((x: MyListing) => {
    id.current = x.id;
    setListing(x);
    setCategory(x.category);
    setTitle(x.title);
    setAbout(x.about);
    setSample(x.sample ?? '');
    setWhatsNew(x.whatsNew ?? '');
    setLanguages(x.languages);
    setOffline(x.offline);
    setCulture(x.culture);
    setFree(Object.keys(x.prices).some((k) => k !== 'free') ? 'price' : 'free');
    setAmounts(Object.fromEntries(Object.entries(x.prices).filter(([k]) => k !== 'free').map(([k, v]) => [k, plain(w, v as number)])));
  }, []);
  useEffect(() => {
    if (!id.current) return;
    void session.api.get<Selling>('/v1/market/selling').then((r) => {
      setLoading(false);
      const mine = r.ok ? r.data.listings.find((x) => x.id === id.current) : undefined;
      if (mine) fill(mine);
      else setProblem({ message: problemWords(w, r) ?? w.t('market.itemGone') });
    });
  }, [session, w, fill]);
  // While a file is being checked for viruses, only what the check says is asked again; nothing typed is touched.
  const checking = Boolean(l?.files.some((f) => f.check === 'checking'));
  useEffect(() => {
    if (!checking) return;
    const t = setInterval(() => {
      void session.api.get<Selling>('/v1/market/selling').then((r) => {
        const mine = r.ok ? r.data.listings.find((x) => x.id === id.current) : undefined;
        if (mine) setListing((was) => was && { ...was, files: was.files.map((f) => ({ ...f, check: mine.files.find((x) => x.id === f.id)?.check ?? f.check })) });
      });
    }, 15_000);
    return () => clearInterval(t);
  }, [checking, session]);

  const ways = useMemo(() => (category ? waysFor(category) : []), [category]);
  const lowest = Math.min(...ways.map((x) => centsOf(amounts[x] ?? '') || Infinity).concat(Infinity));
  const kind = category ? marketCategory(category).category.preview : null;
  const media = kind === 'audio' || kind === 'video';
  const cultural = category ? 'cultureRules' in marketCategory(category).group : false;
  const categories = useMemo(() => M.groups.filter((g) => !('opensIn' in g)).flatMap((g) => g.categories.map((c) => ({ value: c.id, label: categoryName(w, c.id), keywords: `${w.t(`market.group.${g.id}` as WordKey)} ${c.label.en}` }))), [w]);
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);

  /** Everything on the form, sent as it stands; null (with the reason beside its field) when it can't be kept. */
  const save = async (): Promise<MyListing | null> => {
    if (!category) return setProblem({ field: 'category', message: w.t('market.chooseCategory') }), null;
    const prices: Prices = free === 'free' ? { free: true } : {};
    if (free === 'price')
      for (const way of ways) {
        const text = amounts[way]?.trim();
        if (!text) continue;
        const cents = centsOf(text);
        if (cents === null) return setProblem({ field: 'prices', message: w.t('market.notAPrice') }), null;
        prices[way] = cents;
      }
    const body = { category, title, about, languages, offline, prices, sample, culture: cultural ? culture : null, whatsNew };
    const r = id.current ? await session.api.put<{ listing: MyListing }>(`/v1/market/listings/${id.current}`, body) : await session.api.post<{ listing: MyListing }>('/v1/market/listings', body);
    if (!r.ok) return setProblem({ field: r.field, message: problemWords(w, r)! }), null;
    setProblem(null);
    id.current = r.data.listing.id;
    setListing(r.data.listing);
    return r.data.listing;
  };
  const run = async (what: string, f: () => Promise<void>) => {
    setBusy(what);
    setNote(null);
    try {
      await f();
    } finally {
      setBusy(null);
    }
  };
  const addFile = (role: 'item' | 'clip') =>
    run(role, async () => {
      const mine = await save();
      if (!mine) return;
      const allowed = fileTypesFor(mine.category).filter((e) => role === 'item' || e !== 'zip');
      const f = await pickItemFile(allowed);
      if (!f) return;
      if (f.size > M.files.maxBytes) return setProblem({ field: 'files', message: w.t('market.fileTooBig', { size: w.size(M.files.maxBytes) }) });
      setShare(0);
      const r = await sendItemFile(session.api, mine.id, f, role, setShare);
      if (!r.ok) return setProblem({ field: 'files', message: problemWords(w, r)! });
      setProblem(null);
      setListing(r.data.listing);
    });
  const addPicture = () =>
    run('picture', async () => {
      const mine = await save();
      if (!mine) return;
      const p = await pickPreviewPicture();
      if (!p) return;
      if (typeof p === 'string') return setProblem({ field: 'pictures', message: w.t(p === 'small' ? 'market.pictureSmall' : 'market.pictureUnreadable') });
      const r = await session.api.post<{ listing: MyListing }>(`/v1/market/listings/${mine.id}/pictures`, p);
      if (!r.ok) return setProblem({ field: 'pictures', message: problemWords(w, r)! });
      setProblem(null);
      setListing(r.data.listing);
    });
  const drop = (path: string, body?: Record<string, unknown>) =>
    run('drop', async () => {
      const r = body ? await session.api.put<{ listing: MyListing }>(path, body) : await session.api.del<{ listing: MyListing }>(path);
      if (r.ok) setListing(r.data.listing);
      else setProblem({ message: problemWords(w, r)! });
    });
  const send = () =>
    run('send', async () => {
      if (!(await save())) return;
      const r = await session.api.post<{ listing: MyListing }>(`/v1/market/listings/${id.current}/send`);
      if (!r.ok) return setProblem({ field: r.field, message: r.field === 'checks' ? w.t('market.checksFirst') : problemWords(w, r)! });
      setListing(r.data.listing);
      setNote(w.t(r.data.listing.state === 'waiting' ? 'market.sent' : 'market.priceChanged'));
    });
  const pause = (on: boolean) =>
    run('pause', async () => {
      const r = await session.api.post<{ listing: MyListing }>(`/v1/market/listings/${id.current}/pause`, { on });
      if (r.ok) setListing(r.data.listing);
      else setProblem({ message: problemWords(w, r)! });
    });
  const remove = () =>
    run('remove', async () => {
      const r = await session.api.del<{ kept: boolean }>(`/v1/market/listings/${id.current}`);
      if (!r.ok) return setProblem({ message: problemWords(w, r)! });
      nav.back();
    });

  if (loading) return <Page testID="screen-discover.market-edit"><Padded><Skeleton shape="record" /></Padded></Page>;
  const clip = l?.clip?.clip ?? l?.files[0]?.clip ?? null;
  const most = kind === 'pages' ? M.previews.byKind.pages.maxPages : L.maxPictures;
  const missing = l?.missing ?? [];
  // What the form itself still needs, as it stands now and not as it was last saved (rule "before-sending").
  const short: string[] = [
    ...(title.trim().length < L.titleMin ? ['title'] : []),
    ...(about.trim().length < 10 ? ['about'] : []),
    ...(l ? missing.filter((m) => m === 'files' || m === 'clip' || (m === 'preview' && !sample.trim())) : ['files']),
    ...(free !== 'free' && !Number.isFinite(lowest) ? ['price'] : []),
    ...(cultural && !culture ? ['culture'] : []),
  ];
  const cheapest = free === 'price' && Number.isFinite(lowest) ? priceIn(lowest, 'D') : null;
  return (
    <Page testID="screen-discover.market-edit">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          {l ? <Text variant="body.secondary" tone="secondary" testID="market-edit-state">{stateWords(w, l)}</Text> : <Text variant="body.secondary" tone="secondary">{w.t('market.editIntro')}</Text>}
          {l?.reason && (l.state === 'declined' || l.takenDown) ? <Banner tone="warning" icon="failed" message={w.t('market.putRight', { why: isolate(l.reason) })} testID="market-edit-reason" /> : null}
          <View style={{ gap: space.xs }}>
            <Choice label={w.t('market.fact.category')} value={category} onChange={(c) => { setCategory(c); setAmounts({}); setProblem(null); }} options={categories} layout="menu" search={{ label: w.t('market.findCategory'), empty: (query) => w.t('market.noneFor', { q: query }) }} jumpLabel={w.t('market.jump')} flush testID="market-edit-category" />
            {err('category') ? <Text variant="meta.footnote" color={colors.state.error.text}>{err('category')}</Text> : null}
          </View>
          <TextField label={w.t('market.field.title')} value={title} onChangeText={setTitle} maxLength={L.titleMax} counter error={err('title')} testID="market-edit-title" />
          <TextField label={w.t('market.field.about')} hint={w.t('market.field.aboutHint')} value={about} onChangeText={setAbout} maxLength={L.aboutMax} multiline counter error={err('about')} testID="market-edit-about" />
          {category ? (
            <>
              <View style={{ gap: space.sm }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t('market.field.files')}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t('market.field.filesHint', { types: fileTypesFor(category).map((x) => x.toUpperCase()).join(', '), size: w.size(M.files.maxBytes) })}</Text>
                {l?.files.map((f) => (
                  <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID={`market-edit-file-${f.id}`}>
                    <View style={{ flex: 1 }}>
                      <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(f.name)}</Text>
                      <Text variant="meta.footnote" tone="secondary">{w.size(f.bytes)}</Text>
                      <FileCheckLine check={f.check} who="mine" id={f.id} />
                    </View>
                    <IconButton icon="delete" accessibilityLabel={w.t('market.removeName', { name: f.name })} onPress={() => void drop(`/v1/market/listings/${l.id}/files/${f.id}`)} testID={`market-edit-file-${f.id}-remove`} />
                  </View>
                ))}
                <Button variant="secondary" fullWidth icon="add" label={busy === 'item' && share > 0 ? w.t('market.sending', { percent: w.number(share, { style: 'percent' }) }) : w.t('market.addFile')} loading={busy === 'item' && share === 0} needs={[need(!((l?.files.length ?? 0) >= M.files.maxFiles), w.t('need.full', { n: w.number(M.files.maxFiles) }))]} disabled={busy !== null} onPress={() => void addFile('item')} testID="market-edit-add-file" />
                {err('files') || err('data') ? <Text variant="meta.footnote" color={colors.state.error.text} testID="market-edit-file-problem">{err('files') ?? err('data')}</Text> : null}
              </View>
              <View style={{ gap: space.sm }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t('market.field.preview')}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t(`market.previewHint.${kind!}` as WordKey)}</Text>
                {media ? (
                  <>
                    {clip ? <Text variant="body.primary" testID="market-edit-clip">{w.t('market.clipReady', { n: w.number(Math.round(clip.seconds)) })}</Text> : null}
                    {l?.files.length && !l.files[0]!.clip ? <Button variant="secondary" fullWidth icon={kind === 'audio' ? 'music' : 'video'} label={w.t(l.clip ? 'market.changeClip' : 'market.addClip')} loading={busy === 'clip'} disabled={busy !== null} onPress={() => void addFile('clip')} testID="market-edit-add-clip" /> : null}
                  </>
                ) : (
                  <>
                    {kind === 'sample' ? <TextField label={w.t('market.field.sample')} value={sample} onChangeText={setSample} maxLength={L.sampleMax} multiline counter error={err('sample')} testID="market-edit-sample" /> : null}
                    {l?.pictures.length ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                        {l.pictures.map((p, i) => (
                          <View key={p.id} style={{ minWidth: parts.market.thumb, maxWidth: parts.market.thumb * 1.5, gap: space.xs }} testID={`market-edit-picture-${p.id}`}>
                            <View accessible accessibilityRole="image" accessibilityLabel={w.t('market.pageOf', { n: w.number(i + 1), total: w.number(l.pictures.length) })} style={{ height: parts.market.thumb, borderRadius: parts.market.thumbRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
                              <PictureImage path={`/v1/market/listings/${l.id}/pictures/${p.id}`} />
                            </View>
                            {p.status === 'shown' ? null : <Text variant="meta.footnote" tone="secondary">{w.t('market.pictureChecking')}</Text>}
                            <Button size="sm" variant="secondary" label={w.t('common.remove')} accessibilityLabel={w.t('market.removePicture', { n: w.number(i + 1) })} disabled={busy !== null} onPress={() => void drop(`/v1/market/listings/${l.id}`, { pictures: l.pictures.filter((x) => x.id !== p.id).map((x) => x.id) })} testID={`market-edit-picture-${p.id}-remove`} />
                          </View>
                        ))}
                      </View>
                    ) : null}
                    <Button variant="secondary" fullWidth icon="photo" label={w.t(kind === 'pages' ? 'market.addPage' : 'market.addPicture')} loading={busy === 'picture'} needs={[need(!((l?.pictures.length ?? 0) >= most), w.t('need.full', { n: w.number(most) }))]} disabled={busy !== null} onPress={() => void addPicture()} testID="market-edit-add-picture" />
                  </>
                )}
                {err('pictures') ? <Text variant="meta.footnote" color={colors.state.error.text}>{err('pictures')}</Text> : null}
              </View>
              <View style={{ gap: space.md }}>
                <Segmented label={w.t('market.fact.price')} value={free} onChange={setFree} options={[{ value: 'free', label: w.t('market.free') }, { value: 'price', label: w.t('market.withPrice') }]} testID="market-edit-free" />
                {free === 'price'
                  ? ways.map((way) => {
                      const cents = centsOf(amounts[way] ?? '');
                      const kept = l?.keeps[way] !== undefined && l.prices[way] === cents ? l.keeps[way]! : cents === null ? null : keptOf(cents, way);
                      return <TextField key={way} label={w.t('market.priceFor', { way: w.t(`market.way.${way}` as WordKey) })} hint={kept === null || !cents ? w.t(`market.wayHint.${way}` as WordKey) : w.t('market.youKeep', { amount: money(w, kept, L.price.currency) })} value={amounts[way] ?? ''} onChangeText={(t) => setAmounts((a) => ({ ...a, [way]: t }))} inputMode="decimal" maxLength={9} testID={`market-edit-price-${way}`} />;
                    })
                  : null}
                {free === 'price' && Number.isFinite(lowest) ? <Text variant="body.secondary" tone="secondary" testID="market-edit-bands">{w.t('market.bandsNote', { amount: money(w, priceIn(lowest, 'D'), L.price.currency) })}</Text> : null}
                {err('prices') || err('price') ? <Text variant="meta.footnote" color={colors.state.error.text} testID="market-edit-price-problem">{err('prices') ?? err('price')}</Text> : null}
              </View>
              {cultural ? (
                <View style={{ gap: space.xs }}>
                  <Text variant="heading.card" accessibilityRole="header">{w.t('market.cultureAsk')}</Text>
                  <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('market.cultureAsk')} value={culture} onChange={setCulture} options={[{ value: 'mine', label: w.t('market.culture.mine'), hint: w.t('market.culture.mineHint') }, { value: 'advisor', label: w.t('market.culture.advisor'), hint: w.t('market.culture.advisorHint') }]} flush testID="market-edit-culture" />
                  {err('culture') ? <Text variant="meta.footnote" color={colors.state.error.text}>{err('culture')}</Text> : null}
                </View>
              ) : null}
              <View style={{ gap: space.sm }}>
                <Choice label={w.t('market.addLanguage')} value={null} onChange={(c) => setLanguages((x) => (x.includes(c) ? x : [...x, c].slice(0, 20)))} options={languageOptions(w.lang, languages)} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} jumpLabel={w.t('market.jump')} flush testID="market-edit-language" />
                {languages.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {languages.map((c) => <Button key={c} size="sm" variant="secondary" icon="close" label={languageLabel(c, w.lang)} accessibilityLabel={w.t('market.removeName', { name: languageLabel(c, w.lang) })} onPress={() => setLanguages((x) => x.filter((y) => y !== c))} testID={`market-edit-language-${c}-remove`} />)}
                  </View>
                ) : null}
              </View>
              <Check flush label={w.t('market.worksOffline')} checked={offline} onChange={setOffline} testID="market-edit-offline" />
              {l?.hasLive ? <LicensingSide id={l.id} nav={nav} /> : null}
              {l ? <OnSite kind="market" id={l.id} /> : null}
              {l?.hasLive ? <TextField label={w.t('market.whatChanged')} hint={w.t('market.whatChangedHint')} value={whatsNew} onChangeText={setWhatsNew} maxLength={L.whatsNewMax} multiline counter error={err('whatsNew')} testID="market-edit-new" /> : null}
            </>
          ) : null}
          {missing.length ? <Banner tone="info" icon="pending" message={w.t('market.stillNeeds', { what: missing.map((m) => w.t(`market.missing.${m}` as WordKey)).join(' · ') })} testID="market-edit-missing" /> : null}
          {problem && !['category', 'title', 'about', 'files', 'data', 'sample', 'pictures', 'prices', 'price', 'culture', 'whatsNew'].includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="market-edit-problem" /> : null}
          {note ? <Banner tone="success" icon="check" message={note} testID="market-edit-note" /> : null}
          <View style={{ gap: space.sm }}>
            <Button fullWidth icon="send" label={w.t('market.sendCheck')} loading={busy === 'send'} disabled={busy !== null} needs={[need(l?.state !== 'waiting', w.t('need.beingChecked')), needChoice(w, category, { label: w.t('market.fact.category'), field: 'market-edit-category' }), ...(category ? short.map((m) => need(false, w.t('need.add', { what: w.t(`market.missing.${m}` as WordKey) }), FIELD[m])) : []), cheapest !== null && cheapest < SMALLEST && ({ ok: false, level: 'attention', words: w.t('need.small', { amount: money(w, cheapest, L.price.currency) }) } as const)]} onPress={() => void send()} testID="market-edit-send" />
            <Button fullWidth variant="secondary" label={w.t('market.saveDraft')} loading={busy === 'save'} disabled={busy !== null} needs={[needChoice(w, category, { label: w.t('market.fact.category'), field: 'market-edit-category' })]} onPress={() => void run('save', async () => { if (await save()) setNote(w.t('market.draftSaved')); })} testID="market-edit-save" />
            <Text variant="meta.footnote" tone="secondary">{w.t('market.checkedBy')}</Text>
            {l?.hasLive && !l.takenDown ? <Button fullWidth variant="secondary" icon={l.paused ? 'play' : 'pause'} label={w.t(l.paused ? 'market.resume' : 'market.pause')} loading={busy === 'pause'} disabled={busy !== null} onPress={() => void pause(!l.paused)} testID="market-edit-pause" /> : null}
            {l ? (
              asking ? (
                <>
                  <Text variant="body.primary">{w.t('market.removeSure')}</Text>
                  <Button fullWidth variant="destructive" icon="delete" label={w.t('market.removeYes')} loading={busy === 'remove'} onPress={() => void remove()} testID="market-edit-remove-yes" />
                  <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setAsking(false)} testID="market-edit-remove-no" />
                </>
              ) : (
                <Button fullWidth variant="destructive" icon="delete" label={w.t('market.remove')} disabled={busy !== null} onPress={() => setAsking(true)} testID="market-edit-remove" />
              )
            ) : null}
          </View>
        </View>
      </Padded>
    </Page>
  );
}
