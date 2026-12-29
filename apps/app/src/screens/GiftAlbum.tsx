/**
 * The album of thanks (registers/gift-circles.v1.json): the gifts someone was given, by country, with their thank-you, and
 * the thank-yous they were written. Private, with no amounts and no totals.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { gift as giftById } from '@yuhshi/registers/gifts';
import { sortWords } from '@yuhshi/registers/menu-order';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Flag, Row, Segmented, Skeleton, Text, TextField } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { GiftStill } from '../components/GiftsSheet';
import { useShopWords } from '../components/ShopWords';
import { useApp } from '../context';
import { useCultureGifts } from '../culture-art';
import { albumSide, albumTaken, circleProblem, nameOf, reasonWords, wordsMax, type AlbumGift, type AlbumThanks } from '../gift-circles';
import { isolate } from '../text-breaks';
import { useTaken } from '../use-taken';
import { ReportSheet } from './WorkService';
import { needWords } from '../needs';

type Side = 'gifts' | 'thanks';
const TOGETHER = '+';
export function GiftAlbum() {
  useCultureGifts();
  const { w, session, lite } = useApp();
  const [side, setSide] = useState<Side>(useTaken(albumSide, albumTaken));
  const [gifts, setGifts] = useState<{ rows: AlbumGift[]; more: boolean } | null>(null);
  const [thanks, setThanks] = useState<{ rows: AlbumThanks[]; more: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [out, setOut] = useState<string | null>(null);
  const [writing, setWriting] = useState<AlbumGift | null>(null);
  const [open, setOpen] = useState<AlbumGift | AlbumThanks | null>(null);
  const [reporting, setReporting] = useState<AlbumThanks | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (which: Side, before?: string) => {
    if (before) setBusy(true);
    const q = `/v1/gift-album?side=${which}${before ? `&before=${encodeURIComponent(before)}` : ''}`;
    if (which === 'gifts') {
      const r = await session.api.get<{ gifts: AlbumGift[]; more: boolean }>(q);
      if (r.ok) setGifts((was) => ({ rows: [...(before ? (was?.rows ?? []) : []), ...r.data.gifts], more: r.data.more }));
      setProblem(circleProblem(w, r));
    } else {
      const r = await session.api.get<{ thanks: AlbumThanks[]; more: boolean }>(q);
      if (r.ok) setThanks((was) => ({ rows: [...(before ? (was?.rows ?? []) : []), ...r.data.thanks], more: r.data.more }));
      setProblem(circleProblem(w, r));
    }
    setBusy(false);
  }, [session, w]);
  useEffect(() => void load(side), [load, side]);
  const said = useShopWords(side === 'thanks' && thanks?.rows.length ? '/v1/gift-album' : null, (thanks?.rows ?? []).map((t) => t.id).join());
  /** By country, A to Z in the reader's language; what several countries gave together stands first. */
  const groups = useMemo(() => {
    const m = new Map<string, AlbumGift[]>();
    for (const g of gifts?.rows ?? []) {
      const codes = [...new Set(g.from.map((p) => p.country ?? ''))];
      const key = codes.length === 1 ? codes[0]! : TOGETHER;
      m.set(key, [...(m.get(key) ?? []), g]);
    }
    const name = (k: string) => (k === TOGETHER ? w.t('album.together') : k ? w.country(k) : w.t('album.somewhere'));
    const at = (k: string) => (k === TOGETHER ? 0 : k ? 1 : 2);
    return [...m].map(([k, rows]) => ({ key: k, name: name(k), rows })).sort((a, b) => at(a.key) - at(b.key) || sortWords(a.name).localeCompare(sortWords(b.name), w.lang));
  }, [gifts, w]);
  const takeOut = async (x: AlbumGift | AlbumThanks) => {
    setOpen(null);
    const r = await session.api.post(`/v1/gift-album/${x.id}/out`);
    if (!r.ok) return setProblem(circleProblem(w, r));
    setGifts((g) => g && { ...g, rows: g.rows.filter((y) => y.id !== x.id) });
    setThanks((t) => t && { ...t, rows: t.rows.filter((y) => y.id !== x.id) });
    setNote(null);
    setOut(x.id);
  };
  const putBack = async () => {
    const r = await session.api.post(`/v1/gift-album/${out}/out`, { out: false });
    setOut(null);
    if (r.ok) void load(side);
    else setProblem(circleProblem(w, r));
  };
  const data = side === 'gifts' ? gifts : thanks;
  const fromWords = (g: AlbumGift) => (g.from.length > 2 ? w.t('album.fromMany', { a: nameOf(w, g.from[0]!), b: nameOf(w, g.from[1]!) }) : g.from.length === 2 ? w.t('album.fromTwo', { a: nameOf(w, g.from[0]!), b: nameOf(w, g.from[1]!) }) : w.t('album.from', { name: nameOf(w, g.from[0] ?? null) }));
  return (
    <Page testID="screen-profile.gift-album">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('album.intro')}</Text>
          <Segmented label={w.t('album.title')} showLabel={false} value={side} onChange={(v) => { setSide(v); setOut(null); setNote(null); }} options={[{ value: 'gifts', label: w.t('album.gifts') }, { value: 'thanks', label: w.t('album.thanks') }]} testID="album-side" />
          {out ? <Banner tone="info" icon="check" message={w.t('album.outDone')} action={{ label: w.t('common.undo'), onPress: () => void putBack() }} testID="album-out" /> : note ? <Banner tone="success" icon="check" message={note} testID="album-note" /> : null}
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load(side) }} testID="album-problem" /> : null}
          {!data ? (problem ? null : <Skeleton shape="list" />) : !data.rows.length ? <Text variant="body.primary" testID="album-empty">{w.t(side === 'gifts' ? 'album.noGifts' : 'album.noThanks')}</Text> : null}
          {side === 'gifts'
            ? groups.map((g) => (
                <View key={g.key} style={{ gap: space.sm }} testID={`album-${g.key === TOGETHER ? 'together' : g.key || 'none'}`}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    {g.key && g.key !== TOGETHER ? <Flag code={g.key} /> : null}
                    <Text variant="heading.section" accessibilityRole="header" style={{ flexShrink: 1 }}>{g.name}</Text>
                  </View>
                  {g.rows.map((x) => (
                    <Card key={x.id} testID={`album-gift-${x.id}`}>
                      <View style={{ gap: space.sm }}>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
                          <GiftStill id={x.gift} lite={lite} />
                          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: space.xxs }}>
                            <Text variant="body.primary" style={{ fontWeight: '700' }}>{giftById(x.gift).name}</Text>
                            <Text variant="body.secondary">{fromWords(x)}</Text>
                            <Text variant="meta.footnote" tone="secondary">{[...(x.reason ? [reasonWords(w, x.reason)] : []), w.date(x.at, { dateStyle: 'medium' })].join(' · ')}</Text>
                          </View>
                        </View>
                        {x.thanked ? <Text variant="body.secondary" tone="secondary" testID={`album-thanked-${x.id}`}>{w.t('album.youWrote', { words: isolate(x.thanked) })}</Text> : null}
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, ...(x.thanked ? { marginStart: -space.lg } : {}) }}>
                          {x.thanked ? null : <Button size="sm" label={w.t('album.sayThanks')} accessibilityLabel={`${w.t('album.sayThanks')}: ${fromWords(x)}`} onPress={() => { setNote(null); setWriting(x); }} testID={`album-say-${x.id}`} />}
                          <Button size="sm" variant="ghost" icon="more" label={w.t('create.more')} accessibilityLabel={`${w.t('create.more')}: ${giftById(x.gift).name}`} onPress={() => setOpen(x)} testID={`album-more-${x.id}`} />
                        </View>
                      </View>
                    </Card>
                  ))}
                </View>
              ))
            : (thanks?.rows ?? []).map((t) => (
                <Card key={t.id} testID={`album-thanks-${t.id}`}>
                  <View style={{ gap: space.sm }}>
                    <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{said.say(t.id, 'words', t.words)}</Text>
                    {said.line(t.id)}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      {t.from?.country ? <Flag code={t.from.country} /> : null}
                      <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{w.t('album.thanksFrom', { name: nameOf(w, t.from), gift: isolate(giftById(t.gift).name), date: w.date(t.at, { dateStyle: 'medium' }) })}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-start', marginStart: -space.lg }}><Button size="sm" variant="ghost" icon="more" label={w.t('create.more')} accessibilityLabel={`${w.t('create.more')}: ${nameOf(w, t.from)}`} onPress={() => setOpen(t)} testID={`album-more-${t.id}`} /></View>
                  </View>
                </Card>
              ))}
          {data?.more ? <Button variant="secondary" label={w.t('album.earlier')} loading={busy} onPress={() => void load(side, data.rows[data.rows.length - 1]!.at)} testID="album-earlier" /> : null}
        </View>
      </Padded>
      {said.sheet((id) => thanks?.rows.find((t) => t.id === id)?.words ?? '')}
      {writing ? <Say gift={writing} to={fromWords(writing)} onClose={() => setWriting(null)} onSaid={(words) => { setGifts((g) => g && { ...g, rows: g.rows.map((x) => (x.id === writing.id ? { ...x, thanked: words } : x)) }); setWriting(null); setNote(w.t('album.said')); }} /> : null}
      <AppSheet open={open !== null} title={open ? giftById(open.gift).name : ''} onClose={() => setOpen(null)} testID="album-sheet">
        <View>
          {open && 'thanked' in open && open.thanked ? <Row icon="delete" action title={w.t('album.unsay')} onPress={() => { const x = open; setOpen(null); void session.api.del(`/v1/gift-album/${x.id}/thanks`).then((r) => { if (r.ok) setGifts((g) => g && { ...g, rows: g.rows.map((y) => (y.id === x.id ? { ...y, thanked: null } : y)) }); setProblem(circleProblem(w, r)); }); }} testID="album-unsay" /> : null}
          {open ? <Row icon="close" action title={w.t('album.takeOut')} detail={w.t('thanked' in open ? 'album.takeOutHint' : 'album.takeOutThanks')} onPress={() => void takeOut(open)} testID="album-take-out" /> : null}
          {open && 'words' in open && open.from ? <Row danger action icon="report" title={w.t('now.report')} onPress={() => { setReporting(open); setOpen(null); }} testID="album-report" /> : null}
        </View>
      </AppSheet>
      <ReportSheet
        open={reporting !== null}
        title={w.t('now.report')}
        onClose={() => setReporting(null)}
        onSend={(reason) => {
          const t = reporting!;
          setReporting(null);
          // Kept on the phone first, so it goes without a connection too. The words go with it: staff can't look them up by a video or a chat.
          void session.queue('report.filed', newId('report'), { subjectKind: 'person', userId: t.from!.userId, reason, note: t.words.slice(0, 300), alsoBlock: false }).then((ok) => {
            setNote(w.t(ok ? 'album.reported' : 'yuhshi.full'));
            if (ok) void session.api.post(`/v1/gift-album/${t.id}/out`);
            if (ok) setThanks((x) => x && { ...x, rows: x.rows.filter((y) => y.id !== t.id) });
          });
        }}
      />
    </Page>
  );
}

function Say({ gift, to, onClose, onSaid }: { gift: AlbumGift; to: string; onClose: () => void; onSaid: (words: string) => void }) {
  const { w, session } = useApp();
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post<{ words: string }>(`/v1/gift-album/${gift.id}/thanks`, { words });
    setBusy(false);
    if (r.ok) return onSaid(r.data.words);
    setProblem(circleProblem(w, r));
  };
  return (
    <AppSheet closesWithKeyboard={false} open title={w.t('album.sayThanks')} onClose={onClose} footer={<Button fullWidth icon="send" label={w.t('album.send')} needs={[needWords(w, words, { label: w.t('album.words'), field: 'album-words' })]} loading={busy} onPress={() => void send()} testID="album-send" />} testID="album-say-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">{to}</Text>
        <TextField label={w.t('album.words')} hint={w.t(gift.from.length > 1 ? 'album.wordsAll' : 'album.wordsOne')} value={words} onChangeText={(t) => { setWords(t); setProblem(null); }} multiline counter maxLength={wordsMax} error={problem ?? undefined} testID="album-words" />
      </View>
    </AppSheet>
  );
}
