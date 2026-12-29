import { Image, Platform, Pressable, View } from 'react-native';
import { SvgUri } from 'react-native-svg';
import { countryPack, formatMoney } from '@yuhshi/registers';
import type { WordKey, Words } from '@yuhshi/i18n';
import { isCultureId, type CultureGift } from '@yuhshi/registers/culture-art';
import { cultureGiftOf, giftsByCollection, giving as GIVING, type Gift } from '@yuhshi/registers/gifts';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Icon, Text, useTheme } from '@yuhshi/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { giftStills } from '../gift-art';
import { buy } from '../pay';
import { lensArtUri } from '../create/lens-uri';
import { useCultureGifts, usePlaceOf } from '../culture-art';
import { AboutCulture } from './AboutCulture';

const STILL = 64;

/** A culture gift's picture comes from YuhShi's server; a plain gift stands there when it can't be had (taken down, no connection). */
function CultureStill({ id, size }: { id: string; size: number }) {
  const { colors } = useTheme();
  const [gone, setGone] = useState(false);
  if (gone) return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><Icon name="rail-gift" size={size / 2} color={colors.text.secondary} /></View>;
  return <Image source={{ uri: lensArtUri(id) }} resizeMode="contain" onError={() => setGone(true)} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />;
}

/** A gift's still picture: the Lite still in Lite mode, light or dark with the theme (L25: lists show stills only). */
export function GiftStill({ id, lite, size = STILL }: { id: string; lite: boolean; /** Larger for a culture gift, which has one still and no moment. */ size?: number }) {
  const { scheme } = useTheme();
  if (isCultureId(id)) return <CultureStill key={id} id={id} size={size} />;
  const art = giftStills[id];
  if (!art) return <View style={{ width: STILL, height: STILL }} />;
  const source = lite ? (scheme === 'dark' ? art.liteDark : art.liteLight) : scheme === 'dark' ? art.dark : art.light;
  if (Platform.OS === 'web') return <Image source={source} style={{ width: STILL, height: STILL }} accessibilityIgnoresInvertColors />;
  return <SvgUri uri={Image.resolveAssetSource(source)?.uri ?? null} width={STILL} height={STILL} />;
}

/**
 * YuhGifts on a video (Master Blueprint L25; contracts giftPlaces: posts, lives, events, lessons, experiences and
 * culture contributions, never exchanges, chats, messages or games). Shown only on other people's YuhGlints and
 * YuhYarns. Until Giving opens in the person's country (a lawyer-confirmed switch in registers/countries.v1.json) and
 * the Gift Shop is built, the sheet shows the gifts and says honestly that giving is not open yet.
 * The receiver's share is never shown to the sender (owner, 2026-12-10: "Sender is not supposed to have that message,
 * only the receiver"); the receiver sees it with their own gifts and earnings.
 */
export function GiftsSheetBody({ creator, picked, onPick }: { creator: string; picked: Gift | null; onPick: (g: Gift) => void }) {
  const { w, country } = useApp();
  const open = country ? countryPack(country).giving?.buy === true : false;
  return (
    <View style={{ gap: space.md }} testID="gifts-sheet">
      <Text variant="body.secondary" tone="secondary">{w.t('gifts.intro', { name: creator })}</Text>
      {!open ? <Banner tone="info" icon="pending" message={w.t('gifts.notOpen')} testID="gifts-not-open" /> : null}
      <GiftGrid picked={picked} onPick={onPick} />
    </View>
  );
}

/** What a gift means, in the reader's language. */
export const giftMeaning = (w: Words, g: Gift): string => (isCultureId(g.id) ? g.meaning.en : w.t(`gifts.m.${g.id}` as WordKey));

/** Every gift, by collection. `under`: a line under each name (its price in the Gift Shop); `sold`: only those for sale. */
export function GiftGrid({ picked, onPick, under, sold }: { picked: Gift | null; onPick: (g: Gift) => void; under?: (g: Gift) => string | null; sold?: boolean }) {
  const { w, lite } = useApp();
  const { colors } = useTheme();
  const meaning = (g: Gift) => giftMeaning(w, g);
  const tile = (g: Gift) => (
    <Pressable
      key={g.id}
      accessibilityRole="button"
      accessibilityLabel={[g.name, under?.(g), meaning(g)].filter(Boolean).join('. ')}
      accessibilityState={{ selected: picked?.id === g.id }}
      onPress={() => onPick(g)}
      testID={`gift-${g.id}`}
      style={({ pressed }) => ({ width: STILL + space.lg, alignItems: 'center', gap: space.xxs, paddingVertical: space.xs, borderRadius: radius.lg, opacity: pressed ? 0.7 : 1, borderWidth: parts.focus.width, borderColor: picked?.id === g.id ? colors.brand.text : 'transparent' })}
    >
      <GiftStill id={g.id} lite={lite} />
      <Text variant="meta.footnote" style={{ textAlign: 'center' }}>{isolate(g.name)}</Text>
      {under?.(g) ? <Text variant="meta.footnote" tone="secondary" style={{ textAlign: 'center' }}>{under(g)}</Text> : null}
    </Pressable>
  );
  return (
    <>
      {giftsByCollection().filter((c) => !sold || c.id !== 'free').map((c) => (
        <View key={c.id} style={{ gap: space.sm }} testID={`gifts-${c.id}`}>
          <Text variant="heading.section" accessibilityRole="header">{c.name}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm }}>
            {c.gifts.map(tile)}
          </View>
          {/* What the chosen gift means, right under its row. */}
          {picked && picked.collection === c.id ? (
            <View style={{ gap: space.xxs }} accessibilityLiveRegion="polite" testID="gift-picked">
              <Text variant="heading.card">{picked.name}</Text>
              <Text variant="body.secondary" tone="secondary">{meaning(picked)}</Text>
            </View>
          ) : null}
        </View>
      ))}
      <CultureGifts picked={picked} tile={tile} />
    </>
  );
}

/** Where a culture gift is from, what it means and who drew it. */
export function AboutGift({ gift: g }: { gift: CultureGift }) {
  const { w } = useApp();
  return <AboutCulture key={g.id} id={g.id} lines={[`${g.name} · ${g.origin}`, g.meaning, w.t('lens.by', { artist: isolate(g.artist) })]} />;
}

/** Gifts drawn with people of a culture, one place at a time. Nothing shows while there are none. */
function CultureGifts({ picked, tile }: { picked: Gift | null; tile: (g: Gift) => ReactNode }) {
  const { w } = useApp();
  const all = useCultureGifts();
  const { place, choose, options, shown } = usePlaceOf(all, picked?.id);
  const chosen = shown.find((c) => c.id === picked?.id);
  if (!all.length) return null;
  return (
    <View style={{ gap: space.sm }} testID="gifts-culture">
      <Text variant="heading.section" accessibilityRole="header">{w.t('gifts.culture')}</Text>
      <Choice flush layout="menu" label={w.t('cultureArt.place')} options={options} value={place} onChange={choose} testID="gifts-culture-place" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm }}>{shown.map((c) => tile(cultureGiftOf(c)))}</View>
      {chosen ? <AboutGift gift={chosen} /> : null}
    </View>
  );
}

/** What Send charges now, from the server (owner, 2026-12-10), and the same gift in YuhPoints (owner, 2026-12-16). */
export type GiftOffer = { eachCents: number; pack: number; totalCents: number; owned: number; currency: string; points?: number; balance?: number; pointsOpen?: boolean; confirm?: boolean };

/** Where a gift goes: a video (its creator) or a G-YuhGo call (one person, or the room: host and speaker). */
export type GiftTarget = { place: 'post' | 'group-call'; placeId: string; to?: string; speakerId?: string | null; name: string };


/** Whether Send takes one they bought: those go first, before YuhPoints. */
export const sendsBought = (offer: GiftOffer | null): boolean => !!offer && offer.owned > 0 && offer.pointsOpen !== false;

/** Whether Send pays with YuhPoints: open in the giver's country and enough points (free Thanks always). */
export function paysWithPoints(offer: GiftOffer | null): boolean {
  if (!offer || offer.points === undefined || !offer.pointsOpen) return false;
  return offer.points === 0 || (offer.balance ?? 0) >= offer.points;
}

/**
 * The Send button's words (owner, 2026-12-10: the price on the button is what is charged now):
 * - with YuhPoints (owner, 2026-12-16): "Send Wingmedal · 350 YuhPoints", "You have 2,300 YuhPoints";
 * - already bought: "Send Stargleam", "You have 14";
 * - below the payment minimum: "Send Stargleam · 15 for $1.05", "$0.07 each · unused ones can be refunded";
 * - otherwise: "Send Wingmedal · $0.35"; free: "Send Thanks · Free".
 * Without an offer yet (waiting, offline) it names the gift only, never a guessed price.
 */
export function sendWords(w: Words, name: string, offer: GiftOffer | null): { label: string; under: string | null } {
  const money = (c: number) => isolate(formatMoney(c, offer?.currency ?? 'USD', w.lang as never));
  const gift = isolate(name);
  if (!offer) return { label: w.t('gifts.sendOnly', { gift }), under: null };
  if (offer.totalCents === 0 || offer.points === 0) return { label: w.t('gifts.send', { gift, price: w.t('gifts.free') }), under: null };
  if (sendsBought(offer)) return { label: w.t('gifts.sendOnly', { gift }), under: w.tn('gifts.owned', offer.owned) };
  const have = offer.balance !== undefined && offer.pointsOpen ? w.t('gifts.youHave', { points: w.number(offer.balance) }) : null;
  if (paysWithPoints(offer)) return { label: w.t('gifts.sendPoints', { gift, points: w.number(offer.points!) }), under: have };
  // Not enough points: the money price, and what the points would need.
  const short = have && offer.points ? w.t('gifts.needPoints', { have: w.number(offer.balance!), points: w.number(offer.points) }) : null;
  if (offer.pack > 1) return { label: w.t('gifts.sendPack', { gift, n: offer.pack, price: money(offer.totalCents) }), under: short ?? w.t('gifts.each', { price: money(offer.eachCents), days: GIVING.rules.refundUnusedDays }) };
  return { label: w.t('gifts.send', { gift, price: money(offer.totalCents) }), under: short };
}

type Sent = { sent: boolean; needsConfirm?: boolean; points: number; held?: boolean; balance?: number; owned?: number };

/**
 * Send, pinned under the gifts (owner, 2026-12-10). The offer comes from the server when a gift is chosen. With enough
 * YuhPoints where Giving is open, Send sends at once (from $20 it asks once more: "Send for 20,000 YuhPoints?").
 * One they bought in the Gift Shop goes first. Otherwise it is the money price: Send opens the one checkout for the pack
 * and sends the first once it is paid; the rest stay theirs. Until Giving opens in the person's country (a
 * lawyer-confirmed switch), Send says so honestly and charges nothing. The receiver's share is never shown.
 */
export function GiftSendBar({ picked, target, onSent }: { picked: Gift | null; target?: GiftTarget | null; onSent?: () => void }) {
  const { w, country, session, snap } = useApp();
  const [note, setNote] = useState<string | null>(null);
  const [offer, setOffer] = useState<GiftOffer | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  // A tap on Send before the price arrives is kept and carried out once it does, so "Getting the price…" never stays.
  const [waiting, setWaiting] = useState(false);
  const pickedId = picked?.id ?? null;
  // Keyed on the gift's id: the call screen redraws the same gift as a new object on each room poll, which must not
  // throw the price away and ask again (it left Send without a price at the moment it was tapped).
  useEffect(() => {
    setOffer(null);
    setNote(null);
    setConfirming(false);
    setWaiting(false);
    if (!pickedId) return;
    let live = true;
    void session.api.get<GiftOffer>(`/v1/gifts/${pickedId}/offer`).then((r) => {
      if (live && r.ok) setOffer(r.data);
    });
    return () => {
      live = false;
    };
  }, [pickedId, session]);
  const pressRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (waiting && offer) pressRef.current();
  }, [waiting, offer]);
  if (!picked) return <Text variant="body.secondary" tone="secondary" testID="gift-send-hint">{w.t('gifts.chooseOne')}</Text>;
  const open = offer?.pointsOpen === true;
  const points = Boolean(target) && paysWithPoints(offer);
  const words = sendWords(w, picked.name, target ? offer : offer ? { ...offer, points: undefined } : null);
  const send = async (bought = sendsBought(offer)) => {
    if (!target || !offer) return;
    setSending(true);
    const r = await session.api.post<Sent>('/v1/gifts/send', { gift: picked.id, place: target.place, placeId: target.placeId, to: target.to, speakerId: target.speakerId ?? undefined, ...(bought ? { pay: 'bought' } : {}), confirm: confirming || undefined });
    setSending(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('gifts.sendOffline') : (r.message ?? w.t('common.somethingWrong')));
    if (r.data.needsConfirm) return setConfirming(true);
    setConfirming(false);
    setOffer({ ...offer, balance: r.data.balance ?? offer.balance, owned: r.data.owned ?? offer.owned });
    setNote(r.data.held ? w.t('gifts.sentHeld', { gift: isolate(picked.name), name: isolate(target.name) }) : w.t('gifts.sent', { gift: isolate(picked.name), name: isolate(target.name) }));
    onSent?.();
  };
  const press = () => {
    if (!offer) {
      if (snap.connection !== 'offline') setWaiting(true);
      return setNote(snap.connection === 'offline' ? w.t('gifts.priceOffline') : w.t('gifts.priceWaiting'));
    }
    setWaiting(false);
    if (points || (target && sendsBought(offer))) return void send();
    if (open && target && offer.totalCents > 0) return void buyAndSend();
    setNote(w.t('gifts.sendNotOpen', { country: country ? w.country(country) : w.t('gifts.yourCountry') }));
  };
  const buyAndSend = async () => {
    setNote(null);
    const how = await buy({ kind: 'gift', id: `${picked.id}:${offer!.pack}` });
    if (how === 'waiting') return setNote(w.t('gifts.boughtWaiting', { gift: isolate(picked.name) }));
    if (how !== 'paid') return;
    const now = await session.api.get<GiftOffer>(`/v1/gifts/${picked.id}/offer`);
    if (now.ok) setOffer(now.data);
    await send(true);
  };
  pressRef.current = press;
  const label = confirming && !sendsBought(offer) && offer?.points !== undefined ? w.t('gifts.confirmPoints', { gift: isolate(picked.name), points: w.number(offer.points) }) : words.label;
  return (
    <>
      <Button fullWidth icon="rail-gift" label={label} loading={sending} onPress={press} testID={confirming ? 'gift-send-confirm' : 'gift-send'} />
      {/* One line under Send, so the foot of the sheet stays short at large text: the honest note once tapped,
          otherwise the points you have or the price of each gift in a pack. */}
      {note ? (
        <Text variant="meta.footnote" tone="secondary" align="center" accessibilityLiveRegion="polite" testID="gift-send-note">{note}</Text>
      ) : confirming ? (
        <Text variant="meta.footnote" tone="secondary" align="center" accessibilityLiveRegion="polite" testID="gift-send-under">{w.t('gifts.confirmUnder')}</Text>
      ) : words.under ? (
        <Text variant="meta.footnote" tone="secondary" align="center" testID="gift-send-under">{words.under}</Text>
      ) : null}
    </>
  );
}
