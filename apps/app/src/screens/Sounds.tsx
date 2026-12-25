/**
 * Settings › Notifications › Sounds (NOTICE; registers/notice.v1.json sounds): what rings for each group. Everything
 * starts with the device's own sound; YuhShi's sounds, vibration, silence and sounds of your own are one tap away, and
 * the last ten that rang are here to be changed. All of it stays on this device.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import type { WordKey } from '@yuhshi/i18n';
import { acceptFor, media, pickedOk } from '@yuhshi/registers/media';
import { notice, NOTICE_GROUPS, YUHSHI_SOUNDS, type NoticeGroup, type Tone } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Row, Skeleton, Text, type IconName } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { mayStart } from '../permissions';
import { pickSoundFile } from '../pick-file';
import { newTone } from '../tones/edit';
import { hearTone, mayPlay, stopTone } from '../tones/play';
import { keepChoices, keepPeople, listSounds, mostSounds, readChoices, readDiary, readPeople, removeSound, soundsSupported, type Choice as Pick, type Choices, type OwnSound, type PersonChoice, type Rang } from '../tones/store';
import { readSound, ToneEditor, type Draft } from '../tones/ToneEditor';
import { tellTones } from '../tones/tell';
import type { KeptPerson } from './KeepUps';

const OWN = notice.sounds.own;
const ICONS: Record<NoticeGroup, IconName> = { calls: 'video', live: 'live', messages: 'yuh-chat', 'keep-ups': 'mutual-yes', events: 'events', groups: 'yuh-space', orders: 'market', support: 'yuh-support', safety: 'safety', own: 'profile', business: 'yuh-business' };
const FILE = media.kinds.audioFile;

export function Sounds() {
  const { w, session, snap, lite, platform } = useApp();
  const me = snap.me?.userId ?? '';
  const [sounds, setSounds] = useState<OwnSound[] | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [diary, setDiary] = useState<Rang[]>([]);
  const [group, setGroup] = useState<NoticeGroup | null>(null);
  // One person's calls (point 23), and who can be chosen.
  const [people, setPeople] = useState<Record<string, PersonChoice>>({});
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const [callers, setCallers] = useState<KeptPerson[] | 'reading' | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const own = soundsSupported();
  const load = useCallback(async () => {
    const [s, c, d, p] = await Promise.all([listSounds(me).catch(() => []), readChoices(me), readDiary(me), readPeople(me)]);
    setPeople(p);
    setSounds(s);
    setChoices(c);
    setDiary(d);
  }, [me]);
  useEffect(() => {
    void load();
    return stopTone;
  }, [load]);
  const nameOf = (c: Pick | undefined) => {
    if (c?.tone === 'own') return sounds?.find((s) => s.id === c.own)?.name ?? w.t('tones.device');
    return w.t(`tones.${c?.tone ?? 'device'}` as WordKey);
  };
  const change = (next: Choices, said: string | null = null) => {
    setChoices(next);
    setNote(said);
    void keepChoices(me, next);
    void tellTones(session, next);
  };
  const changePerson = (id: string, c: PersonChoice | null) => {
    const { [id]: _was, ...rest } = people;
    const next = c ? { ...rest, [id]: c } : rest;
    setPeople(next);
    void keepPeople(me, next);
  };
  const choose = (v: string) => {
    const c: Pick = v.startsWith('own:') ? { tone: 'own', own: v.slice(4) } : { tone: v as Tone };
    if (person) changePerson(person.id, v === 'others' ? null : { ...c, name: person.name });
    else if (group) change({ ...choices, [group]: c });
    if (v === 'others') return stopTone();
    // Heard at once, as it will ring; the device's own sound is the device's to play.
    if (c.tone === 'device') stopTone();
    else void hearTone(me, c);
  };
  const open = async (blob: Blob, name: string) => {
    setReading(true);
    const sound = await readSound(blob);
    setReading(false);
    if (!sound) return setNote(w.t('tones.badType'));
    const seconds = sound[0]!.length / OWN.sampleRate;
    if (seconds < OWN.minSeconds) return setNote(w.t('tone.short', { seconds: w.number(OWN.minSeconds) }));
    setDraft({ id: null, name: name.replace(/\.[^.]+$/, '').slice(0, 40), file: blob, sound, edit: newTone(seconds) });
  };
  const full = (sounds?.length ?? 0) >= mostSounds(lite);
  const room = () => {
    stopTone();
    setNote(full ? w.t('tones.full', { most: mostSounds(lite) }) : null);
    return !full;
  };
  const pick = async () => {
    if (!room()) return;
    const f = await pickSoundFile(acceptFor('audioFile'));
    if (!f) return;
    if (!pickedOk('audioFile', f)) return setNote(w.t('tones.badType'));
    if (f.size > FILE.pickedMaxBytes) return setNote(w.t('tones.tooBig'));
    await open(f.blob, f.name ?? w.t('tone.new'));
  };
  const edit = async (s: OwnSound) => {
    stopTone();
    setReading(true);
    const sound = await readSound(s.file ?? s.made);
    setReading(false);
    // The chosen file wasn't kept: the finished sound is edited instead, from the start.
    if (sound) setDraft({ id: s.id, name: s.name, file: s.file, sound, edit: s.file ? s.edit : newTone(sound[0]!.length / OWN.sampleRate) });
  };
  const remove = async (s: OwnSound) => {
    stopTone();
    const next = await removeSound(me, s.id);
    await load();
    change(next, w.t('tones.removed'));
  };
  const picked = person ? people[person.id] : group ? choices[group] : undefined;
  const value = picked?.tone === 'own' ? `own:${picked.own}` : (picked?.tone ?? (person ? 'others' : 'device'));
  const mine = picked?.tone === 'own' ? sounds?.find((s) => s.id === picked.own) : undefined;
  const say = note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="tones-note">{note}</Text> : null;
  const add = own ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      <Button size="sm" variant="secondary" icon="sound" label={w.t('tones.pick')} loading={reading} onPress={() => void pick()} testID="tones-pick" />
      <Record onStart={room} onNote={setNote} onDone={(b) => void open(b, w.t('tone.new'))} />
    </View>
  ) : <Text variant="body.secondary" tone="secondary" testID="tones-phone">{w.t('tones.phoneSoon')}</Text>;
  return (
    <Page testID="sounds">
      <Section>
        <Padded>
          <View style={{ gap: space.sm, paddingVertical: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.t('tones.intro')}</Text>
            {platform.kind === 'web' ? <Text variant="meta.footnote" tone="secondary" testID="tones-web">{w.t('tones.web')}</Text> : null}
            {platform.kind === 'web' && !mayPlay() ? <Banner tone="info" icon="sound" message={w.t('tones.blocked')} testID="tones-blocked" /> : null}
            {!group && !person ? say : null}
          </View>
        </Padded>
        {sounds === null ? <Skeleton shape="list" /> : NOTICE_GROUPS.map((g) => <Row key={g} icon={ICONS[g]} title={w.t(`tones.group.${g}` as WordKey)} detail={nameOf(choices[g])} onPress={() => { setNote(null); setGroup(g); }} testID={`tones-${g}`} />)}
      </Section>
      <Section title={w.t('tones.people')}>
        <Padded><Text variant="body.secondary" tone="secondary" style={{ paddingVertical: space.sm }}>{w.t('tones.peopleLine')}</Text></Padded>
        {Object.entries(people).sort(([, a], [, b]) => a.name.localeCompare(b.name, w.lang)).map(([id, c]) => <Row key={id} icon="call" title={c.name} detail={nameOf(c)} onPress={() => { setNote(null); setPerson({ id, name: c.name }); }} testID={`tones-person-${id}`} />)}
        <Row icon="add" title={w.t('tones.addPerson')} action onPress={() => { setCallers('reading'); void session.api.get<{ people: KeptPerson[] }>('/v1/go/people').then((r) => (r.ok ? setCallers(r.data.people) : (setCallers(null), setNote(w.t('notifications.needsConnection'))))); }} testID="tones-add-person" />
      </Section>
      <AppSheet open={callers !== null} title={w.t('tones.addPerson')} onClose={() => setCallers(null)} testID="tones-people">
        {callers === 'reading' ? <Skeleton shape="list" /> : callers?.length === 0 ? <Text variant="body.secondary" tone="secondary">{w.t('create.live.nobodyMutual')}</Text> : null}
        {(callers === 'reading' ? [] : (callers ?? [])).map((p) => {
          const name = p.displayName ?? (p.username ? `@${p.username}` : w.t('video.someone'));
          return <Row key={p.userId} icon="call" title={name} onPress={() => { setCallers(null); setPerson({ id: p.userId, name }); }} testID={`tones-pick-${p.userId}`} />;
        })}
      </AppSheet>
      <Section title={w.t('tones.yours')}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {own && sounds?.length === 0 ? <Text variant="body.secondary" tone="secondary">{w.t('tones.none')}</Text> : null}
            {add}
            <Text variant="meta.footnote" tone="secondary">{w.t('tones.stays')}</Text>
          </View>
        </Padded>
        {sounds?.map((s) => (
          <Row
            key={s.id}
            icon="audio"
            title={s.name}
            detail={w.t('tone.length', { seconds: w.number(s.seconds, { maximumFractionDigits: 1 }) })}
            action
            onPress={() => void edit(s)}
            accessibilityHint={w.t('tones.edit', { sound: s.name })}
            trailing={<Button size="sm" variant="ghost" icon="delete" label={w.t('market.remove')} accessibilityLabel={w.t('tones.remove', { sound: s.name })} onPress={() => void remove(s)} testID={`tones-remove-${s.id}`} />}
            testID={`tones-own-${s.id}`}
          />
        ))}
      </Section>
      <Section title={w.t('tones.diary')}>
        {diary.length ? diary.map((d, i) => <Row key={`${d.at}-${i}`} icon={ICONS[d.group]} title={nameOf(d)} detail={`${w.t(`tones.group.${d.group}` as WordKey)} · ${w.date(new Date(d.at).toISOString(), { dateStyle: 'medium', timeStyle: 'short' })}`} accessibilityHint={w.t('tones.diaryChange')} onPress={() => { setNote(null); setGroup(d.group); }} testID={`tones-rang-${i}`} />) : <Padded><Text variant="body.secondary" tone="secondary" style={{ paddingVertical: space.md }} testID="tones-diary-none">{w.t('tones.diaryNone')}</Text></Padded>}
      </Section>
      <Padded><Button variant="ghost" size="sm" label={w.t('tones.reset')} onPress={() => { setPeople({}); void keepPeople(me, {}); change({}, w.t('edits.saved')); }} testID="tones-reset" /></Padded>

      <AppSheet open={(group !== null || person !== null) && !draft} title={person ? w.t('tones.personRings', { name: person.name }) : group ? w.t('tones.choose', { group: w.t(`tones.group.${group}` as WordKey) }) : ''} onClose={() => { stopTone(); setGroup(null); setPerson(null); setNote(null); }} testID="tones-sheet" footer={<Button fullWidth variant="secondary" label={w.t('tones.useAll')} onPress={() => { change(Object.fromEntries(NOTICE_GROUPS.map((g) => [g, picked ?? { tone: 'device' }])), w.t('tones.usedAll')); }} testID="tones-use-all" />}>
        <View style={{ gap: space.lg, paddingBottom: space.md }}>
          {say}
          <Choice flush layout="full" order={{ fixed: 'scale' }} label={w.t('tones.basic')} options={[...(person ? [{ value: 'others', label: w.t('tones.asOthers') }] : []), ...(['device', 'vibrate', 'silent'] as const).map((t) => ({ value: t as string, label: w.t(`tones.${t}`) }))]} value={value} onChange={choose} testID="tones-basic" />
          {sounds?.length ? <Text variant="label.control" aria-hidden>{w.t('tones.yours')}</Text> : null}
          {sounds?.length ? <Choice flush layout="full" label={w.t('tones.yours')} options={sounds.map((s) => ({ value: `own:${s.id}`, label: s.name }))} value={value} onChange={choose} testID="tones-mine" /> : null}
          {mine ? <Button size="sm" variant="secondary" icon="edit" label={w.t('tones.edit', { sound: mine.name })} onPress={() => void edit(mine)} testID="tones-edit" /> : null}
          {add}
          <Text variant="label.control" aria-hidden>{w.t('tones.yuhshi')}</Text>
          <Choice flush layout="full" label={w.t('tones.yuhshi')} options={YUHSHI_SOUNDS.map((t) => ({ value: t as string, label: w.t(`tones.${t}`) }))} value={value} onChange={choose} testID="tones-ours" />
        </View>
      </AppSheet>
      {draft ? (
        <ToneEditor
          draft={draft}
          others={sounds ?? []}
          choices={choices}
          onClose={() => setDraft(null)}
          onSaved={(s) => {
            setDraft(null);
            // Made for the group that was open: it rings there from now on.
            if (person) changePerson(person.id, { tone: 'own', own: s.id, name: person.name });
            const next = group ? { ...choices, [group]: { tone: 'own' as const, own: s.id } } : choices;
            void load().then(() => change(next, w.t('tone.saved')));
          }}
        />
      ) : null}
    </Page>
  );
}

/** Records a sound with the microphone, on only while it records (rule "permissions"). */
function Record({ onStart, onNote, onDone }: { onStart: () => boolean; onNote: (n: string) => void; onDone: (b: Blob) => void }) {
  const { w } = useApp();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 200);
  const on = state.isRecording;
  const start = async () => {
    if (!onStart()) return;
    try {
      if (!(await mayStart('voice')) || !(await requestRecordingPermissionsAsync()).granted) return onNote(w.t('tones.cantRecord'));
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      onNote(w.t('tones.cantRecord'));
    }
  };
  const stop = useCallback(async () => {
    await recorder.stop().catch(() => undefined);
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    if (recorder.uri) onDone(await (await fetch(recorder.uri)).blob());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder]);
  const long = on && state.durationMillis >= OWN.maxSeconds * 1000;
  useEffect(() => {
    if (long) void stop();
  }, [long, stop]);
  return <Button size="sm" variant="secondary" selected={on} icon="audio" label={w.t(on ? 'tones.recording' : 'tones.record')} onPress={() => void (on ? stop() : start())} testID="tones-record" />;
}
