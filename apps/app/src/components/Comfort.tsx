/** First meetings (registers/meeting.v1.json): private comfort choices in Settings › Safety, video by mutual yes, and photos and videos that stay covered until a tap. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { exchanges } from '@yuhshi/registers';
import { meeting, type Comfort, type VideoStep } from '@yuhshi/registers/meeting';
import { now as NOW, type Gender } from '@yuhshi/registers/now';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Icon, MenuGroup, Row, Skeleton, Text, useMenuSort, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';

type Mine = { comfort: Comfort; gender: Gender | null; genderOpen: boolean };
const KEY = 'comfort';

export function useComfort(): { data: Mine | null; failed: boolean; again: () => void; change: (c: Partial<Comfort>) => Promise<string | null>; gender: (g: Gender) => Promise<string | null> } {
  const { w, session } = useApp();
  const [data, setData] = useState<Mine | null>(null);
  const [failed, setFailed] = useState(false);
  const keep = useCallback((m: Mine) => {
    setData({ comfort: m.comfort, gender: m.gender, genderOpen: m.genderOpen });
    void session.keep(KEY, m);
  }, [session]);
  const load = useCallback(async () => {
    const kept = await session.kept<Mine>(KEY).catch(() => null);
    if (kept?.comfort) setData((was) => was ?? kept);
    const r = await session.api.get<Mine>('/v1/me/comfort');
    setFailed(!r.ok);
    if (r.ok && r.data.comfort) keep(r.data);
  }, [session, keep]);
  useEffect(() => void load(), [load]);
  const said = (r: { ok: boolean; kind?: string; message?: string }) => (r.ok ? null : r.kind === 'offline' ? w.t('comfort.offline') : (r.message ?? w.t('common.somethingWrong')));
  return {
    data,
    failed,
    again: () => void load(),
    change: async (c) => {
      const was = data;
      // Shows at once; YuhShi's answer decides.
      if (was) setData({ ...was, comfort: { ...was.comfort, ...c } });
      const r = await session.api.put<Mine>('/v1/me/comfort', c);
      if (r.ok) keep(r.data);
      else if (was) setData(was);
      return said(r as never);
    },
    gender: async (g) => {
      const r = await session.api.put<{ gender: Gender }>('/v1/me/gender', { gender: g });
      if (r.ok && data) keep({ ...data, gender: g });
      return said(r as never);
    },
  };
}

export function ComfortChoices() {
  const { w } = useApp();
  const { data, failed, again, change, gender } = useComfort();
  const sort = useMenuSort();
  const [skipping, setSkipping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!data) return failed ? <Row title={w.t('comfort.failed')} detail={w.t('common.tryAgain')} onPress={again} testID="comfort-failed" /> : <Skeleton shape="list" rows={3} />;
  const c = data.comfort;
  const set = async (n: Partial<Comfort>) => setProblem(await change(n));
  const fits = data.gender !== null && meeting.comfort.sameGender.choices.includes(data.gender);
  return (
    <View testID="comfort">
      <Check label={w.t('comfort.cover')} hint={w.t('comfort.coverHint')} checked={c.cover} onChange={(cover) => void set({ cover })} testID="comfort-cover" />
      <Check label={w.t('comfort.modest')} hint={w.t('comfort.modestHint')} checked={c.modest} onChange={(modest) => void set({ modest })} testID="comfort-modest" />
      {data.genderOpen ? (
        <>
          <View style={{ paddingHorizontal: parts.card.padding, paddingVertical: space.md, gap: space.xs }}>
            <Text variant="body.primary">{w.t('now.you')}</Text>
            <Choice label={w.t('now.you')} value={data.gender ?? 'prefer-not-to-say'} onChange={(g) => void gender(g).then(setProblem)} options={(NOW.gender.choices as readonly Gender[]).map((g) => ({ value: g, label: w.t(`now.gender.${g}` as WordKey) }))} layout="menu" flush testID="comfort-gender" />
            <Text variant="meta.footnote" tone="secondary">{w.t('comfort.genderPrivate')}</Text>
          </View>
          {fits ? <Check label={w.t('comfort.same')} hint={w.t('comfort.sameHint')} checked={c.sameGender} onChange={(sameGender) => void set({ sameGender })} testID="comfort-same" /> : null}
        </>
      ) : null}
      <Row title={w.t('comfort.skip')} detail={c.skip.length ? c.skip.map((s) => w.t(`yuhshi.prompt.${s}` as WordKey)).join(' · ') : w.t('comfort.skipNone')} onPress={() => setSkipping((s) => !s)} testID="comfort-skip" />
      {skipping ? (
        <MenuGroup>
          {sort(exchanges.prompts.items, (p) => w.t(`yuhshi.prompt.${p.id}` as WordKey)).map((p) => (
            <Check key={p.id} label={w.t(`yuhshi.prompt.${p.id}` as WordKey)} checked={c.skip.includes(p.id)} onChange={(on) => void set({ skip: on ? [...c.skip, p.id] : c.skip.filter((s) => s !== p.id) })} testID={`comfort-skip-${p.id}`} />
          ))}
        </MenuGroup>
      ) : null}
      {problem ? <Banner tone="info" icon="safety" message={problem} testID="comfort-problem" /> : null}
    </View>
  );
}

/** Where video stands between two people who don't know each other yet. Quiet until one of them wants it. */
export function VideoYes({ step, who, wanted, onSay }: { step: VideoStep; who: string; wanted: boolean; onSay: (yes: boolean) => void }) {
  const { w } = useApp();
  if (step === 'open' || (!wanted && (step === 'ask' || step === 'new'))) return null;
  return (
    <View style={{ gap: space.sm }} accessibilityLiveRegion="polite" testID={`video-${step}`}>
      <Text variant="body.secondary" tone="secondary">{step === 'new' ? w.t('meet.videoNew', { n: String(meeting.newUntil.finished) }) : w.t(`meet.video.${step}` as WordKey, { name: who })}</Text>
      {step === 'new' ? null : (
        <View style={{ alignItems: 'flex-start' }}>
          <Button size="sm" variant={step === 'waiting' ? 'ghost' : 'secondary'} icon={step === 'waiting' ? undefined : 'video'} label={w.t(step === 'waiting' ? 'meet.videoBack' : step === 'asked' ? 'meet.videoYes' : 'meet.videoAsk')} onPress={() => onSay(step !== 'waiting')} testID="video-say" />
        </View>
      )}
    </View>
  );
}

/** A photo or video that opens only when its reader taps it, and can be covered again. */
export function Covered({ on, what, children, testID }: { on: boolean; what: 'photo' | 'video' | 'signed'; children: ReactNode; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [shown, setShown] = useState(false);
  if (!on) return children;
  return shown ? (
    <View style={{ gap: space.xs }}>
      {children}
      <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" label={w.t('meet.coverAgain')} onPress={() => setShown(false)} testID={`${testID}-cover`} /></View>
    </View>
  ) : (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: parts.card.radius, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle, backgroundColor: colors.background.secondary }} testID={testID}>
      <Icon name={what === 'photo' ? 'photo' : 'video'} color={colors.text.secondary} />
      <Text variant="body.secondary" style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 1.5 }}>{w.t(`meet.covered.${what}` as WordKey)}</Text>
      <Button size="sm" variant="secondary" label={w.t('meet.show')} onPress={() => setShown(true)} testID={`${testID}-show`} />
    </View>
  );
}
