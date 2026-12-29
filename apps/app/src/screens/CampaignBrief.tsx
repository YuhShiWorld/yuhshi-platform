/** One brief for a creator: what is asked, what they would receive, how it goes, and applying. Applying is free and only the business sees it. */
import { needOnline, needWords } from '../needs';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { campaign as R } from '@yuhshi/registers/campaign';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { dayWords, usd } from '../ads';
import { campaignProblem, categoryWords, chosenBrief, openPlace, placesWords, postWords, type BriefPage, type SomeVideo } from '../campaign';
import { BrandBlock } from '../components/CampaignParts';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { isolate } from '../text-breaks';
import { Many } from './AdEdit';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';

/** What was typed stays while the person looks around. */
const kept = new Map<string, { words: string; samples: string[] }>();

export function CampaignBrief({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const id = chosenBrief() ?? '';
  const [b, setBrief] = useState<BriefPage | null>(null);
  const [videos, setVideos] = useState<SomeVideo[]>([]);
  const [words, setWords] = useState(kept.get(id)?.words ?? '');
  const [samples, setSamples] = useState<string[]>(kept.get(id)?.samples ?? []);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  kept.set(id, { words, samples });
  useEffect(() => {
    if (!id) return setProblem({ message: w.t('camp.gone') });
    void session.api.get<{ brief: BriefPage }>(`/v1/campaigns/${id}`).then((r) => (r.ok ? setBrief(r.data.brief) : setProblem({ message: r.kind === 'offline' ? w.t('camp.offline') : w.t('camp.gone') })));
    void session.api.get<{ videos: SomeVideo[] }>('/v1/campaigns/videos').then((r) => r.ok && setVideos(r.data.videos));
  }, [id, session, w]);
  if (!b) return <Page testID="screen-campaign.brief"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={{ label: w.t('camp.tab.open'), onPress: () => nav.open('campaign.home') }} testID="brief-gone" /> : <Skeleton shape="record" />}</Padded></Page>;
  const apply = async () => {
    setBusy(true);
    const r = await session.api.post<{ placeId: string }>(`/v1/campaigns/${id}/apply`, { words, samples });
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: campaignProblem(w, r)! });
    kept.delete(id);
    openPlace(nav, r.data.placeId);
  };
  const err = (f: string) => (problem?.field === f ? { error: problem.message } : {});
  const facts: Array<[string, string]> = [
    [w.t('camp.f.youGet'), usd(w, b.youGetCents)],
    [w.t('camp.f.post'), postWords(w, b.post)],
    [w.t('camp.f.days'), w.tn('camp.days', b.post.days, { count: w.number(b.post.days) })],
    [w.t('camp.f.applyBy'), dayWords(w, b.applyBy)],
    [w.t('camp.f.changes'), w.number(b.changes)],
    [w.t('camp.f.countries'), placesWords(w, b.countries, 'camp.everyCountry')],
    ...(b.languages.length ? [[w.t('camp.f.languages'), b.languages.map((l) => languageLabel(l, w.lang)).join(', ')] as [string, string]] : []),
  ];
  const go = b.cannot === 'age' ? { label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') } : b.cannot === 'checks' ? { label: w.t('camp.doChecks'), onPress: () => nav.open('discover.work-offers') } : undefined;
  return (
    <Page testID="screen-campaign.brief">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <BrandBlock brand={b.brand} orgId={b.orgId} logo={b.logo} />
          <View style={{ gap: space.xs }}>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto', lang: b.lang } as object)}>{isolate(b.title)}</Text>
            <Text variant="body.secondary" tone="secondary">{categoryWords(w, b.category)}</Text>
          </View>
          <Text variant="body.primary" {...({ dir: 'auto', lang: b.lang } as object)} testID="brief-words">{isolate(b.brief)}</Text>
          <Card testID="brief-table">
            <View style={{ gap: space.xs }}>
              {facts.map(([k, v]) => (
                <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                  <Text variant="body.primary" tone="secondary">{k}</Text>
                  <Text variant="body.primary" style={{ fontWeight: '700' }}>{v}</Text>
                </View>
              ))}
            </View>
          </Card>
          {note ? <Banner tone="success" icon="check" message={note} testID="brief-note" /> : null}
          {b.place && b.place.state !== 'withdrawn' ? (
            <Button fullWidth label={w.t('camp.see')} onPress={() => openPlace(nav, b.place!.id)} testID="brief-see" />
          ) : b.cannot ? (
            <Banner tone="info" icon={b.cannot === 'own' ? 'services' : 'lock'} message={w.t(`camp.cannot.${b.cannot}`)} {...(go ? { action: go } : {})} testID="brief-cannot" />
          ) : (
            <View style={{ gap: space.lg }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t('camp.applyTitle')}</Text>
              <TextField label={w.t('camp.applyWords')} hint={w.t('camp.applyHint')} value={words} onChangeText={setWords} multiline counter maxLength={R.apply.wordsMax} {...err('words')} testID="brief-apply-words" />
              {videos.length ? <Many label={w.t('camp.samples')} all={w.t('camp.addVideo')} every={w.t('camp.noVideos')} value={samples} onChange={(v) => setSamples(v.slice(0, R.apply.samples))} options={videos.map((v) => ({ value: v.id, label: isolate(v.title || w.t('search.video')) }))} search={w.t('camp.samples')} testID="brief-samples" /> : null}
              {problem && problem.field !== 'words' ? <Banner tone="warning" icon="failed" message={problem.message} testID="brief-problem" /> : null}
              <View style={{ gap: space.sm }}>
                <Button fullWidth icon="send" label={w.t('camp.apply')} needs={[needWords(w, words, { label: w.t('camp.applyWords'), field: 'brief-apply-words' }, R.apply.wordsMin), needOnline(w, snap.connection)]} loading={busy} onPress={() => void apply()} testID="brief-apply" />
                <Text variant="meta.footnote" tone="secondary">{w.t('camp.applyNote', { brand: isolate(b.brand) })}</Text>
              </View>
            </View>
          )}
          <View style={{ gap: space.sm }} testID="brief-how">
            <Text variant="heading.card" accessibilityRole="header">{w.t('camp.how')}</Text>
            {(['held', 'first', 'label', 'own'] as const).map((k) => <Text key={k} variant="body.primary">{w.t(`camp.how.${k}`)}</Text>)}
          </View>
        </View>
      </Padded>
      {b.own ? null : <Section><Row danger action icon="report" title={w.t('camp.report')} onPress={() => setReporting(true)} testID="brief-report" /></Section>}
      <ReportSheet open={reporting} title={w.t('camp.report')} onClose={() => setReporting(false)} onSend={(reason) => void session.api.post(`/v1/campaigns/${b.id}/report`, { reason }).then((r) => {
        setReporting(false);
        if (r.ok) setNote(w.t('camp.reported'));
        else setProblem({ message: campaignProblem(w, r)! });
      })} />
    </Page>
  );
}
