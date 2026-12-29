/**
 * One message in YuhChat, by the approved look (owner, 2026-12-23: "Approved. Go"): yours on the end side in the soft
 * Spirit tint, theirs on the start side on a card; a reply to a YuhYarn sits under its small picture with the moment;
 * a reaction is the sticker itself. Hold it (or its … button with a mouse) for everything else.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { chat as C } from '@yuhshi/registers/chat';
import { brand, neutral, parts, radius, space, stage, touchTarget } from '@yuhshi/tokens';
import { Bridge, Button, Flag, Icon, IconButton, Text, useInputKind, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { buzz } from '../haptics';
import { signWords, type SignState } from '../chat-signs';
import { clockTime, type ChatReaction, type Outgoing } from '../chat-store';
import { openYarns } from '../yarns';
import { AttachmentView, pendingLabel, type Attachment } from './Comments';
import type { KindFlag } from '@yuhshi/registers/kind-words';
import { Covered } from './KindWords';
import { LinkPreviewFor } from './LinkPreview';
import { MentionText } from './Mentions';
import { CultureNotes } from './Phrases';
import { StickerArt } from './StickerArt';
import { StillImage } from './Still';
import { openLanguageSettings, TranslatedLine, TranslationSheet } from './Translation';

const P = parts.chat;
export type ChatMessage = {
  id: string; mine: boolean; at: string; words: string; removed?: boolean; edited?: boolean;
  attachment?: Attachment; reaction?: ChatReaction;
  replyTo?: { id: string; mine: boolean; words: string; removed: boolean; what: string };
  about?: { kind: string; id: string; at?: number | null; open?: boolean };
  asked?: string; lang?: string; editSeconds?: number; editsLeft?: number; canRemove?: boolean;
  /** How far mine has come (signs), and whether theirs is new to me. */
  sign?: SignState; fresh?: boolean;
  /** Still on this phone: waiting, sending or refused. */
  out?: Outgoing;
};
export type Shown = { words: string; shown: boolean; hidden?: boolean; improved?: boolean; both?: boolean } | 'busy';

/**
 * Each person reads in their own language (rule 40): their words are shown in yours with See original beside them,
 * unless you chose never to translate that language or its writer keeps their words as written.
 */
export function useChatTranslations(data: { translates: boolean; messages: ChatMessage[] } | null) {
  const { w, session } = useApp();
  const [seen, setSeen] = useState<Record<string, Shown>>({});
  const [never, setNever] = useState<string[] | null>(null);
  useEffect(() => {
    void session.api.get<{ choices: Record<string, string> }>('/v1/me/translation-prefs').then((r) => setNever(r.ok ? Object.entries(r.data.choices ?? {}).filter(([, v]) => v === 'never').map(([k]) => k) : []));
  }, [session]);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!data?.translates || never === null) return;
    const want = data.messages.filter((m) => m.lang && m.words && !never.includes(m.lang) && !asked.current.has(`${m.id}:${m.words}`)).slice(-C.translateAtOnce);
    for (const m of want) {
      asked.current.add(`${m.id}:${m.words}`);
      void session.api.post<{ words?: string; hidden?: boolean; keepsWords?: boolean; improved?: boolean }>(`/v1/chat/messages/${m.id}/translate`, { to: w.lang }).then((r) => {
        if (r.ok && r.data.words) setSeen((s) => ({ ...s, [m.id]: { words: r.data.words!, shown: true, improved: !!r.data.improved } }));
        else if (!r.ok) asked.current.delete(`${m.id}:${m.words}`);
      });
    }
  }, [data, never, session, w.lang]);
  const toggle = (id: string) => setSeen((s) => {
    const t = s[id];
    return t && t !== 'busy' ? { ...s, [id]: { ...t, shown: !t.shown } } : s;
  });
  const neverTranslate = (lang: string, on: boolean) => {
    setNever((n) => (on ? [...(n ?? []), lang] : (n ?? []).filter((x) => x !== lang)));
    if (on) setSeen((s) => Object.fromEntries(Object.entries(s).filter(([id]) => data?.messages.find((m) => m.id === id)?.lang !== lang)));
  };
  return { seen, setSeen, toggle, neverTranslate };
}

/** What a message without words is, in words (the list's last line, a quote, a screen reader). */
export function whatWords(w: ReturnType<typeof useApp>['w'], what: string): string {
  return w.t((`chat.last.${(['reaction', 'photo', 'video', 'audio', 'sticker', 'gif', 'removed'] as string[]).includes(what) ? what : 'photo'}`) as WordKey);
}

/** A quick reaction drawn large: a YuhShi sticker, or the creator's flag in a ring. */
export function ReactionArt({ reaction, sticker = P.sticker, flag = P.flag, still = false }: { reaction: ChatReaction; sticker?: number; flag?: number; still?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  if (reaction.kind === 'flag') {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={w.t('chat.flagOf', { country: w.country(reaction.id) })} style={{ padding: parts.yarnReply.flagRing, borderRadius: radius.full, borderWidth: parts.yarnReply.flagRing, borderColor: brand.human, backgroundColor: neutral.white }}>
        <Flag code={reaction.id} size={flag} />
      </View>
    );
  }
  return <StickerArt id={reaction.id} size={sticker} color={colors.brand.text} label={w.t(`comments.stickerName.${reaction.id}` as WordKey)} still={still} />;
}

/** The YuhYarn's small picture (9:16) with the moment; a tap opens it there. Gone once the YuhYarn has ended. */
function YarnPicture({ about }: { about: NonNullable<ChatMessage['about']> }) {
  const { w } = useApp();
  const { colors } = useTheme();
  if (!about.open) return <Text variant="meta.footnote" tone="secondary" testID={`chat-ended-${about.id}`}>{w.t('chat.yarnEnded')}</Text>;
  const at = typeof about.at === 'number' ? about.at : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={at === null ? w.t('chat.openYarn') : w.t('chat.openYarnAt', { time: clockTime(at) })}
      onPress={() => openYarns({ one: about.id, ...(at === null ? {} : { at }) })}
      style={({ pressed }) => ({ width: P.picture.width, height: P.picture.height, borderRadius: P.picture.radius, overflow: 'hidden', backgroundColor: colors.border.default, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}
      testID={`chat-yarn-${about.id}`}
    >
      <Icon name="play" color={colors.text.secondary} />
      <StillImage id={about.id} cover />
      {at === null ? null : (
        <View style={{ position: 'absolute', left: space.xs, bottom: space.xs, borderRadius: radius.sm, paddingHorizontal: space.xs, backgroundColor: stage.night }}>
          <Text variant="meta.timestamp" color={neutral.white}>{clockTime(at)}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function MessageView({ m, cover = null, quoteCovered = false, hurtful = null, onShow, onReport, onHelp, onTakeBackSent, name, base, seen, hue, sign, onSign, onToggle, onRate, onMenu, onUndo, onRetry, onTakeBack }: {
  m: ChatMessage;
  /** Kind Words: covered until the reader chooses to see it; the same for the words it answers. */
  cover?: KindFlag | null;
  quoteCovered?: boolean;
  /** Mine, and it arrives covered: said under it, with Take it back while that is possible. */
  hurtful?: KindFlag | null;
  onShow?: () => void;
  onReport?: () => void;
  onHelp?: () => void;
  onTakeBackSent?: (() => void) | undefined;
  /** The other person's short name. */
  name: string;
  base: string;
  /** Their words in the reader's language, once asked for. */
  seen?: Shown | undefined;
  /** The other person's own colour. */
  hue?: string;
  /** Shown under your newest message only; a tap says what it means. */
  sign?: SignState | undefined;
  onSign?: () => void;
  onToggle: () => void;
  onRate: () => void;
  onMenu: () => void;
  onUndo: () => void;
  onRetry: () => void;
  onTakeBack: () => void;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { buttons } = useInputKind();
  const side = m.mine ? 'flex-end' : 'flex-start';
  const [timed, setTimed] = useState(false);
  const time = w.date(m.at, { timeStyle: 'short' });
  if (m.removed) {
    return (
      <View style={{ alignSelf: side, maxWidth: P.bubbleShare, borderRadius: P.bubbleRadius, borderWidth: 1, borderColor: colors.border.default, paddingHorizontal: P.bubbleInline, paddingVertical: P.bubbleBlock }} testID={`chat-message-${m.id}`}>
        <Text variant="body.secondary" tone="secondary">{w.t('chat.removed')}</Text>
      </View>
    );
  }
  const t = seen && seen !== 'busy' && !seen.hidden ? seen : null;
  const words = t?.shown ? t.words : m.words;
  const lead = m.about?.kind === 'yarn'
    ? m.asked
      ? w.t(m.mine ? 'chat.youAnswered' : 'chat.theyAnswered', { name, question: m.asked })
      : m.reaction
        ? w.t(m.mine ? 'chat.youReacted' : 'chat.theyReacted', { name })
        : w.t(m.mine ? 'chat.yourYarn' : 'chat.theirYarn', { name })
    : m.about?.kind === 'video' ? w.t('chat.aboutVideo') : null;
  const said = cover ? w.t('kw.coveredRow') : m.reaction ? whatWords(w, 'reaction') : words || (m.attachment ? whatWords(w, m.attachment.kind) : m.out?.body.attachment ? pendingLabel(w, m.out.body.attachment) : '');
  const menu = m.out ? undefined : () => {
    buzz(8);
    onMenu();
  };
  return (
    <View style={{ alignSelf: side, alignItems: side, maxWidth: P.bubbleShare, gap: space.xs }} testID={`chat-message-${m.id}`} {...({ dataSet: { part: 'chat-message', mine: m.mine ? 'true' : 'false' } } as object)}>
      {lead ? <Text variant="meta.footnote" tone="secondary" align={m.mine === (w.dir === 'rtl') ? 'left' : 'right'}>{lead}</Text> : null}
      {m.about?.kind === 'yarn' ? <YarnPicture about={m.about} /> : null}
      <View style={{ flexDirection: m.mine ? 'row' : 'row-reverse', alignItems: 'center', gap: space.xs, maxWidth: '100%' }}>
        {/* With a mouse the same choices sit on a button; on touch they open by holding the message. */}
        {buttons && menu ? <IconButton icon="more" accessibilityLabel={w.t('chat.more')} color={colors.text.secondary} onPress={onMenu} testID={`chat-more-${m.id}`} /> : null}
        <Pressable
          onPress={() => setTimed((x) => !x)}
          onLongPress={menu}
          delayLongPress={C.holdMs}
          accessible={!m.attachment || m.attachment.kind === 'sticker'}
          accessibilityLabel={w.t(m.mine ? 'chat.fromYou' : 'chat.fromThem', { name, time, words: said })}
          {...(menu ? { accessibilityHint: w.t('chat.moreHint'), accessibilityActions: [{ name: 'longpress', label: w.t('chat.more') }], onAccessibilityAction: onMenu } : {})}
          style={[{ flexShrink: 1, gap: space.xs, alignItems: side }, { WebkitTouchCallout: 'none' } as object]}
          testID={`chat-bubble-${m.id}`}
        >
          {m.replyTo ? (
            <View style={{ borderStartWidth: 3, borderStartColor: colors.brand.bright, paddingStart: space.sm, maxWidth: '100%' }} testID={`chat-quote-${m.id}`}>
              <Text variant="meta.footnote" tone="secondary" numberOfLines={2}>{m.replyTo.removed ? w.t('chat.removed') : quoteCovered ? w.t('kw.coveredRow') : m.replyTo.words || whatWords(w, m.replyTo.what)}</Text>
            </View>
          ) : null}
          {m.reaction ? <ReactionArt reaction={m.reaction} /> : null}
          {words && !cover ? (
            <View style={{ maxWidth: '100%', borderRadius: P.bubbleRadius, paddingHorizontal: P.bubbleInline, paddingVertical: P.bubbleBlock, backgroundColor: m.mine ? colors.selected.fill : colors.background.card, ...(m.mine ? {} : { borderWidth: 1, borderColor: colors.border.subtle }) }}>
              {t?.both && t.shown ? <Text variant="body.secondary" tone="secondary">{m.words}</Text> : null}
              <MentionText text={words} card={false} testID={`chat-words-${m.id}`} />
            </View>
          ) : null}
        </Pressable>
      </View>
      {cover ? <Covered flag={cover} onShow={() => onShow?.()} onReport={onReport} onHelp={onHelp} testID={`chat-covered-${m.id}`} /> : null}
      {m.words && !cover ? <LinkPreviewFor words={m.words} testID={`chat-link-${m.id}`} /> : null}
      {m.attachment ? <View style={{ ...(m.attachment.kind === 'sticker' ? {} : { width: P.mediaMax }), maxWidth: '100%', alignItems: side }}><AttachmentView videoId={m.id} base={base} a={m.attachment} /></View> : null}
      {m.out?.body.attachment ? <Text variant="body.secondary" tone="secondary">{pendingLabel(w, m.out.body.attachment)}</Text> : null}
      {hurtful && !(m.out && m.out.state !== 'sent') ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', columnGap: space.xs }} testID={`chat-hurt-${m.id}`}>
          <Text variant="meta.footnote" tone="secondary">{w.t('kw.mine')}</Text>
          {onTakeBackSent ? <Button size="sm" variant="ghost" label={w.t('kw.takeBack')} onPress={onTakeBackSent} testID={`chat-hurt-back-${m.id}`} /> : null}
        </View>
      ) : null}
      {t && m.lang && !cover ? (
        <>
          <TranslatedLine from={m.lang} showingOriginal={!t.shown} improved={t.improved ?? false} onToggle={onToggle} onRate={onRate} testID={`chat-translated-${m.id}`} />
          {t.shown ? <CultureNotes words={m.words} testID={`chat-culture-${m.id}`} /> : null}
        </>
      ) : null}
      {timed ? <Text variant="meta.footnote" tone="secondary" testID={`chat-time-${m.id}`}>{w.date(m.at, { dateStyle: 'medium', timeStyle: 'short' })}</Text> : null}
      {m.edited ? <Text variant="meta.footnote" tone="secondary" accessibilityLabel={w.t('edits.editedSpoken')}>{w.t('edits.edited')}</Text> : null}
      {m.out && m.out.state !== 'sent' ? <OutLine o={m.out} onUndo={onUndo} onRetry={onRetry} onTakeBack={onTakeBack} /> : null}
      {sign && !(m.out && m.out.state !== 'sent') ? (
        <Pressable accessibilityRole="button" accessibilityLabel={signWords(w, sign)} accessibilityHint={w.t('sign.about')} accessibilityLiveRegion="polite" onPress={onSign} hitSlop={space.sm} style={{ minHeight: touchTarget.min / 2, justifyContent: 'center' }} testID={`chat-sign-${m.id}`}>
          <Bridge state={sign} {...(hue ? { hue } : {})} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The shared translation sheet for a message (rule "rating"): stars, both versions, never translate this language. */
export function MessageTranslationSheet({ m, seen, onClose, onToggle, onBoth, onNever, onOffensive }: { m: ChatMessage | null; seen: Shown | undefined; onClose: () => void; onToggle: () => void; onBoth: (on: boolean) => void; onNever: (on: boolean) => void; onOffensive: () => void }) {
  const { w } = useApp();
  if (!m || !seen || seen === 'busy') return null;
  return (
    <TranslationSheet
      open
      onClose={onClose}
      textKind="messages"
      textId={m.id}
      original={m.words}
      from={m.lang ?? 'und'}
      to={w.lang}
      showingOriginal={!seen.shown}
      onToggle={onToggle}
      both={!!seen.both}
      onBoth={onBoth}
      onNever={onNever}
      onSettings={() => {
        onClose();
        openLanguageSettings();
      }}
      onOffensive={onOffensive}
    />
  );
}

/** Under a message still on this phone: Undo while it waits its 5 seconds, "Waiting to send", or why it was refused. */
function OutLine({ o, onUndo, onRetry, onTakeBack }: { o: Outgoing; onUndo: () => void; onRetry: () => void; onTakeBack: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [, tick] = useState(0);
  useEffect(() => {
    if (o.state !== 'holding') return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [o.state]);
  const link = (label: string, onPress: () => void, testID: string) => (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={space.sm} style={{ minHeight: touchTarget.min, justifyContent: 'center', paddingHorizontal: space.xs }} testID={testID}>
      <Text variant="meta.footnote" color={colors.brand.text} style={{ fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
  const left = Math.max(1, Math.ceil((o.goAt - Date.now()) / 1000));
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', columnGap: space.xs }} accessibilityLiveRegion="polite" testID={`chat-out-${o.id}`}>
      <Bridge state={o.state === 'refused' ? 'failed' : 'waiting'} />
      <Text variant="meta.footnote" {...(o.state === 'refused' ? { color: colors.state.error.text } : { tone: 'secondary' as const })} style={{ flexShrink: 1 }}>
        {o.state === 'refused' ? (o.problem ?? w.t('common.somethingWrong')) : o.state === 'waiting' ? w.t('chat.waiting') : o.state === 'holding' ? `${w.t('chat.sending')} · ${w.t('undo.seconds', { n: left })}` : w.t('chat.sending')}
      </Text>
      {o.state === 'holding' ? link(w.t('undo.undo'), onUndo, `chat-undo-${o.id}`) : null}
      {o.state === 'refused' ? link(w.t('chat.tryAgain'), onRetry, `chat-retry-${o.id}`) : null}
      {o.state === 'refused' || o.state === 'waiting' ? link(w.t('chat.takeBack'), onTakeBack, `chat-back-${o.id}`) : null}
    </View>
  );
}
