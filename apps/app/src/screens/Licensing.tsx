/**
 * Licensing in YuhMarket (registers/market.v1.json licensing; owner approved, 2026-12-29): what something will be used for
 * says which licence it needs and what is sold with it; a person's own licences with their proof; and a licence of its own,
 * asked for, priced by the item's maker and paid in the one checkout. Never how many ask or have one.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { ORIGIN } from '@yuhshi/registers';
import { licenceFor, licensing as R, market as M, type LicenceKind, type LicencePlace, type LicenceTime } from '@yuhshi/registers/market';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, ChipTabs, Choice, EmptyState, Icon, Row, Skeleton, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { CopyLink } from '../components/CopySecret';
import { MarketCardView, MarketThumb } from '../components/ListingCard';
import { MarketItemSheet } from '../components/MarketItemSheet';
import { useApp } from '../context';
import { askedOnly, askForLicence, askLine, askState, chosenAsking, chosenLicence, chosenRequest, kindWords, openLicence, openRequest, otherName, placeWords, timeWords, type ForSale, type Licence, type LicenceAsk, type LicItem } from '../licences';
import { groupName, isolate, money, openListing, openOrder, problemWords, sellerName, useSay } from '../market';
import { need, needChoice, needOnline, needWords } from '../needs';
import { openOutside } from '../outside';
import { buy } from '../pay';
import { breakable } from '../text-breaks';
import { centsOf } from '../money-field';
import type { Navigate } from './Shell';

const day = (w: Words, at: string) => w.date(at, { day: 'numeric', month: 'long', year: 'numeric' });
/** A licence number stays on one line. */
const whole = (n: string) => n.replaceAll('-', '\u2011');
const MUSIC = new Set<string>(M.groups.flatMap((g) => g.categories.filter((c) => c.preview === 'audio').map((c) => c.id)));

/** What a licence allows and what it doesn't, each line with its sign and said in full to a screen reader. */
export function LicenceSays({ kind }: { kind: Exclude<LicenceKind, 'own'> }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const line = (yes: boolean, i: number) => {
    const what = w.t(`market.lic.${yes ? 'yes' : 'no'}.${kind}.${i + 1}` as WordKey);
    return (
      <View key={`${yes}${i}`} accessible accessibilityLabel={w.t(yes ? 'market.lic.allowed' : 'market.lic.notAllowed', { what })} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <Icon name={yes ? 'check' : 'close'} size={iconSize.sm} color={yes ? colors.state.success.text : colors.state.error.text} />
        <Text variant="body.primary" style={{ flex: 1, minWidth: 0 }}>{what}</Text>
      </View>
    );
  };
  return <View style={{ gap: space.sm }} testID={`licence-says-${kind}`}>{R.says[kind].yes.map((_, i) => line(true, i))}{R.says[kind].no.map((_, i) => line(false, i))}</View>;
}

/** The item a licence or a request is about. */
function About({ item, onPress }: { item: LicItem | null; onPress?: (() => void) | undefined }) {
  const { w } = useApp();
  if (!item) return null;
  return (
    <Row leading={<View style={{ width: parts.market.thumbSmall }}><MarketThumb card={item} height={parts.market.thumbSmall} words={false} /></View>} title={isolate(item.title)} detail={breakable(sellerName(w, item.seller))} {...(onPress ? { onPress } : {})} testID={`licence-item-${item.id}`} />
  );
}

const kept: { use: string; group: string | null } = { use: 'channel', group: null };
type Found = { items: ForSale[]; groups: string[]; more: boolean };
export function Licensing({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { compact } = useSpacing();
  const [use, setUse] = useState(kept.use);
  const [group, setGroup] = useState<string | null>(kept.group);
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [box, setBox] = useState(0);
  const [adding, setAdding] = useState(false);
  Object.assign(kept, { use, group });
  const kind = licenceFor(use)!;
  const load = useCallback(
    async (after?: string) => {
      const r = await session.api.get<Found>(`/v1/market/licensing?${[`kind=${kind}`, group ? `group=${group}` : '', after ? `before=${after}` : ''].filter(Boolean).join('&')}`);
      if (!r.ok) return setProblem(problemWords(w, r));
      setProblem(null);
      setFound((f) => (after && f ? { ...r.data, items: [...f.items, ...r.data.items] } : r.data));
    },
    [kind, group, session, w],
  );
  useEffect(() => {
    setFound(null);
    void load();
  }, [load]);
  const columns = compact || (box > 0 && box < parts.market.oneBelow) ? 1 : box >= parts.market.fourFrom ? 4 : box >= parts.market.threeFrom ? 3 : 2;
  const cell = box ? Math.floor((box - parts.market.gap * (columns - 1)) / columns) : undefined;
  return (
    <Page testID="screen-discover.market-licensing">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
          <Text variant="heading.section" accessibilityRole="header">{w.t('market.lic.ask')}</Text>
          <ChipTabs wrap label={w.t('market.lic.ask')} value={use} onChange={(u) => { setUse(u ?? use); setGroup(null); }} tabs={R.uses.map((u) => ({ value: u.id, label: w.t(`market.lic.use.${u.id}` as WordKey) }))} testID="licence-use" />
          <Card testID="licence-answer">
            <View style={{ gap: space.md }} accessibilityLiveRegion="polite">
              <View style={{ gap: space.xxs }}>
                <Text variant="body.secondary" tone="secondary">{w.t('market.lic.youNeed')}</Text>
                <Text variant="heading.card" testID="licence-needed">{kindWords(w, kind)}</Text>
              </View>
              {kind === 'own' ? <Text variant="body.primary">{w.t('market.lic.ownLine')}</Text> : <LicenceSays kind={kind} />}
            </View>
          </Card>
          <Text variant="heading.card" accessibilityRole="header">{w.t(kind === 'own' ? 'market.lic.canAsk' : 'market.lic.with')}</Text>
          {found && found.groups.length > 1 ? <ChipTabs quiet wrap label={w.t('market.lic.kinds')} value={group} onChange={setGroup} tabs={found.groups.map((g) => ({ value: g, label: groupName(w, g) }))} testID="licence-group" /> : null}
          {problem ? (
            <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="licence-problem" />
          ) : !found ? (
            <Skeleton shape="list" rows={3} />
          ) : found.items.length ? (
            <View style={{ gap: space.lg }}>
              <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.market.gap }} testID="licence-items">
                {found.items.map((i) => (
                  <MarketCardView key={i.id} card={{ ...i, code: '', from: i.price, licence: false, monthly: false }} {...(i.price === null ? { tag: w.t('market.lic.askShort') } : {})} width={cell} onPress={() => (kind === 'own' ? askForLicence(nav, i.id, use === 'only') : setOpen(i.id))} />
                ))}
              </View>
              {found.more ? <Button variant="secondary" fullWidth label={w.t('market.more')} loading={adding} onPress={() => { setAdding(true); void load(found.items.at(-1)!.id).finally(() => setAdding(false)); }} testID="licence-more" /> : null}
            </View>
          ) : (
            <EmptyState kind="first-use" icon="search" title={w.t('market.lic.none')} body={w.t('market.lic.noneBody')} action={{ label: w.t('market.browse'), onPress: () => nav.open('discover.market') }} testID="licence-none" />
          )}
        </View>
      </Padded>
      <MarketItemSheet id={open} nav={nav} want={kind} onClose={() => setOpen(null)} onChanged={() => void load()} />
    </Page>
  );
}

/** The Licences tab of Your library: what they have, and what they asked for. */
export function LicencesList({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const say = useSay();
  const [have, setHave] = useState<Licence[] | null>(null);
  const [asks, setAsks] = useState<LicenceAsk[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([session.api.get<{ licences: Licence[] }>('/v1/market/licences'), session.api.get<{ asks: LicenceAsk[] }>('/v1/market/licence-asks')]);
    if (!a.ok) return setProblem(problemWords(w, a));
    setProblem(null);
    setHave(a.data.licences);
    if (b.ok) setAsks(b.data.asks);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  if (!have) return <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="licences-problem" /> : <Skeleton shape="list" rows={3} />}</Padded>;
  if (!have.length && !asks.length) return <EmptyState kind="first-use" icon="pay-receipt" title={w.t('market.licences.none')} body={w.t('market.licences.noneBody')} action={{ label: w.t('market.lic.open'), onPress: () => nav.open('discover.market-licensing') }} testID="licences-none" />;
  const picture = (item: LicItem | null) => (item ? { leading: <View style={{ width: parts.market.thumbSmall }}><MarketThumb card={item} height={parts.market.thumbSmall} words={false} /></View> } : { icon: 'pay-receipt' as const });
  return (
    <>
      {have.length ? (
        <Section>
          {have.map((c) => <Row key={c.id} {...picture(c.item)} title={isolate(c.item?.title ?? '')} detail={[kindWords(w, c.kind), c.runs ? (c.until ? w.t('market.lic.until', { day: day(w, c.until) }) : isolate(whole(c.number))) : w.t('market.lic.ended')].join(' · ')} onPress={() => openLicence(nav, c.id)} testID={`licence-${c.id}`} />)}
        </Section>
      ) : null}
      {asks.length ? (
        <Section title={w.t('market.lic.requests')}>
          {asks.map((a) => <Row key={a.id} {...picture(a.item)} title={isolate(a.item?.title ?? '')} detail={a.state === 'priced' && a.price ? `${say(a.price, a.currency)} · ${askState(w, a)}` : askState(w, a)} onPress={() => openRequest(nav, a.id)} testID={`licence-ask-${a.id}`} />)}
        </Section>
      ) : null}
    </>
  );
}

/** One licence, like the paper it is, and its proof page. */
export function LicencePage({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenLicence();
  const [c, setC] = useState<Licence | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ licences: Licence[] }>('/v1/market/licences');
    if (!r.ok) return setProblem(problemWords(w, r));
    const it = r.data.licences.find((x) => x.id === id) ?? null;
    setC(it);
    setProblem(it ? null : w.t('market.lic.gone'));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!c)
    return (
      <Page testID="screen-discover.market-licence">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="licence-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const turn = async (body: { shown?: boolean; named?: boolean }) => {
    const before = c;
    setNote(null);
    setC({ ...c, ...body, ...(body.shown === false ? { named: false } : {}) });
    const r = await session.api.post(`/v1/market/licences/${c.id}`, body);
    if (r.ok) return;
    setC(before);
    setNote(problemWords(w, r));
  };
  const link = `${ORIGIN}/licence/${c.number}`;
  const fact = (label: WordKey, value: string, testID?: string) => (
    <View accessible style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md }} {...(testID ? { testID } : {})}>
      <Text variant="body.secondary" tone="secondary" style={{ flexBasis: 88 }}>{w.t(label)}</Text>
      <Text variant="body.primary" style={{ flex: 1, minWidth: 140 }} {...({ dir: 'auto' } as object)}>{value}</Text>
    </View>
  );
  return (
    <Page testID="screen-discover.market-licence">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <Card testID="licence-paper">
            <View style={{ gap: space.md }}>
              {c.item ? <MarketThumb card={c.item} words={false} /> : null}
              <View style={{ gap: space.xxs }}>
                <Text variant="heading.section" accessibilityRole="header" testID="licence-kind">{kindWords(w, c.kind)}</Text>
                <Text variant="body.secondary" tone="secondary" testID="licence-when">{c.runs ? [w.t('market.lic.since', { day: day(w, c.at) }), c.until ? w.t('market.lic.until', { day: day(w, c.until) }) : null].filter(Boolean).join(' · ') : w.t('market.lic.endedLine')}</Text>
              </View>
              <View style={{ gap: space.xxs }}>
                <Text variant="label.control" {...({ dir: 'auto' } as object)}>{isolate(c.item?.title ?? '')}</Text>
                {c.item ? <Text variant="body.secondary" tone="secondary">{w.t('market.lic.madeBy', { name: breakable(sellerName(w, c.item.seller)) })}</Text> : null}
                <Text variant="body.secondary" tone="secondary" testID="licence-number">{w.t('market.lic.number', { number: isolate(whole(c.number)) })}</Text>
              </View>
              {c.kind === 'own' ? (
                <View style={{ gap: space.sm }}>
                  {fact('market.lic.for', isolate(c.what ?? ''), 'licence-for')}
                  {c.place ? fact('market.lic.where', placeWords(w, c.place)) : null}
                  {c.length ? fact('market.lic.long', timeWords(w, c.length)) : null}
                  {c.only ? fact('market.lic.onlyYou', w.t('market.lic.onlyYouLine'), 'licence-only') : null}
                </View>
              ) : (
                <LicenceSays kind={c.kind} />
              )}
            </View>
          </Card>
          {c.runs && c.item && MUSIC.has(c.item.category) && (c.kind === 'own' ? c.videos : c.kind !== 'personal') ? <Banner tone="success" icon="music" message={w.t('market.lic.sound')} testID="licence-sound" /> : null}
          {c.runs ? (
            <Card testID="licence-proof">
              <View style={{ gap: space.md }}>
                <Check flush label={w.t('market.lic.proof')} hint={w.t('market.lic.proofHint')} checked={c.shown} onChange={(shown) => void turn({ shown })} testID="licence-shown" />
                {c.shown ? (
                  <>
                    <Check flush label={w.t('market.lic.named')} hint={w.t('market.lic.namedHint')} checked={c.named} onChange={(named) => void turn({ named })} testID="licence-named" />
                    <CopyLink link={link} linkID="licence-link" testID="licence-copy" />
                    <Button fullWidth variant="secondary" icon="link" label={w.t('market.lic.see')} onPress={() => openOutside(link)} testID="licence-see" />
                  </>
                ) : null}
                {note ? <Banner tone="warning" icon="failed" message={note} testID="licence-note" /> : null}
              </View>
            </Card>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {c.item ? <Button size="sm" variant="secondary" label={w.t('market.seeItem')} onPress={() => openListing(nav, c.item!.id)} testID="licence-see-item" /> : null}
            <Button size="sm" variant="secondary" label={w.t('market.seeOrder')} onPress={() => openOrder(nav, c.orderId)} testID="licence-see-order" />
          </View>
        </View>
      </Padded>
    </Page>
  );
}

type Askable = { item: LicItem; takes: boolean; sound: boolean; open: string | null };
export function LicenceAskPage({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const id = chosenAsking();
  const [data, setData] = useState<Askable | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [what, setWhat] = useState('');
  const [place, setPlace] = useState<LicencePlace | null>(null);
  const [length, setLength] = useState<LicenceTime | null>(null);
  const [only, setOnly] = useState(askedOnly());
  const [videos, setVideos] = useState(false);
  const [bad, setBad] = useState<{ field: string | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = id ? await session.api.get<Askable>(`/v1/market/items/${id}/licence-asks`) : null;
    if (r?.ok) {
      setData(r.data);
      setProblem(null);
    } else setProblem(r ? problemWords(w, r) : w.t('market.lic.requestGone'));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const send = async () => {
    setBusy(true);
    setBad(null);
    const r = await session.api.post<{ id: string }>(`/v1/market/items/${id}/licence-asks`, { what, place, length, only, videos });
    setBusy(false);
    if (r.ok) return openRequest(nav, r.data.id);
    setBad({ field: r.field ?? null, message: problemWords(w, r)! });
  };
  if (!data) return <Page testID="screen-discover.market-licence-ask"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="licence-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const choice = <V extends string>(key: 'place' | 'time', value: V | null, set: (v: V) => void, options: readonly V[], testID: string) => (
    <View style={{ gap: space.sm }}>
      <Text variant="heading.card" accessibilityRole="header">{w.t(`market.lic.${key}`)}</Text>
      <Choice order={{ fixed: 'scale' }} layout="list" flush label={w.t(`market.lic.${key}`)} value={value} onChange={set} options={options.map((o) => ({ value: o, label: w.t(`market.lic.${key}.${o}` as WordKey) }))} testID={testID} />
    </View>
  );
  return (
    <Page testID="screen-discover.market-licence-ask">
      <About item={data.item} />
      <Padded>
        {data.open || !data.takes ? (
          <View style={{ gap: space.md }}>
            <Banner tone="info" icon="market" message={w.t(data.open ? 'market.lic.askOpen' : 'market.lic.noAsks')} testID="licence-cant-ask" />
            {data.open ? <Button fullWidth label={w.t('market.lic.seeAsk')} onPress={() => openRequest(nav, data.open!)} testID="licence-see-ask" /> : null}
          </View>
        ) : (
          <View style={{ gap: space.lg }}>
            <TextField label={w.t('market.lic.what')} hint={w.t('market.lic.whatHint')} value={what} onChangeText={setWhat} multiline maxLength={R.own.whatMax} counter {...(bad?.field === 'what' ? { error: bad.message } : {})} testID="licence-what" />
            {choice('place', place, setPlace, R.own.places as LicencePlace[], 'licence-place')}
            {choice('time', length, setLength, Object.keys(R.own.times) as LicenceTime[], 'licence-time')}
            <View>
              <Check flush label={w.t('market.lic.only')} hint={w.t('market.lic.onlyHint')} checked={only} onChange={setOnly} testID="licence-only-me" />
              {data.sound ? <Check flush label={w.t('market.lic.videos')} checked={videos} onChange={setVideos} testID="licence-videos" /> : null}
            </View>
            {bad && bad.field !== 'what' ? <Banner tone="warning" icon="failed" message={bad.message} testID="licence-ask-problem" /> : null}
            <View style={{ gap: space.sm }}>
              <Button
                fullWidth icon="send" label={w.t('market.lic.send')} loading={busy}
                needs={[needWords(w, what, { label: w.t('market.lic.what'), field: 'licence-what' }, R.own.whatMin), needChoice(w, place, { field: 'licence-place', label: w.t('market.lic.place') }), needChoice(w, length, { field: 'licence-time', label: w.t('market.lic.time') }), needOnline(w, snap.connection)]}
                onPress={() => void send()} testID="licence-send"
              />
              <Text variant="meta.footnote" tone="secondary">{w.t('market.lic.sendSafe')}</Text>
            </View>
          </View>
        )}
      </Padded>
    </Page>
  );
}

/** One request, for the person who asked and for the item's maker. */
export function LicenceRequest({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  // The maker names a price in dollars; the person who asked sees and pays it in their own money, like everything else.
  const say = useSay();
  const id = chosenRequest();
  const [a, setA] = useState<LicenceAsk | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = id ? await session.api.get<{ ask: LicenceAsk }>(`/v1/market/licence-asks/${id}`) : null;
    if (r?.ok) {
      setA(r.data.ask);
      setProblem(null);
    } else setProblem(r ? problemWords(w, r) : w.t('market.lic.requestGone'));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!a) return <Page testID="screen-discover.market-licence-request"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="licence-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const act = async (what: 'price' | 'no', body: Record<string, unknown> = {}) => {
    setBusy(what);
    setBad(null);
    setNote(null);
    const r = await session.api.post<{ ask: LicenceAsk }>(`/v1/market/licence-asks/${a.id}/${what}`, body);
    setBusy(null);
    if (r.ok) return setA(r.data.ask);
    if (r.field === 'price') setBad(problemWords(w, r));
    else {
      setNote(problemWords(w, r));
      void load();
    }
  };
  const pay = async () => {
    const how = await buy({ kind: 'listing', id: a.id });
    if (how === 'closed') return;
    if (how !== 'paid') setNote(w.t('market.payWaiting'));
    await load();
  };
  const maker = a.role === 'maker';
  const name = otherName(w, a);
  const cents = centsOf(amount);
  const ok = cents !== null && cents >= R.own.minCents && cents <= R.own.maxCents;
  const range = w.t('market.lic.priceRange', { min: money(w, R.own.minCents, a.currency), max: money(w, R.own.maxCents, a.currency) });
  return (
    <Page testID="screen-discover.market-licence-request">
      <About item={a.item} onPress={a.item ? () => openListing(nav, a.item!.id) : undefined} />
      <Padded>
        <View style={{ gap: space.lg }}>
          <Card testID="licence-asked">
            <View style={{ gap: space.sm }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t(maker ? 'market.lic.theyAsk' : 'market.lic.youAsked', { name })}</Text>
              <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(a.what)}</Text>
              <Text variant="body.secondary" tone="secondary" testID="licence-ask-line">{askLine(w, a)}</Text>
            </View>
          </Card>
          <View accessibilityLiveRegion="polite" style={{ gap: space.md }}>
            {a.state === 'asked' && !maker ? (
              <Card testID="licence-waiting">
                <View style={{ gap: space.xxs }}>
                  <Text variant="heading.card">{w.t('market.lic.state.asked', { name })}</Text>
                  <Text variant="body.secondary" tone="secondary">{askState(w, a)}</Text>
                </View>
              </Card>
            ) : null}
            {a.state === 'priced' && a.price ? (
              <Card testID="licence-priced">
                <View style={{ gap: space.xxs }}>
                  <Text variant="body.secondary" tone="secondary">{maker ? w.t('market.lic.priceSent', { price: money(w, a.price, a.currency) }) : w.t('market.lic.price', { name })}</Text>
                  {maker ? null : <Text variant="heading.section">{say(a.price, a.currency)}</Text>}
                  <Text variant="body.secondary" tone="secondary">{askState(w, a)}</Text>
                  {maker && a.gets ? <Text variant="body.secondary">{w.t('market.lic.youGet', { amount: money(w, a.gets, a.currency) })}</Text> : null}
                </View>
              </Card>
            ) : null}
            {a.state === 'paid' || a.state === 'closed' ? <Banner tone={a.state === 'paid' ? 'success' : 'info'} icon={a.state === 'paid' ? 'check' : 'market'} message={askState(w, a)} testID="licence-ask-done" /> : null}
            {note ? <Banner tone="info" icon="wallet" message={note} testID="licence-ask-note" /> : null}
          </View>
          {maker && a.state === 'asked' ? (
            <View style={{ gap: space.md }}>
              {a.only ? <Banner tone="warning" icon="lock" message={w.t('market.lic.wantsOnly')} testID="licence-wants-only" /> : null}
              <TextField label={w.t('market.lic.yourPrice')} hint={cents && ok ? w.t('market.lic.youGet', { amount: money(w, Math.floor((cents * 90) / 100), a.currency) }) : range} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" maxLength={10} {...(bad ? { error: bad } : {})} testID="licence-price" />
              <Text variant="body.secondary" tone="secondary">{askState(w, a)}</Text>
              <Button fullWidth icon="send" label={w.t('market.lic.sendPrice')} loading={busy === 'price'} needs={[need(ok, range, 'licence-price', w.t('market.lic.yourPrice')), needOnline(w, snap.connection)]} onPress={() => void act('price', { price: cents })} testID="licence-price-send" />
              <Button fullWidth variant="secondary" label={w.t('market.lic.notNow')} loading={busy === 'no'} onPress={() => void act('no')} testID="licence-no" />
            </View>
          ) : null}
          {!maker && a.state === 'priced' && a.price ? (
            <View style={{ gap: space.sm }}>
              <Button fullWidth icon="wallet" label={w.t('market.lic.pay', { price: say(a.price, a.currency) })} needs={[needOnline(w, snap.connection)]} onPress={() => void pay()} testID="licence-pay" />
              <Button fullWidth variant="secondary" label={w.t('market.lic.noThanks')} loading={busy === 'no'} onPress={() => void act('no')} testID="licence-no" />
              <Text variant="meta.footnote" tone="secondary">{w.t('market.buySafe')}</Text>
            </View>
          ) : null}
          {!maker && a.state === 'asked' ? <Button fullWidth variant="secondary" label={w.t('market.lic.takeBack')} loading={busy === 'no'} onPress={() => void act('no')} testID="licence-no" /> : null}
          {!maker && a.state === 'paid' && a.licenceId ? <Button fullWidth icon="pay-receipt" label={w.t('market.lic.openLicence')} onPress={() => openLicence(nav, a.licenceId!)} testID="licence-open" /> : null}
          {!maker && a.state === 'closed' && a.why !== 'gone' && a.item ? <Button fullWidth variant="secondary" label={w.t('market.lic.askAgain')} onPress={() => askForLicence(nav, a.item!.id, a.only)} testID="licence-again" /> : null}
        </View>
      </Padded>
    </Page>
  );
}
