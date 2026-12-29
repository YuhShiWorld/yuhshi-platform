/**
 * Making a sound ring well (NOTICE): the part of it that rings, on a picture of the sound; ready choices; and every
 * other tool under More tools, so the first look stays small. Nothing is sent anywhere and the chosen file never changes.
 */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { notice, type NoticeGroup } from '@yuhshi/registers/notice';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Check, ChipTabs, Choice, Slider, Text, TextField, useTheme } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { useApp } from '../context';
import { applyTonePreset, beats, cutTo, joinSounds, renderTone, shape, soundsAlike, TONE_PRESETS, tonePresetOf, wav, wave, type ToneEdit, type TonePreset } from './edit';
import { hearBlob, stopTone } from './play';
import { chooseSound, Record } from './Record';
import { saveFile } from '../save/save-file';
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
  // What is being worked on: the chosen sound, or two joined into one. Undo goes back over both.
  type Now = { e: ToneEdit; sound: Float32Array[]; file: Blob | null };
  const [past, setPast] = useState<Now[]>([]);
  const [now, setNow] = useState<Now>({ e: draft.edit, sound: draft.sound, file: draft.file });
  const { e, sound } = now;
  const [side, setSide] = useState<'before' | 'after'>('before');
  /** What joining or saving did, said beside the button that was tapped. */
  const [said, setSaid] = useState<{ at: 'join' | 'take'; text: string } | null>(null);
  const joinSaid = (text: string) => setSaid({ at: 'join', text });
  const [joining, setJoining] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const seconds = sound[0]!.length / OWN.sampleRate;
  const bars = useMemo(() => wave(sound, BARS), [sound]);
  useEffect(() => stopTone, []);
  const go = (next: Now) => {
    stopTone();
    setSaid(null);
    setPast((p) => [...p, now].slice(-OWN.undo));
    setNow(next);
  };
  const set = (next: ToneEdit) => go({ ...now, e: next });
  /** Another file, or a name just spoken, before or after the part that rings. */
  const join = async (b: Blob) => {
    setJoining(true);
    const other = await readSound(b);
    setJoining(false);
    if (!other || other[0]!.length < OWN.minSeconds * OWN.sampleRate) return joinSaid(w.t('tones.badType'));
    const part = [sound[0]!.slice(Math.round(e.start * OWN.sampleRate), Math.round(e.end * OWN.sampleRate))];
    const add = [other[0]!.slice(0, OWN.maxSeconds * OWN.sampleRate)];
    const both = side === 'before' ? joinSounds(add, part, OWN.sampleRate) : joinSounds(part, add, OWN.sampleRate);
    const long = both[0]!.length / OWN.sampleRate;
    go({ e: { ...e, start: 0, end: Math.min(long, OWN.maxSeconds) }, sound: both, file: file(both) });
    joinSaid(w.t(long > OWN.maxSeconds ? 'tone.joinedLong' : 'tone.joined', { seconds: w.number(OWN.maxSeconds) }));
  };
  const make = () => renderTone(sound, OWN.sampleRate, e);
  const file = (s: Float32Array[]) => new Blob([wav(s, OWN.sampleRate)], { type: 'audio/wav' });
  const one = (v: number) => w.number(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const near = useMemo(() => {
    const mine = shape(sound.map((x) => x.subarray(Math.round(e.start * OWN.sampleRate), Math.round(e.end * OWN.sampleRate))));
    const s = others.find((o) => o.id !== draft.id && soundsAlike(o.shape, mine));
    const group = s && (Object.entries(choices).find(([, c]) => c?.own === s.id)?.[0] as NoticeGroup | undefined);
    return s && group ? { sound: s.name, group: w.t(`tones.group.${group}` as WordKey) } : null;
  }, [draft.id, sound, e.start, e.end, others, choices, w]);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    // One frame first, so the button shows that it works.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const made = make();
      const s: OwnSound = { id: draft.id ?? `snd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, owner: snap.me?.userId ?? '', name: name.trim() || w.t('tone.new'), seconds: made[0]!.length / OWN.sampleRate, at: Date.now(), edit: e, beats: beats(made, OWN.sampleRate), shape: shape(sound.map((x) => x.subarray(Math.round(e.start * OWN.sampleRate), Math.round(e.end * OWN.sampleRate)))), file: now.file, made: file(made) };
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
          <Text variant="label.control" aria-hidden>{w.t('tone.ready')}</Text>
          <ChipTabs wrap label={w.t('tone.ready')} tabs={TONE_PRESETS.map((p) => ({ value: p, label: w.t(`tone.preset.${p}`) }))} value={preset} onChange={(p: TonePreset | null) => p && set(applyTonePreset(e, p))} testID="tone-preset" />
        </View>
        <Slider label={w.t('tone.volume')} value={e.volume} min={0} max={200} step={5} centre={100} format={(v) => w.number(v / 100, { style: 'percent' })} onChange={(v) => set({ ...e, volume: v })} testID="tone-volume" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" variant="ghost" icon="undo" label={w.t('tone.undo')} disabled={!past.length} onPress={() => { stopTone(); setSaid(null); setNow(past.at(-1)!); setPast((p) => p.slice(0, -1)); }} testID="tone-undo" />
          <Button size="sm" variant="ghost" label={w.t('tone.again')} onPress={() => go({ e: draft.edit, sound: draft.sound, file: draft.file })} testID="tone-again" />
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
            <View style={{ gap: space.sm }} testID="tone-join">
              <Text variant="label.control" accessibilityRole="header">{w.t('tone.join')}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('tone.joinLine')}</Text>
              <Choice flush order={{ fixed: 'pairs' }} label={w.t('tone.join')} options={(['before', 'after'] as const).map((v) => ({ value: v, label: w.t(`tone.join.${v}`) }))} value={side} onChange={setSide} testID="tone-side" />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button size="sm" variant="secondary" icon="sound" label={w.t('tones.pick')} loading={joining} onPress={() => { stopTone(); void chooseSound(w).then((f) => f && ('problem' in f ? joinSaid(f.problem) : join(f.blob))); }} testID="tone-join-pick" />
                <Record label={w.t('tone.sayName')} onStart={() => (stopTone(), true)} onNote={joinSaid} onDone={(b) => void join(b)} testID="tone-join-record" />
              </View>
              {said?.at === 'join' ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="tone-said">{said.text}</Text> : null}
            </View>
            <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
              <Text variant="label.control" accessibilityRole="header">{w.t('tone.take')}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('tone.takeLine')}</Text>
              <Button size="sm" variant="secondary" icon="download" label={w.t('tone.takeSave')} onPress={() => {
                const url = URL.createObjectURL(file(make()));
                void saveFile({ url, name: `${(name.trim() || w.t('tone.new')).replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, ' ').trim() || 'YuhShi'}.wav` }).then((r) => setSaid({ at: 'take', text: w.t(r === 'started' ? 'tone.taken' : 'tone.notSaved') }));
                setTimeout(() => URL.revokeObjectURL(url), 60_000);
              }} testID="tone-take" />
              {said?.at === 'take' ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="tone-said">{said.text}</Text> : null}
            </View>
          </View>
        ) : null}
      </View>
    </AppSheet>
  );
}
