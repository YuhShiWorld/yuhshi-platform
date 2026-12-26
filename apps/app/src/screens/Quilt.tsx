/**
 * World quilt (registers/quilt.v1.json; Master Blueprint C8): the picture everyone's finished missions make together. A tap
 * on a patch says which mission it is and opens its video; Add my patch is always the person's own tap. No numbers.
 */
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { WordKey } from '@yuhshi/i18n';
import { designOf, placeAt, quiltSvg, type Patch, type QuiltDesign } from '@yuhshi/registers/quilt';
import { space, themes } from '@yuhshi/tokens';
import { Banner, Button, Card, Flag, Row, Skeleton, spectrumHue, Text, useTheme } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { requestWatch } from '../viewer-bus';
import type { Navigate } from './Shell';

type Made = { videoId: string; title: string | null; country: string | null; name: string | null };
type Data = {
  number: number; design: QuiltDesign; finished: string | null; now: number; earlier: number[];
  patches: Array<Patch & { mine?: true }>; newest: Array<Made & { place: number; mission: string }>; canAdd: Array<{ videoId: string; title: string | null; mission: string }>;
};
type Chosen = { place: number; mission: string; mine: boolean; made: Made | null };
const HUES = [0, 1, 2, 3, 4, 5].map(spectrumHue);
const SIZE = 700;

/** The quilt drawn whole, as large as its room. */
export function QuiltArt({ design, patches, chosen, label }: { design: QuiltDesign; patches: readonly Patch[]; chosen?: number | null; label: string }) {
  const { colors } = useTheme();
  const xml = quiltSvg(design, patches, { hues: HUES, light: themes.light.background.card, dark: themes.dark.background.canvas, line: colors.border.subtle, ink: colors.text.primary }, SIZE, chosen);
  return <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: '100%', aspectRatio: 1 }}><SvgXml xml={xml} width="100%" height="100%" /></View>;
}

export function Quilt({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [of, setOf] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState(false);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<Data>(of ? `/v1/quilt?of=${of}` : '/v1/quilt');
    if (r.ok) setData(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    else setFailed(true);
  }, [session, of]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);
  const mission = (id: string) => w.t(`mission.${id}` as WordKey);
  const look = async (place: number | null) => {
    setAdded(false);
    if (place === null || !data?.patches.some((p) => p.place === place)) return setChosen(null);
    const r = await session.api.get<Chosen>(`/v1/quilt/${data.number}/${place}`);
    setChosen(r.ok ? r.data : null);
  };
  const add = async (videoId: string) => {
    setBusy(videoId);
    setProblem(false);
    const r = await session.api.post<Data>('/v1/quilt', { videoId });
    setBusy(null);
    if (!r.ok) return setProblem(true);
    setData(r.data);
    setAdded(true);
    setChosen(null);
  };
  const takeOut = async () => {
    setBusy('out');
    setProblem(false);
    const r = await session.api.post<Data>(`/v1/quilt/${data!.number}/${chosen!.place}/out`, {});
    setBusy(null);
    if (!r.ok) return setProblem(true);
    setData(r.data);
    setChosen(null);
  };
  const watch = (id: string) => {
    requestWatch({ kind: 'video', id });
    nav.switchTo('discover');
  };
  // Browsers say where a click fell as offsetX, phones as locationX.
  const touch = (e: GestureResponderEvent) => {
    const at = e.nativeEvent as unknown as { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number };
    if (width) void look(placeAt((at.offsetX ?? at.locationX ?? 0) / width, (at.offsetY ?? at.locationY ?? 0) / width));
  };
  const open = (n: number | null) => {
    setChosen(null);
    setAdded(false);
    setOf(n);
  };
  const design = data ? w.t(`quilt.design.${data.design}` as WordKey) : '';
  return (
    <Page testID="quilt">
      <Padded><Text variant="body.primary">{w.t('quilt.intro')}</Text></Padded>
      {offline ? <Padded><Banner tone="info" icon="offline" message={w.t('quilt.offline')} testID="quilt-offline" /></Padded>
        : failed ? <Padded><Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="quilt-failed" /></Padded>
        : !data ? <Padded><Skeleton shape="record" /></Padded> : null}
      {data ? (
        <Padded>
          <View style={{ gap: space.sm, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
            <Pressable onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onPress={touch} accessible={false} focusable={false} testID="quilt-art">
              <View pointerEvents="none"><QuiltArt design={data.design} patches={data.patches} chosen={chosen?.place ?? null} label={w.t(data.finished ? 'quilt.artFinished' : 'quilt.art', { design })} /></View>
            </Pressable>
            <Text variant="body.secondary" tone="secondary" align="center" testID="quilt-line">{data.finished ? w.t('quilt.finishedOn', { design, date: w.date(data.finished, { dateStyle: 'long' }) }) : w.t('quilt.making', { design })}</Text>
            {added ? <Banner tone="success" icon="check" message={w.t('quilt.added')} testID="quilt-added" /> : null}
            {problem ? <Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} testID="quilt-problem" /> : null}
            {chosen ? (
              <Card testID="quilt-chosen">
                <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
                  <Text variant="heading.card">{mission(chosen.mission)}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    {chosen.made?.country ? <Flag code={chosen.made.country} size={20} /> : null}
                    <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{chosen.mine ? w.t('quilt.yours') : chosen.made?.name ? w.t('quilt.by', { name: chosen.made.name }) : w.t('quilt.closed')}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {chosen.made ? <Button size="sm" variant="secondary" icon="play" label={w.t('quilt.watch')} onPress={() => watch(chosen.made!.videoId)} testID="quilt-watch" /> : null}
                    {chosen.mine ? <Button size="sm" variant="ghost" label={w.t('quilt.takeOut')} loading={busy === 'out'} onPress={() => void takeOut()} testID="quilt-out" /> : null}
                  </View>
                </View>
              </Card>
            ) : data.patches.length ? <Text variant="meta.footnote" tone="secondary" align="center">{w.t('quilt.tap')}</Text> : null}
          </View>
        </Padded>
      ) : null}
      {data?.canAdd.length ? (
        <Section title={w.t('quilt.yoursTitle')} hint={w.t('quilt.yoursHint')}>
          {data.canAdd.map((v) => <Row key={v.videoId} icon="mission" title={v.title || mission(v.mission)} detail={mission(v.mission)} trailing={<Button size="sm" variant="secondary" label={w.t('quilt.add')} loading={busy === v.videoId} onPress={() => void add(v.videoId)} testID={`quilt-add-${v.videoId}`} />} />)}
        </Section>
      ) : null}
      {data?.newest.length ? (
        <Section title={w.t('quilt.newest')}>
          {data.newest.map((p) => <Row key={p.place} icon="play" title={mission(p.mission)} detail={[p.name, p.country ? w.country(p.country) : null].filter(Boolean).join(' · ')} onPress={() => watch(p.videoId)} testID={`quilt-new-${p.place}`} />)}
        </Section>
      ) : null}
      {data ? <Padded><View style={{ flexDirection: 'row' }}><Button variant="primary" label={w.t('quilt.missions')} onPress={() => nav.open('discover.missions')} testID="quilt-missions" /></View></Padded> : null}
      {data?.earlier.length ? (
        <Section title={w.t('quilt.which')}>
          {data.finished ? <Row icon="mission" title={w.t('quilt.current')} onPress={() => open(null)} testID="quilt-now" /> : null}
          {data.earlier.filter((n) => n !== data.number).map((n) => <Row key={n} icon="mission" title={w.t(`quilt.design.${designOf(n)}` as WordKey)} detail={w.t('quilt.named', { n: String(n) })} onPress={() => open(n)} testID={`quilt-of-${n}`} />)}
        </Section>
      ) : null}
    </Page>
  );
}
