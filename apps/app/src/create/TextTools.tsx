/**
 * The text tool's panel (open build list B11), under the picture while the text tool is open. The picture itself is
 * where things are placed and typed (`TextLayer`); the panel only adds and styles:
 * - Add text (type straight onto the picture), Emoji and stickers (the one Picker), a Flag of any of the 248 places;
 * - for the chosen item: one Style button cycling plain, box, soft and outline; a row of colour dots; on a video,
 *   when it shows; and where there is no touch, Bigger, Smaller, Turn and Remove (rule "gestures").
 * Fixes on the way: no style chip is ever cut ("YuhS…"), and Add text is never shown switched off before typing.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { brand, parts, space } from '@yuhshi/tokens';

const P = parts.textOnPicture;
import { Button, Choice, Text, useInputKind, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Picker } from '../components/Picker';
import { placeOptions } from '../lists';
import type { TextItem } from './edits';
import { readyItem } from './item-pictures';
import { DayStudioButton, useDayStudio } from './DayStudio';
import { COLOURS, COLOUR_IDS, SIZE_MAX, SIZE_MIN, WHEN, clamp, lookOf, newItem, nextLook, timesFor, turnTo, whenOf, type When } from './text-layer';

export function TextPanel({
  edit,
  set,
  selected,
  onSelect,
  onEditing,
  video,
}: {
  edit: { texts: TextItem[]; dayFrame?: number | null };
  set: (p: { texts?: TextItem[]; dayFrame?: number | null }) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onEditing: (id: string | null) => void;
  /** On a video: where it is playing and how long the result is, for "when it shows". */
  video?: { now: number; length: number };
}) {
  const { w } = useApp();
  const input = useInputKind();
  const { colors } = useTheme();
  const [picking, setPicking] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  // YuhShi Day's frame and stickers, only while it is the Day where this person is (L37).
  const day = useDayStudio();
  const chosen = edit.texts.find((t) => t.id === selected) ?? null;
  const add = (fresh: TextItem) => {
    // Each new item takes the next free place down the middle, so a new one never lands on top of the last.
    const spots = [0.5, 0.32, 0.68, 0.18, 0.82];
    const t = { ...fresh, y: spots.find((y) => !edit.texts.some((x) => Math.abs(x.y - y) < 0.08)) ?? fresh.y };
    // A new item starts where the video is playing, for as long as the person had it showing last (all the way first).
    const timed = video && chosen ? { ...t, ...timesFor(whenOf(chosen), video.now, video.length) } : t;
    set({ texts: [...edit.texts, timed] });
    onSelect(t.id);
    if ((t.kind ?? 'text') === 'text') onEditing(t.id);
    void readyItem(t);
  };
  const change = (p: Partial<TextItem>) => chosen && set({ texts: edit.texts.map((t) => (t.id === chosen.id ? { ...t, ...p } : t)) });
  const look = chosen ? lookOf(chosen) : null;
  const words = chosen && (chosen.kind ?? 'text') === 'text';
  return (
    <View style={{ gap: space.md }} testID="text-tools">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" icon="text" label={w.t('editor.addText')} onPress={() => add(newItem('text'))} testID="editor-add-text" />
        <Button size="sm" variant="secondary" icon="sticker" label={w.t('editor.emojiStickers')} onPress={() => setPicking(true)} testID="editor-add-sticker" />
        <Button size="sm" variant="secondary" icon="world" label={w.t('editor.addFlag')} onPress={() => setFlagOpen(true)} testID="editor-add-flag" />
        {day ? <DayStudioButton year={day} frame={!!edit.dayFrame} onFrame={(on) => set({ dayFrame: on ? day : null })} onSticker={(code) => add(newItem('sticker', { code, size: 0.3 }))} /> : null}
      </View>
      {chosen && look ? (
        <View style={{ gap: space.md }} testID="text-tools-chosen">
          {words ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              {/* One button cycles the looks; its words say which look is on, so nothing is ever cut. */}
              <Button
                size="sm"
                variant="secondary"
                icon="text"
                label={w.t('editor.style', { look: w.t(`editor.look.${look.look}` as WordKey) })}
                accessibilityHint={w.t('editor.styleHint')}
                onPress={() => change({ look: nextLook(look.look) })}
                testID="editor-text-style"
              />
              <Button size="sm" variant="ghost" icon="edit" label={w.t('editor.typeHere')} onPress={() => onEditing(chosen.id)} testID="editor-text-type" />
            </View>
          ) : null}
          {words ? (
            <View accessibilityRole="radiogroup" accessibilityLabel={w.t('editor.colour')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID="editor-text-colours">
              {COLOUR_IDS.map((c) => {
                const on = look.colour === c;
                return (
                  <Pressable
                    key={c}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={w.t(`editor.colour.${c}` as WordKey)}
                    onPress={() => change({ colour: c })}
                    hitSlop={4}
                    style={{ width: P.dotHit, height: P.dotHit, borderRadius: P.dotHit / 2, alignItems: 'center', justifyContent: 'center', borderWidth: on ? P.dotRing : 0, borderColor: brand.spirit }}
                    testID={`editor-text-colour-${c}`}
                  >
                    <View style={{ width: P.dot, height: P.dot, borderRadius: P.dot / 2, backgroundColor: COLOURS[c], borderWidth: 1, borderColor: colors.border.control }} />
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {video ? (
            <Choice<When>
              order={{ fixed: 'scale' }}
              label={w.t('editor.when')}
              value={whenOf(chosen)}
              onChange={(v) => change({ from: undefined, to: undefined, ...timesFor(v, video.now, video.length) })}
              options={WHEN.map((v) => ({ value: v, label: w.t(`editor.when.${v}` as WordKey) }))}
              layout="menu"
              flush
              testID="editor-text-when"
            />
          ) : null}
          {input.buttons ? (
            // Where there is no touch, the pinch, the twist and the bin are buttons (rule "gestures").
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="editor-text-buttons">
              <Button size="sm" variant="secondary" label={w.t('editor.bigger')} onPress={() => change({ size: clamp(chosen.size * 1.1, SIZE_MIN, SIZE_MAX) })} testID="editor-text-bigger" />
              <Button size="sm" variant="secondary" label={w.t('editor.smaller')} onPress={() => change({ size: clamp(chosen.size / 1.1, SIZE_MIN, SIZE_MAX) })} testID="editor-text-smaller" />
              <Button size="sm" variant="secondary" icon="redo" label={w.t('editor.turn')} onPress={() => change({ angle: turnTo((chosen.angle ?? 0) + 15) })} testID="editor-text-turn" />
              <Button size="sm" variant="secondary" icon="delete" label={w.t('editor.removeItem')} onPress={() => { onSelect(null); set({ texts: edit.texts.filter((t) => t.id !== chosen.id) }); }} testID="editor-text-remove" />
            </View>
          ) : null}
        </View>
      ) : (
        <Text variant="meta.footnote" tone="secondary" testID="text-tools-hint">{w.t(input.buttons ? 'editor.textHintButtons' : 'editor.textHintTouch')}</Text>
      )}
      <AppSheet open={picking} title={w.t('editor.emojiStickers')} onClose={() => setPicking(false)} testID="editor-picker-sheet">
        <View style={{ height: P.pickerHeight }}>
          <Picker
            onEmoji={(e) => {
              setPicking(false);
              add(newItem('emoji', { text: e }));
            }}
            onSticker={(id) => {
              setPicking(false);
              add(newItem('sticker', { code: id }));
            }}
            testID="editor-picker"
          />
        </View>
      </AppSheet>
      <AppSheet open={flagOpen} title={w.t('editor.addFlag')} onClose={() => setFlagOpen(false)} testID="editor-flag-sheet">
        <Choice<string>
          label={w.t('editor.flagOf')}
          value=""
          onChange={(code) => {
            setFlagOpen(false);
            add(newItem('flag', { code }));
          }}
          options={placeOptions(w, w.lang)}
          layout="menu"
          search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }}
          flush
          testID="editor-flag"
        />
      </AppSheet>
    </View>
  );
}
