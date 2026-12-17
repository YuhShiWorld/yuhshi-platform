/**
 * Emoji loading and Recent for the one Picker (`Picker.tsx`, owner 2026-12-17). The full emoji picker (owner, 2026-12-11: "Every single emoji ... should be available", in WhatsApp's groups,
 * "Applicable across all Applicable areas of Yuhshi"; "Phone's own emoji"). Used wherever people write to people:
 * comments and replies, YuhShi turns. The list (registers/emoji.v1.json) loads the first time the picker opens.
 *
 * Recent first, then the eight groups; a search that matches the start of words; one skin tone for the person. The
 * tone and the last emoji used are kept on the device. Search reads the person's own language's emoji words
 * (packages/i18n/emoji, owner: "It should work for 122 languages") and the English ones, so it works in every
 * language from its first day.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { KeyboardGroup, KeyboardScroll, Skeleton, Text, TextField, useKeyboardTop, useTheme } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { loadEmojiWords } from '@yuhshi/i18n/emoji-words';
import { useApp } from '../context';

type Emoji = typeof import('@yuhshi/registers/emoji');
type Tone = 0 | 1 | 2 | 3 | 4 | 5;

const C = parts.composer;
/** Rows of emoji shown at once; the rest scroll inside the picker. */
const ROWS = 5;
const TONE_HAND = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];
const RECENT_MAX = 30;

let loaded: Emoji | null = null;
let loading: Promise<Emoji> | null = null;
/** Starts loading the emoji list ahead of the first open (for example when an emoji button appears). */
export function loadEmoji(): Promise<Emoji> {
  if (loaded) return Promise.resolve(loaded);
  loading ??= import('@yuhshi/registers/emoji').then((m) => (loaded = m));
  return loading;
}

/** Keeps the emoji just used at the front of Recent. */
export function addRecent(list: readonly string[] | undefined, e: string, max = RECENT_MAX): string[] {
  return [e, ...(list ?? []).filter((x) => x !== e)].slice(0, max);
}
