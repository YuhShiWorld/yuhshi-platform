/**
 * Making a sound ring well (NOTICE): the part of it that rings, on a picture of the sound; ready choices; and every
 * other tool under More tools, so the first look stays small. Nothing is sent anywhere and the chosen file never changes.
 */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { notice, type NoticeGroup } from '@yuhshi/registers/notice';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Slider, Text, TextField, useTheme } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { useApp } from '../context';
import { applyTonePreset, beats, cutTo, renderTone, shape, soundsAlike, TONE_PRESETS, tonePresetOf, wav, wave, type ToneEdit, type TonePreset } from './edit';
import { hearBlob, stopTone } from './play';
import { keepSound, type Choices, type OwnSound } from './store';

const OWN = notice.sounds.own;
const BARS = 56;
export type Draft = { id: string | null; name: string; file: Blob | null; sound: Float32Array[]; edit: ToneEdit };

/** Reads any usual sound file at one rate, in one channel: a ring needs no more, and it takes half the space. */
export async function readSound(b: Blob): Promise<Float32Array[] | null> {
  try {
    const ctx = new OfflineAudioContext(1, 1, OWN.sampleRate);
    const buf = await ctx.decodeAudioData(await b.arrayBuffer());
    const n = Math.min(buf.length, OWN.pickSeconds * OWN.sampleRate);
    const all = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
    return [Float32Array.from({ length: n }, (_, i) => all.reduce((s, x) => s + x[i]!, 0) / all.length)];
  } catch {
    return null;
  }
}

/** The picture of the sound, with the part that rings in colour. */
export function Wave({ of, from, to, label }: { of: number[]; from: number; to: number; label: string }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ height: parts.tone.wave, flexDirection: 'row', alignItems: 'center', gap: parts.tone.gap }} testID="tone-wave">
      {of.map((v, i) => {
        const inside = (i + 0.5) / of.length >= from && (i + 0.5) / of.length <= to;
        return <View key={i} style={{ flex: 1, height: `${Math.max(4, Math.round(v * 100))}%`, borderRadius: radius.full, backgroundColor: inside ? colors.brand.fill : colors.border.control }} />;
      })}
    </View>
  );
}

export function ToneEditor({ draft, others, choices, onClose, onSaved }: { draft: Draft; others: OwnSound[]; choices: Choices; onClose: () => void; onSaved: (s: OwnSound) => void }) {
  const { w, lite, snap } = useApp();
  const [name, setName] = useState(draft.name);
  const [past, setPast] = useState<ToneEdit[]>([]);
  const [e, setE] = useState(draft.edit);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const seconds = draft.sound[0]!.length / OWN.sampleRate;
  const bars = useMemo(() => wave(draft.sound, BARS), [draft.sound]);
  useEffect(() => stopTone, []);
  const set = (next: ToneEdit) => {
    stopTone();
    setPast((p) => [...p, e].slice(-OWN.undo));
    setE(next);
  };
  const make = () => renderTone(draft.sound, OWN.sampleRate, e);
  const file = (s: Float32Array[]) => new Blob([wav(s, OWN.sampleRate)], { type: 'audio/wav' });
  const one = (v: number) => w.number(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const near = useMemo(() => {
    const mine = shape(draft.sound.map((x) => x.subarray(Math.round(e.start * OWN.sampleRate), Math.round(e.end * OWN.sampleRate))));
    const s = others.find((o) => o.id !== draft.id && soundsAlike(o.shape, mine));
    const group = s && (Object.entries(choices).find(([, c]) => c?.own === s.id)?.[0] as NoticeGroup | undefined);
    return s && group ? { sound: s.name, group: w.t(`tones.group.${group}` as WordKey) } : null;
  }, [draft, e.start, e.end, others, choices, w]);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    // One frame first, so the button shows that it works.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const made = make();
      const s: OwnSound = { id: draft.id ?? `snd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, owner: snap.me?.userId ?? '', name: name.trim() || w.t('tone.new'), seconds: made[0]!.length / OWN.sampleRate, at: Date.now(), edit: e, beats: beats(made, OWN.sampleRate), shape: shape(draft.sound.map((x) => x.subarray(Math.round(e.start * OWN.sampleRate), Math.round(e.end * OWN.sampleRate)))), file: draft.file, made: file(made) };
      if (await keepSound(s, lite)) return onSaved(s);
      setProblem(w.t('tone.notSaved'));
    } catch {
      setProblem(w.t('tone.notSaved'));
    } finally {
      setBusy(false);
    }
  };
  const level = (k: 'bass' | 'middle' | 'treble') => <Slider key={k} label={w.t(`tone.${k}`)} value={e[k]} min={-12} max={12} step={1} centre={0} format={(v) => w.number(v, { signDisplay: 'exceptZero' })} onChange={(v) => set({ ...e, [k]: v })} testID={`tone-${k}`} />;
  const tick = (k: 'fadeIn' | 'fadeOut' | 'rising' | 'even' | 'silence' | 'noise', word: WordKey) => <Check key={k} flush label={w.t(word)} checked={e[k]} onChange={(on) => set({ ...e, [k]: on })} testID={`tone-${k}`} />;
  const preset = tonePresetOf(e);
  return (
    <AppSheet
      open
      title={w.t('tone.edit')}
      onClose={onClose}
      testID="tone-editor"
      footer={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button variant="secondary" icon="play" label={w.t('tone.play')} onPress={() => { const s = make(); hearBlob(file(s), e.vibrate ? beats(s, OWN.sampleRate) : undefined); }} testID="tone-play" />
          <Button label={w.t('tone.save')} loading={busy} onPress={() => void save()} testID="tone-save" />
        </View>
      }
    >
      <View style={{ gap: space.lg, paddingBottom: space.md }}>
        {problem ? <Banner tone="warning" icon="storage" message={problem} testID="tone-problem" /> : null}
        {near ? <Banner tone="info" icon="sound" message={w.t('tones.alike', near)} testID="tone-alike" /> : null}
        <View style={{ gap: space.sm }}>
          <Wave of={bars} from={e.start / seconds} to={e.end / seconds} label={w.t('tone.wave', { start: one(e.start), end: one(e.end) })} />
          <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="tone-length">{w.t('tone.length', { seconds: one(e.end - e.start) })}</Text>
        </View>
        <Slider label={w.t('tone.start')} value={e.start} min={0} max={Math.max(OWN.minSeconds, seconds)} step={0.1} format={one} onChange={(v) => set(cutTo(e, 'start', v, seconds))} testID="tone-start" />
        <Slider label={w.t('tone.end')} value={e.end} min={0} max={Math.max(OWN.minSeconds, seconds)} step={0.1} format={one} onChange={(v) => set(cutTo(e, 'end', v, seconds))} testID="tone-end" />
        <View style={{ gap: space.sm }}>
          <Text variant="label.control">{w.t('tone.ready')}</Text>
          <View accessibilityRole="toolbar" accessibilityLabel={w.t('tone.ready')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {TONE_PRESETS.map((p: TonePreset) => <Button key={p} size="sm" variant="secondary" selected={preset === p} label={w.t(`tone.preset.${p}`)} onPress={() => set(applyTonePreset(e, p))} testID={`tone-preset-${p}`} />)}
          </View>
        </View>
        <Slider label={w.t('tone.volume')} value={e.volume} min={0} max={200} step={5} centre={100} format={(v) => w.number(v / 100, { style: 'percent' })} onChange={(v) => set({ ...e, volume: v })} testID="tone-volume" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" variant="ghost" icon="undo" label={w.t('tone.undo')} disabled={!past.length} onPress={() => { stopTone(); setE(past.at(-1)!); setPast((p) => p.slice(0, -1)); }} testID="tone-undo" />
          <Button size="sm" variant="ghost" label={w.t('tone.again')} onPress={() => set(draft.edit)} testID="tone-again" />
          <Button size="sm" variant="ghost" icon="settings" label={w.t('tone.more')} selected={more} onPress={() => setMore(!more)} testID="tone-more" />
        </View>
        {more ? (
          <View style={{ gap: space.lg }} testID="tone-tools">
            <TextField label={w.t('tone.name')} value={name} onChangeText={(t: string) => setName(t.slice(0, 40))} maxLength={40} testID="tone-name" />
            <View>
              {tick('fadeIn', 'tone.fadeIn')}
              {tick('fadeOut', 'tone.fadeOut')}
              {tick('rising', 'tone.rising')}
              {tick('even', 'tone.even')}
              {tick('silence', 'tone.silence')}
              {tick('noise', 'tone.noise')}
              <Check flush label={w.t('tone.vibration')} checked={e.vibrate} onChange={(vibrate) => set({ ...e, vibrate })} testID="tone-vibrate" />
            </View>
            {level('bass')}
            {level('middle')}
            {level('treble')}
            <Slider label={w.t('tone.speed')} value={e.speed} min={50} max={200} step={5} centre={100} format={(v) => `${w.number(v / 100)}×`} onChange={(v) => set({ ...e, speed: v })} testID="tone-speed" />
            <Choice flush order={{ fixed: 'amounts' }} label={w.t('tone.repeat')} options={notice.sounds.repeats.map((n) => ({ value: String(n), label: w.t(`tone.repeat.${n}` as WordKey) }))} value={String(e.repeat)} onChange={(v) => set({ ...e, repeat: Number(v) as ToneEdit['repeat'] })} testID="tone-repeat" />
          </View>
        ) : null}
      </View>
    </AppSheet>
  );
}
