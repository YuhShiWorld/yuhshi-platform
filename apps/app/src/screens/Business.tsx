/**
 * YuhBusiness (registers/business.v1.json; the approved boards on "Content layouts"): one business at a time, tiles for
 * what this person can open in it, and what needs its owner. Only things that are built have a tile. Selling, orders and
 * payments are the owner's own, so nobody else in the team sees them.
 */
import { PersonDoor } from '../components/PersonDoor';
import { Children, useCallback, useEffect, useState, type ReactNode } from 'react';
import { PixelRatio, Pressable, useWindowDimensions, View } from 'react-native';
import { planNames } from '@yuhshi/contracts';
import { countriesAlphabetical } from '@yuhshi/geo';
import type { WordKey } from '@yuhshi/i18n';
import type { IconName } from '@yuhshi/icons';
import { business as R, type OrgKind } from '@yuhshi/registers/business';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Card, cardLift, Choice, Icon, pressStyle, Row, Skeleton, Text, TextField, threadHue, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { chooseOrg, openTeam, orgInitials, orgPersonName, orgProblem, orgToShow, type Org, type OrgLine, type OrgNeed } from '../business';
import { openAds } from '../ads';
import { openBrand } from '../campaign';
import { openInsights } from '../insights';
import { openTalent } from '../talent';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { PictureImage } from '../components/Still';
import { useApp } from '../context';
import { openOrder } from '../market';
import { pickPicture } from '../pick-picture';
import { isolate } from '../text-breaks';
import { openWork } from '../work';
import type { Navigate } from './Shell';
import { needChoice, needWords } from '../needs';

const B = parts.business;
const L = R.limits;
type Fields = { name: string; kind: OrgKind | null; country: string | null; about: string };

export function useOrg() {
  const { w, session } = useApp();
  const [orgs, setOrgs] = useState<OrgLine[] | null>(null);
  const [org, setOrg] = useState<Org | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const list = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
    if (!list.ok) return setProblem(orgProblem(w, list));
    const id = orgToShow(list.data.orgs);
    const one = id ? await session.api.get<Org>(`/v1/orgs/${id}`) : null;
    if (one && !one.ok) return setProblem(orgProblem(w, one));
    setProblem(null);
    setOrg(one?.ok ? one.data : null);
    setOrgs(list.data.orgs);
  }, [session, w]);
  useEffect(() => {
    void load();
  }, [load]);
  return { orgs, org, setOrg, problem, setProblem, load };
}

export function Business({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { orgs, org, setOrg, problem, setProblem, load } = useOrg();
  const [form, setForm] = useState<'new' | 'edit' | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!orgs)
    return (
      <Page testID="screen-business.home">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="biz-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );

  const answer = async (o: OrgLine, yes: boolean) => {
    setBusy(true);
    const r = await session.api.post(`/v1/orgs/${o.id}/answer`, { yes });
    setBusy(false);
    if (r.ok && yes) chooseOrg(o.id);
    await load();
    if (!r.ok) setProblem(orgProblem(w, r));
  };
  const chooseLogo = async () => {
    setChoosing(false);
    const p = await pickPicture('profile', () => setProblem(w.t('comments.filesBlocked')));
    if (!p) return;
    if (typeof p !== 'string') return setProblem(w.t('turn.photoWrongType'));
    const r = await session.api.put<{ status: string }>(`/v1/orgs/${org!.id}/logo`, { data: p });
    await load();
    if (!r.ok) setProblem(orgProblem(w, r));
    else if (r.data.status === 'refused') setProblem(w.t('turn.refused.other'));
    else if (r.data.status !== 'shown') setProblem(w.t('thumbnail.checking'));
  };
  const mine = orgs.filter((o) => !o.asked);
  const canAdd = mine.filter((o) => o.role === 'owner').length < L.ownedMax;
  const under = org ? [org.plan ? planNames.org[org.plan.tier] : org.role === 'owner' ? w.t('biz.noPlan') : null, org.country ? w.country(org.country) : null].filter(Boolean).join(' · ') : '';
  const s = org?.selling;

  return (
    <Page testID="screen-business.home">
      <Padded>
        <View style={{ gap: B.gap, paddingTop: space.md }}>
          {orgs.filter((o) => o.asked).map((o) => (
            <Card key={o.id} testID={`biz-invite-${o.id}`}>
              <View style={{ gap: space.md }}>
                <Text variant="body.primary">{w.t('biz.invited', { name: orgPersonName(w, o.owner), business: isolate(o.name) })}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t('biz.invitedMeans')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" label={w.t('plans.join')} loading={busy} onPress={() => void answer(o, true)} testID="biz-join" />
                  <Button size="sm" variant="secondary" label={w.t('plans.notNow')} disabled={busy} onPress={() => void answer(o, false)} testID="biz-not-now" />
                </View>
              </View>
            </Card>
          ))}
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="biz-problem" /> : null}
          {org ? (
            <>
              <OrgCard id={org.id} name={org.name} logo={org.logo ?? null} under={under} onPress={mine.length > 1 || org.role !== 'member' || canAdd ? () => setChoosing(true) : undefined} />
              <Tiles>
                {s ? <Tile icon="market" title={w.t('biz.listings')} line={s.listings ? w.tn('biz.listingsShown', s.listings, { count: w.number(s.listings) }) : 'YuhMarket'} onPress={() => nav.open('discover.market-selling')} testID="biz-listings" /> : null}
                {s ? <Tile icon="storage" title={w.t('biz.orders')} line={s.toSend ? w.t('biz.toSend', { count: w.number(s.toSend) }) : w.t('biz.nothingToSend')} onPress={() => nav.open('discover.market-selling')} testID="biz-orders" /> : null}
                {s ? <Tile icon="edit" title={w.t('shop.yours')} line={w.t('shop.tileLine')} onPress={() => nav.open('discover.shop-edit')} testID="biz-shop" /> : null}
                {org.role !== 'member' ? <Tile icon="yuh-store" title={w.t('store.team.title')} line="YuhStore" onPress={() => { chooseOrg(org.id); nav.open('business.apps'); }} testID="biz-apps" /> : null}
                <Tile icon="friends" title={w.t('biz.team')} line={org.role === 'owner' ? (org.plan ? w.t('biz.seatsUsed', { used: w.number(org.used), n: w.number(org.plan.seats) }) : w.t('biz.seatsLine')) : w.tn('biz.peopleN', org.people.length, { count: w.number(org.people.length) })} onPress={() => openTeam(nav, org.id)} testID="biz-team" />
                {org.role !== 'member' || org.ads ? <Tile icon="yuh-ads" title={w.t('biz.ads')} line={w.t('biz.adsLine')} onPress={() => openAds(nav, org.id)} testID="biz-ads" /> : null}
                {org.role === 'owner' ? <Tile icon="yuh-partners" title="YuhPartners" line={w.t('places.partners.home')} onPress={() => nav.open('partners.home')} testID="biz-partners" /> : null}
                {org.role !== 'member' ? <Tile icon="yuh-campaign" title={w.t('biz.campaigns')} line={w.t('biz.campaignsLine')} onPress={() => openBrand(nav, org.id)} testID="biz-campaigns" /> : null}
                <Tile icon="yuh-insights" title={w.t('biz.insights')} line={w.t('biz.insightsLine')} onPress={() => openInsights(nav, org.id)} testID="biz-insights" />
                {org.role !== 'member' ? <Tile icon="services" title={w.t('talent.title')} line={w.t('talent.tile')} onPress={() => openTalent(nav, org.id)} testID="biz-talent" /> : null}
                {s ? <Tile icon="yuh-mpay" title={w.t('biz.payments')} line="YuhMPay" onPress={() => nav.open('profile.getting-paid')} testID="biz-payments" /> : null}
              </Tiles>
              {org.role !== 'owner' ? <Text variant="body.secondary" tone="secondary" testID="biz-member-note">{w.t(org.plan ? 'biz.memberSeat' : 'biz.memberNoPlan')}</Text> : null}
            </>
          ) : (
            <Card testID="biz-start">
              <View style={{ gap: space.md }}>
                <Text variant="heading.section" accessibilityRole="header">{w.t('biz.startTitle')}</Text>
                <Text variant="body.primary">{w.t('biz.startBody')}</Text>
                <View style={{ alignItems: 'flex-start' }}>
                  <Button label={w.t('biz.make')} onPress={() => setForm('new')} testID="biz-make" />
                </View>
              </View>
            </Card>
          )}
        </View>
      </Padded>
      {s ? (
        <Section title={w.t('biz.needs')}>
          {s.needs.length ? s.needs.map((n) => <NeedRow key={`${n.kind}-${n.id}`} need={n} nav={nav} />) : <Row icon="check" title={w.t('biz.nothing')} testID="biz-nothing" />}
          {s.more ? <Row icon="more" title={w.t('biz.more', { count: w.number(s.more) })} onPress={() => nav.open('discover.market-selling')} testID="biz-more" /> : null}
        </Section>
      ) : null}

      <AppSheet open={choosing} title={w.t('biz.yours')} onClose={() => setChoosing(false)} testID="biz-choose">
        <View>
          {mine.length > 1 ? mine.map((o) => (
            <Row key={o.id} title={isolate(o.name)} detail={w.t(`biz.role.${o.role}` as WordKey)} leading={<Mark name={o.name} size={iconSize.lg + space.sm} />} action chosen={o.id === org?.id} onPress={() => {
              chooseOrg(o.id);
              setChoosing(false);
              void load();
            }} testID={`biz-choose-${o.id}`} />
          )) : null}
          {org && org.role !== 'member' ? <Row icon="edit" title={w.t('biz.edit')} action onPress={() => { setChoosing(false); setForm('edit'); }} testID="biz-edit" /> : null}
          {org && org.role !== 'member' ? <Row icon="photo" title={w.t(org.logo ? 'biz.logoChange' : 'biz.logoAdd')} action onPress={() => void chooseLogo()} testID="biz-logo-choose" /> : null}
          {org?.logo && org.role !== 'member' ? <Row icon="delete" title={w.t('biz.logoRemove')} action onPress={() => {
            setChoosing(false);
            void session.api.del<Org>(`/v1/orgs/${org.id}/logo`).then((r) => (r.ok ? setOrg(r.data) : setProblem(orgProblem(w, r))));
          }} testID="biz-logo-remove" /> : null}
          {canAdd ? <Row icon="add" title={w.t('biz.addAnother')} action onPress={() => { setChoosing(false); setForm('new'); }} testID="biz-another" /> : null}
        </View>
      </AppSheet>
      {form ? (
        <OrgForm org={form === 'edit' ? org : null} onClose={() => setForm(null)} onSaved={(o) => {
          chooseOrg(o.id);
          setOrg(o);
          setForm(null);
          void load();
        }} />
      ) : null}
    </Page>
  );
}

/** A business's square mark: its logo, or its initials until it has one. */
export function Mark({ name, size = B.mark, logo }: { name: string; size?: number; /** Its logo's address on YuhShi's server. */ logo?: string }) {
  const { colors } = useTheme();
  return (
    <View aria-hidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: Math.round((size * B.markRadius) / B.mark), backgroundColor: colors.selected.fill, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Text variant={size >= B.mark ? 'heading.section' : 'meta.footnote'} color={colors.brand.text} maxFontSizeMultiplier={1} style={{ fontWeight: '700' }}>{orgInitials(name)}</Text>
      {logo ? <PictureImage path={logo} testID="biz-logo" /> : null}
    </View>
  );
}

function OrgCard({ id, name, logo, under, onPress }: { id: string; name: string; logo: string | null; under: string; onPress?: (() => void) | undefined }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  // Very large text or a very narrow screen: the words get the whole width, under the mark.
  const roomy = width >= 300 && PixelRatio.getFontScale() <= 1.6;
  const card = (
    <Card testID="biz-card">
      <View style={{ flexDirection: roomy ? 'row' : 'column', alignItems: roomy ? 'center' : 'flex-start', gap: space.md }}>
        <Mark name={name} {...(logo ? { logo: `/v1/orgs/${id}/logo?w=256&v=${logo}` } : {})} />
        <View style={{ ...(roomy ? { flex: 1 } : {}), minWidth: 0, gap: space.xxs }}>
          <Text variant="heading.card">{isolate(name)}</Text>
          {under ? <Text variant="body.secondary" tone="secondary" testID="biz-under">{under}</Text> : null}
        </View>
        {onPress ? <Icon name="expand" size={iconSize.md} color={colors.text.secondary} /> : null}
      </View>
    </Card>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={[name, under].filter(Boolean).join('. ')} accessibilityHint={w.t('biz.cardHint')} onPress={onPress} style={({ pressed }) => pressStyle(pressed, reduced)} testID="biz-open">
      {card}
    </Pressable>
  ) : card;
}

/** The tiles in even rows, 2 across on phones and 4 on wide screens; a short last row keeps the same width. */
function Tiles({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const { edge } = useSpacing();
  const across = PixelRatio.getFontScale() > 1.6 || width - edge * 2 < B.oneBelow ? 1 : width >= B.fourFrom ? 4 : 2;
  const all = Children.toArray(children);
  const rows = Array.from({ length: Math.ceil(all.length / across) }, (_, i) => all.slice(i * across, (i + 1) * across));
  return (
    <View style={{ gap: B.gap }}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: B.gap }}>
          {row}
          {Array.from({ length: across - row.length }, (_, k) => <View key={`room-${k}`} style={{ flex: 1 }} />)}
        </View>
      ))}
    </View>
  );
}

function Tile({ icon, title, line, onPress, testID }: { icon: IconName; title: string; line: string; onPress: () => void; testID: string }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${title}. ${line}`}
      onPress={onPress}
      style={({ pressed }) => [
        { flex: 1, minWidth: 0, padding: B.tilePadding, gap: space.xs, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, borderRadius: parts.card.radius, ...cardLift(colors.elevation.card) },
        pressStyle(pressed, reduced),
      ]}
      testID={testID}
    >
      <View style={{ width: B.icon, height: B.icon, borderRadius: B.iconRadius, backgroundColor: colors.selected.fill, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={iconSize.md} color={colors.brand.text} />
      </View>
      <Text variant="body.primary" style={{ fontWeight: '700' }}>{title}</Text>
      <Text variant="meta.footnote" tone="secondary">{line}</Text>
    </Pressable>
  );
}

function NeedRow({ need, nav }: { need: OrgNeed; nav: Navigate }) {
  const { w } = useApp();
  const go = () => (need.work ? openWork(nav, need.id) : openOrder(nav, need.id));
  const who = [orgPersonName(w, need.buyer), need.buyer?.country ? w.country(need.buyer.country) : null].filter(Boolean).join(' · ');
  const name = need.buyer?.displayName ?? need.buyer?.username ?? '?';
  const label = w.t(need.kind === 'ask' ? 'biz.reply' : 'biz.open');
  return (
    <Row
      leading={<PersonDoor person={need.buyer} inside><Avatar name={name} hue={threadHue(need.buyer?.userId ?? '')} /></PersonDoor>}
      title={isolate(need.title)}
      detail={`${w.t(`biz.need.${need.kind}` as WordKey)}\n${who}`}
      trailing={<Button size="sm" variant="secondary" label={label} accessibilityLabel={`${label}: ${need.title}`} onPress={go} testID={`biz-need-${need.id}`} />}
      testID={`biz-need-row-${need.id}`}
    />
  );
}

function OrgForm({ org, onClose, onSaved }: { org: Org | null; onClose: () => void; onSaved: (o: Org) => void }) {
  const { w, session, country } = useApp();
  const [f, setF] = useState<Fields>({ name: org?.name ?? '', kind: org?.kind ?? null, country: org ? org.country : (country ?? null), about: org?.about ?? '' });
  const [wrong, setWrong] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (x: Partial<Fields>) => {
    setWrong(null);
    setF((o) => ({ ...o, ...x }));
  };
  const save = async () => {
    setBusy(true);
    const r = org ? await session.api.put<Org>(`/v1/orgs/${org.id}`, f) : await session.api.post<Org>('/v1/orgs', f);
    setBusy(false);
    if (r.ok) return onSaved(r.data);
    setWrong({ field: (r as { field?: string }).field, message: orgProblem(w, r)! });
  };
  const at = (field: string) => (wrong?.field === field ? { error: wrong.message } : {});
  return (
    <AppSheet
      open
      title={w.t(org ? 'biz.edit' : 'biz.make')}
      onClose={onClose}
      footer={<Button fullWidth label={w.t(org ? 'biz.save' : 'biz.make')} loading={busy} needs={[needWords(w, f.name, { label: w.t('biz.f.name'), field: 'biz-f-name' }, L.nameMin), needChoice(w, f.kind, { label: w.t('biz.f.kind'), field: 'biz-f-kind' })]} onPress={() => void save()} testID="biz-save" />}
      testID="biz-form"
    >
      <View style={{ gap: space.lg }}>
        <TextField label={w.t('biz.f.name')} hint={w.t('biz.f.nameHint')} value={f.name} onChangeText={(name) => set({ name })} maxLength={L.nameMax} autoComplete="organization" {...at('name')} testID="biz-f-name" />
        <Choice flush label={w.t('biz.f.kind')} layout="menu" value={f.kind} onChange={(kind) => set({ kind })} options={(R.kinds as OrgKind[]).map((k) => ({ value: k, label: w.t(`biz.kind.${k}` as WordKey) }))} testID="biz-f-kind" />
        <Choice flush label={w.t('biz.f.country')} layout="menu" value={f.country} onChange={(c) => set({ country: c })} options={countriesAlphabetical(w.lang).map((c) => ({ value: c.code as string, label: w.country(c.code) }))} {...(country ? { first: [country] } : {})} search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }} testID="biz-f-country" />
        <TextField label={w.t('biz.f.about')} hint={w.t('biz.f.aboutHint')} value={f.about} onChangeText={(about) => set({ about })} maxLength={L.aboutMax} counter multiline {...at('about')} testID="biz-f-about" />
        {wrong && wrong.field !== 'name' && wrong.field !== 'about' ? <Banner tone="warning" icon="failed" message={wrong.message} testID="biz-form-problem" /> : null}
      </View>
    </AppSheet>
  );
}
