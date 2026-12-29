/**
 * Exhibitions (registers/exhibitions.v1.json): what is open and what is coming, and one exhibition to walk through: the
 * curator's words, then each work large with its label beside it. No counts, no price, no ranking.
 */
import { useCallback, useEffect, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, EmptyState, Icon, ReadMore, Skeleton, Text, useSpacing, useTheme } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { PersonDoor } from '../components/PersonDoor';
import { useShopWords } from '../components/ShopWords';
import { PictureImage } from '../components/Still';
import { useApp } from '../context';
import { chosenExhibition, editExhibition, openExhibition, pictureOf, showProblem, whenOpen, type ExhibitionCard, type ExhibitionView, type Hung } from '../exhibitions';
import { sellerName } from '../market';
import { breakable, isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';

const AUTO = { dir: 'auto' } as object;
const utcDay = () => new Date().toISOString().slice(0, 10);
type List = { open: ExhibitionCard[]; coming: ExhibitionCard[] };

/** The cards, side by side where there is room for two. */
function Cards({ list, nav }: { list: ExhibitionCard[]; nav: Navigate }) {
  const { width } = useWindowDimensions();
  const [box, setBox] = useState(Math.min(width, 640) - 2 * space.lg);
  const two = box >= parts.market.threeFrom;
  return (
    <Padded>
      <View onLayout={(e) => setBox(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xl }}>
        {list.map((x) => <View key={x.id} style={{ width: two ? Math.floor((box - space.lg) / 2) : '100%' }}><Card x={x} nav={nav} /></View>)}
      </View>
    </Padded>
  );
}

function Card({ x, nav }: { x: ExhibitionCard; nav: Navigate }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const when = whenOpen(w, x, utcDay());
  const by = w.t('exb.by', { name: sellerName(w, x.by) });
  const inside = (
    <>
      {x.cover ? (
        <View aria-hidden style={{ aspectRatio: 16 / 10, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary, borderWidth: 1, borderColor: colors.border.subtle, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="photo" size={32} />
          <PictureImage path={pictureOf(x.id, x.cover.picture)} />
        </View>
      ) : null}
      <Text variant="heading.card" {...AUTO}>{isolate(x.title)}</Text>
      <Text variant="body.secondary" tone="secondary">{breakable(by)}</Text>
      <Text variant="body.secondary">{when}</Text>
    </>
  );
  // One that isn't open yet is news, not a door.
  return x.cover ? <Pressable accessibilityRole="button" accessibilityLabel={[x.title, by, when].join('. ')} onPress={() => openExhibition(nav, x.id)} style={{ gap: space.xs }} testID={`exhibition-${x.id}`}>{inside}</Pressable> : <View style={{ gap: space.xs }} testID={`exhibition-${x.id}`}>{inside}</View>;
}

export function Exhibitions({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [list, setList] = useState<List | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<List>('/v1/exhibitions');
    setProblem(showProblem(w, r));
    if (r.ok) setList(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  return (
    <Page testID="screen-explore.exhibitions">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t('exb.about')}</Text>
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="edit" label={w.t('exb.yours')} onPress={() => nav.open('explore.exhibitions-mine')} testID="exhibitions-mine" /></View>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="exhibitions-problem" /> : list ? null : <Skeleton shape="list" rows={3} />}
        </View>
      </Padded>
      {list && !list.open.length && !list.coming.length ? <EmptyState kind="first-use" icon="photo" title={w.t('exb.none')} body={w.t('exb.noneBody')} testID="exhibitions-none" /> : null}
      {list?.open.length ? <Section title={w.t('exb.openNow')} flat><Cards list={list.open} nav={nav} /></Section> : null}
      {list?.coming.length ? <Section title={w.t('exb.coming')} flat><Cards list={list.coming} nav={nav} /></Section> : null}
    </Page>
  );
}

/** One work on the wall: its pictures, and the label under it, or beside it where there is room. */
function Wall({ show, work: k, n, total, wide, say, line }: { show: string; work: Hung; n: number; total: number; wide: boolean; say: (id: string, field: string, as: string) => string; line: (id: string) => React.ReactNode }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const label = k.label ? say(`${show}:${k.id}`, 'label', k.label) : '';
  return (
    <View style={wide ? { flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' } : { gap: space.md }} testID={`work-${k.id}`}>
      <View style={{ gap: space.sm, ...(wide ? { flex: 3 } : {}) }}>
        {k.pictures.map((p, i) => (
          <View key={p.id} accessible accessibilityRole="image" accessibilityLabel={k.pictures.length > 1 ? w.t('pf.pictureOf', { title: isolate(k.title), n: w.number(i + 1), total: w.number(k.pictures.length) }) : k.title} style={{ aspectRatio: p.width / p.height, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
            <PictureImage path={pictureOf(show, p.id, 1280)} />
          </View>
        ))}
      </View>
      <View style={{ gap: space.xs, ...(wide ? { flex: 2 } : {}) }}>
        <Text variant="meta.footnote" tone="secondary">{w.t('exb.nOf', { n: w.number(n), total: w.number(total) })}</Text>
        <Text variant="heading.card" accessibilityRole="header" {...AUTO}>{isolate(k.title)}</Text>
        <PersonDoor person={k.by}><Text variant="body.secondary">{breakable(sellerName(w, k.by))}{k.year ? ` · ${k.year}` : ''}</Text></PersonDoor>
        {k.part ? <Text variant="body.secondary" tone="secondary" {...AUTO}>{isolate(say(k.id, 'part', k.part))}</Text> : null}
        {label ? <Text variant="body.primary" {...AUTO}>{isolate(label)}</Text> : null}
        {line(`${show}:${k.id}`)}
        {k.about ? <ReadMore moreLabel={w.t('comments.readMore')} lessLabel={w.t('comments.showLess')} render={(lines) => <Text variant="body.secondary" {...(lines ? { numberOfLines: lines } : {})} {...AUTO}>{isolate(say(k.id, 'about', k.about))}</Text>} /> : null}
        {line(k.id)}
      </View>
    </View>
  );
}

export function Exhibition({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { compact } = useSpacing();
  const id = chosenExhibition();
  const { width } = useWindowDimensions();
  const [box, setBox] = useState(Math.min(width, 640) - 2 * space.lg);
  const [x, setX] = useState<ExhibitionView | null>(null);
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!id) return setGone(true);
    const r = await session.api.get<{ exhibition: ExhibitionView }>(`/v1/exhibitions/${id}`);
    if (!r.ok && r.status === 404) return setGone(true);
    setProblem(showProblem(w, r));
    if (r.ok) setX(r.data.exhibition);
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const words = useShopWords(x ? `/v1/exhibitions/${x.id}` : null, x ? x.about + x.works.map((k) => k.label + k.about + k.part).join('') : '');
  if (!x)
    return (
      <Page testID="screen-explore.exhibition">
        <Padded>{gone ? <Banner tone="info" icon="photo" message={w.t('exb.gone')} action={{ label: w.t('exb.title'), onPress: () => nav.open('explore.exhibitions') }} testID="exhibition-gone" /> : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="exhibition-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const wide = !compact && box >= parts.market.threeFrom;
  const as = (key: string) => {
    if (key === x.id) return x.about;
    const k = x.works.find((i) => key === i.id || key === `${x.id}:${i.id}`);
    return !k ? '' : key === k.id ? [k.part, k.about].filter(Boolean).join('\n\n') : k.label;
  };
  return (
    <Page testID="screen-explore.exhibition">
      <Padded>
        <View style={{ gap: space.xxl, paddingTop: space.sm }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
          <View style={{ gap: space.sm }}>
            <Text variant="heading.section" accessibilityRole="header" {...AUTO} testID="exhibition-title">{isolate(x.title)}</Text>
            <PersonDoor person={x.by}><Text variant="body.secondary" tone="secondary">{breakable(w.t('exb.by', { name: sellerName(w, x.by) }))}</Text></PersonDoor>
            <Text variant="body.secondary" tone="secondary">{whenOpen(w, x, utcDay())}</Text>
            <Text variant="body.primary" {...AUTO} testID="exhibition-about">{isolate(words.say(x.id, 'about', x.about))}</Text>
            {words.line(x.id)}
            {x.mine ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" icon="edit" label={w.t('exb.change')} onPress={() => editExhibition(nav, x.id)} testID="exhibition-change" /></View> : null}
          </View>
          {x.works.map((k, i) => <Wall key={k.id} show={x.id} work={k} n={i + 1} total={x.works.length} wide={wide} say={words.say} line={words.line} />)}
          <View style={{ gap: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.t('exb.end')}</Text>
            <View accessibilityLiveRegion="polite">{note ? <Banner tone="info" icon="check" message={note} testID="exhibition-note" /> : null}</View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" icon="photo" label={w.t('exb.more')} onPress={() => nav.open('explore.exhibitions')} testID="exhibition-more" />
              {x.mine ? null : <Button size="sm" variant="ghost" icon="report" label={w.t('exb.report')} onPress={() => setReporting(true)} testID="exhibition-report" />}
            </View>
          </View>
        </View>
      </Padded>
      <ReportSheet open={reporting} title={w.t('exb.report')} onClose={() => setReporting(false)} onSend={(reason) => void session.api.post(`/v1/exhibitions/${x.id}/report`, { reason }).then((r) => { setReporting(false); setNote(r.ok ? w.t('pf.reported') : showProblem(w, r)); })} />
      {words.sheet(as)}
    </Page>
  );
}
