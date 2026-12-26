/**
 * YuhOpportunity (registers/opportunity.v1.json, Master Blueprint 31): paid work, learning, events and things to do
 * together, from each service's own list. What fits is worked out here on the device, from what the person chose, the
 * services they offer and their languages; every line says what kind it is and why it is there. Never what someone could
 * earn, how many others answered, or a countdown.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { arrange, chanceLabels, labelOf, opportunity as R, type ChanceLabel, type ChanceSource } from '@yuhshi/registers/opportunity';
import { work } from '@yuhshi/registers/work';
import { iconSize, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, ChipTabs, EmptyState, Icon, Skeleton, Text } from '@yuhshi/ui';
import { useClosed } from '../closed-here';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { usePrice } from '../components/LessonCard';
import { useApp } from '../context';
import { askedSources, keepMine, linesFrom, missionLines, readMine, subjects, whyWords, type AskedSource, type Line, type Mine } from '../opportunities';
import { isolate } from '../text-breaks';
import { kindWords, type MyService } from '../work';
import { Many } from './AdEdit';
import type { Navigate } from './Shell';

const ICONS = { projects: 'services', briefs: 'video', surveys: 'text', courses: 'learn', events: 'events', missions: 'mission' } as const satisfies Record<ChanceSource, string>;

export function Opportunities({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const price = usePrice();
  const me = session.getSnapshot().me;
  const [mine, setMine] = useState(() => readMine(platform.prefs, me?.userId));
  const fits = mine.fits !== false;
  const languages = me?.languages ?? [];
  const [lists, setLists] = useState<Record<AskedSource, Line[] | null> | null>(null);
  const [offers, setOffers] = useState<string[]>([]);
  const [label, setLabel] = useState<ChanceLabel | null>(null);
  const [shown, setShown] = useState(R.first);
  const [choosing, setChoosing] = useState(false);
  // What they said no to before this visit is left out; what they say no to now keeps its place, with Undo.
  const [before, setBefore] = useState(mine.no ?? []);
  const off: Record<ChanceSource, boolean> = { projects: useClosed(R.sources.projects.feature), briefs: useClosed(R.sources.briefs.feature), surveys: useClosed(R.sources.surveys.feature), courses: useClosed(R.sources.courses.feature), events: useClosed(R.sources.events.feature), missions: false };
  const load = useCallback(async () => {
    const [got, own] = await Promise.all([Promise.all(askedSources.map(async (s) => [s, await linesFrom(session.api, w, price, s)] as const)), session.api.get<{ services: Array<Pick<MyService, 'category' | 'hasLive' | 'paused' | 'takenDown'>> }>('/v1/work/offers')]);
    setLists(Object.fromEntries(got) as Record<AskedSource, Line[] | null>);
    if (own.ok) setOffers((own.data.services ?? []).filter((s) => s.hasLive && !s.paused && !s.takenDown).map((s) => s.category));
    // The price words change with the person's own money, not with every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, w]);
  useEffect(() => void load(), [load]);

  const closed = askedSources.filter((s) => off[s]).join();
  const all = useMemo(() => (lists ? [...askedSources.filter((s) => !closed.split(',').includes(s)).flatMap((s) => lists[s] ?? []), ...missionLines(w)] : []), [lists, closed, w]);
  const lines = arrange(all, { work: mine.work ?? [], subjects: mine.subjects ?? [], offers, languages }, { fits, label, hidden: before });
  const failed = lists ? askedSources.some((s) => !off[s] && lists[s] === null && (!label || labelOf(s) === label)) : false;
  const set = (x: Mine) => {
    const next = { ...mine, ...x };
    setMine(next);
    keepMine(platform.prefs, me?.userId, next);
  };
  const no = mine.no ?? [];
  const chosen = [...(mine.work ?? []).map((k) => kindWords(w, k)), ...(mine.subjects ?? []).map((k) => w.t(`learn.subject.${k}` as WordKey))];
  return (
    <Page testID="screen-opportunity.home">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.primary">{w.t('opp.what')}</Text>
          <View style={{ alignItems: 'flex-start', gap: space.xs }}>
            <Button size="sm" variant="secondary" icon="edit" label={w.t('opp.looking')} onPress={() => setChoosing(true)} testID="opp-looking" />
            {chosen.length ? <Text variant="body.secondary" tone="secondary" testID="opp-chosen">{new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(chosen)}</Text> : null}
          </View>
          <ChipTabs label={w.t('opp.kinds')} value={label} onChange={(v) => { setLabel(v); setShown(R.first); }} tabs={chanceLabels.map((k) => ({ value: k, label: w.t(`opp.is.${k}` as WordKey) }))} testID="opp-kinds" />
          {!lists ? <Skeleton shape="list" rows={4} /> : null}
          {failed ? <Banner tone="info" icon="offline" message={w.t('opp.partly')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="opp-partly" /> : null}
          {lists && !lines.length && !failed ? <EmptyState kind="first-use" icon="yuh-opportunity" title={w.t('opp.empty')} body={w.t('opp.emptyBody')} testID="opp-empty" /> : null}
          {lines.slice(0, shown).map((l) => {
            const gone = no.includes(l.id);
            const why = whyWords(w, l, languages);
            const together = l.source === 'missions';
            return (
              <Card key={l.id} testID={`opp-${l.id}`}>
                {gone ? (
                  <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                    <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{w.t('opp.gone', { title: isolate(l.title) })}</Text>
                    <Button size="sm" variant="secondary" label={w.t('common.undo')} accessibilityLabel={`${w.t('common.undo')}: ${l.title}`} onPress={() => set({ no: no.filter((x) => x !== l.id) })} testID={`opp-undo-${l.id}`} />
                  </View>
                ) : (
                  <View style={{ gap: space.md }}>
                    <View style={{ gap: space.xs }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                        <Icon name={ICONS[l.source]} size={iconSize.sm} />
                        <Text variant="label.control" style={{ flexShrink: 1 }} testID="opp-label">{w.t(`opp.is.${labelOf(l.source)}` as WordKey)}</Text>
                      </View>
                      <Text variant="heading.card" accessibilityRole="header" {...(l.lang ? ({ dir: 'auto', lang: l.lang } as object) : {})}>{l.lang ? isolate(l.title) : l.title}</Text>
                      {l.by ? <Text variant="body.secondary" tone="secondary">{isolate(l.by)}</Text> : null}
                      <Text variant="body.primary" testID="opp-facts">{l.facts}</Text>
                      {together ? <Text variant="body.secondary" tone="secondary">{w.t('opp.notPaid')}</Text> : null}
                      {why ? <Text variant="body.secondary" tone="secondary" testID="opp-why">{why}</Text> : null}
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      <Button size="sm" label={w.t(together ? 'missions.takePart' : 'opp.see')} accessibilityLabel={`${w.t(together ? 'missions.takePart' : 'opp.see')}: ${l.title}`} onPress={() => l.open(nav)} testID={`opp-see-${l.id}`} />
                      <Button size="sm" variant="secondary" label={w.t('opp.no')} accessibilityLabel={`${w.t('opp.no')}: ${l.title}`} onPress={() => set({ no: [...no, l.id].slice(-R.hiddenMost) })} testID={`opp-no-${l.id}`} />
                    </View>
                  </View>
                )}
              </Card>
            );
          })}
          {lines.length > shown ? <Button fullWidth variant="secondary" label={w.t('work.more')} onPress={() => setShown(shown + R.first)} testID="opp-more" /> : null}
        </View>
      </Padded>
      <AppSheet open={choosing} title={w.t('opp.looking')} onClose={() => setChoosing(false)} testID="opp-sheet">
        <View style={{ gap: space.lg }}>
          <Text variant="body.secondary" tone="secondary">{w.t('opp.private')}</Text>
          <Many label={w.t('opp.f.work')} all={w.t('opp.addWork')} every={w.t('opp.none')} value={mine.work ?? []} onChange={(v) => set({ work: v })} options={work.categories.map((c) => ({ value: c.id, label: kindWords(w, c.id) }))} testID="opp-work" />
          <Many label={w.t('opp.f.learn')} all={w.t('opp.addLearn')} every={w.t('opp.none')} value={mine.subjects ?? []} onChange={(v) => set({ subjects: v })} options={subjects.map((s) => ({ value: s, label: w.t(`learn.subject.${s}` as WordKey) }))} testID="opp-learn" />
          <Check flush label={w.t('opp.fits')} hint={w.t('opp.fitsHint')} checked={fits} onChange={(on) => set({ fits: on })} testID="opp-fits" />
          {no.length ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('opp.back')} onPress={() => { set({ no: [] }); setBefore([]); setChoosing(false); }} testID="opp-back" /></View> : null}
        </View>
      </AppSheet>
    </Page>
  );
}
