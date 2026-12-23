/** Preview only (branch full-preview, never merged): the places M1 to M5 build, drawn with YuhShi's own parts. */
import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PixelRatio, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { gradients, iconSize, neutral, parts, radius, space, toCssGradient, touchTarget, borderWidth } from '@yuhshi/tokens';
import { Avatar, Button, Card, Composer, Flag, Icon, IconButton, pressStyle, Segmented, Text, threadHue, useReducedMotion, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Page, Section } from '../components/Chrome';
import { Picker } from '../components/Picker';
import { StickerArt } from '../components/StickerArt';
import { useWritingBar } from '../typing';
import type { Navigate } from '../screens/Shell';
import { Bridge, DoingNow, NewSpark, SignsSheet, SIGN_WORDS, type Doing, type SignState } from './Signs';
import { GROUPS, HUBS, PLANS, type Hub, type Shelf, type Thing, type Tint } from './data';

// What is open now, and what has been said in YuhChat.
let chosen: Thing = HUBS[0]!.shelves[0]!.items[0]!;
export type Said = { state?: SignState; at?: string; me: boolean; text?: string; sticker?: string; yarn?: string; orig?: string };
export interface Chat { id: string; name: string; flag: string; when: string; unread?: boolean; doing?: Doing | null; said: Said[] }
let chats: Chat[] = [
  { id: 'kwame', name: 'Kwame Mensah', flag: 'GH', when: 'Now', unread: true, said: [{ me: false, text: 'Good morning! How is the garden?', orig: 'Maakye!' }, { me: true, text: 'Growing well, thank you' }, { me: true, yarn: 'Kwame’s YuhYarn', sticker: 'star-eyes' }, { me: false, text: 'I will save you some seeds' }] },
  { id: 'lucia', name: 'Lucía Fernández', flag: 'MX', when: '20 min', unread: true, doing: 'video', said: [{ me: false, text: 'Shall we practise tonight?' }] },
  { id: 'priya', name: 'Priya Raman', flag: 'IN', when: '2 h', said: [{ me: false, sticker: 'celebrate' }, { me: true, text: 'I said all ten words today!', state: 'received', at: '13:10' }] },
  { id: 'mai', name: 'Mai Nguyen', flag: 'VN', when: 'Yesterday', said: [{ me: false, text: 'The lanterns are lit. Come and see' }] },
];
let openChat = 'kwame';
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
const useChats = () => useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f); }, () => chats, () => chats);
export function say(name: string, flag: string, m: Said) {
  const had = chats.find((c) => c.name === name) ?? { id: name, name, flag, when: 'Now', said: [] };
  chats = [{ ...had, when: 'Now', said: [...had.said, m] }, ...chats.filter((c) => c !== had)];
  openChat = had.id;
  tell();
  travel(had.id);
}
const now = () => new Date().toTimeString().slice(0, 5);
let share = { read: true, doing: true };
let round = 0;
const ANSWERS: Array<{ doing: Doing; said: Said }> = [{ doing: 'writing', said: { me: false, text: 'That made my day' } }, { doing: 'sticker', said: { me: false, sticker: 'hug' } }, { doing: 'writing', said: { me: false, text: 'See you soon' } }];
const change = (id: string, f: (c: Chat) => Chat) => { chats = chats.map((c) => (c.id === id ? f(c) : c)); tell(); };
/** The preview's own journey for a message: waiting, sent, received, read, then an answer. */
function travel(id: string) {
  const mark = (state: SignState) => change(id, (c) => ({ ...c, said: c.said.map((m, n) => (m.me && n === c.said.map((x) => x.me).lastIndexOf(true) ? { ...m, state, at: now() } : m)) }));
  mark('waiting');
  setTimeout(() => mark('sent'), 900);
  setTimeout(() => mark('received'), 2200);
  setTimeout(() => { if (share.read) mark('read'); }, 3800);
  const a = ANSWERS[round++ % ANSWERS.length]!;
  setTimeout(() => change(id, (c) => ({ ...c, doing: a.doing })), 4600);
  setTimeout(() => change(id, (c) => ({ ...c, doing: null, unread: openChat !== id || !watching, said: [...c.said, { ...a.said, at: now() }] })), 7600);
}
let watching = false;
let newFrom = -1;

const art = (id: string) => id;
/** A cover drawn from YuhShi's own sticker art on a Fusion colour. */
function Cover({ id, tint, height, width, size, children }: { id: string; tint: Tint; height: number; width?: number | '100%'; size?: number; children?: ReactNode }) {
  return (
    <View style={[{ height, width: width ?? '100%', borderRadius: parts.home.cardRadius, overflow: 'hidden', backgroundColor: gradients[tint].stops[0] }, Platform.OS === 'web' ? ({ backgroundImage: `linear-gradient(rgba(255,255,255,0.76), rgba(255,255,255,0.62)), ${toCssGradient(gradients[tint])}` } as object) : null]}>
      <View aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' }}>
        <StickerArt id={art(id)} size={size ?? Math.min(height * 0.62, 120)} color={neutral.white} still />
      </View>
      {children}
    </View>
  );
}

function Built({ by }: { by: string }) {
  const { edge } = useSpacing();
  return <Text variant="meta.footnote" tone="secondary" style={{ paddingHorizontal: edge }}>{/^M\d?$/.test(by) ? `Preview design · ${by} builds this` : by}</Text>;
}

function Chips({ items, on, setOn }: { items: string[]; on: string; setOn: (c: string) => void }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: edge, gap: space.xs }} {...({ dataSet: { part: 'scroll-row' } } as object)}>
      {items.map((c) => (
        <Pressable key={c} accessibilityRole="tab" aria-selected={c === on} onPress={() => setOn(c)} style={{ minHeight: touchTarget.min - space.xs, paddingHorizontal: parts.chip.paddingInline + space.xs, borderRadius: parts.chip.radius, justifyContent: 'center', borderWidth: borderWidth.hairline, borderColor: c === on ? colors.brand.fill : colors.border.subtle, backgroundColor: c === on ? colors.brand.fill : colors.background.card }}>
          <Text variant={parts.chip.label} color={c === on ? neutral.white : colors.text.primary} style={{ fontWeight: '600' }}>{c}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function Who({ thing }: { thing: Thing }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs }}>
      {thing.flag ? <Flag code={thing.flag} size={iconSize.xs} /> : null}
      <Text variant="meta.footnote" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>{thing.who}</Text>
    </View>
  );
}

function Tile({ thing, shape, nav }: { thing: Thing; shape: 'tall' | 'wide'; nav: Navigate }) {
  const reduced = useReducedMotion();
  const width = shape === 'tall' ? 156 : parts.home.wide.width;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${thing.title}. ${thing.who}. ${thing.meta}`} onPress={() => { chosen = thing; nav.open('full.item'); }} style={({ pressed }) => [{ width, gap: space.xs }, pressStyle(pressed, reduced)]} testID={`full-${thing.id}`}>
      <Cover id={thing.art} tint={thing.tint} height={shape === 'tall' ? 172 : parts.home.wide.height} width={width} />
      <Text variant="body.secondary" numberOfLines={2} style={{ fontWeight: '700' }}>{thing.title}</Text>
      <Who thing={thing} />
      <Text variant="meta.footnote" style={{ fontWeight: '600' }}>{thing.meta}</Text>
    </Pressable>
  );
}

function ShelfView({ shelf, nav }: { shelf: Shelf; nav: Navigate }) {
  const { edge } = useSpacing();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  if (shelf.shape === 'list')
    return (
      <Section title={shelf.title} hint={shelf.hint}>
        {shelf.items.map((x) => (
          <Pressable key={x.id} accessibilityRole="button" onPress={() => { chosen = x; nav.open('full.item'); }} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }, pressStyle(pressed, reduced)]} testID={`full-${x.id}-row`}>
            <Cover id={x.art} tint={x.tint} height={64} width={64} size={44} />
            <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
              <Text variant="body.primary" numberOfLines={2} style={{ fontWeight: '600' }}>{x.title}</Text>
              <Who thing={x} />
              <Text variant="meta.footnote" style={{ fontWeight: '600' }}>{x.meta}</Text>
            </View>
            <Icon name="forward" size={iconSize.sm} color={colors.text.muted} />
          </Pressable>
        ))}
      </Section>
    );
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ paddingHorizontal: edge, gap: space.xxs }}>
        <Text variant="heading.card" accessibilityRole="header">{shelf.title}</Text>
        {shelf.hint ? <Text variant="body.secondary" tone="secondary">{shelf.hint}</Text> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: edge, gap: space.sm }} {...({ dataSet: { part: 'scroll-row' } } as object)}>
        {shelf.items.map((x) => <Tile key={x.id} thing={x} shape={shelf.shape as 'tall' | 'wide'} nav={nav} />)}
      </ScrollView>
    </View>
  );
}

function Hero({ hero, nav, onSay }: { hero: NonNullable<Hub['hero']>; nav: Navigate; onSay: () => void }) {
  const { edge } = useSpacing();
  return (
    <View style={{ marginHorizontal: edge }}>
      <View style={[{ borderRadius: parts.hero.radius, padding: parts.hero.padding, gap: space.md, overflow: 'hidden', backgroundColor: gradients[hero.tint].stops[0] }, Platform.OS === 'web' ? ({ backgroundImage: `linear-gradient(rgba(23,25,42,0.34), rgba(23,25,42,0.34)), ${toCssGradient(gradients[hero.tint])}` } as object) : null]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
            <Text variant="heading.section" color={neutral.white}>{hero.title}</Text>
            <Text variant="body.secondary" color={neutral.white} style={{ fontWeight: '600' }}>{hero.line}</Text>
          </View>
          <View style={{ width: 108, height: 108, borderRadius: 54, backgroundColor: 'rgba(255,255,255,0.86)', alignItems: 'center', justifyContent: 'center' }}><StickerArt id={hero.art} size={76} color={neutral.white} /></View>
        </View>
        <Pressable accessibilityRole="button" onPress={() => { if (hero.thing) { chosen = hero.thing; nav.open('full.item'); } else onSay(); }} style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: touchTarget.min, justifyContent: 'center', paddingHorizontal: space.xl, borderRadius: radius.full, backgroundColor: neutral.white, opacity: pressed ? 0.88 : 1 })} testID="full-hero">
          <Text variant="body.secondary" color={gradients.signature.stops[0]} style={{ fontWeight: '700' }}>{hero.button}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const MATCH: Record<string, RegExp> = { Books: /book|guide/i, 'Music and audio': /beats|song|audio/i, 'Art and photos': /· photos|art/i, Design: /presets|logo|font/i, Culture: /hanoi|jollof|drum/i, Languages: /tamil|spanish/i, Cooking: /cook|tea|jollof/i, Music: /drum|rubab|song|melody/i, Skills: /story|camera|cook/i, Food: /cook|jollof|tea/i, Crafts: /weaving/i, Walks: /walk/i, Translation: /translat|caption/i, Tutoring: /tutor/i, Stories: /story|colour says/i, Video: /video|voice/i };
/** Opens the ＋ camera, the same button as in the bar. */
const create = () => { if (Platform.OS === 'web') document.querySelector<HTMLElement>('[data-testid="tab-create"]')?.click(); };

function HubScreen({ hub, nav }: { hub: Hub; nav: Navigate }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const { width } = useWindowDimensions();
  const [note, setNote] = useState<string | null>(null);
  const [chip, setChip] = useState(hub.chips?.[0] ?? '');
  const all = !hub.chips || chip === hub.chips[0];
  const every = [...new Map(hub.shelves.flatMap((x) => x.items).map((x) => [x.id, x])).values()];
  const found = every.filter((x) => (MATCH[chip] ?? new RegExp(chip, 'i')).test(`${x.title} ${x.meta} ${x.about ?? ''}`));
  useEffect(() => { if (note) { const x = setTimeout(() => setNote(null), 2600); return () => clearTimeout(x); } return undefined; }, [note]);
  return (
    <Page testID={`full-${hub.id}`}>
      <View style={{ paddingHorizontal: edge, gap: space.xxs }}>
        <Text variant="heading.screen" accessibilityRole="header">{hub.line}</Text>
      </View>
      {hub.hero && all ? <Hero hero={hub.hero} nav={nav} onSay={() => setNote('Type or say what you need')} /> : null}
      {hub.actions ? (
        <View style={{ paddingHorizontal: edge, gap: space.xs }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {hub.actions.map((a, n) => <Button key={a.label} size="sm" variant={n ? 'secondary' : 'primary'} icon={a.icon} label={a.label} onPress={() => (hub.id === 'studio' ? create() : setNote(a.say))} />)}
          </View>
          {note ? <Text variant="body.secondary" accessibilityLiveRegion="polite" style={{ fontWeight: '600' }}>{note}</Text> : null}
        </View>
      ) : note ? <Text variant="body.secondary" style={{ paddingHorizontal: edge, fontWeight: '600' }}>{note}</Text> : null}
      {hub.chips ? <Chips items={hub.chips} on={chip} setOn={setChip} /> : null}
      {hub.stats ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: edge }}>
          {hub.stats.map(([a, b, c]) => (
            <Card key={a} padding="md" style={{ flexGrow: 1, flexBasis: width < 768 ? '44%' : '22%', gap: space.xxs }}>
              <Text variant="meta.footnote" tone="secondary">{a}</Text>
              <Text variant="data.value">{b}</Text>
              <Text variant="meta.footnote" tone="secondary">{c}</Text>
            </Card>
          ))}
        </View>
      ) : null}
      {hub.bars ? (
        <Section title={hub.bars.title} hint={hub.bars.hint}>
          <View style={{ padding: space.lg, gap: space.md }}>
            {hub.bars.rows.map(([n, v]) => (
              <View key={n} style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text variant="body.secondary">{n}</Text><Text variant="body.secondary" tone="secondary">{v}%</Text></View>
                <View style={{ height: 8, borderRadius: radius.full, backgroundColor: colors.background.secondary }}><View style={{ width: `${Math.min(100, v * 2.6)}%`, height: 8, borderRadius: radius.full, backgroundColor: colors.connection.bright }} /></View>
              </View>
            ))}
          </View>
        </Section>
      ) : null}
      {all ? hub.shelves.map((s) => <ShelfView key={s.title} shelf={s} nav={nav} />) : found.length ? <ShelfView shelf={{ title: chip, shape: 'list', items: found }} nav={nav} /> : <Text variant="body.secondary" tone="secondary" style={{ paddingHorizontal: edge }}>{`No ${chip.toLowerCase()} examples in this preview yet`}</Text>}
      {hub.note ? <Text variant="body.secondary" tone="secondary" style={{ paddingHorizontal: edge }}>{hub.note}</Text> : null}
      <Built by={hub.by} />
    </Page>
  );
}

function Item({ nav }: { nav: Navigate }) {
  const [thing, setThing] = useState(chosen);
  const home = HUBS.find((h) => h.shelves.some((x) => x.items.some((y) => y.id === thing.id)));
  const more = (home?.shelves.find((x) => x.items.some((y) => y.id === thing.id))?.items ?? []).filter((x) => x.id !== thing.id);
  const { edge } = useSpacing();
  const { colors } = useTheme();
  const [ask, setAsk] = useState(false);
  const [done, setDone] = useState(false);
  const [saved, setSaved] = useState(false);
  const paid = /\$/.test(thing.go ?? '');
  const act = () => { if (paid) return setAsk(true); setDone(true); };
  return (
    <Page testID="full-item" footer={done ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touchTarget.comfortable }}><Icon name="check" color={colors.state.success.text} /><Text variant="body.primary" style={{ fontWeight: '600', flex: 1 }}>{thing.done}</Text></View> : <Button fullWidth label={thing.go ?? 'Open'} onPress={act} testID="full-go" />}>
      <View style={{ paddingHorizontal: edge }}><Cover id={thing.art} tint={thing.tint} height={220} size={148} /></View>
      <View style={{ paddingHorizontal: edge, gap: space.sm }}>
        <Text variant="heading.section" accessibilityRole="header">{thing.title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Avatar name={thing.who} size={40} hue={threadHue(thing.who)} />
          <View style={{ flex: 1, minWidth: 0 }}><Text variant="body.primary" style={{ fontWeight: '600' }}>{thing.who}</Text><Who thing={{ ...thing, who: thing.meta }} /></View>
          <IconButton icon="rail-save" accessibilityLabel="YuhSave" selected={saved} onPress={() => setSaved((x) => !x)} />
        </View>
        {thing.about ? <Text variant="body.primary">{thing.about}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {(thing.facts ?? []).map((f) => <View key={f} style={{ borderRadius: radius.full, paddingHorizontal: space.md, paddingVertical: space.xs, backgroundColor: colors.background.card, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle }}><Text variant="meta.footnote" style={{ fontWeight: '600' }}>{f}</Text></View>)}
        </View>
      </View>
      {thing.parts ? (
        <Section title="What you’ll do">
          {thing.parts.map((p, n) => <View key={p} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}><Text variant="data.value" color={colors.brand.text}>{n + 1}</Text><Text variant="body.primary" style={{ flex: 1 }}>{p}</Text></View>)}
        </Section>
      ) : null}
      {more.length ? <ShelfView shelf={{ title: 'More like this', shape: 'tall', items: more }} nav={{ ...nav, open: () => { setThing(chosen); setDone(false); setSaved(false); } }} /> : null}
      <AppSheet open={ask} title="Check and pay" onClose={() => setAsk(false)} footer={<Button fullWidth label={`Pay ${/\$[\d.]+/.exec(thing.go ?? '')?.[0] ?? ''}`} onPress={() => { setAsk(false); setDone(true); }} testID="full-pay" />}>
        <Text variant="body.primary" style={{ fontWeight: '600' }}>{thing.title}</Text>
        <Text variant="body.secondary" tone="secondary">{`Sold by ${thing.who}. A licensed payment partner holds the money; YuhShi never does.`}</Text>
        <Text variant="body.secondary" tone="secondary">This is a preview. Nothing is charged.</Text>
      </AppSheet>
    </Page>
  );
}

/** All of YuhShi: every place, one tap away. It shows in Search until someone types (owner agreed, 2026-12-23). */
export function AllPlaces({ onGo }: { onGo: (id: string) => void }) {
  const { edge } = useSpacing();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const across = width >= 768 ? 5 : width < 330 || PixelRatio.getFontScale() > 1.4 ? 2 : 3;
  const room = Math.min(width >= 768 ? 720 : width, 720) - edge * 2;
  const size = Math.floor((room - space.sm * (across - 1)) / across);
  const go = (id: string) => {
    onGo(id);
  };
  return (
    <View testID="full-all" style={{ gap: parts.page.sectionGap }}>
      {GROUPS.map((g) => (
        <View key={g.title} style={{ gap: space.sm, paddingHorizontal: edge }}>
          <Text variant="heading.card" accessibilityRole="header">{g.title}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {g.items.map((i) => (
              <Pressable key={i.name} accessibilityRole="link" accessibilityLabel={`${i.name}. ${i.about}`} onPress={() => go(i.go)} style={({ pressed }) => [{ width: size, minHeight: 128, borderRadius: parts.card.radius, padding: space.sm, alignItems: 'center', justifyContent: 'center', gap: space.xs, backgroundColor: colors.background.card, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle }, pressStyle(pressed, reduced)]} testID={`all-${i.name}`}>
                <StickerArt id={i.art} size={48} color={colors.brand.text} still />
                <Text variant="meta.footnote" align="center" style={{ fontWeight: '700' }}>{i.name}</Text>
                <Text variant="meta.timestamp" align="center" tone="secondary" numberOfLines={2}>{i.about}</Text>
                {i.built ? null : <View aria-hidden style={{ position: 'absolute', top: space.sm, end: space.sm, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.pulse.bright }} />}
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: edge }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.pulse.bright }} /><Text variant="meta.footnote" tone="secondary">Preview design, still to be built</Text></View>
    </View>
  );
}

function ChatList({ nav }: { nav: Navigate }) {
  const all = useChats();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  return (
    <Page testID="full-chat">
      <Section title="Your chats" hint="Only people who keep up with each other can write">
        {all.map((c) => {
          const l = c.said[c.said.length - 1];
          return (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => { openChat = c.id; newFrom = c.unread ? c.said.length - 1 : -1; chats = chats.map((x) => (x.id === c.id ? { ...x, unread: false } : x)); tell(); nav.open('full.thread'); }} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }, pressStyle(pressed, reduced)]} testID={`chat-${c.id}`}>
              <Avatar name={c.name} size={40} hue={threadHue(c.id)} />
              <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}><Text variant="body.primary" numberOfLines={1} style={{ fontWeight: c.unread ? '700' : '600', flexShrink: 1 }}>{c.name}</Text><Flag code={c.flag} size={iconSize.xs} /></View>
                {c.doing ? <DoingNow small name={c.name} id={c.id} doing={c.doing} /> : <Text variant="body.secondary" tone={c.unread ? 'primary' : 'secondary'} numberOfLines={1}>{`${l?.me ? 'You: ' : ''}${l?.text ?? (l?.yarn ? 'Reacted to a YuhYarn' : 'Sticker')}`}</Text>}
              </View>
              <Text variant="meta.timestamp" tone="secondary">{c.when}</Text>
              {c.unread ? <NewSpark /> : l?.me ? <Bridge state={l.state ?? 'read'} hue={threadHue(c.id)} /> : null}
            </Pressable>
          );
        })}
      </Section>
      <Built by="M1" />
    </Page>
  );
}

function Thread() {
  const all = useChats();
  const c = all.find((x) => x.id === openChat) ?? all[0]!;
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const [words, setWords] = useState('');
  const [emoji, setEmoji] = useState(false);
  const [orig, setOrig] = useState(false);
  const box = useRef<any>(null);
  const list = useRef<any>(null);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (Platform.OS !== 'web' || !box.current) return undefined;
    const o = new IntersectionObserver((e) => setInView(e[e.length - 1]!.isIntersecting));
    o.observe(box.current as unknown as Element);
    return () => o.disconnect();
  }, []);
  useWritingBar(inView);
  const [signs, setSigns] = useState(false);
  const [mine, setMine] = useState(share);
  const [when, setWhen] = useState<number | null>(null);
  const firstNew = useRef(newFrom).current;
  useEffect(() => { watching = inView; }, [inView]);
  const lastMine = c.said.map((x) => x.me).lastIndexOf(true);
  const toEnd = () => list.current?.scrollToEnd({ animated: false });
  return (
    <View ref={box} style={{ flex: 1, backgroundColor: colors.background.canvas }}>
      <ScrollView ref={list} onContentSizeChange={toEnd} style={{ flex: 1 }} contentContainerStyle={{ padding: edge, gap: space.md, width: '100%', maxWidth: 720, alignSelf: 'center' }} testID="full-thread">
        <View style={{ alignItems: 'center', gap: space.xs, paddingVertical: space.md }}>
          <Avatar name={c.name} size={56} hue={threadHue(c.id)} />
          <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center' }}><Text variant="heading.card">{c.name}</Text><Flag code={c.flag} size={iconSize.sm} /></View>
          <Text variant="meta.footnote" tone="secondary">You keep up with each other</Text>
        </View>
        {c.said.map((m, n) => (
          <Fragment key={n}>
          {n === firstNew ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID="new-line"><View style={{ flex: 1, height: 1, backgroundColor: colors.border.subtle }} /><NewSpark size={12} /><Text variant="meta.footnote" style={{ fontWeight: '700' }}>New</Text><View style={{ flex: 1, height: 1, backgroundColor: colors.border.subtle }} /></View> : null}
          <View style={{ alignSelf: m.me ? 'flex-end' : 'flex-start', alignItems: m.me ? 'flex-end' : 'flex-start', maxWidth: '82%', gap: space.xs }}>
            {m.yarn ? <Text variant="meta.footnote" tone="secondary">{`${m.text ? 'You replied to' : 'You reacted to'} ${m.yarn}`}</Text> : null}
            {m.yarn ? <Cover id="leaf" tint="worldFlow" height={112} width={68} size={40} /> : null}
            {m.sticker ? <StickerArt id={m.sticker} size={72} color={colors.brand.text} /> : null}
            {m.text ? <Pressable accessibilityRole="button" accessibilityHint="Shows when" onPress={() => setWhen((x) => (x === n ? null : n))} style={{ borderRadius: radius.xl, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: m.me ? colors.selected.fill : colors.background.card }}><Text variant="body.primary">{m.orig && orig ? m.orig : m.text}</Text></Pressable> : null}
            {m.orig ? <Pressable onPress={() => setOrig((x) => !x)} hitSlop={space.sm}><Text variant="meta.footnote" tone="secondary">{orig ? 'Twi · See translation' : 'Translated from Twi · See original'}</Text></Pressable> : null}
            {m.me && (n === lastMine || when === n) ? <Pressable accessibilityRole="button" onPress={() => setSigns(true)} hitSlop={space.md} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }} testID="open-signs"><Text variant="meta.footnote" tone="secondary">{`${SIGN_WORDS[m.state ?? 'read'][0]}${when === n || (m.state ?? 'read') === 'read' ? ` ${m.at ?? '12:04'}` : ''}`}</Text><Bridge state={m.state ?? 'read'} hue={threadHue(c.id)} silent /></Pressable> : null}
            {!m.me && when === n ? <Text variant="meta.footnote" tone="secondary">{m.at ?? '12:02'}</Text> : null}
          </View>
          </Fragment>
        ))}
        {c.doing && mine.doing ? <DoingNow name={c.name} id={c.id} doing={c.doing} /> : null}
      </ScrollView>
      <SignsSheet open={signs} onClose={() => setSigns(false)} name={c.name} id={c.id} share={mine} setShare={(x) => { share = x; setMine(x); }} />
      <View style={{ paddingHorizontal: edge, paddingVertical: space.sm, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Composer
          draftLabel={w.t('composer.draft')} foldedLabel={w.t('composer.folded')} label={`Message ${c.name.split(' ')[0]}`} hint="Private" value={words} onChangeText={setWords}
          onSend={() => { if (!words.trim()) return; say(c.name, c.flag, { me: true, text: words.trim() }); setWords(''); }} sendLabel={w.t('video.send')}
          tools={<IconButton icon="add" accessibilityLabel={w.t('comments.emoji')} selected={emoji} onPress={() => setEmoji((x) => !x)} />}
          panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="full-emojis" /> : null} onPanelClose={() => setEmoji(false)} panelCloseLabel={w.t('composer.backToTyping')} testID="full-words" sendTestID="full-send"
        />
      </View>
    </View>
  );
}

function Pass() {
  const { edge } = useSpacing();
  const [per, setPer] = useState<'month' | 'year'>('year');
  const [pick, setPick] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const plan = PLANS.find((p) => p.name === pick);
  return (
    <Page testID="full-pass">
      <View style={{ paddingHorizontal: edge, gap: space.xs }}><Text variant="heading.screen" accessibilityRole="header">Choose what fits you</Text><Text variant="body.secondary" tone="secondary">Watching, posting, chatting and staying safe are always free.</Text></View>
      <View style={{ paddingHorizontal: edge }}><Segmented label="Pay by" showLabel={false} options={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]} value={per} onChange={setPer} /></View>
      {PLANS.map((p) => (
        <View key={p.name} style={{ marginHorizontal: edge }}>
          <Card style={{ gap: space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Cover id="boarding-pass" tint={p.tint} height={56} width={56} size={38} />
              <View style={{ flex: 1, minWidth: 0 }}><Text variant="heading.card">{p.name}</Text><Text variant="body.secondary" tone="secondary">{p.line}</Text></View>
            </View>
            <Text variant="heading.section">{per === 'year' ? `${p.year} a year` : `${p.month} a month`}</Text>
            <View style={{ gap: space.xs }}>{p.gives.map((g) => <View key={g} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}><Icon name="check" size={iconSize.sm} /><Text variant="body.secondary" style={{ flex: 1 }}>{g}</Text></View>)}</View>
            <Button fullWidth label={ok === p.name ? 'Your plan' : `Choose ${p.name.replace('YuhPass ', '')}`} variant={ok === p.name ? 'secondary' : 'primary'} onPress={() => setPick(p.name)} />
          </Card>
        </View>
      ))}
      <Built by="M5" />
      <AppSheet open={!!plan} title={plan?.name ?? ''} onClose={() => setPick(null)} footer={<Button fullWidth label={`Pay ${per === 'year' ? plan?.year : plan?.month}`} onPress={() => { setOk(pick); setPick(null); }} />}>
        <Text variant="body.primary">Stop any time. What you made stays yours.</Text>
        <Text variant="body.secondary" tone="secondary">Prices are shown in US dollars. This is a preview. Nothing is charged.</Text>
      </AppSheet>
    </Page>
  );
}

/** The rows and door YuhHome gains in this preview. */
export function LearnCards({ nav }: { nav: Navigate }) {
  return <>{HUBS.find((h) => h.id === 'learn')!.shelves[1]!.items.map((x) => <Tile key={x.id} thing={x} shape="wide" nav={nav} />)}</>;
}
let marketHidden = false;
export function MarketRow({ nav }: { nav: Navigate }) {
  const { edge } = useSpacing();
  const [hidden, setHidden] = useState(marketHidden);
  const [ask, setAsk] = useState(false);
  if (hidden) return null;
  return (
    <View testID="home-market">
      <ShelfView shelf={{ title: 'YuhMarket', hint: 'From people you keep up with', shape: 'tall', items: HUBS[0]!.shelves[0]!.items }} nav={nav} />
      <View style={{ position: 'absolute', top: 0, end: edge - space.sm }}><IconButton icon="more" accessibilityLabel="More about this row" onPress={() => setAsk(true)} testID="home-market-more" /></View>
      <AppSheet open={ask} title="YuhMarket" onClose={() => setAsk(false)}>
        <Text variant="body.secondary" tone="secondary">You see this because people you keep up with made something new.</Text>
        <Button fullWidth variant="secondary" icon="hide" label="Hide this row" onPress={() => { marketHidden = true; setAsk(false); setHidden(true); }} testID="home-market-hide" />
      </AppSheet>
    </View>
  );
}

const QUICK = ['tears-of-joy', 'star-eyes', 'wow', 'crying', 'celebrate', 'hug', 'thank-you', 'hello'];
/** The approved YuhYarn reply: quick reactions and a private reply that goes to YuhChat. */
export function YarnReply({ name, flag, onClose, onSent }: { name: string; flag: string | null; onClose: () => void; onSent: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [words, setWords] = useState('');
  const first = name.split(' ')[0];
  const send = (m: Said) => { say(name, flag ?? 'GH', { ...m, me: true, yarn: `${first}’s YuhYarn` }); onSent(); onClose(); };
  return (
    <AppSheet open layer="overlay" title={`Reply to ${first}`} onClose={onClose} testID="yarn-reply" footer={<Composer draftLabel={w.t('composer.draft')} foldedLabel={w.t('composer.folded')} label={`Reply to ${first}`} hint={`Only ${first} sees it`} value={words} onChangeText={setWords} onSend={() => words.trim() && send({ me: true, text: words.trim() })} sendLabel={w.t('video.send')} testID="yarn-reply-words" sendTestID="yarn-reply-send" />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.md }}>
        {QUICK.map((s) => <Pressable key={s} accessibilityRole="button" accessibilityLabel={s.replace(/-/g, ' ')} onPress={() => send({ me: true, sticker: s })} style={{ width: '24%', alignItems: 'center' }} testID={`quick-${s}`}><StickerArt id={s} size={56} color={colors.brand.text} still /></Pressable>)}
      </View>
      <Text variant="body.secondary" tone="secondary" align="center">{`Private. It goes to your YuhChat with ${first}.`}</Text>
    </AppSheet>
  );
}

export const FULL: Record<string, (nav: Navigate) => ReactNode> = {
  'full.all': (nav) => <Page><AllPlaces onGo={nav.open} /></Page>,
  'full.item': (nav) => <Item key={chosen.id} nav={nav} />,
  'full.chat': (nav) => <ChatList nav={nav} />,
  'full.thread': () => <Thread />,
  'full.pass': () => <Pass />,
  ...Object.fromEntries(HUBS.map((h) => [h.id === 'market' ? 'discover.market' : `full.${h.id}`, (nav: Navigate) => <HubScreen key={h.id} hub={h} nav={nav} />])),
};
export const TOP_ICON: IconName = 'services';
