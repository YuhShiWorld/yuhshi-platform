/** A business's own briefs, and for one of them the creators who applied and those making something. */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { contacts } from '@yuhshi/registers';
import { space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Card, Row, Skeleton, Text, threadHue } from '@yuhshi/ui';
import { dayWords, usd } from '../ads';
import { orgToShow, type OrgLine } from '../business';
import { briefState, campaignOrg, campaignProblem, chosenBrief, editBrief, openCreators, openPlace, placeState, placesWords, postWords, WORKING, type BrandBrief, type BrandHome, type CreatorRow } from '../campaign';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { personName } from '../work';
import type { Navigate } from './Shell';

const adsMail = contacts.contacts.find((a) => a.id === 'ads')?.address ?? 'ads@yuhshi.com';

export function CampaignBrand({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [data, setData] = useState<BrandHome | null>(null);
  const [none, setNone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    let id = campaignOrg();
    if (!id) {
      const r = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
      if (!r.ok) return setProblem(campaignProblem(w, r));
      id = orgToShow(r.data.orgs.filter((o) => o.role !== 'member'));
    }
    if (!id) return setNone(true);
    const r = await session.api.get<BrandHome>(`/v1/campaigns/brand?org=${id}`);
    setProblem(campaignProblem(w, r));
    if (r.ok) setData(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  if (none || !data)
    return (
      <Page testID="screen-campaign.brand">
        <Padded>
          {none ? (
            <Card testID="brand-none">
              <View style={{ gap: space.md }}>
                <Text variant="heading.section" accessibilityRole="header">{w.t('camp.startTitle')}</Text>
                <Text variant="body.primary">{w.t('camp.startBody')}</Text>
                <View style={{ alignItems: 'flex-start' }}><Button label={w.t('biz.make')} onPress={() => nav.open('business.home')} testID="brand-make-business" /></View>
              </View>
            </Card>
          ) : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="brand-problem" /> : <Skeleton shape="record" />}
        </Padded>
      </Page>
    );
  return (
    <Page testID="screen-campaign.brand">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary" testID="brand-name">{isolate(data.name)}</Text>
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" icon="add" label={w.t('camp.newBrief')} onPress={() => editBrief(nav, data.orgId, null)} testID="brand-new" /></View>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="brand-problem" /> : null}
        </View>
      </Padded>
      <Section title={w.t('camp.yourBriefs')}>
        {data.briefs.length ? data.briefs.map((b) => <Row key={b.id} title={isolate(b.title || w.t('camp.untitled'))} detail={`${b.isNew ? `${w.t('work.new')} · ` : ''}${briefState(w, b)}\n${usd(w, b.payCents)} · ${postWords(w, b.post)} · ${w.t('camp.by', { day: dayWords(w, b.applyBy) })}`} onPress={() => (b.state === 'open' || b.state === 'closed' ? openCreators(nav, b.id) : editBrief(nav, data.orgId, b.id))} testID={`brand-brief-${b.id}`} />) : <Row icon="add" title={w.t('camp.noBriefs')} detail={w.t('camp.noBriefsHint')} onPress={() => editBrief(nav, data.orgId, null)} testID="brand-empty" />}
      </Section>
      <Section title={w.t('camp.biggerTitle')}>
        <Row icon="stamp" title={w.t('camp.daySponsor')} detail={w.t('camp.daySponsorHint', { price: usd(w, data.daySponsorFrom), address: isolate(adsMail) })} onPress={() => void Linking.openURL(`mailto:${adsMail}`)} testID="brand-day" />
      </Section>
    </Page>
  );
}

export function CampaignCreators({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenBrief();
  const [data, setData] = useState<{ brief: BrandBrief; creators: CreatorRow[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!id) return setProblem(w.t('camp.gone'));
    const r = await session.api.get<{ brief: BrandBrief; creators: CreatorRow[] }>(`/v1/campaigns/${id}/creators`);
    setProblem(campaignProblem(w, r));
    if (r.ok) setData(r.data);
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!data) return <Page testID="screen-campaign.creators"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={id ? { label: w.t('common.tryAgain'), onPress: () => void load() } : { label: w.t('camp.yourBriefs'), onPress: () => nav.open('campaign.brand') }} testID="creators-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const b = data.brief;
  const groups = [
    ['applied', data.creators.filter((c) => c.state === 'applied')],
    ['making', data.creators.filter((c) => WORKING.includes(c.state))],
    ['over', data.creators.filter((c) => ['done', 'stopped', 'no'].includes(c.state))],
  ] as const;
  return (
    <Page testID="screen-campaign.creators">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto', lang: b.lang } as object)}>{isolate(b.title)}</Text>
            <Text variant="body.primary" testID="creators-state">{briefState(w, b)}</Text>
            <Text variant="body.secondary" tone="secondary">{[usd(w, b.payCents), postWords(w, b.post), placesWords(w, b.countries, 'camp.everyCountry'), w.t('camp.by', { day: dayWords(w, b.applyBy) })].join(' · ')}</Text>
          </View>
          {b.state === 'closed' && b.reason ? <Banner tone="warning" icon="report" message={`${w.t(`camp.reason.${b.reason}` as 'camp.reason.words')}${b.note ? ` ${isolate(b.note)}` : ''}`} testID="creators-stopped" /> : null}
          {b.state === 'open' ? <Text variant="body.primary" testID="creators-left">{w.tn('camp.placesLeft', b.placesLeft, { count: w.number(b.placesLeft) })}</Text> : null}
          {!data.creators.length ? <Text variant="body.secondary" tone="secondary" testID="creators-none">{w.t('camp.nobodyYet')}</Text> : null}
        </View>
      </Padded>
      {groups.map(([k, all]) => all.length ? (
        <Section key={k} title={w.t(`camp.group.${k}`)}>
          {all.map((c) => <Row key={c.id} leading={<PersonDoor person={c.person} inside><Avatar name={c.person?.displayName ?? c.person?.username ?? '?'} size={40} hue={threadHue(c.person?.userId)} /></PersonDoor>} title={personName(w, c.person)} detail={`${c.isNew ? `${w.t('work.new')} · ` : ''}${[c.person?.country ? w.country(c.person.country) : null, placeState(w, c, 'brand')].filter(Boolean).join(' · ')}${k === 'applied' ? `\n${isolate(c.line)}` : ''}`} onPress={() => openPlace(nav, c.id)} testID={`creator-${c.id}`} />)}
        </Section>
      ) : null)}
      <Section>
        {b.canChange ? <Row icon="edit" title={w.t('camp.changeBrief')} detail={w.t('camp.changeBriefHint')} onPress={() => editBrief(nav, b.orgId!, b.id)} testID="creators-edit" /> : null}
        {b.state === 'open' ? <Row action icon="close" title={w.t('camp.closeBrief')} onPress={() => setClosing(true)} testID="creators-close" /> : null}
      </Section>
      <AppSheet open={closing} title={w.t('camp.closeBrief')} onClose={() => setClosing(false)} testID="creators-close-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('camp.closeSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t('camp.closeBrief')} loading={busy} onPress={() => {
            setBusy(true);
            void session.api.post(`/v1/campaigns/${b.id}/close`, {}).then(async (r) => {
              setBusy(false);
              setClosing(false);
              setProblem(campaignProblem(w, r));
              await load();
            });
          }} testID="creators-close-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setClosing(false)} testID="creators-close-no" />
        </View>
      </AppSheet>
    </Page>
  );
}
