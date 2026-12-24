/**
 * The writing bar of YuhChat and of YuhYarn replies (rule 24: the one `Composer`): words, emoji, GIFs, stickers, a
 * photo or a short video and a sound file. No voice notes and never a gift button (registers/chat.v1.json). The bar
 * only collects; its owner decides where the message goes.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { chat } from '@yuhshi/registers/chat';
import { mayLandHard } from '@yuhshi/registers/video';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, Button, Composer, IconButton, Text, threadHue, useInputKind, useKeyboardOpen, useTheme, type ComposerHandle } from '@yuhshi/ui';
import { useApp } from '../context';
import { useTellDoing } from '../chat-signs';
import type { ChatAttachment } from '../chat-store';
import { linkWhileWriting } from './LinkPreview';
import { pendingLabel, quickRow } from './Comments';
import { Picker } from './Picker';
import { MediaButton, PhotoButton, SoundFileButton, VideoButton, type AssetRef, type StartRef } from './TurnMedia';

const C = parts.composer;

export interface ChatBarProps {
  /** The person it goes to. */
  to: string;
  label: string;
  hint: string;
  words: string;
  onWords: (x: string | ((y: string) => string)) => void;
  attachment: ChatAttachment | null;
  onAttachment: (a: ChatAttachment | null) => void;
  /** Sends the words and what is attached; a sticker or GIF tapped in the picker goes at once with them. */
  onSend: (now: { words: string; attachment: ChatAttachment | null }) => void;
  replying?: { lead: string; name: string; onCancel: () => void } | null;
  /** Hangs over the bar's top edge (a YuhYarn's quick reactions). */
  over?: ReactNode;
  /** Between the box and the tools: the moment of a YuhYarn reply. */
  extra?: ReactNode;
  note?: string | null;
  country?: string | null;
  /** The quick emoji over the keyboard (off where the YuhYarn's own quick reactions show). */
  quick?: boolean;
  collapsible?: boolean;
  onTyping?: (typing: boolean) => void;
  onPanel?: (open: boolean) => void;
  /** ↑ in an empty box, on a keyboard. */
  onUp?: () => void;
  maxLength?: number;
  /** An answer to an Ask sticker is words only. */
  wordsOnly?: boolean;
  /** False where no person receives the words (YuhAssist): no Kind Words question and no emoji button. */
  person?: boolean;
  bar?: Ref<ComposerHandle>;
  testID: string;
}

export function ChatBar({ to, label, hint, words, onWords, attachment, onAttachment, onSend, replying, over, extra, note, country = null, quick = true, collapsible = false, onTyping, onPanel, onUp, maxLength = chat.message.maxChars, wordsOnly = false, person = true, bar, testID }: ChatBarProps) {
  const { w, snap, prefs } = useApp();
  const { colors } = useTheme();
  // Only as many as the row holds beside the flag, so nothing runs off a very small screen.
  const quickSize = Math.max(1, Math.min(6, Math.floor((useWindowDimensions().width - space.md * 2) / C.quick) - (country ? 1 : 0)));
  const own = useRef<ComposerHandle>(null);
  const ref = bar ?? own;
  const touch = !useInputKind().buttons;
  const [open, setOpen] = useState(false);
  const [kindAsk, setKindAsk] = useState(false);
  const typing = useKeyboardOpen();
  useEffect(() => onTyping?.(typing), [typing, onTyping]);
  useEffect(() => onPanel?.(open), [open, onPanel]);
  // They see that you are writing or choosing (signs), never what; it ends by itself.
  const tell = useTellDoing(to, person);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open !== wasOpen.current) tell(open ? 'sticker' : null);
    wasOpen.current = open;
  }, [open, tell]);
  const attachedId = attachment?.id;
  useEffect(() => {
    if (attachedId) tell(null);
  }, [attachedId, tell]);
  const mediaStart: StartRef = useRef(null);
  const cameraStart: StartRef = useRef(null);
  const photoTake: AssetRef = useRef(null);
  const videoTake: AssetRef = useRef(null);
  const soundStart: StartRef = useRef(null);
  const offline = snap.connection === 'offline';
  const base = `/v1/chat/with/${to}/media`;
  const close = useCallback(() => setOpen(false), []);
  const focus = () => (typeof ref === 'object' ? ref?.current?.focus() : undefined);
  const begin = (r: StartRef) => {
    setOpen(false);
    setTimeout(() => {
      if (r !== soundStart) tell('photo');
      r.current?.();
    }, 0);
  };
  const go = (a: ChatAttachment | null, anyway = false) => {
    const text = words.trim();
    if (!text && !a) return;
    // Kind Words: one gentle question before words that may land hard; it never blocks.
    if (person && !anyway && text && mayLandHard(text, w.lang)) return setKindAsk(true);
    setKindAsk(false);
    setOpen(false);
    tell(null);
    onSend({ words: text, attachment: a });
  };
  const chip = attachment ? pendingLabel(w, attachment) : null;
  return (
    <Composer
      ref={ref}
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      label={label}
      hint={hint}
      value={words}
      onChangeText={(x) => {
        setKindAsk(false);
        tell(x.trim() ? 'writing' : null);
        onWords(x);
      }}
      link={linkWhileWriting(words, `${testID}-link`)}
      onSend={() => go(attachment)}
      sendLabel={w.t('chat.send')}
      canSend={!!(words.trim() || attachment)}
      replying={replying ? { ...replying, cancelLabel: w.t('common.cancel') } : null}
      maxLength={maxLength}
      note={note ?? null}
      collapsible={collapsible}
      active={!!attachment}
      avatar={collapsible ? <Avatar name={snap.me?.displayName ?? snap.me?.username ?? ''} size={C.me as never} hue={threadHue(snap.me?.userId)} /> : undefined}
      above={
        <>
        {over}
        {kindAsk ? (
          <View style={{ gap: space.xs, padding: space.md, borderRadius: parts.card.radius, backgroundColor: colors.background.secondary }} accessibilityLiveRegion="polite" testID={`${testID}-kind`}>
            <Text variant="body.secondary" style={{ fontWeight: '700' }}>{w.t('kind.title')}</Text>
            <Text variant="meta.footnote" tone="secondary">{w.t('kind.body')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" label={w.t('kind.edit')} onPress={() => {
                setKindAsk(false);
                focus();
              }} testID={`${testID}-kind-edit`} />
              <Button size="sm" variant="ghost" label={w.t('kind.post')} onPress={() => go(attachment, true)} testID={`${testID}-kind-send`} />
            </View>
          </View>
        ) : null}
        </>
      }
      quick={!quick || kindAsk ? undefined : quickRow(prefs.emojiRecent ?? [], country, quickSize).map((e) => (
        <Pressable key={e} accessibilityRole="button" accessibilityLabel={w.t('comments.addEmoji', { emoji: e })} onPress={() => onWords((x) => x + e)} style={({ pressed }) => ({ width: C.quick, height: C.quick, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })} testID={`${testID}-quick-${e}`}>
          <Text variant="body.primary" style={{ fontSize: C.quickGlyph, lineHeight: Math.round(C.quickGlyph * 1.3) }}>{e}</Text>
        </Pressable>
      ))}
      tools={
        <>
          {wordsOnly ? null : <IconButton icon="camera" accessibilityLabel={w.t('comments.gallery')} onLongPress={() => begin(cameraStart)} longPressLabel={w.t('comments.takePhotoOrVideo')} disabled={offline} onPress={() => begin(mediaStart)} testID={`${testID}-camera`} />}
          {person ? <IconButton
            icon={open && touch ? 'keyboard' : 'add'}
            accessibilityLabel={open && touch ? w.t('composer.backToTyping') : w.t(wordsOnly ? 'comments.emoji' : 'comments.attach')}
            selected={open && !touch}
            onPress={() => {
              if (!open) return setOpen(true);
              setOpen(false);
              if (touch) focus();
            }}
            testID={`${testID}-add`}
          /> : null}
        </>
      }
      attached={
        wordsOnly && !extra ? undefined : (
          <>
            {extra}
            {wordsOnly ? null : (
              <>
                {/* The media tools have no buttons of their own here: they send while the bar shows their progress. */}
                <MediaButton start={mediaStart} camera={cameraStart} photo={photoTake} video={videoTake} onDoing={tell} />
                <PhotoButton exchangeId={to} base={base} quiet take={photoTake} onAdded={(id) => onAttachment({ kind: 'photo', id })} />
                <SoundFileButton exchangeId={to} base={base} quiet start={soundStart} onAdded={(id, seconds) => onAttachment({ kind: 'audio', id, seconds })} />
                <VideoButton exchangeId={to} base={base} quiet take={videoTake} onAdded={(v) => onAttachment({ kind: 'video', id: v.id, seconds: v.seconds })} />
              </>
            )}
            {chip ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button size="sm" variant="secondary" icon="close" label={chip} accessibilityLabel={w.t('turn.chip.remove', { item: chip })} onPress={() => onAttachment(null)} testID={`${testID}-attached`} />
              </View>
            ) : null}
          </>
        )
      }
      panel={
        open ? (
          <Picker
            onEmoji={(e) => onWords((x) => x + e)}
            {...(wordsOnly ? {} : {
              onSticker: (id: string) => go({ kind: 'sticker', id }, true),
              onGif: (g: { key: string; title: string }) => go({ kind: 'gif', id: g.key, title: g.title }, true),
              attach: [{ id: 'sound', label: w.t('comments.sound'), icon: 'audio-postcard' as const, disabled: offline, onPress: () => begin(soundStart) }],
            })}
            testID={`${testID}-picker`}
          />
        ) : null
      }
      onPanelClose={close}
      panelCloseLabel={w.t('composer.backToTyping')}
      panelTestID={`${testID}-panel`}
      onKeyPress={(e) => {
        if (!words && e.nativeEvent.key === 'ArrowUp') onUp?.();
      }}
      testID={`${testID}-words`}
      sendTestID={`${testID}-send`}
      replyingTestID={`${testID}-replying`}
      cancelTestID={`${testID}-cancel`}
    />
  );
}
