/**
 * Settings › Notifications › Sounds (NOTICE; registers/notice.v1.json sounds): what rings for each group. Everything
 * starts with the device's own sound; YuhShi's sounds, vibration, silence and sounds of your own are one tap away, and
 * the last ten that rang are here to be changed. All of it stays on this device.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { kindsOf, notice, NOTICE_GROUPS, TONE_SETS, toneSet, YUHSHI_SOUNDS, type NoticeGroup, type Tone, type ToneKey, type ToneSet, type YuhShiSound } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, MenuGroup, Row, Skeleton, Text, type IconName } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { beats, louder, newTone, renderTone, wav } from '../tones/edit';
import { hearTone, mayPlay, stopTone } from '../tones/play';
import { chooseSound, Record } from '../tones/Record';
import { choiceFor, keepChoices, keepFavourites, keepPeople, keepSound, listSounds, mostSounds, readChoices, readDiary, readFavourites, readPeople, removeSound, soundsSupported, type Choice as Pick, type Choices, type OwnSound, type PersonChoice, type Rang } from '../tones/store';
import { RoomTest, type Help } from '../tones/RoomTest';
import { readSound, ToneEditor, type Draft } from '../tones/ToneEditor';
import { tellTones } from '../tones/tell';
import type { KeptPerson } from './KeepUps';

const OWN = notice.sounds.own;
const ICONS: Record<NoticeGroup, IconName> = { calls: 'video', live: 'live', messages: 'yuh-chat', 'keep-ups': 'mutual-yes', events: 'events', groups: 'yuh-space', orders: 'market', support: 'yuh-support', safety: 'safety', own: 'profile', business: 'yuh-business' };
/** A ready set as choices: what it doesn't name rings with the device's own sound again, and no kind keeps one of its own. */
const fromSet = (s: ToneSet): Choices => Object.fromEntries(Object.entries(toneSet(s)).map(([g, tone]) => [g, { tone }])) as Choices;
const same = (a: Choices, b: Choices) => {
  const plain = (c: Choices) => JSON.stringify(Object.entries(c).filter(([k, x]) => k.startsWith('kind:') || x?.tone !== 'device').map(([k, x]) => [k, x?.tone, x?.own ?? null]).sort());
  return plain(a) === plain(b);
};
const ours = (v: string): v is YuhShiSound => (YUHSHI_SOUNDS as readonly string[]).includes(v);

export function Sounds() {
  const { w, session, snap, lite, platform } = useApp();
  const me = snap.me?.userId ?? '';
  const [sounds, setSounds] = useState<OwnSound[] | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [diary, setDiary] = useState<Rang[]>([]);
  const [group, setGroup] = useState<NoticeGroup | null>(null);
  /** One kind of notice inside the group, and the list of them. */
  const [kind, setKind] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const [sets, setSets] = useState(false);
  const [favourites, setFavourites] = useState<string[]>([]);
  /** What rang before everything was changed in one tap. */
  const [before, setBefore] = useState<{ choices: Choices; people: Record<string, PersonChoice> } | null>(null);
  // One person's calls (point 23), and who can be chosen.
  const [people, setPeople] = useState<Record<string, PersonChoice>>({});
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const [callers, setCallers] = useState<KeptPerson[] | 'reading' | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Being tested from the next room: how everything was when it opened, and whether something was changed there. */
  const [room, setRoom] = useState<{ choices: Choices; people: Record<string, PersonChoice>; sound: OwnSound | undefined; changed: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  // Gone only once the first tap is over: the browser allows sounds the moment a finger comes down, and a list that moved
  // up right then lost the tap.
  const [blocked, setBlocked] = useState(() => platform.kind === 'web' && !mayPlay());
  useEffect(() => {
    if (!blocked || typeof document === 'undefined') return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const over = () => (t = setTimeout(() => mayPlay() && setBlocked(false), 400));
    const ends = ['click', 'keyup'] as const;
    // On the way down: a row or button keeps its own click to itself.
    ends.forEach((x) => document.addEventListener(x, over, true));
    return () => (ends.forEach((x) => document.removeEventListener(x, over, true)), clearTimeout(t));
  }, [blocked]);
  const own = soundsSupported();
  const load = useCallback(async () => {
    const [s, c, d, p, f] = await Promise.all([listSounds(me).catch(() => []), readChoices(me), readDiary(me), readPeople(me), readFavourites(me)]);
    setFavourites(f);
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
  /** Everything at once, with one tap to put it back. */
  const changeAll = (next: Choices, said: string) => {
    setBefore({ choices, people });
    change(next, said);
  };
  const putBack = () => {
    if (!before) return;
    setPeople(before.people);
    void keepPeople(me, before.people);
    change(before.choices, w.t('tones.putBackDone'));
    setBefore(null);
  };
  const key: ToneKey | null = kind ? `kind:${kind}` : group;
  const changePerson = (id: string, c: PersonChoice | null) => {
    const { [id]: _was, ...rest } = people;
    const next = c ? { ...rest, [id]: c } : rest;
    setPeople(next);
    void keepPeople(me, next);
  };
  const choose = (v: string, aloud = true) => {
    const c: Pick = v.startsWith('own:') ? { tone: 'own', own: v.slice(4) } : { tone: v as Tone };
    if (person) changePerson(person.id, v === 'others' ? null : { ...c, name: person.name });
    else if (key) {
      const { [key]: _was, ...rest } = choices;
      setBefore(null);
      change(v === 'others' ? rest : { ...rest, [key]: c });
    }
    if (v === 'others' || !aloud) return stopTone();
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
  const roomFor = () => {
    stopTone();
    setNote(full ? w.t('tones.full', { most: mostSounds(lite) }) : null);
    return !full;
  };
  const pick = async () => {
    if (!roomFor()) return;
    const f = await chooseSound(w);
    if (!f) return;
    if ('problem' in f) return setNote(f.problem);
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
    setBefore(null);
    const next = await removeSound(me, s.id);
    await load();
    change(next, w.t('tones.removed'));
  };
  const picked = person ? people[person.id] : key ? choices[key] : undefined;
  const value = picked?.tone === 'own' ? `own:${picked.own}` : (picked?.tone ?? (person || kind ? 'others' : 'device'));
  const mine = picked?.tone === 'own' ? sounds?.find((s) => s.id === picked.own) : undefined;
  const mayLike = ours(value) || !!mine;
  const liked = favourites.includes(value);
  // From the next room: what really rings here, also where a kind or a person follows its group.
  const rings: Pick = picked ?? (person ? choiceFor(choices, 'calls') : group ? choiceFor(choices, group, kind) : { tone: 'device' });
  const ringing = rings.tone === 'own' ? sounds?.find((s) => s.id === rings.own) : undefined;
  // A test alert rings with the group's sound: it can stand for the device's own only where the group has it too.
  const testable = rings.tone === 'device' ? choiceFor(choices, person ? 'calls' : (group ?? 'messages')).tone === 'device' : ours(rings.tone) || !!ringing;
  const best = notice.sounds.room.furthest[0] as YuhShiSound;
  const stronger = ringing ? louder(ringing.file ? ringing.edit : { ...newTone(ringing.seconds), volume: ringing.edit.volume, middle: ringing.edit.middle }) : null;
  const changed = () => setRoom((r) => r && { ...r, changed: true });
  const roomBack = () => {
    if (!room) return;
    setPeople(room.people);
    void keepPeople(me, room.people);
    change(room.choices);
    if (room.sound) void keepSound(room.sound, lite).then(load);
    setRoom({ ...room, changed: false });
  };
  const help: Help | null = ringing && stronger ? {
    label: w.t('room.louder', { sound: ringing.name }),
    done: w.t('room.louderDone', { sound: ringing.name }),
    go: async () => {
      const sound = await readSound(ringing.file ?? ringing.made);
      if (!sound) return false;
      const made = renderTone(sound, OWN.sampleRate, stronger);
      if (!(await keepSound({ ...ringing, seconds: made[0]!.length / OWN.sampleRate, edit: stronger, beats: beats(made, OWN.sampleRate), made: new Blob([wav(made, OWN.sampleRate)], { type: 'audio/wav' }) }, lite).catch(() => false))) return false;
      await load();
      changed();
      return true;
    },
  } : rings.tone !== best ? {
    label: w.t('room.use', { sound: w.t(`tones.${best}`) }),
    done: w.t('room.useDone', { sound: w.t(`tones.${best}`) }),
    go: async () => {
      choose(best, false);
      changed();
      return true;
    },
  } : null;
  const like = () => {
    const next = liked ? favourites.filter((f) => f !== value) : [...favourites, value];
    setFavourites(next);
    void keepFavourites(me, next);
  };
  const isFavourite = (v: string) => favourites.includes(v);
  const oursAll = YUHSHI_SOUNDS.map((t) => ({ value: t as string, label: w.t(`tones.${t}`) }));
  const mineAll = (sounds ?? []).map((s) => ({ value: `own:${s.id}`, label: s.name }));
  const kindWord = (k: string) => w.t(`notifications.setting.${k}` as WordKey);
  const groupWord = group ? w.t(`tones.group.${group}` as WordKey) : '';
  const setNow = TONE_SETS.find((s) => same(choices, fromSet(s))) ?? null;
  const say = note ? (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="tones-note">{note}</Text>
      {before ? <Button size="sm" variant="ghost" icon="undo" label={w.t('tones.putBack')} onPress={putBack} testID="tones-put-back" /> : null}
    </View>
  ) : null;
  const add = own ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      <Button size="sm" variant="secondary" icon="sound" label={w.t('tones.pick')} loading={reading} onPress={() => void pick()} testID="tones-pick" />
      <Record label={w.t('tones.record')} onStart={roomFor} onNote={setNote} onDone={(b) => void open(b, w.t('tone.new'))} testID="tones-record" />
    </View>
  ) : <Text variant="body.secondary" tone="secondary" testID="tones-phone">{w.t('tones.phoneSoon')}</Text>;
  return (
    <Page testID="sounds">
      <Section>
        <Padded>
          <View style={{ gap: space.sm, paddingVertical: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.t('tones.intro')}</Text>
            {platform.kind === 'web' ? <Text variant="meta.footnote" tone="secondary" testID="tones-web">{w.t('tones.web')}</Text> : null}
            {blocked ? <Banner tone="info" icon="sound" message={w.t('tones.blocked')} testID="tones-blocked" /> : null}
            {!group && !person && !sets ? say : null}
          </View>
        </Padded>
        {sounds === null ? null : <Row icon="sound" title={w.t('tones.sets')} detail={setNow ? w.t(`tones.set.${setNow}`) : w.t('tones.setsLine')} onPress={() => { setNote(null); setBefore(null); setSets(true); }} testID="tones-sets" />}
        {sounds === null ? <Skeleton shape="list" /> : NOTICE_GROUPS.map((g) => <Row key={g} icon={ICONS[g]} title={w.t(`tones.group.${g}` as WordKey)} detail={kindsOf(g).some((k) => choices[`kind:${k}`]) ? w.t('tones.andOthers', { sound: nameOf(choices[g]) }) : nameOf(choices[g])} onPress={() => { setNote(null); setBefore(null); setGroup(g); }} testID={`tones-${g}`} />)}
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
        {diary.length ? diary.map((d, i) => <Row key={`${d.at}-${i}`} icon={ICONS[d.group]} title={nameOf(d)} detail={`${d.kind ? kindWord(d.kind) : w.t(`tones.group.${d.group}` as WordKey)} · ${w.date(new Date(d.at).toISOString(), { dateStyle: 'medium', timeStyle: 'short' })}`} accessibilityHint={w.t('tones.diaryChange')} onPress={() => { setNote(null); setBefore(null); setGroup(d.group); setKind(d.kind ?? null); }} testID={`tones-rang-${i}`} />) : <Padded><Text variant="body.secondary" tone="secondary" style={{ paddingVertical: space.md }} testID="tones-diary-none">{w.t('tones.diaryNone')}</Text></Padded>}
      </Section>
      <Padded><Button variant="ghost" size="sm" label={w.t('tones.reset')} onPress={() => { setPeople({}); void keepPeople(me, {}); changeAll({}, w.t('tones.resetDone')); }} testID="tones-reset" /></Padded>

      <AppSheet open={(group !== null || person !== null) && !draft && !room && !(inside && !kind)} title={person ? w.t('tones.personRings', { name: person.name }) : kind ? w.t('tones.choose', { group: kindWord(kind) }) : group ? w.t('tones.choose', { group: w.t(`tones.group.${group}` as WordKey) }) : ''} onClose={() => { stopTone(); setNote(null); if (kind && inside) return setKind(null); setKind(null); setGroup(null); setPerson(null); }} testID="tones-sheet" footer={kind || person ? undefined : <Button fullWidth variant="secondary" label={w.t('tones.useAll')} onPress={() => { changeAll(Object.fromEntries(NOTICE_GROUPS.map((g) => [g, picked ?? { tone: 'device' }])), w.t('tones.usedAll')); }} testID="tones-use-all" />}>
        <View style={{ gap: space.lg, paddingBottom: space.md }}>
          {say}
          {favourites.length ? <Text variant="label.control" aria-hidden>{w.t('tones.favourites')}</Text> : null}
          {favourites.length ? <Choice flush layout="full" label={w.t('tones.favourites')} options={[...oursAll, ...mineAll].filter((o) => isFavourite(o.value))} value={value} onChange={(v) => choose(v)} testID="tones-favourites" /> : null}
          <Choice flush layout="full" order={{ fixed: 'scale' }} label={w.t('tones.basic')} options={[...(person || kind ? [{ value: 'others', label: person ? w.t('tones.asOthers') : w.t('tones.asGroup', { group: groupWord }) }] : []), ...(['device', 'vibrate', 'silent'] as const).map((t) => ({ value: t as string, label: w.t(`tones.${t}`) }))]} value={value} onChange={(v) => choose(v)} testID="tones-basic" />
          {mayLike ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon={liked ? 'close' : 'add'} label={w.t(liked ? 'tones.unlike' : 'tones.like', { sound: nameOf(picked) })} onPress={like} testID="tones-like" /></View> : null}
          {testable ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="sound" label={w.t('room.open')} onPress={() => { stopTone(); setNote(null); setRoom({ choices, people, sound: ringing, changed: false }); }} testID="room-open" /></View> : null}
          {mineAll.some((o) => !isFavourite(o.value)) ? <Text variant="label.control" aria-hidden>{w.t('tones.yours')}</Text> : null}
          {mineAll.some((o) => !isFavourite(o.value)) ? <Choice flush layout="full" label={w.t('tones.yours')} options={mineAll.filter((o) => !isFavourite(o.value))} value={value} onChange={(v) => choose(v)} testID="tones-mine" /> : null}
          {mine ? <Button size="sm" variant="secondary" icon="edit" label={w.t('tones.edit', { sound: mine.name })} onPress={() => void edit(mine)} testID="tones-edit" /> : null}
          {add}
          {oursAll.some((o) => !isFavourite(o.value)) ? <Text variant="label.control" aria-hidden>{w.t('tones.yuhshi')}</Text> : null}
          {oursAll.some((o) => !isFavourite(o.value)) ? <Choice flush layout="full" label={w.t('tones.yuhshi')} options={oursAll.filter((o) => !isFavourite(o.value))} value={value} onChange={(v) => choose(v)} testID="tones-ours" /> : null}
          {group && !kind && kindsOf(group).length ? <Row icon="settings" title={w.t('tones.inside')} detail={w.t('tones.insideLine')} onPress={() => { stopTone(); setNote(null); setBefore(null); setInside(true); }} testID="tones-inside" /> : null}
        </View>
      </AppSheet>
      <AppSheet open={inside && group !== null && !kind && !draft} title={w.t('tones.insideOf', { group: groupWord })} onClose={() => setInside(false)} testID="tones-kinds">
        <MenuGroup>
          {(group ? kindsOf(group) : []).map((k) => <Row key={k} title={kindWord(k)} detail={choices[`kind:${k}`] ? nameOf(choices[`kind:${k}`]) : w.t('tones.asGroup', { group: groupWord })} onPress={() => setKind(k)} testID={`tones-kind-${k}`} />)}
        </MenuGroup>
      </AppSheet>
      <AppSheet open={sets} title={w.t('tones.sets')} onClose={() => { stopTone(); setSets(false); }} testID="tones-sets-sheet">
        <View style={{ gap: space.lg, paddingBottom: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('tones.setsWhat')}</Text>
          <Choice flush layout="list" label={w.t('tones.sets')} options={TONE_SETS.map((s) => ({ value: s, label: w.t(`tones.set.${s}`), hint: w.t(`tones.setHint.${s}`) }))} value={setNow} onChange={(s) => { setSets(false); changeAll(fromSet(s), w.t('tones.setDone', { set: w.t(`tones.set.${s}`) })); void hearTone(me, choiceFor(fromSet(s), 'messages')); }} testID="tones-set" />
        </View>
      </AppSheet>
      {room && (group || person) ? <RoomTest owner={me} choice={rings} name={nameOf(rings)} group={person ? 'calls' : (group ?? 'calls')} help={help} onBack={room.changed ? roomBack : null} onClose={() => { stopTone(); setRoom(null); }} /> : null}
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
            const next = key ? { ...choices, [key]: { tone: 'own' as const, own: s.id } } : choices;
            void load().then(() => change(next, w.t('tone.saved')));
          }}
        />
      ) : null}
    </Page>
  );
}
