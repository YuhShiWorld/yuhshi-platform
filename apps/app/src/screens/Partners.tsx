/**
 * YuhPartners (registers/yuhpartners.v1.json): what each way of working together gives, asking for it, the link, and what
 * it brought. Never who came or what anyone bought: how many pay is said from five on, and money is one sum a month.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import type { IconName } from '@yuhshi/icons';
import { linkDays, PROGRAMMES, sharePercent, yuhpartners as R, type Programme } from '@yuhshi/registers/yuhpartners';
import { space } from '@yuhshi/tokens';
import { CopyLine, Banner, Button, Card, Check, Choice, EmptyState, Icon, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { usd } from '../ads';
import { AppSheet } from '../components/AppSheet';
import { LinkWords } from '../components/MarketLink';
import { Padded, Page, Section } from '../components/Chrome';
import { useCopyOf } from '../components/CopySecret';
import { useApp } from '../context';
import { shareInvite } from '../invite';
import { partnersProblem, programmeName, type PartnerPlace, type Partners } from '../partners';
import { useOwnMoney } from '../show-hide';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { needOnline, needTick, needWords } from '../needs';

const ICON = { waiting: 'pending', in: 'check', declined: 'failed', paused: 'pause', ended: 'block' } as const satisfies Record<PartnerPlace['state'], IconName>;
const TONE = { waiting: 'info', in: 'success', declined: 'warning', paused: 'warning', ended: 'info' } as const;
const RULES = ['say', 'true', 'never', 'spam', 'name'] as const;

export function PartnersHome({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const own = useOwnMoney();
  const [d, setD] = useState<Partners | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<Programme | null>(null);
  const [leaving, setLeaving] = useState<PartnerPlace | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<Partners>('/v1/partners');
    setProblem(partnersProblem(w, r));
    if (r.ok) setD(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  if (!d)
    return (
      <Page testID="screen-partners.home">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="partners-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const percent = (n: number) => w.number(n / 100, { style: 'percent' });
  const vars = (p: Programme) => ({ percent: percent(sharePercent(p)), days: w.number(linkDays) });
  const shown = d.places.filter((p) => p.state !== 'ended' || p.reason);
  const free = PROGRAMMES.filter((p) => !shown.some((x) => x.programme === p));
  const leave = async () => {
    setBusy(true);
    const r = await session.api.post<Partners>(`/v1/partners/${leaving!.id}/leave`);
    setBusy(false);
    setLeaving(null);
    setProblem(partnersProblem(w, r));
    if (r.ok) setD(r.data);
  };
  return (
    <Page testID="screen-partners.home">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.primary">{w.t('partners.what')}</Text>
          {problem ? <Banner tone="info" icon="offline" message={problem} testID="partners-problem" /> : null}
          {!d.ageChecked ? <EmptyState kind="first-use" icon="safety" title={w.t('partners.age')} body={w.t('partners.ageBody')} action={{ label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="partners-age" /> : null}
          {shown.map((p) => <PlaceCard key={p.id} p={p} onAsk={() => setAsking(p.programme)} onLeave={() => setLeaving(p)} />)}
          {d.ageChecked
            ? free.map((p) => (
                <Card key={p} testID={`partners-${p}`}>
                  <View style={{ gap: space.md }}>
                    <View style={{ gap: space.xs }}>
                      <Text variant="heading.card" accessibilityRole="header">{programmeName(p)}</Text>
                      <Text variant="body.primary">{w.t(`partners.for.${p}`)}</Text>
                    </View>
                    <Points points={(['a', 'b', 'c'] as const).map((k) => w.t(`partners.${p}.${k}` as WordKey, vars(p)))} />
                    <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('partners.ask')} accessibilityLabel={`${w.t('partners.ask')}: ${programmeName(p)}`} onPress={() => setAsking(p)} testID={`partners-ask-${p}`} /></View>
                  </View>
                </Card>
              ))
            : null}
        </View>
      </Padded>
      {d.months.length ? (
        <Section title={w.t('partners.shares')} hint={w.t('partners.sharesHint', { days: w.number(R.money.waitDays) })} action={own.eye(w.t('partners.shares'), 'partners-eye')}>
          {d.months.map((m) => <Row key={m.month} icon="wallet" title={own.say(usd(w, m.usdMinor))} detail={w.t('partners.added', { month: w.date(`${m.month}-01T12:00:00.000Z`, { month: 'long', year: 'numeric' }) })} testID={`partners-month-${m.month}`} />)}
          <Row icon="wallet" title={w.t('payouts.title')} action onPress={() => nav.open('profile.getting-paid')} testID="partners-getting-paid" />
        </Section>
      ) : null}
      <Padded>
        <View style={{ gap: space.sm, paddingTop: space.md }}>
          <Text variant="heading.card" accessibilityRole="header">{w.t('partners.rules')}</Text>
          <Points points={RULES.map((k) => w.t(`partners.rule.${k}`))} />
        </View>
      </Padded>
      {asking ? <AskSheet programme={asking} was={d.places.find((p) => p.programme === asking)?.words ?? ''} businesses={d.businesses} nav={nav} onClose={() => setAsking(null)} onDone={(x) => { setD(x); setAsking(null); }} /> : null}
      <AppSheet open={leaving !== null} title={w.t('partners.leave')} onClose={() => setLeaving(null)} testID="partners-leave-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t(leaving?.state === 'waiting' ? 'partners.leaveWaiting' : 'partners.leaveBody')}</Text>
          <Button fullWidth variant="destructive" label={w.t('partners.leave')} loading={busy} needs={[needOnline(w, snap.connection)]} onPress={() => void leave()} testID="partners-leave-sure" />
        </View>
      </AppSheet>
    </Page>
  );
}

function Points({ points }: { points: string[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      {points.map((x) => (
        <View key={x} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
          <Icon name="check" size={16} color={colors.brand.text} />
          <Text variant="body.secondary" style={{ flex: 1, minWidth: 0 }}>{x}</Text>
        </View>
      ))}
    </View>
  );
}

function PlaceCard({ p, onAsk, onLeave }: { p: PartnerPlace; onAsk: () => void; onLeave: () => void }) {
  const { w } = useApp();
  const [note, setNote] = useState<string | null>(null);
  const copyOf = useCopyOf();
  const percent = w.number(p.percent / 100, { style: 'percent' });
  const share = async () => {
    // Said with the link, so nobody has to find out later: a partner's link is an advertisement.
    const how = await shareInvite(p.link!, w.t('partners.shareWords'));
    if (how === 'copied') setNote(w.t('partners.copied'));
    else if (how === 'failed') setNote(w.t('links.cantCopy'));
  };
  return (
    <Card testID={`partners-place-${p.programme}`}>
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xs }}>
          <Text variant="heading.card" accessibilityRole="header">{programmeName(p.programme)}</Text>
          {p.business ? <Text variant="body.secondary" tone="secondary">{isolate(p.business)}</Text> : null}
        </View>
        <Banner tone={TONE[p.state]} icon={ICON[p.state]} message={[w.t(`partners.is.${p.state}`), p.reason ? w.t(`partners.reason.${p.reason}`) : null].filter(Boolean).join(' ')} testID={`partners-state-${p.programme}`} />
        {p.note ? <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="partners-note">{isolate(p.note)}</Text> : null}
        {p.link ? (
          <View style={{ gap: space.sm }}>
            <Text variant="label.control">{w.t('partners.link')}</Text>
            {/* Breaks only after a slash (rule 13). */}
            {/* The words that say they earn a share go with it: a partner's link is an advertisement. */}
            <CopyLine copy={copyOf(w.t('partners.link'), `${w.t('partners.shareWords')}\n${p.link}`, 'partners-copy', { copied: w.t('partners.copied'), cant: w.t('links.cantCopy') })}>
              <Text variant="body.primary" selectable testID="partners-link"><LinkWords link={p.link} /></Text>
            </CopyLine>
            <Text variant="body.secondary" tone="secondary">{w.t(p.programme === 'reseller' ? 'partners.linkReseller' : 'partners.linkAffiliate', { percent, days: w.number(linkDays) })}</Text>
            <Text variant="body.secondary" tone="secondary" testID="partners-paying">{p.paying === null ? w.t('partners.few', { n: w.number(R.few) }) : w.tn(p.programme === 'reseller' ? 'partners.businesses' : 'partners.people', p.paying, { count: w.number(p.paying) })}</Text>
            <View accessibilityLiveRegion="polite">{note ? <Text variant="body.secondary" testID="partners-copied">{note}</Text> : null}</View>
          </View>
        ) : null}
        {p.link || p.state === 'declined' || p.state === 'in' || p.state === 'waiting' ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {p.link ? <Button size="sm" icon="share" label={w.t('partners.share')} onPress={() => void share()} testID="partners-share" /> : null}
          {p.state === 'declined' ? <Button size="sm" label={w.t('partners.again')} onPress={onAsk} testID={`partners-again-${p.programme}`} /> : null}
          {p.state === 'in' || p.state === 'waiting' ? <Button size="sm" variant="secondary" label={w.t(p.state === 'waiting' ? 'partners.takeBack' : 'partners.leave')} accessibilityLabel={`${w.t(p.state === 'waiting' ? 'partners.takeBack' : 'partners.leave')}: ${programmeName(p.programme)}`} onPress={onLeave} testID={`partners-leave-${p.programme}`} /> : null}
        </View> : null}
      </View>
    </Card>
  );
}

function AskSheet({ programme, was, businesses, nav, onClose, onDone }: { programme: Programme; was: string; businesses: Partners['businesses']; nav: Navigate; onClose: () => void; onDone: (d: Partners) => void }) {
  const { w, session, snap } = useApp();
  const [words, setWords] = useState(was);
  const [orgId, setOrg] = useState<string | null>(businesses.length === 1 ? businesses[0]!.id : null);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const none = programme === 'reseller' && !businesses.length;
  const send = async () => {
    setBusy(true);
    const r = await session.api.post<Partners>('/v1/partners', { programme, words, rules, ...(orgId ? { orgId } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: partnersProblem(w, r)! });
    onDone(r.data);
  };
  const footer = none ? undefined : <Button fullWidth label={w.t('partners.send')} loading={busy} needs={[needTick(w, rules, { label: w.t('partners.rulesRead'), field: 'partners-rules' }), needWords(w, words, { label: w.t(programme === 'integration' ? 'partners.idea' : 'partners.where'), field: 'partners-words' }), needOnline(w, snap.connection)]} onPress={() => void send()} testID="partners-send" />;
  return (
    <AppSheet open title={programmeName(programme)} onClose={onClose} {...(footer ? { footer } : {})} testID="partners-ask-sheet">
      {none ? (
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('partners.needBusiness')}</Text>
          <Button fullWidth label="YuhBusiness" onPress={() => { onClose(); nav.open('business.home'); }} testID="partners-to-business" />
        </View>
      ) : (
        <View style={{ gap: space.lg }}>
          {programme === 'reseller' && businesses.length > 1 ? <View style={{ gap: space.sm }}><Text variant="label.control">{w.t('partners.business')}</Text><Choice flush label={w.t('partners.business')} value={orgId} onChange={setOrg} options={businesses.map((o) => ({ value: o.id, label: isolate(o.name) }))} testID="partners-business" /></View> : null}
          <TextField label={w.t(programme === 'integration' ? 'partners.idea' : 'partners.where')} hint={w.t(programme === 'integration' ? 'partners.ideaHint' : 'partners.whereHint')} value={words} onChangeText={setWords} multiline counter maxLength={R.apply.whereMax} {...(problem?.field === 'words' ? { error: problem.message } : {})} testID="partners-words" />
          <View style={{ gap: space.sm }}>
            <Text variant="label.control">{w.t('partners.rules')}</Text>
            <Points points={RULES.map((k) => w.t(`partners.rule.${k}`))} />
            <Check flush label={w.t('partners.rulesRead')} checked={rules} onChange={setRules} testID="partners-rules" />
          </View>
          {problem && problem.field !== 'words' ? <Banner tone="warning" icon="failed" message={problem.message} testID="partners-send-problem" /> : null}
        </View>
      )}
    </AppSheet>
  );
}
