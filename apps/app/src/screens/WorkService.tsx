/** One service in YuhWork: who offers it, what people get, examples, and how asking and paying work before anyone asks. */
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Row, Skeleton, Text, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { BringButton } from '../components/BringHost';
import { AppSheet } from '../components/AppSheet';
import { PortfolioButton } from '../components/PortfolioParts';
import { ShopButton } from '../components/ShopButton';
import { Padded, Page, Section } from '../components/Chrome';
import { MarketTag } from '../components/ListingCard';
import { PictureImage } from '../components/Still';
import { PersonLine } from '../components/WorkParts';
import { useShopWords } from '../components/ShopWords';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { isolate, money, useSay } from '../market';
import { askFor, chosenService, openOffer, openWork, personName, underName, workProblem, type WorkService as Service } from '../work';
import type { Navigate } from './Shell';
import { needChoice } from '../needs';

export type ReasonId = (typeof safety.reasons)[number]['id'];
/** Why something is reported: the shared reasons, for a service and for the person in a piece of work. */
export function ReportSheet({ open, title, onClose, onSend }: { open: boolean; title: string; onClose: () => void; onSend: (reason: ReasonId) => void }) {
  const { w } = useApp();
  const [reason, setReason] = useState<ReasonId | null>(null);
  useEffect(() => void (open && setReason(null)), [open]);
  return (
    <AppSheet open={open} title={title} onClose={onClose} testID="work-report-sheet">
      <View style={{ gap: space.md }}>
        <Choice order={{ fixed: 'scale' }} layout="list" flush label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="work-report-reason" />
        <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'work-report-reason' })]} onPress={() => onSend(reason!)} testID="work-report-send" />
      </View>
    </AppSheet>
  );
}

const HOW: [string, IconName][] = [['quote', 'rail-comments'], ['stages', 'timer'], ['held', 'wallet'], ['inside', 'safety']];

export function WorkServicePage({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const say = useSay();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const id = chosenService();
  const [s, setService] = useState<Service | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const load = useCallback(async () => {
    if (!id) return setError(w.t('work.gone'));
    const r = await session.api.get<{ service: Service }>(`/v1/work/services/${id}`);
    if (r.ok) {
      setService(r.data.service);
      setError(null);
    } else setError(workProblem(w, r));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const words = useShopWords(s && !s.mine ? `/v1/work/services/${s.id}` : null, s?.about ?? '');
  if (!s) return <Page testID="screen-discover.work-service"><Padded>{error ? <Banner tone="info" icon="offline" message={error} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="work-service-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  return (
    <Page testID="screen-discover.work-service">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <PersonLine person={s.person} detail={underName(w, s)} size={parts.work.avatarLarge} />
          {s.person ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><ShopButton userId={s.person.userId} nav={nav} /><PortfolioButton userId={s.person.userId} nav={nav} /></View> : null}
          <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto' } as object)}>{isolate(words.say(s.id, 'title', s.title))}</Text>
          {s.from !== null || s.days !== null ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="work-usual">
              {s.from !== null ? <MarketTag label={w.t('work.from', { price: (s.mine ? money(w, s.from, s.currency) : say(s.from, s.currency)) })} /> : null}
              {s.days !== null ? <MarketTag label={w.tn('work.usualDays', s.days)} /> : null}
            </View>
          ) : null}
          {note ? <Banner tone="success" icon="check" message={note} testID="work-service-note" /> : null}
          {s.mine ? (
            <View style={{ gap: space.sm }}>
              <Button fullWidth variant="secondary" icon="edit" label={w.t('work.change')} onPress={() => openOffer(nav, s.id)} testID="work-edit-mine" />
              <View style={{ flexDirection: 'row' }}><BringButton kind="service" id={s.id} title={s.title} /></View>
            </View>
          ) : s.openJob ? (
            <Button fullWidth icon="services" label={w.t('work.openWork')} onPress={() => openWork(nav, s.openJob!)} testID="work-open-job" />
          ) : (
            <Button fullWidth icon="rail-comments" label={w.t('work.askQuote')} onPress={() => askFor(nav, s.id)} testID="work-ask" />
          )}
          <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="work-about">{isolate(words.say(s.id, 'about', s.about))}</Text>
          {words.line(s.id)}
          <View accessible style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }} testID="work-languages">
            <Text variant="body.secondary" style={{ fontWeight: '700' }}>{w.t('work.languages')}</Text>
            <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{s.languages.map((l) => languageLabel(l, w.lang)).join(', ')}</Text>
          </View>
          {s.pictures.length ? (
            <View style={{ gap: space.sm }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t('work.examples')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={w.t('work.examples')} {...({ dataSet: { part: 'scroll-row' }, tabIndex: 0 } as object)} style={{ flexGrow: 0, marginHorizontal: -edge }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: edge }} testID="work-pictures">
                {s.pictures.map((p, n) => (
                  <View key={p.id} accessible accessibilityRole="image" accessibilityLabel={w.t('work.example', { n: w.number(n + 1), total: w.number(s.pictures.length) })} style={{ height: parts.work.picture, width: Math.min(300, Math.round((parts.work.picture * p.width) / p.height)), borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
                    <PictureImage path={`/v1/work/services/${s.id}/pictures/${p.id}?w=640`} />
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Padded>
      <Section title={w.t('work.how')}>
        {HOW.map(([k, icon]) => <Row key={k} icon={icon} title={w.t(`work.how.${k}` as WordKey)} testID={`work-how-${k}`} />)}
      </Section>
      {s.mine ? null : <Section><Row danger action icon="report" title={w.t('work.report')} onPress={() => setReporting(true)} testID="work-report" /></Section>}
      {words.sheet(() => s.about)}
      <ReportSheet open={reporting} title={w.t('work.report')} onClose={() => setReporting(false)} onSend={(reason) => void session.api.post(`/v1/work/services/${s.id}/report`, { reason }).then((r) => { setReporting(false); setNote(r.ok ? w.t('work.reported') : workProblem(w, r)); })} />
    </Page>
  );
}
