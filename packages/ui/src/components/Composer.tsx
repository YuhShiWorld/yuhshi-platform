/**
 * The docked writing bar (owner, 2026-12-11: comments "same style like that of Facebook ... When you click Reply, the
 * text field automatically position itself above the keyboard ... any area that needs text input, once trigger should
 * automatically position the text field in same manner with the keyboard opened for typing").
 *
 * One bar wherever people write to each other (comments, replies, YuhShi turns), drawn only from `parts.composer`:
 *
 *   Replying to Benda Clementin · Cancel
 *   ( Comment as Ama ……………………… )        a pill that grows to `maxLines` lines
 *   [tools]                       [Send]
 *
 * It lives at the bottom of its sheet or screen (a sheet's `footer`), so the keyboard pushes it up and it stays right
 * above the keyboard. Its label never vanishes (owner's pick, 2026-12-11; rule 14, no placeholders): inside the empty
 * box at body size, then a small line at the top of the box once there are words. @mentions that will reach someone
 * show in YuhShi indigo while they are typed, whether they came from Reply or were typed by hand.
 *
 * Panels (owner, 2026-12-11: "the emoji section has no way to revert back to text ... There should be a swipe function
 * ... well organised and not cause disorganisation on the screen"; "Put into consideration different devices types"):
 * emoji, stickers and attach open under the tools and Send, in the keyboard's own place and at its height, and the
 * keyboard goes down. The box, the tools and Send never move. Back to typing: the tool's keyboard button, a tap in the
 * box, or on touch screens a swipe down on the panel; on computers the panel's close button or Esc. A field inside the
 * panel (emoji search) brings the keyboard back up under the panel, which then keeps only the field and one row of what
 * it finds, so the bar, the field and its matches all sit above the keyboard (owner's screenshot, 2026-12-11: "The
 * input field is cut. Adjust it so the suggested emojis show"). The sheet or screen around the bar ends where the
 * keyboard starts (`KeyboardRoom`), also where the page is never told about the keyboard (`useKeyboardTop`).
 */
import { forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Keyboard, PanResponder, Platform, Pressable, Text as RNText, TextInput, useWindowDimensions, View, type PanResponderGestureState, type TextInputKeyPressEvent } from 'react-native';
import { motion, parts, radius, space, typography } from '@yuhshi/tokens';
import { useSpacing } from '../spacing';
import { useTheme } from '../theme';
import { fontFamilyFor } from '../fonts';
import { maxFontSizeMultiplier } from '../logic';
import { Text } from './Text';
import { IconButton } from './IconButton';
import { SpeakButton, SpeakNote, useSpeakInto } from './Speak';
import { SheetFootContext, SheetHandleBar } from './Sheet';
import { keyboardHeight, keyboardJustPutAway, markBarField, useBarLift, useInKeyboardScroll, useFieldGroup, useFieldReveal, useKeyboardTop } from '../keyboard';
import { gestureEnd, gestureStarts, useInputKind } from '../gesture';
import { move } from '../motion';

const C = parts.composer;

/** What `mentionSpans` splits: plain words and the @mentions to show as a person. */
export type MentionSpan = { text: string; handle?: string };

const MENTION = /(^|[^\p{L}\p{N}_.@])@([a-z0-9._]{2,30})/giu;

/**
 * Splits words into plain parts and @mentions that `known(handle)` says reach someone (handles are lower case, without
 * a trailing full stop). The same shape as the server's `mentionsIn`, so what lights up is what will be sent.
 */
export function mentionSpans(text: string, known: (handle: string) => boolean): MentionSpan[] {
  const out: MentionSpan[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const handle = m[2]!.toLowerCase().replace(/\.+$/, '');
    if (handle.length < 2 || !known(handle)) continue;
    const start = m.index! + m[1]!.length;
    const end = start + 1 + handle.length;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: text.slice(start, end), handle });
    last = end;
  }
  if (last < text.length || !out.length) out.push({ text: text.slice(last) });
  return out;
}

/** Every @handle in words, lower case, once each (what the bar asks the server about). */
export function handlesIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(MENTION)) {
    const h = m[2]!.toLowerCase().replace(/\.+$/, '');
    if (h.length >= 2) out.add(h);
  }
  return [...out];
}

/** Where the label is: inside the empty box, or a small line at the top once there are words. */
export function composerLabel(value: string): 'inside' | 'above' {
  return value.length ? 'above' : 'inside';
}

export interface ComposerProps {
  /** The bar's label, always shown: "Comment as Ama", "Reply to Kofi", "Your turn". */
  label: string;
  /** Spoken after the label: what the words are for and who sees them. */
  hint?: string;
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  /** Send's spoken name ("Send", "Post comment"). */
  sendLabel: string;
  /** "Replying to" with the person's name in bold and Cancel, while a reply answers one person. */
  replying?: { lead: string; name: string; cancelLabel: string; onCancel: () => void } | null;
  /** The tools at the start of the bar (camera, attach, stickers). */
  tools?: ReactNode;
  /** Shown between the box and the tools (chips of what is attached). */
  attached?: ReactNode;
  /** A panel in the keyboard's place, under the tools and Send (emoji, stickers, attach). The keyboard goes down. */
  panel?: ReactNode;
  /** Closes the panel: a swipe down, its close button, Esc, or a tap in the box to type. */
  onPanelClose?: () => void;
  /** The panel's close button and swipe, spoken ("Back to typing"). */
  panelCloseLabel?: string;
  panelTestID?: string;
  /** A short status under the bar ("Sent", "Needs a connection"). */
  note?: string | null;
  /**
   * Said under the resting bar when it keeps unsent words ("Draft"; NEW UPDATE, 2026-12-22), and read out when the
   * keyboard is put away and the bar folds (`foldedLabel`, "Writing bar closed").
   */
  draftLabel?: string;
  foldedLabel?: string;
  /** Which @handles reach someone; those show in indigo while typing. */
  mentions?: (handle: string) => boolean;
  maxLength?: number;
  /** Send can be pressed (default: when there are words). */
  canSend?: boolean;
  onKeyPress?: (e: TextInputKeyPressEvent) => void;
  testID: string;
  sendTestID?: string;
  replyingTestID?: string;
  cancelTestID?: string;
  /** Your picture at the start of the bar (YouTube's; owner 2026-12-17). */
  avatar?: ReactNode;
  /** Over the bar: @ suggestions while an @name is typed, a Kind Words question. */
  above?: ReactNode;
  /**
   * The preview card of the first web address in the words, as it will be sent (owner, 2026-12-18: link previews in
   * every writing bar, Facebook's). Shown over the box while writing; every writing bar passes one.
   */
  link?: ReactNode;
  /** The quick emoji row, shown between the box and the keyboard while typing on a touch screen. */
  quick?: ReactNode;
  /**
   * YouTube's quiet bar: only your picture and the box until you start (the box is focused, has words, a panel is
   * open, or `active`); then the tools and Send come in under it.
   */
  collapsible?: boolean;
  /** Keeps the tools in view (something is attached, a reply is being written). */
  active?: boolean;
}

export interface ComposerHandle {
  focus: () => void;
}

export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  { label, hint, value, onChangeText, onSend, sendLabel, replying, tools, attached, panel, onPanelClose, panelCloseLabel, panelTestID, note, draftLabel, foldedLabel, mentions, maxLength, canSend, onKeyPress, testID, sendTestID, replyingTestID, cancelTestID, avatar, above, link, quick, collapsible = false, active = false },
  ref,
) {
  const { colors } = useTheme();
  const reveal = useFieldReveal();
  const group = useFieldGroup();
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  // Where the keyboard is only expected (a page never told about it), the bar floats on that place and its section
  // keeps its whole room under it, so nothing is left empty when the keyboard goes unseen (owner, 2026-12-23).
  // Only a bar docked at the foot of its section floats; one inside a scrolling page is brought into view like any field.
  const docked = !useInKeyboardScroll();
  // It reaches the sides of its page or sheet and never past them: on small windows those side spaces are smaller.
  const bleed = Math.min(space.md, useSpacing().edge);
  if (docked) markBarField(box);
  const liftTop = useBarLift(box);
  const slot = useRef<ComponentRef<typeof View>>(null);
  const [slotBottom, setSlotBottom] = useState<number | null>(null);
  const measureSlot = () => (slot.current as unknown as { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null)?.measureInWindow?.((_x, y, _w, h) => Number.isFinite(y) && setSlotBottom(Math.round(y + h)));
  const floating = liftTop !== null && slotBottom !== null;
  // On a window too short even for the folded bar, it sits lower rather than above its section's top (`drop`).
  const [drop, setDrop] = useState(0);
  const lift = floating ? Math.max(0, slotBottom - (liftTop - parts.keyboard.dock) - drop) : 0;
  const [focused, setFocused] = useState(false);
  // The tools stay a moment after the box is left, so a tap on one of them (which takes the focus) still lands.
  const [lingering, setLingering] = useState(false);
  const linger = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (linger.current) clearTimeout(linger.current);
  }, []);
  const touchInput = !useInputKind().buttons;
  // A tap on a tool or Send keeps the box focused (every browser, rule 36): the keyboard doesn't drop and lift the
  // layout between the press and the release, so the tap always lands where it was aimed (Safari moved it away).
  const toolsRow = useRef<ComponentRef<typeof View>>(null);
  // Below the compact width the tools close up, so two fit beside Send before any wrap.
  const compactBar = useSpacing().compact;
  const quickRow = useRef<ComponentRef<typeof View>>(null);
  const labelRow = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const els = [toolsRow.current, quickRow.current] as unknown as Array<HTMLElement | null>;
    const keep = (e: Event) => e.preventDefault();
    for (const el of els) el?.addEventListener?.('mousedown', keep);
    return () => {
      for (const el of els) el?.removeEventListener?.('mousedown', keep);
    };
  });
  const [scrollY, setScrollY] = useState(0);
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus() }), []);
  const open = !!panel;
  // A field inside the panel (emoji and sticker search) has the keyboard up: the bar folds away (the box stays mounted,
  // hidden, keeping its words) and the panel keeps only its field and one row of matches, so the field always sits on
  // the keyboard (rule 23), at every text size and on short screens. Back or a match brings the bar again.
  const keyboardTop = useKeyboardTop();
  const panelSearch = open && keyboardTop !== null;
  // A panel takes the keyboard's place: the keyboard goes down as it opens.
  // When a panel opened (Safari can hand the focus back to the box as the panel opens; that is not a tap to type).
  const openedAt = useRef(0);
  useEffect(() => {
    if (!open) return;
    openedAt.current = Date.now();
    box.current?.blur();
    Keyboard.dismiss();
  }, [open]);
  // Esc closes the panel on computers and tablets with a keyboard, and only the panel: the sheet round the bar (which
  // closes on Esc's key-up) stays open.
  useEffect(() => {
    if (!open || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (e.type === 'keyup') onPanelClose?.();
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('keyup', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('keyup', key, true);
    };
  }, [open, onPanelClose]);
  const t = typography['body.primary'];
  const lineHeight = Math.round(t.fontSize * t.lineHeight);
  const ink = {
    fontFamily: fontFamilyFor(t.fontWeight),
    fontSize: t.fontSize,
    lineHeight,
    padding: 0,
    margin: 0,
    includeFontPadding: false,
    writingDirection: 'auto' as const,
  };
  const where = composerLabel(value);
  const spans = mentions ? mentionSpans(value, mentions) : [{ text: value }];
  // Speak instead of typing (rule "speak"): the words come into the box; sending is always the person's own tap.
  const speaking = useSpeakInto({ value, onChangeText, maxLength });
  const speakingNow = speaking.state !== 'off';
  const sendable = canSend ?? value.trim().length > 0;
  // At rest the bar is exactly its one resting line again, also when it keeps unsent words (owner, 2026-12-23:
  // "collapsing the keyboard should give the view that was in sight before keyboard being activated"): the words show
  // on that one line with the Draft note beside them, so the section above stands exactly where it stood. A tap opens
  // the bar again, with its tools and Send.
  const resting = !!collapsible && !focused && !lingering && !open && !active && !replying && !speakingNow;
  const started = !resting;
  const restingDraft = resting && value.trim().length > 0;
  // Never cut (owner's screenshot, 2026-12-23: the box cut at the top of the sheet): where a bar lifted over the keyboard's place is
  // taller than the room between its section's top and the keyboard, it folds what it can do without, the quick row first
  // and then the label above the words (`tight`), so the box, the tools and Send always show whole.
  const [tight, setTight] = useState<0 | 1 | 2>(0);
  const barRef = useRef<ComponentRef<typeof View>>(null);
  const folded = useRef({ quick: 0, label: 0 });
  const [barHeight, setBarHeight] = useState(0);
  useEffect(() => {
    // Only a bar lifted over the keyboard's place: it is laid over its section there, so the section's top can cut it.
    // (A bar in its own place is laid out by its sheet, which makes room for it.)
    if (!floating || Platform.OS !== 'web') {
      if (tight !== 0) setTight(0);
      if (drop !== 0) setDrop(0);
      return undefined;
    }
    const look = () => {
      const el = barRef.current as unknown as HTMLElement | null;
      if (!el?.getBoundingClientRect) return;
      const r = el.getBoundingClientRect();
      // The nearest edge that would cut it: its sheet's or section's top.
      const top = clipTop(el);
      const q = quickRow.current as unknown as HTMLElement | null;
      const l = labelRow.current as unknown as HTMLElement | null;
      if (tight < 1 && q?.getBoundingClientRect) folded.current.quick = q.getBoundingClientRect().height + C.gap;
      if (tight < 2 && l?.getBoundingClientRect) folded.current.label = l.getBoundingClientRect().height + space.xxs;
      const full = r.height + (tight >= 1 ? folded.current.quick : 0) + (tight >= 2 ? folded.current.label : 0);
      // Measured from where the bar would sit without `drop`. Opening out again needs a little more room than folding
      // did, so it never flickers between two sizes.
      const room = r.bottom - drop - top - space.xs;
      const spare = (level: 0 | 1 | 2) => (level < tight ? space.sm : 0);
      const next: 0 | 1 | 2 = full + spare(0) <= room ? 0 : full - folded.current.quick + spare(1) <= room ? 1 : 2;
      if (next !== tight) return setTight(next);
      const least = full - folded.current.quick - folded.current.label;
      const lower = next === 2 && least > room ? Math.ceil(least - room) : 0;
      if (Math.abs(lower - drop) > 1) setDrop(lower);
    };
    // Once the sheet and the bar have settled in their places (never mid-move), and once more after the longest move.
    const timers = [setTimeout(look, C.fitCheckMs), setTimeout(look, C.fitCheckMs + motion.maxShift)];
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floating, liftTop, slotBottom, barHeight, tight, drop]);
  // An open panel (emoji, stickers, GIFs) takes only the room its section has: where the box, the tools and the panel
  // together are taller (very large text, short screens), the panel gets shorter, never the box cut at the top.
  const [panelLess, setPanelLess] = useState(0);
  const tellSheet = useContext(SheetFootContext);
  useEffect(() => {
    tellSheet?.(open && touchInput);
    return () => tellSheet?.(false);
  }, [tellSheet, open, touchInput]);
  useEffect(() => {
    if (!open || panelSearch || !touchInput || Platform.OS !== 'web') {
      if (panelLess !== 0) setPanelLess(0);
      return undefined;
    }
    const look = () => {
      const el = barRef.current as unknown as HTMLElement | null;
      if (!el?.getBoundingClientRect) return;
      const top = clipTop(el);
      const r = el.getBoundingClientRect();
      const over = Math.ceil(Math.max(top + space.xs - r.top, r.bottom - clipBottom(el)));
      // Only ever shorter while it is open, so it settles once and never flickers.
      if (over > 1) setPanelLess((l) => l + over);
    };
    const timers = [setTimeout(look, C.fitCheckMs), setTimeout(look, C.fitCheckMs + motion.maxShift)];
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, panelSearch, touchInput, barHeight]);
  const showQuick = !!quick && focused && touchInput && !open && tight < 1;
  // The words are drawn by a mirror under a see-through box, so @mentions can be coloured while the caret, selection,
  // typing, pasting and the screen reader all stay the platform's own. A last empty line still counts for height.
  const mirrorText = value.endsWith('\n') ? `${value}​` : value;
  return (
    // The bar's place in its section: no height while the bar floats, so the section reaches its own foot.
    <View ref={slot} onLayout={measureSlot} style={floating ? { height: 0, zIndex: 1 } : undefined} testID={`${testID}-slot`}>
    <View
      ref={barRef}
      onLayout={(e) => setBarHeight(Math.round(e.nativeEvent.layout.height))}
      style={[{ gap: C.gap }, floating ? { position: 'absolute', left: -bleed, right: -bleed, bottom: lift, paddingHorizontal: bleed, paddingVertical: space.sm, backgroundColor: colors.background.card, borderTopWidth: 1, borderTopColor: colors.border.subtle } : null]}
      testID={`${testID}-bar`}
      {...({ dataSet: { part: 'composer', floatClear: 'yes', ...(floating ? { floating: 'true' } : {}) } } as object)}
    >
      {above}
      {link && !panelSearch ? <View style={{ paddingBottom: parts.linkPreview.writingGap }}>{link}</View> : null}
      {replying && !panelSearch ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }} testID={replyingTestID}>
          <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>
            {replying.lead}{' '}
            <Text variant="body.secondary" style={{ fontWeight: '600' }}>{`⁨${replying.name}⁩`}</Text>
            {' · '}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={replying.cancelLabel} onPress={replying.onCancel} hitSlop={space.md} testID={cancelTestID}>
            <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{replying.cancelLabel}</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={[{ flexDirection: 'row', alignItems: 'flex-end', gap: C.toolGap }, panelSearch ? { display: 'none' } : null]}>
      {avatar ? <View style={{ width: C.me, height: C.me, marginBottom: (lineHeight + C.paddingBlock * 2 - C.me) / 2 }}>{avatar}</View> : null}
      <Pressable
        accessible={false}
        onPress={() => box.current?.focus()}
        style={{
          flex: 1,
          minWidth: 0,
          borderRadius: C.radius,
          paddingHorizontal: C.paddingInline,
          paddingVertical: C.paddingBlock,
          backgroundColor: colors.background.secondary,
          borderWidth: focused ? 1 : 0,
          borderColor: colors.brand.text,
          gap: space.xxs,
        }}
      >
        {where === 'above' && !resting && tight < 2 ? <View ref={labelRow}><Text variant={C.label} tone="secondary" importantForAccessibility="no">{label}</Text></View> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <View style={{ flex: 1, minWidth: 0, maxHeight: lineHeight * (resting || (open && where === 'inside') ? 1 : C.maxLines), overflow: 'hidden' }}>
          <RNText
            aria-hidden
            importantForAccessibility="no-hide-descendants"
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            numberOfLines={where === 'inside' && (resting || open) ? 1 : undefined}
            style={[ink, { color: where === 'inside' ? colors.text.secondary : colors.text.primary, transform: [{ translateY: resting ? 0 : -scrollY }] }]}
          >
            {where === 'inside'
              ? label
              : spans.map((s, i) =>
                  s.handle ? (
                    <RNText key={i} style={{ color: colors.brand.text, fontWeight: '600' }}>{s.text}</RNText>
                  ) : (
                    <RNText key={i}>{s.text}</RNText>
                  ),
                )}
            {where === 'above' ? mirrorText.slice(value.length) : null}
          </RNText>
          <TextInput
            ref={box}
            accessibilityLabel={label}
            accessibilityHint={hint}
            value={value}
            onChangeText={(t) => { speaking.stop(); onChangeText(t); }}
            onKeyPress={onKeyPress}
            multiline
            maxLength={maxLength}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            scrollEnabled
            onScroll={(e) => setScrollY(scrollTopOf(e.nativeEvent))}
            onFocus={() => {
              setFocused(true);
              setLingering(false);
              if (linger.current) clearTimeout(linger.current);
              // Typing in the box is the way back from a panel.
              if (open && Date.now() - openedAt.current > C.toolsLingerMs / 3) onPanelClose?.();
              reveal.focus(box, group);
            }}
            onBlur={() => {
              setFocused(false);
              // The keyboard put away by the person folds the bar at once (owner, 2026-12-18); otherwise the tools
              // linger a moment so a tap on them still lands.
              const away = keyboardJustPutAway();
              setLingering(!away);
              // Screen readers hear that the bar folded with the keyboard; the words stay as a draft.
              if (away && foldedLabel) AccessibilityInfo.announceForAccessibility(foldedLabel);
              if (!away) linger.current = setTimeout(() => setLingering(false), C.toolsLingerMs);
              reveal.blur(box);
            }}
            selectionColor={colors.brand.text}
            cursorColor={colors.brand.text}
            textAlignVertical="top"
            style={[ink, { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, color: 'transparent', ...({ caretColor: colors.brand.text, outlineStyle: 'none', resize: 'none', scrollbarWidth: 'none' } as object) }]}
            testID={testID}
          />
        </View>
        {/* Unsent words kept at rest say so on the same line. */}
        {restingDraft && draftLabel && !note ? <Text variant="meta.footnote" tone="secondary" testID={`${testID}-draft`}>{draftLabel}</Text> : null}
        </View>
      </Pressable>
      </View>
      {attached}
      {showQuick ? <View ref={quickRow} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }} {...({ dataSet: { part: 'composer-quick' } } as object)}>{quick}</View> : null}
      {started && !panelSearch ? (
        <View ref={toolsRow} style={{ flexDirection: 'row', alignItems: 'center', gap: C.toolGap }}>
          {/* Very narrow screens (small phones, zoom, very large text): the tools wrap rather than slide under Send. */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: compactBar ? space.xxs : C.toolGap, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>{tools}<SpeakButton speaking={speaking} what={label} testID={`${testID}-speak`} /></View>
          <IconButton icon="send" accessibilityLabel={sendLabel} disabled={!sendable} color={sendable ? colors.brand.text : undefined} onPress={() => { speaking.stop(); onSend(); }} testID={sendTestID} />
        </View>
      ) : null}
      {started && !panelSearch ? <SpeakNote speaking={speaking} testID={`${testID}-speak-note`} /> : null}
      {note && !panelSearch ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
      {panel ? (
        <ComposerPanel less={panelLess} onClose={() => onPanelClose?.()} closeLabel={panelCloseLabel ?? sendLabel} testID={panelTestID ?? `${testID}-panel`}>
          {panel}
        </ComposerPanel>
      ) : null}
    </View>
    </View>
  );
});

/** The lowest top edge (web) of what clips this element and stays put: its sheet or section, never an area it scrolls in. */
function clipTop(el: HTMLElement): number {
  let top = 0;
  for (let n = el.parentElement; n; n = n.parentElement) {
    const o = getComputedStyle(n);
    if (/auto|scroll/.test(o.overflowY)) break;
    if (o.overflowY !== 'visible' || o.overflowX !== 'visible') top = Math.max(top, n.getBoundingClientRect().top);
  }
  return top;
}

/** The highest bottom edge (web) of what clips this element and stays put, the screen's own included. */
function clipBottom(el: HTMLElement): number {
  let bottom = window.innerHeight;
  for (let n = el.parentElement; n; n = n.parentElement) {
    const o = getComputedStyle(n);
    if (/auto|scroll/.test(o.overflowY)) return Infinity;
    if (o.overflowY !== 'visible' || o.overflowX !== 'visible') bottom = Math.min(bottom, n.getBoundingClientRect().bottom);
  }
  return bottom;
}

/**
 * How tall a panel is: the keyboard's height on touch screens (so switching never moves the bar), kept between
 * `panelMin` and `panelMaxShare` of the screen; `panelDesk` on computers; and only what it needs while a field inside
 * it has the keyboard up.
 */
export function composerPanelHeight(d: { touch: boolean; keyboardUp: boolean; keyboard: number; screen: number }): number | undefined {
  if (d.keyboardUp) return undefined;
  if (!d.touch) return C.panelDesk;
  return Math.round(Math.min(Math.max(d.keyboard, C.panelMin), Math.max(C.panelMin, d.screen * C.panelMaxShare)));
}

function ComposerPanel({ children, less, onClose, closeLabel, testID }: { children: ReactNode; less: number; onClose: () => void; closeLabel: string; testID: string }) {
  const { colors } = useTheme();
  const input = useInputKind();
  const keyboardTop = useKeyboardTop();
  const { height: screen } = useWindowDimensions();
  const touch = !input.buttons;
  const whole = composerPanelHeight({ touch, keyboardUp: keyboardTop !== null, keyboard: keyboardHeight(), screen });
  const height = whole === undefined || !touch ? whole : Math.max(Math.min(whole, C.panelLeast), whole - less);
  const drag = useRef(new Animated.Value(0)).current;
  const latest = useRef({ onClose, height, touch });
  latest.current = { onClose, height, touch };
  // A swipe down closes the panel (the one gesture setting for all of YuhShi); a short drag springs back.
  const pan = useMemo(() => {
    const back = () => Animated.timing(drag, { toValue: 0, ...move('small'), useNativeDriver: false }).start();
    const end = (_: unknown, g: PanResponderGestureState) => {
      if (gestureEnd({ delta: g.dy, velocity: g.vy, size: latest.current.height ?? C.panelMin }) === 'complete') {
        drag.setValue(0);
        latest.current.onClose();
      } else back();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => latest.current.touch && g.dy > 0 && gestureStarts(g.dy, g.dx),
      onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: end,
      onPanResponderTerminate: () => back(),
    });
  }, [drag]);
  // On computers the panel is a pop-up above the bar (owner, 2026-12-17, Facebook's), closed by its button or Esc.
  const pop = !touch
    ? { position: 'absolute' as const, bottom: '100%' as const, end: 0, width: '100%' as const, maxWidth: parts.picker.deskWidth, height: parts.picker.deskHeight, marginBottom: space.sm, padding: space.sm, borderRadius: parts.card.radius, borderWidth: 1, borderColor: colors.border.subtle, backgroundColor: colors.background.card, zIndex: 10, ...({ boxShadow: parts.picker.popShadow } as object) }
    : null;
  return (
    <Animated.View
      style={[{ height, maxHeight: height === undefined ? screen * C.panelMaxShare : undefined, transform: [{ translateY: drag }], overflow: 'hidden' }, pop]}
      {...pan.panHandlers}
      {...({ dataSet: { part: 'composer-panel' } } as object)}
      testID={testID}
    >
      {touch && keyboardTop !== null ? null : touch ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          style={{ height: C.panelGrip, alignItems: 'center', justifyContent: 'center' }}
          testID={`${testID}-close`}
        >
          <SheetHandleBar />
        </Pressable>
      ) : (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <IconButton icon="expand" accessibilityLabel={closeLabel} onPress={onClose} testID={`${testID}-close`} />
        </View>
      )}
      <View style={{ flex: 1, minHeight: 0 }}>{children}</View>
    </Animated.View>
  );
}

/** How far the box has scrolled: native gives contentOffset; a web text area's scroll event has only the element's scrollTop. */
function scrollTopOf(e: unknown): number {
  const n = e as { contentOffset?: { y?: number }; target?: { scrollTop?: number } } | undefined;
  return n?.contentOffset?.y ?? n?.target?.scrollTop ?? 0;
}
