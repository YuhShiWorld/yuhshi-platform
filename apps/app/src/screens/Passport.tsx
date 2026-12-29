/**
 * YuhPassport (registers/passport.v1.json; Master Blueprint §6, 12.2, 16.6, E2 to E5, C1, C6, D1): your own record of the
 * places and people you have met: the cover you chose, the map, a stamp for each place, a few words of your own about it,
 * the milestones you have reached, and Your Sky with the Fusion Moment of every finished YuhShi. Only you see it. It opens
 * without a connection from what this device kept.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop, SvgXml } from 'react-native-svg';
import * as emblem from '@yuhshi/brand/svg/emblem-dark';
import type { WordKey } from '@yuhshi/i18n';
import { MAP_VIEWS, milestonesOf, passport as P, regionOf, type MapView } from '@yuhshi/registers/passport';
import { borderWidth, parts, radius, space, touchTarget, typography } from '@yuhshi/tokens';
import { anyCover, Banner, Button, ChipTabs, EmptyState, Flag, FusionArt, PassportArt, PlaceStamp, pressStyle, Row, SkyArt, Skeleton, spectrumHue, Text, TextField, useMenuSort, useReducedMotion, useTheme, WorldMap } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { CouldntLoad } from '../components/CouldntLoad';
import { SafeReminder } from '../components/SafeReminder';
import { lensArtUri } from '../create/lens';
import { shareFusionCard } from '../fusion-card';
import { usePassport, type Moment, type Passport as Data, type Stamp } from '../passport';
import { momentAsked, momentOpen } from '../passport-bus';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { CountryState } from './TabHome';
import { openPlace } from './WorldSections';
import { canMeet } from './Yuhshi';

const S = parts.passportPage;
const SHOWN = 6;

/** Stamps by place, the newest place first; inside a place, each way you met, oldest first. */
export function placesMet(stamps: Stamp[]): Array<{ country: string; stamps: Stamp[] }> {
  const m = new Map<string, Stamp[]>();
  for (const s of [...stamps].sort((a, b) => a.awardedAt.localeCompare(b.awardedAt))) m.set(s.country, [...(m.get(s.country) ?? []), s]);
  return [...m].map(([country, list]) => ({ country, stamps: list })).reverse();
}

export function PassportPage({ nav }: { nav: Navigate }) {
  const { w, country } = useApp();
  const { data, kept, failed, again, change } = usePassport();
  const [place, setPlace] = useState<string | null>(null);
  const [moment, setMoment] = useState<string | null>(momentAsked);
  const [covers, setCovers] = useState(false);
  // A Fusion moment that is open is in the address; closed, or the page left, it is not.
  useEffect(() => momentOpen(moment), [moment]);
  useEffect(() => () => momentOpen(null), []);
  const met = useMemo(() => (data ? placesMet(data.stamps) : []), [data]);
  const at = data?.moments.find((m) => m.id === moment) ?? null;
  const here = met.find((m) => m.country === place) ?? null;
  return (
    <Page testID="passport">
      <SafeReminder where="notify" onOpen={() => nav.open('settings.security')} />
      {failed ? <Padded><CouldntLoad onRetry={again} testID="passport-problem" /></Padded> : null}
      {kept ? <Padded><Banner tone="info" icon="offline" message={w.t('passport.kept')} testID="passport-kept" /></Padded> : null}
      {!data ? (failed ? null : <Padded><Skeleton shape="record" /><Skeleton shape="list" rows={3} /></Padded>) : (
        <>
          <Cover data={data} onChange={() => setCovers(true)} />
          <TheMap met={met.map((m) => m.country)} />
          <Section title={w.t('passport.stamps')} hint={met.length ? w.t('passport.hint') : undefined}>
            {met.length ? (
              <Padded>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center', paddingVertical: space.sm }}>
                  {met.map((m) => <StampTile key={m.country} place={m} art={data.art[m.country]?.id} onPress={() => setPlace(m.country)} />)}
                </View>
              </Padded>
            ) : <EmptyState kind="first-use" icon="passport" title={w.t('empty.world.title')} body={w.t('passport.none')} action={canMeet(country) ? { label: w.t('now.open'), onPress: () => nav.open('world.now') } : undefined} testID="passport-none" />}
          </Section>
          {met.length ? null : <CountryState />}
          <Milestones stamps={data.stamps} />
          <Sky moments={data.moments} onOpen={setMoment} />
        </>
      )}
      <PlaceSheet nav={nav} place={here} art={here ? data?.art[here.country] : undefined} memory={here ? (data?.memories[here.country] ?? '') : ''} onClose={() => setPlace(null)} onKept={(country, words) => change((p) => ({ ...p, memories: words ? { ...p.memories, [country]: words } : Object.fromEntries(Object.entries(p.memories).filter(([c]) => c !== country)) }))} />
      <MomentSheet moment={at} onClose={() => setMoment(null)} onChange={(m) => change((p) => ({ ...p, moments: p.moments.map((x) => (x.id === m.id ? m : x)) }))} />
      {data ? <CoverSheet open={covers} data={data} onClose={() => setCovers(false)} onChoose={(cover) => change((p) => ({ ...p, cover }))} /> : null}
    </Page>
  );
}

function coverName(w: ReturnType<typeof useApp>['w'], cover: string): string {
  return P.covers.free.includes(cover) ? w.t(`passport.cover.${cover}` as WordKey) : w.t(`invite.cover.${cover}` as WordKey);
}

function Cover({ data, onChange }: { data: Data; onChange: () => void }) {
  const { w, snap } = useApp();
  const name = snap.me?.displayName;
  return (
    <Padded>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.lg }} testID="passport-cover">
        <PassportArt cover={anyCover(data.cover)} width={S.cover} label={w.t('invite.coverSaid', { cover: coverName(w, data.cover) })} />
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: S.stampBig, gap: space.sm }}>
          {name ? <Text variant="heading.card">{w.t('passport.of', { name: isolate(name) })}</Text> : null}
          <Text variant="body.secondary" tone="secondary">{w.t('passport.private')}</Text>
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="edit" label={w.t('passport.changeCover')} onPress={onChange} testID="passport-change-cover" /></View>
        </View>
      </View>
    </Padded>
  );
}

function TheMap({ met }: { met: string[] }) {
  const { w } = useApp();
  const { colors, lang } = useTheme();
  const [view, setView] = useState<MapView>('world');
  const [width, setWidth] = useState(0);
  const word = useCallback((v: MapView) => w.t(`passport.map.${v}` as WordKey), [w]);
  const tabs = useMemo(() => [...MAP_VIEWS].sort((a, b) => (a === 'world' ? -1 : b === 'world' ? 1 : new Intl.Collator(lang).compare(word(a), word(b)))).map((value) => ({ value, label: word(value) })), [word, lang]);
  const here = view === 'world' ? met : met.filter((c) => regionOf(c) === view);
  // In words what the map shows in lights: the places met, by name.
  const said = here.length ? w.t('passport.mapSaid', { view: word(view), places: here.map((c) => w.country(c)).join(', ') }) : w.t('passport.mapEmpty', { view: word(view) });
  return (
    <View style={{ gap: space.sm }} testID="passport-map">
      <Padded>
        <View style={{ backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, borderRadius: parts.card.radius, overflow: 'hidden', padding: space.sm }}>
          <View style={{ alignItems: 'center' }} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
            {width ? <WorldMap met={met} view={view} width={view === 'world' ? width : Math.min(width, S.stampBig * 3)} label={said} /> : <View style={{ height: S.stampBig }} />}
          </View>
        </View>
      </Padded>
      <Padded><ChipTabs label={w.t('passport.mapPart')} tabs={tabs} value={view} onChange={(v) => setView(v ?? 'world')} testID="passport-map-view" /></Padded>
    </View>
  );
}

function StampTile({ place, art, onPress }: { place: { country: string; stamps: Stamp[] }; art?: string; onPress: () => void }) {
  const { w } = useApp();
  const reduced = useReducedMotion();
  const name = w.country(place.country);
  const last = place.stamps[place.stamps.length - 1]!;
  const ways = place.stamps.map((s) => w.t(`passport.kind.${s.kind}` as WordKey)).join(', ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}. ${ways}. ${w.date(last.awardedAt)}`} onPress={onPress} testID={`stamp-${place.country}`}
      style={({ pressed }) => [{ width: S.stamp + space.md, alignItems: 'center', gap: space.xxs, borderRadius: parts.card.radius, paddingVertical: space.xs }, pressStyle(pressed, reduced)]}>
      <PlaceStamp code={place.country} kind={last.kind} art={art && lensArtUri(art)} />
      <Text variant="meta.footnote" align="center" numberOfLines={2}>{name}</Text>
    </Pressable>
  );
}

/** Only what has been reached, with its day; never the next one. */
function Milestones({ stamps }: { stamps: Stamp[] }) {
  const { w } = useApp();
  const reached = useMemo(() => milestonesOf(stamps).reverse(), [stamps]);
  if (!reached.length) return null;
  return (
    <Section title={w.t('passport.milestones')}>
      {reached.map((m) => <Row key={m.id} icon="yuh-discoveries" title={w.t(`passport.milestone.${m.id}` as WordKey)} detail={w.t('passport.stamp', { how: isolate(w.country(m.country)), date: isolate(w.date(m.at)) })} testID={`milestone-${m.id}`} />)}
    </Section>
  );
}

const who = (w: ReturnType<typeof useApp>['w'], m: Moment) => m.name ?? w.t('passport.someone');

function Sky({ moments, onOpen }: { moments: Moment[]; onOpen: (id: string) => void }) {
  const { w } = useApp();
  const [width, setWidth] = useState(0);
  const [all, setAll] = useState(false);
  if (!moments.length) return null;
  const latest = [...moments].reverse();
  return (
    <Section title={w.t('passport.sky')} hint={w.t('passport.skyHint')}>
      <Padded>
        <View style={{ paddingVertical: space.sm }} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
          {width ? <SkyArt moments={moments} width={width} label={w.t('passport.skySaid')} onPick={onOpen} /> : <View style={{ height: S.sky }} />}
        </View>
      </Padded>
      {(all ? latest : latest.slice(0, SHOWN)).map((m) => (
        <Row key={m.id} leading={<FusionArt id={m.id} hues={m.hues} size={S.moment} />} title={who(w, m)} detail={[m.countries[1] ? w.country(m.countries[1]) : null, w.date(m.at)].filter(Boolean).join(' · ')} onPress={() => onOpen(m.id)} testID={`moment-row-${m.id}`} />
      ))}
      {!all && latest.length > SHOWN ? <Row title={w.t('passport.showAll')} onPress={() => setAll(true)} testID="sky-all" /> : null}
    </Section>
  );
}

function PlaceSheet({ nav, place, art, memory, onClose, onKept }: { nav: Navigate; place: { country: string; stamps: Stamp[] } | null; art?: Data['art'][string]; memory: string; onClose: () => void; onKept: (country: string, words: string) => void }) {
  const { w, session, snap } = useApp();
  // The sheet keeps what it shows while it closes.
  const last = useRef(place);
  if (place) last.current = place;
  const p = place ?? last.current;
  const [words, setWords] = useState(memory);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    setWords(memory);
    setNote(null);
  }, [p?.country]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  const name = w.country(p.country);
  const keep = async () => {
    const t = words.trim();
    if (!snap.me || !(await session.queue('passport.memory_kept', snap.me.userId, { country: p.country, words: t }, 'essential'))) return setNote(w.t('common.somethingWrong'));
    onKept(p.country, t);
    const said = w.t(t ? 'passport.memoryKept' : 'passport.memoryGone');
    setNote(said);
    AccessibilityInfo.announceForAccessibility(said);
  };
  return (
    <AppSheet open={place !== null} title={name} onClose={onClose} testID="passport-place">
      <View style={{ gap: space.lg, paddingBottom: space.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'center' }}>
          {p.stamps.map((s) => (
            <View key={s.kind} style={{ alignItems: 'center', gap: space.xxs }} testID={`stamp-${p.country}-${s.kind}`}>
              <PlaceStamp code={p.country} kind={s.kind} size={p.stamps.length > 1 ? S.stamp : S.stampBig} art={art && lensArtUri(art.id)} />
              <Text variant="meta.footnote" tone="secondary" align="center">{w.t(`passport.kind.${s.kind}` as WordKey)}</Text>
              <Text variant="meta.footnote" tone="secondary" align="center">{w.date(s.awardedAt)}</Text>
            </View>
          ))}
        </View>
        {art ? (
          <View style={{ gap: space.xxs }} testID="passport-artist">
            <Text variant="body.secondary" align="center">{isolate(art.meaning)}</Text>
            <Text variant="meta.footnote" tone="secondary" align="center">{w.t('lens.by', { artist: isolate(art.artist) })}</Text>
          </View>
        ) : null}
        <TextField label={w.t('passport.memory')} hint={w.t('passport.memoryHint')} value={words} onChangeText={(t) => { setWords(t); setNote(null); }} multiline maxLength={P.memories.maxChars} counter testID="passport-memory" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" label={w.t('passport.memoryKeep')} needs={[words.trim() === memory.trim() && { say: w.t('need.change'), field: 'passport-memory' }]} onPress={() => void keep()} testID="passport-memory-keep" />
          <Button size="sm" variant="secondary" icon="yuh-atlas" label={w.t('passport.openPlace', { country: name })} onPress={() => { onClose(); openPlace(nav, p.country); }} testID="passport-open-place" />
        </View>
        {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="passport-memory-note">{note}</Text> : null}
      </View>
    </AppSheet>
  );
}

/** The card as it leaves YuhShi: two colours, two countries, one word; never a person. */
function CardArt({ m, word, title, card }: { m: Moment; word: string; title: string; card: React.RefObject<unknown> }) {
  const { w } = useApp();
  const C = S.card;
  // Worked out from the window, never waited for: WebKit can draw once before it measures (CI, 2026-12-25).
  const room = Math.min(C.max - space.lg * 2, useWindowDimensions().width - space.lg * 4);
  // A long word gets smaller to stay whole on one line, like on the picture that is shared.
  const longest = Math.max(...word.split(/\s+/).map((x) => [...x].length));
  const big = typography['heading.section'].fontSize;
  const size = Math.min(big, Math.floor(room / (longest * 0.64)));
  const [from, to] = [m.countries[0]!, m.countries[1]!];
  const side = (code: string) => (
    <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: space.xxs }}>
      <View style={{ borderRadius: radius.full, borderWidth: 2, borderColor: C.ink }}><Flag code={code} size={32} /></View>
      <Text variant="meta.footnote" color={C.ink} align="center" style={{ fontWeight: '600' }}>{w.country(code)}</Text>
    </View>
  );
  return (
    <View ref={card as never} collapsable={false} accessible accessibilityRole="image" accessibilityLabel={w.t('passport.cardSaid', { word, from: w.country(from), to: w.country(to) })} testID="fusion-card"
      style={{ width: '100%', maxWidth: C.max, minHeight: C.max / C.aspect, alignSelf: 'center', borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: C.from, padding: space.lg, alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <Svg width="100%" height="100%">
          <Defs><LinearGradient id={`card-${m.id}`} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={C.from} /><Stop offset="1" stopColor={C.to} /></LinearGradient></Defs>
          <Rect width="100%" height="100%" fill={`url(#card-${m.id})`} />
        </Svg>
      </View>
      <FusionArt id={m.id} hues={m.hues} size={170} />
      <View style={{ gap: space.xxs, width: '100%' }}>
        <Text variant="heading.section" color={C.ink} align="center" style={size < big ? { fontSize: size, lineHeight: Math.ceil(size * 1.3) } : undefined}>{word}</Text>
        <Text variant="meta.footnote" color={C.soft} align="center">{title}</Text>
      </View>
      <View style={{ flexDirection: 'row', width: '100%', gap: space.sm }}>{side(from)}{side(to)}</View>
      <View style={{ alignItems: 'center' }}>
        <View style={{ direction: 'ltr' }}><SvgXml xml={emblem.svg} width={26} height={26} /></View>
        <Text variant="meta.footnote" color={C.line} align="center">yuhshi.com</Text>
      </View>
    </View>
  );
}

function MomentSheet({ moment, onClose, onChange }: { moment: Moment | null; onClose: () => void; onChange: (m: Moment) => void }) {
  const { w, session } = useApp();
  const { rtl } = useTheme();
  const last = useRef(moment);
  if (moment) last.current = moment;
  const m = moment ?? last.current;
  const card = useRef<unknown>(null);
  const [word, setWord] = useState('');
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    setWord('');
    setWriting(false);
    setProblem(null);
    setNote(null);
  }, [m?.id]);
  if (!m) return null;
  const name = who(w, m);
  const send = async (what: string, body: Record<string, unknown>) => {
    setBusy(what);
    setProblem(null);
    setNote(null);
    const r = await session.api.post<{ moment: Moment }>(`/v1/passport/moments/${m.id}/card`, body);
    setBusy(null);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('passport.cardOffline') : (r.message ?? w.t('common.somethingWrong')));
    setWriting(false);
    setWord('');
    onChange(r.data.moment);
  };
  const share = async () => {
    setBusy('share');
    const how = await shareFusionCard({ id: m.id, hues: [spectrumHue(m.hues[0]), spectrumHue(m.hues[1])], codes: [m.countries[0]!, m.countries[1]!], names: [w.country(m.countries[0]!), w.country(m.countries[1]!)], word: m.card.word!, title: w.t('passport.cardTitle'), rtl }, card.current);
    setBusy(null);
    setNote(how === 'saved' ? w.t('moment.saved') : how === 'failed' ? w.t('moment.failed') : null);
  };
  const c = m.card;
  const possible = c.possible && Boolean(m.countries[0] && m.countries[1]);
  const ask = writing || (possible && !c.word);
  return (
    <AppSheet open={moment !== null} title={name} onClose={onClose} testID="passport-moment">
      <View style={{ gap: space.lg, paddingBottom: space.md }}>
        {c.word && possible && !writing ? <CardArt m={m} word={c.word} title={w.t('passport.cardTitle')} card={card} /> : <View style={{ alignItems: 'center' }}><FusionArt id={m.id} hues={m.hues} size={S.momentBig} fresh={moment !== null} label={w.t('passport.momentSaid', { name })} /></View>}
        <Text variant="body.secondary" tone="secondary" align="center">{[m.countries[1] ? w.country(m.countries[1]) : null, w.date(m.at)].filter(Boolean).join(' · ')}</Text>
        {!possible ? <Text variant="body.secondary" tone="secondary" testID="card-not-possible">{w.t('passport.cardNot')}</Text> : null}
        {ask ? (
          <View style={{ gap: space.sm }}>
            <TextField label={w.t('passport.cardWord')} hint={w.t('passport.cardWordHint', { name })} value={word} onChangeText={setWord} maxLength={P.card.wordMaxChars} counter error={problem ?? undefined} testID="card-word" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" label={w.t('passport.cardAsk')} needs={[!word.trim() && { say: w.t('need.word'), field: 'card-word' }]} loading={busy === 'word'} onPress={() => void send('word', { word })} testID="card-ask" />
              {writing ? <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setWriting(false)} testID="card-cancel" /> : null}
            </View>
          </View>
        ) : null}
        {possible && c.word && !writing ? (
          <View style={{ gap: space.sm }}>
            <Text variant="body.secondary" testID="card-state">{c.both ? w.t('passport.cardBoth') : c.mine ? w.t('passport.cardWaiting', { name }) : w.t('passport.cardAsked', { name })}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {c.both ? <Button size="sm" icon="share" label={w.t('passport.cardShare')} loading={busy === 'share'} onPress={() => void share()} testID="card-share" /> : null}
              {!c.mine ? <Button size="sm" label={w.t('passport.cardYes')} loading={busy === 'yes'} onPress={() => void send('yes', { yes: true })} testID="card-yes" /> : null}
              <Button size="sm" variant="secondary" label={w.t('passport.cardOther')} onPress={() => setWriting(true)} testID="card-other" />
              {c.mine ? <Button size="sm" variant="ghost" label={w.t('passport.cardBack')} loading={busy === 'back'} onPress={() => void send('back', { yes: false })} testID="card-back" /> : null}
            </View>
          </View>
        ) : null}
        {problem && !ask ? <Banner tone="info" icon="offline" message={problem} testID="card-problem" /> : null}
        {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="card-note">{note}</Text> : null}
      </View>
    </AppSheet>
  );
}

function CoverSheet({ open, data, onClose, onChoose }: { open: boolean; data: Data; onClose: () => void; onChoose: (cover: string) => void }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const sort = useMenuSort();
  return (
    <AppSheet open={open} title={w.t('passport.changeCover')} onClose={onClose} testID="passport-covers">
      <View style={{ gap: space.md, paddingBottom: space.md }}>
        <View accessibilityRole="radiogroup" accessibilityLabel={w.t('passport.changeCover')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' }}>
          {sort(data.covers, (c) => coverName(w, c)).map((c) => (
            <Pressable key={c} accessibilityRole="radio" accessibilityState={{ checked: c === data.cover }} aria-checked={c === data.cover} accessibilityLabel={coverName(w, c)} testID={`cover-${c}`}
              onPress={() => { onChoose(c); if (snap.me) void session.queue('passport.cover_set', snap.me.userId, { cover: c }, 'essential'); }}
              style={({ pressed }) => [{ minWidth: touchTarget.min, padding: space.xs, borderRadius: parts.card.radius, borderWidth: borderWidth.control, borderColor: c === data.cover ? colors.brand.fill : 'transparent', alignItems: 'center', gap: space.xxs }, pressStyle(pressed, reduced)]}>
              <PassportArt cover={anyCover(c)} width={S.coverChoice} />
              <Text variant="meta.footnote" align="center">{coverName(w, c)}</Text>
            </Pressable>
          ))}
        </View>
        {data.covers.length === P.covers.free.length ? <Text variant="meta.footnote" tone="secondary" align="center">{w.t('passport.coversLater')}</Text> : null}
      </View>
    </AppSheet>
  );
}
