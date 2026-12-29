/** The parts of making an ad (approved boards, 2026-12-08): the six steps, the choices as cards, and where the ad will show. */
import { Platform, Pressable, View } from 'react-native';
import { ads as R, type AdFormat, type AdPlace } from '@yuhshi/registers/ads';
import { borderWidth, iconSize, parts, space, touchTarget } from '@yuhshi/tokens';
import { PictureImage } from './Still';
import { useApp } from '../context';
import type { AdThing } from '@yuhshi/registers/ads';
import { Choice, Button, Icon, OnVideo, PassThroughScrims, Text, useCinema, useTheme } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { isolate } from '../text-breaks';
import { AdMark } from './AdSlot';
import { StillImage } from './Still';

const A = parts.ads;

/** The steps: done ones in green, the one you are on in Spirit, the ones still closed said as such. */
export function Steps<T extends string>({ label, steps, value, done, reach, onChange }: { label: string; steps: ReadonlyArray<{ value: T; label: string }>; value: T; /** How many are done. */ done: number; /** The last one that can be opened. */ reach: number; onChange: (v: T) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const height = parts.optionRow.chipMinHeight;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="ad-step">
      {steps.map((s, i) => {
        const on = s.value === value;
        const ready = i < done && !on;
        const shut = i > reach;
        return (
          <Pressable key={s.value} accessibilityRole="button" accessibilityLabel={ready ? w.t('ads.stepDone', { step: s.label }) : s.label} accessibilityState={{ selected: on, disabled: shut }} aria-pressed={on} aria-disabled={shut || undefined} disabled={shut} onPress={() => onChange(s.value)} hitSlop={Math.max(0, (touchTarget.min - height) / 2)} testID={`ad-step-${s.value}`}
            style={({ pressed }) => ({ minHeight: height, paddingHorizontal: parts.chip.paddingInline + space.xxs, borderRadius: parts.chip.radius, justifyContent: 'center', borderWidth: borderWidth.hairline, borderColor: on ? colors.brand.fill : ready ? 'transparent' : colors.border.subtle, backgroundColor: on ? colors.brand.fill : ready ? A.doneWash : pressed ? colors.background.secondary : colors.background.card })}>
            <Text variant="label.control" color={on ? colors.brand.onFill : ready ? colors.state.success.text : colors.text.secondary} style={{ fontWeight: '700' }}>{s.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One choice out of a few, each on a card of its own, A to Z in the reader's language. */
export function PickCards<T extends string>({ label, options, value, onChange, testID }: { label: string; options: ReadonlyArray<{ value: T; label: string; hint: string }>; value: T | null; onChange: (v: T) => void; testID: string }) {
  // Up to four short ones are one row with the chosen one's hint; more are one line that opens (owner, 2026-12-29: "Minimal things and make them easy to use").
  return <Choice<T> flush label={label} options={options} value={value} onChange={onChange} layout={options.length >= parts.choice.menuFrom ? 'menu' : 'auto'} testID={testID} />;
}

/** Where the ad will show, drawn in plain blocks: the place's own layout with the ad's box marked. */
export function PlacePreview({ place, format }: { place: AdPlace; format: AdFormat }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const block = { backgroundColor: colors.background.secondary, borderRadius: A.squareRadius, overflow: 'hidden' as const };
  const lines = (n: number) => (
    <View style={{ flex: 1, minWidth: 0, gap: space.sm, justifyContent: 'center' }}>
      {Array.from({ length: n }, (_, i) => <View key={i} style={{ ...block, height: space.sm, width: i === n - 1 && n > 1 ? '60%' : '90%' }} />)}
    </View>
  );
  const picture = (mine: boolean, ratio: number) => (
    <View style={{ ...block, width: '100%', aspectRatio: ratio, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="photo" size={iconSize.md} color={colors.text.muted} />
      {mine ? <View style={{ position: 'absolute', top: space.sm, start: space.sm }}><AdMark /></View> : null}
    </View>
  );
  const row = (mine: boolean, key: number) => (
    <View key={key} style={{ flexDirection: 'row', gap: space.md }}>
      <View style={{ width: A.square }}>{picture(false, 1)}</View>
      {mine ? <View style={{ flex: 1, minWidth: 0, gap: space.sm }}><AdMark />{lines(2)}</View> : lines(2)}
    </View>
  );
  const grid = (
    <View style={{ gap: space.sm }}>
      {[0, 1].map((r) => (
        <View key={r} style={{ flexDirection: 'row', gap: space.sm }}>
          {[0, 1].map((c) => <View key={c} style={{ flex: 1 }}>{picture(r === 0 && c === 1, 4 / 5)}</View>)}
        </View>
      ))}
    </View>
  );
  const beside = (
    <View style={{ gap: space.md }}>
      {[0, 1, 2].map((i) => row(i === 0, i))}
    </View>
  );
  const top = (
    <View style={{ gap: space.md }}>
      {picture(true, 16 / 9)}
      <View style={{ flexDirection: 'row' }}>{lines(3)}</View>
    </View>
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={w.t('ads.previewSaid', { place: w.t(`ads.place.${place}`), format: w.t(`ads.format.${format}`) })} style={{ maxWidth: A.previewMax, width: '100%' }} testID="ad-place-preview">
      <View aria-hidden>{format === 'listing' ? grid : format === 'glint' ? <View style={{ width: '50%', alignSelf: 'center' }}>{picture(true, 9 / 16)}</View> : format === 'search' || format === 'break' || format === 'mission' ? (place === 'hop' ? row(true, 0) : beside) : top}</View>
    </View>
  );
}

/** A sponsored YuhGlint as people will see it: the video's still, the mark, the words and its one button. */
export function GlintPreview({ video, picture = null, by, headline, words, open }: { video: string | null; picture?: string | null; by: string; headline: string; words: string; open: AdThing }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ width: '100%', maxWidth: A.glintPreview, aspectRatio: 9 / 16, alignSelf: 'center', borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: A.mark }} testID="ad-glint-preview">
        {video ? <StillImage id={video} cover /> : picture ? <PictureImage path={picture} /> : null}
          <Covered />
        <OnVideo><PassThroughScrims /><GlintWords by={by} headline={headline || w.t('ads.f.headline')} words={words || w.t('ads.f.words')} open={open} /></OnVideo>
      </View>
      <Text variant="meta.footnote" tone="secondary" align="center" testID="ad-cover-says">{w.t('ads.cover')}</Text>
    </View>
  );
}
/** What words and buttons cover on a full-screen ad, shaded (registers/ads.v1.json cover). */
function Covered() {
  const band = { position: 'absolute' as const, start: 0, end: 0, backgroundColor: A.footTint, borderColor: A.markLine, borderStyle: 'dashed' as const };
  return (
    <View pointerEvents="none" aria-hidden style={{ position: 'absolute', top: 0, start: 0, end: 0, bottom: 0 }} testID="ad-covered">
      <View style={{ ...band, top: 0, height: `${R.cover.top * 100}%`, borderBottomWidth: borderWidth.hairline }} />
      <View style={{ ...band, bottom: 0, height: `${R.cover.foot * 100}%`, borderTopWidth: borderWidth.hairline }} />
    </View>
  );
}
function GlintWords({ by, headline, words, open }: { by: string; headline: string; words: string; open: AdThing }) {
  const { w } = useApp();
  const cinema = useCinema();
  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View style={{ padding: space.md }}><AdMark /></View>
      <View style={{ gap: space.xxs, padding: space.md, paddingTop: space.xxl, ...(Platform.OS === 'web' ? { backgroundImage: A.footShade } : { backgroundColor: A.footTint }) }}>
        <Text variant="meta.footnote" color={cinema.ink} style={[{ fontWeight: '700' }, parts.rail.textShadow]}>{isolate(by)}</Text>
        <Text variant="body.primary" color={cinema.ink} style={[{ fontWeight: '700' }, parts.rail.textShadow]}>{headline}</Text>
        <Text variant="meta.footnote" color={cinema.ink} style={parts.rail.textShadow}>{words}</Text>
        <View style={{ alignItems: 'flex-start', paddingTop: space.xs }} pointerEvents="none" aria-hidden><Button size="sm" label={w.t(`ads.open.${open}` as WordKey)} onPress={() => undefined} /></View>
      </View>
    </View>
  );
}
