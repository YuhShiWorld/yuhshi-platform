/** Someone's portfolio (registers/portfolios.v1.json): their best work, in the order they gave it. No counts, no ratings, no price: what is for sale opens in its own service. */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { iconSize, parts, radius, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, EmptyState, Flag, ReadMore, Skeleton, Text, threadHue, useSpacing } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { PieceCard } from '../components/PortfolioParts';
import { ShopButton } from '../components/ShopButton';
import { useShopWords } from '../components/ShopWords';
import { PictureImage } from '../components/Still';
import { useApp } from '../context';
import { chosenPortfolio, openThing, portfolioProblem, thingWords, type PieceView, type PortfolioView } from '../portfolio';
import { sellerName } from '../market';
import { breakable, isolate } from '../text-breaks';
import { kindWords } from '../work';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';

export function Portfolio({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { compact } = useSpacing();
  const id = chosenPortfolio();
  const [p, setPortfolio] = useState<PortfolioView | null>(null);
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<PieceView | null>(null);
  const [reporting, setReporting] = useState<{ piece: string | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  // Until the grid is measured: about its width, so the pieces are there at once.
  const [box, setBox] = useState(Math.min(width, 640) - 2 * space.lg);
  const load = useCallback(async () => {
    if (!id) return setGone(true);
    const r = await session.api.get<{ portfolio: PortfolioView }>(`/v1/portfolios/${id}`);
    if (!r.ok && r.status === 404) return setGone(true);
    setProblem(portfolioProblem(w, r));
    if (r.ok) setPortfolio(r.data.portfolio);
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const words = useShopWords(p && !p.mine ? `/v1/portfolios/${p.userId}` : null, p ? `${p.line}${p.about}${p.pieces.map((x) => x.about + x.part).join('')}` : '');
  if (!p)
    return (
      <Page testID="screen-discover.portfolio">
        <Padded>{gone ? <Banner tone="info" icon="photo" message={w.t('pf.gone')} testID="portfolio-gone" /> : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="portfolio-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const M = parts.market;
  const columns = compact || box < M.oneBelow ? 1 : box >= M.threeFrom ? 3 : 2;
  const cell = Math.floor((box - M.gap * (columns - 1)) / columns);
  const who = sellerName(w, p.by);
  const as = (x: string) => {
    const piece = p.pieces.find((i) => i.id === x);
    return piece ? [piece.part, piece.about].filter(Boolean).join('\n\n') : [p.line, p.about].filter(Boolean).join('\n\n');
  };
  return (
    <Page testID="screen-discover.portfolio">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
          <View style={{ gap: space.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
              <PersonDoor person={{ ...p.by, userId: p.userId }}><Avatar name={p.by.displayName ?? p.by.username ?? '?'} size={parts.work.avatarLarge as never} hue={threadHue(p.userId)} /></PersonDoor>
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0, gap: space.xxs }}>
                <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto' } as object)} testID="portfolio-name">{isolate(p.by.displayName ?? who)}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
                  <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{breakable(who)}</Text>
                  {p.by.country ? <Flag code={p.by.country} size={iconSize.sm} /> : null}
                </View>
                {p.kinds.length ? <Text variant="body.secondary" tone="secondary" testID="portfolio-kinds">{p.kinds.map((k) => kindWords(w, k)).join(' · ')}</Text> : null}
              </View>
            </View>
            {p.line ? <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="portfolio-line">{isolate(words.say(p.userId, 'line', p.line))}</Text> : null}
            {p.about ? <ReadMore moreLabel={w.t('comments.readMore')} lessLabel={w.t('comments.showLess')} testID="portfolio-about" render={(lines) => <Text variant="body.primary" {...(lines ? { numberOfLines: lines } : {})} {...({ dir: 'auto' } as object)}>{isolate(words.say(p.userId, 'about', p.about))}</Text>} /> : null}
            {words.line(p.userId)}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {p.mine ? <Button size="sm" icon="edit" label={w.t('pf.change')} onPress={() => nav.open('profile.portfolio')} testID="portfolio-change" /> : null}
              <ShopButton userId={p.userId} nav={nav} />
            </View>
            <View accessibilityLiveRegion="polite">{note ? <Banner tone="info" icon="check" message={note} testID="portfolio-note" /> : null}</View>
          </View>
          {p.pieces.length ? (
            <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: M.gap, rowGap: space.lg }}>
              {p.pieces.map((x) => <PieceCard key={x.id} userId={p.userId} piece={x} width={cell} about={words.say(x.id, 'part', x.part)} onOpen={() => setOpen(x)} />)}
            </View>
          ) : (
            <EmptyState kind="first-use" icon="photo" title={w.t(p.mine ? 'pf.emptyMine' : 'pf.empty')} body={w.t(p.mine ? 'pf.emptyMineBody' : 'pf.emptyBody')} testID="portfolio-empty" />
          )}
          {p.mine ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="report" label={w.t('pf.report')} onPress={() => setReporting({ piece: null })} testID="portfolio-report" /></View>}
        </View>
      </Padded>
      <AppSheet open={open !== null && !reporting} title={open ? isolate(open.title) : ''} onClose={() => setOpen(null)} testID="piece-sheet">
        {open ? (
          <View style={{ gap: space.md }}>
            {open.part || open.year ? <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="piece-part">{isolate([words.say(open.id, 'part', open.part), open.year ? String(open.year) : null].filter(Boolean).join(' · '))}</Text> : null}
            {open.pictures.map((x, i) => (
              <View key={x.id} accessible accessibilityRole="image" accessibilityLabel={w.t('pf.pictureOf', { title: isolate(open.title), n: w.number(i + 1), total: w.number(open.pictures.length) })} style={{ aspectRatio: x.width / x.height, borderRadius: radius.lg, overflow: 'hidden' }} testID={`piece-picture-${i}`}>
                <PictureImage path={`/v1/portfolios/${p.userId}/pictures/${x.id}?w=1280`} />
              </View>
            ))}
            {open.about ? <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="piece-about">{isolate(words.say(open.id, 'about', open.about))}</Text> : null}
            {words.line(open.id)}
            {open.thing ? <Button fullWidth label={thingWords(w, open.thing.kind)} onPress={() => { const t = open.thing!; setOpen(null); openThing(nav, t); }} testID="piece-open" /> : null}
            {p.mine ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="report" label={w.t('pf.reportPiece')} onPress={() => setReporting({ piece: open.id })} testID="piece-report" /></View>}
          </View>
        ) : null}
      </AppSheet>
      <ReportSheet
        open={reporting !== null}
        title={w.t(reporting?.piece ? 'pf.reportPiece' : 'pf.report')}
        onClose={() => setReporting(null)}
        onSend={(reason) => {
          const piece = reporting?.piece;
          void session.api.post(`/v1/portfolios/${p.userId}/report`, { reason, ...(piece ? { piece } : {}) }).then((r) => {
            setReporting(null);
            setOpen(null);
            setNote(r.ok ? w.t('pf.reported') : portfolioProblem(w, r));
          });
        }}
      />
      {words.sheet(as)}
    </Page>
  );
}
