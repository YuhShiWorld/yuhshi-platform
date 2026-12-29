/**
 * Settings › Notifications › Keep ups (Keep up settings, improvements 7 and 12, LOCKED; build session M1): everything
 * you keep up with and what you hear from each, your own start for new Keep ups, and one change for many at once, with
 * Undo. Works offline through the outbox; the people in it are never told anything.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { edits } from '@yuhshi/registers/edits';
import { findMatches } from '@yuhshi/registers/find';
import { applyPreset, isPaused, keepUp, presetOf, type KeepUpPreset, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { compareLabels } from '@yuhshi/registers/menu-order';
import { applyThing, isThing, push as P, startSetting, STARTS, thingPreset, thingPresets, thingStart, type PushPrefs, type ThingTarget } from '@yuhshi/registers/push';
import { topicKey, topicName } from '@yuhshi/registers/topics';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Check, Choice, EmptyState, Flag, Icon, KEEP_UP_ALERT_ICONS, KeyboardGroup, Row, Skeleton, Text, TextField, threadHue, useTheme } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { LetterNote } from '../components/LetterNote';
import { onKeepUpSettings, openKeepUpSettings, setKnown, settingOf } from '../components/KeepUp';
import { startThing, thingChoiceWords } from '../components/ThingAlerts';
import { TopicPicker } from '../components/Topics';
import { UndoBar, useUndo } from '../components/Undo';
import { placeOptions } from '../lists';
import { THING_ICONS, thingName, type Thing } from '../things';
import { useApp } from '../context';
import { downloadsSupported } from '../downloads';
import { roundUpOfflineOn } from '../round-up-offline';
import type { KeptPerson } from './KeepUps';
import type { Navigate } from './Shell';
import { needChoice } from '../needs';

const SEARCH_FROM = 10;
type Entry = { key: string; target: 'person' | ThingTarget; id: string; name: string; also: string | null };

export function KeepUpsAll({ nav }: { nav: Navigate }) {
  const { w, session, snap, prefs, setPrefs, lite } = useApp();
  const me = snap.me?.userId ?? '';
  const [people, setPeople] = useState<KeptPerson[] | null>(null);
  const [things, setThings] = useState<Thing[]>([]);
  const [kind, setKind] = useState<'all' | 'person' | ThingTarget>('all');
  const [saver, setSaver] = useState<boolean | null>(null);
  const [week, setWeek] = useState<PushPrefs['week'] | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [changing, setChanging] = useState(false);
  const [adding, setAdding] = useState<ThingTarget | null>(null);
  const [blog, setBlog] = useState<{ id: string; name: string }[] | 'offline' | null>(null);
  const { colors } = useTheme();
  const [, again] = useState(0);
  const undo = useUndo(edits.deleting.undoSeconds);
  useEffect(() => onKeepUpSettings(() => again((n) => n + 1)), []);
  const load = useCallback(async () => {
    const [k, s, p, t] = await Promise.all([
      session.api.get<{ keepingUpWith: KeptPerson[] }>('/v1/me/keep-up'),
      session.api.get<{ settings: { target: string; targetId: string; setting: KeepUpSetting }[] }>('/v1/me/keep-up-settings'),
      session.api.get<{ prefs: PushPrefs }>('/v1/me/push'),
      session.api.get<{ things: Thing[] }>('/v1/me/keep-up-things'),
    ]);
    if (s.ok) for (const x of s.data.settings) if (x.target === 'person' || isThing(x.target)) setKnown(x.target, x.targetId, x.setting);
    if (t.ok) setThings(t.data.things ?? []);
    if (p.ok) {
      setSaver(p.data.prefs.saverRoundUps);
      setWeek(p.data.prefs.week ?? 'off');
    }
    if (k.ok && s.ok) setPeople(k.data.keepingUpWith);
    setFailed(!(k.ok && s.ok));
  }, [session]);
  useEffect(() => void load(), [load]);

  const nameOf = useCallback((p: KeptPerson) => p.displayName ?? (p.username ? `@${p.username}` : w.t('video.someone')), [w]);
  // People and everything else in one list, each by its key.
  const entries = useMemo<Entry[]>(() => [
    ...(people ?? []).map((p): Entry => ({ key: p.userId, target: 'person', id: p.userId, name: nameOf(p), also: p.username })),
    ...things.map((t): Entry => ({ key: `${t.target}:${t.id}`, target: t.target, id: t.id, name: thingName(w, t), also: null })),
  ].sort((a, b) => compareLabels(a.name, b.name, w.lang)), [people, things, nameOf, w]);
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const kinds = [...new Set(entries.map((e) => e.target))];
  const at = kind !== 'all' && kinds.includes(kind) ? kind : 'all';
  const ofKind = at === 'all' ? entries : entries.filter((e) => e.target === at);
  const shown = query.trim() ? findMatches(ofKind, query, { name: (e) => e.name, also: (e) => [e.also] }) : ofKind;
  const mine = (key: string) => { const e = byKey.get(key)!; return settingOf(e.target, e.id) ?? (e.target === 'person' ? startSetting(prefs.keepUpStart) : thingStart(e.target)); };
  const said = (e: Entry) => {
    const s = mine(e.key);
    if (isPaused(s, new Date())) return w.t('keepUpSettings.pausedUntil', { date: w.date(s.pausedUntil!, { dateStyle: 'medium' }) });
    if (e.target === 'person') return w.t(`keepUpAlerts.${presetOf('person', s)}` as WordKey);
    return `${w.t(`things.one.${e.target}` as WordKey)} · ${w.t(thingChoiceWords(e.target, thingPreset(e.target, s)).name)}`;
  };
  // For many at once: only the choices that mean something for every one of them.
  const forAll = STARTS.filter((p) => [...(picked ?? [])].every((k) => { const t = byKey.get(k)?.target; return !t || t === 'person' || thingPresets(t).includes(p); }));

  const setPush = async (x: Partial<PushPrefs>) => {
    const r = await session.api.post<{ prefs: PushPrefs }>('/v1/me/push/prefs', x);
    setNote(r.ok ? null : r.kind === 'offline' ? w.t('search.findMeOffline') : (r.message ?? w.t('common.somethingWrong')));
    return r.ok;
  };
  const chooseStart = async (p: KeepUpPreset) => {
    const was = prefs.keepUpStart;
    setPrefs({ keepUpStart: p === 'essentials' ? undefined : p });
    if (!(await setPush({ start: p === 'essentials' ? null : p }))) setPrefs({ keepUpStart: was });
  };

  /** One change for everyone picked: seen at once, sent once Undo has passed. */
  const change = (words: string, to: (s: KeepUpSetting, target: Entry['target']) => KeepUpSetting) => {
    const ids = [...(picked ?? [])];
    const was = new Map(ids.map((id) => [id, mine(id)]));
    const who = new Map(ids.map((id) => [id, byKey.get(id)!]));
    const next = new Map(ids.map((id) => [id, to(was.get(id)!, who.get(id)!.target)]));
    const put = (m: Map<string, KeepUpSetting>) => m.forEach((s, id) => setKnown(who.get(id)!.target, who.get(id)!.id, s));
    put(next);
    setChanging(false);
    setPicked(null);
    undo.offer(words, () => next.forEach((setting, id) => void session.queue('keep_up.settings_set', me, { target: who.get(id)!.target, targetId: who.get(id)!.id, setting }, 'essential')), () => put(was));
  };
  const until = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const pick = (id: string, on: boolean) => setPicked((l) => { const n = new Set(l ?? []); if (on) n.add(id); else n.delete(id); return n; });
  const every = shown.length > 0 && shown.every((p) => picked?.has(p.key));
  const bar = picked ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingVertical: space.sm }}>
      <Button size="sm" variant="secondary" label={w.t(every ? 'keepAll.none' : 'keepAll.every')} onPress={() => setPicked(new Set(every ? [] : shown.map((p) => p.key)))} testID="keep-all-every" />
      <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setPicked(null)} testID="keep-all-cancel" />
      {picked.size ? <Button size="sm" label={w.t('keepAll.change')} onPress={() => setChanging(true)} testID="keep-all-change-top" /> : null}
    </View>
  ) : null;

  const openEntry = (e: Entry) => {
    const person = people?.find((x) => x.userId === e.id);
    const thing = things.find((x) => x.target === e.target && x.id === e.id);
    openKeepUpSettings({
      target: e.target, targetId: e.id, name: e.name,
      hide: () => (thing ? setThings((l) => l.filter((x) => x !== thing)) : setPeople((l) => l?.filter((x) => x.userId !== e.id) ?? null)),
      restore: () => person && setPeople((l) => [...(l ?? []), person]),
    });
  };
  /** A new one: kept at once, in the list, and what to hear from it opens, as with people. */
  const start = (t: Thing) => {
    setAdding(null);
    if (!things.some((x) => x.target === t.target && x.id === t.id)) {
      startThing(session, me, t.target, t.id);
      setThings((l) => [...l, t]);
    }
    openKeepUpSettings({ target: t.target, targetId: t.id, name: thingName(w, t), hide: () => setThings((l) => l.filter((x) => !(x.target === t.target && x.id === t.id))), restore: () => undefined });
  };

  return (
    <Page testID="keep-ups-all">
      <Section title={w.t('keepAll.new')}>
        <Padded>
          <View style={{ gap: space.sm, paddingVertical: space.md }}>
            <Text variant="label.control" aria-hidden>{w.t('keepAll.start')}</Text>
            <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t('keepAll.start')} options={STARTS.map((p) => ({ value: p, label: w.t(`keepUpAlerts.${p}` as WordKey) }))} value={prefs.keepUpStart ?? 'essentials'} onChange={(p) => void chooseStart(p as KeepUpPreset)} testID="keep-all-start" />
            <Text variant="meta.footnote" tone="secondary">{w.t(`keepUpAlerts.hint.${prefs.keepUpStart ?? 'essentials'}` as WordKey)}</Text>
          </View>
        </Padded>
        {saver === null ? null : <Check label={w.t('keepAll.saver')} hint={w.t('keepAll.saverHint')} checked={saver} onChange={(on) => { setSaver(on); void setPush({ saverRoundUps: on }).then((ok) => ok || setSaver(!on)); }} testID="keep-all-saver" />}
        {downloadsSupported() ? <Check label={w.t('keepAll.offline')} hint={w.t('keepAll.offlineHint')} checked={roundUpOfflineOn({ choice: prefs.roundUpOffline, saver: prefs.videoQuality === 'data-saver', lite })} onChange={(roundUpOffline) => setPrefs({ roundUpOffline })} testID="keep-all-ready" /> : null}
        {week === null ? null : (
          <Padded>
            <View style={{ gap: space.sm, paddingVertical: space.md }}>
              <Text variant="label.control" aria-hidden>{w.t('week.choice')}</Text>
              <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t('week.choice')} options={P.week.places.map((x) => ({ value: x, label: w.t(`week.${x}` as WordKey) }))} value={week} onChange={(x) => { const was = week; setWeek(x as PushPrefs['week']); void setPush({ week: x as PushPrefs['week'] }).then((ok) => ok || setWeek(was)); }} testID="keep-all-week" />
              <Text variant="meta.footnote" tone="secondary">{w.t('week.hint')}</Text>
              {week === 'letter' ? <LetterNote /> : null}
            </View>
          </Padded>
        )}
        {note ? <Padded><Text variant="meta.footnote" accessibilityLiveRegion="polite" style={{ paddingVertical: space.sm }} testID="keep-all-note">{note}</Text></Padded> : null}
      </Section>
      {people === null ? (
        failed ? <Padded><Banner tone="info" icon="offline" message={w.t('search.findMeOffline')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="keep-all-offline" /></Padded> : <Section title={w.t('keepAll.people')}><Skeleton shape="list" rows={5} /></Section>
      ) : !entries.length ? (
        <EmptyState kind="first-use" icon="mutual-yes" title={w.t('keepAll.nobodyTitle')} body={w.t('keepAll.nobodyBody')} action={{ label: w.t('keepAll.find'), onPress: () => nav.switchTo('discover') }} testID="keep-all-nobody" />
      ) : (
        <KeyboardGroup style={{ gap: parts.page.sectionGap }}>
          {kinds.length > 1 ? (
            <Padded>
              <View style={{ gap: space.xs }}>
                <Text variant="label.control" aria-hidden>{w.t('things.kind')}</Text>
                <Choice flush layout="menu" first={['all']} label={w.t('things.kind')} value={at} options={['all' as const, ...kinds].map((k) => ({ value: k, label: w.t(`things.kind.${k}` as WordKey) }))} onChange={(k) => { setKind(k); setPicked((l) => l && new Set()); }} testID="keep-all-kind" />
              </View>
            </Padded>
          ) : null}
          {entries.length > SEARCH_FROM ? <Padded><TextField label={w.t('keepAll.search')} value={query} onChangeText={setQuery} testID="keep-all-search" /></Padded> : null}
          <Section title={w.t(kinds.some((k) => k !== 'person') ? 'things.all' : 'keepAll.people')} hint={w.t('keepAll.hint')}>
            <Padded>
              {bar ?? (entries.length > 1 ? <View style={{ flexDirection: 'row', paddingVertical: space.sm }}><Button size="sm" variant="secondary" icon="check" label={w.t(kinds.some((k) => k !== 'person') ? 'things.many' : 'keepAll.many')} onPress={() => setPicked(new Set())} testID="keep-all-many" /></View> : null)}
              <UndoBar state={undo} testID="keep-all-undo" />
            </Padded>
            {!shown.length ? <Padded><Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" style={{ paddingVertical: space.md }} testID="keep-all-no-match">{w.t('chat.noMatch')}</Text></Padded> : null}
            {shown.map((p) => (
              <Row
                key={p.key}
                leading={p.target === 'person' ? <PersonDoor person={{ userId: p.id }} name={p.name} inside><Avatar name={p.name} hue={threadHue(p.id)} size={parts.chat.face} /></PersonDoor> : <View style={{ width: parts.chat.face, alignItems: 'center' }}><Icon name={THING_ICONS[p.target]} size={iconSize.md} color={colors.text.secondary} /></View>}
                title={p.name}
                detail={said(p)}
                {...(picked ? { checked: picked.has(p.key) } : { accessibilityHint: w.t('keepAll.open') })}
                onPress={() => (picked ? pick(p.key, !picked.has(p.key)) : openEntry(p))}
                testID={`keep-all-${p.key}`}
              />
            ))}
            {/* A long list: Undo is also here, where the change was just made. */}
            {!picked && shown.length > SEARCH_FROM ? <Padded><View style={{ paddingVertical: undo.pending ? space.sm : 0 }}><UndoBar state={undo} testID="keep-all-undo-end" /></View></Padded> : null}
            {picked ? <Padded><View style={{ paddingVertical: space.md }}><Button fullWidth label={w.t('keepAll.change')} needs={[needChoice(w, picked.size)]} onPress={() => setChanging(true)} testID="keep-all-change" /></View></Padded> : null}
          </Section>
        </KeyboardGroup>
      )}
      {people === null ? null : (
        <Section title={w.t('things.more')} hint={w.t('things.moreHint')}>
          <Row icon={THING_ICONS.place} title={w.t('things.add.place')} onPress={() => setAdding('place')} testID="keep-all-add-place" />
          <Row icon={THING_ICONS['blog-topic']} title={w.t('things.add.blog')} onPress={() => { setAdding('blog-topic'); void session.api.get<{ topics: { id: string; name: string }[] }>('/v1/me/keep-up-things/blog-topics').then((r) => setBlog(r.ok ? r.data.topics : 'offline')); }} testID="keep-all-add-blog" />
          <Row icon={THING_ICONS.topic} title={w.t('things.add.topic')} onPress={() => setAdding('topic')} testID="keep-all-add-topic" />
        </Section>
      )}
      <AppSheet open={adding === 'topic'} title={w.t('things.add.topic')} onClose={() => setAdding(null)} testID="keep-all-topic-sheet">
        <TopicPicker value={null} onChange={(t) => t && start({ target: 'topic', id: topicKey(t), name: topicName(t) })} testID="keep-all-topic" />
      </AppSheet>
      <AppSheet open={adding === 'place'} title={w.t('things.add.place')} onClose={() => setAdding(null)} testID="keep-all-place-sheet">
        <PlaceList onChoose={(c) => start({ target: 'place', id: c, name: null })} />
      </AppSheet>
      <AppSheet open={adding === 'blog-topic'} title={w.t('things.add.blog')} onClose={() => setAdding(null)} testID="keep-all-blog-sheet">
        {blog === null ? <Skeleton shape="list" rows={4} /> : blog === 'offline' || !blog.length ? <Banner tone="info" icon={blog === 'offline' ? 'offline' : 'yuhshi'} message={w.t(blog === 'offline' ? 'things.blogOffline' : 'things.blogNone')} testID="keep-all-blog-none" /> : <Choice<string> flush layout="full" label={w.t('things.add.blog')} value={null} options={blog.map((t) => ({ value: t.id, label: t.name }))} onChange={(id) => start({ target: 'blog-topic', id, name: blog.find((t) => t.id === id)?.name ?? null })} testID="keep-all-blog" />}
      </AppSheet>
      <AppSheet open={changing} title={w.t(kinds.some((k) => k !== 'person') ? 'things.changeTitle' : 'keepAll.changeTitle')} onClose={() => setChanging(false)} testID="keep-all-sheet">
        <View {...({ dataSet: { menu: 'keep-all-change', order: 'scale' } } as object)}>
          {forAll.map((p) => <Row key={p} icon={KEEP_UP_ALERT_ICONS[p as keyof typeof KEEP_UP_ALERT_ICONS]} title={w.t(`keepUpAlerts.${p}` as WordKey)} detail={w.t(`keepUpAlerts.hint.${p}` as WordKey)} action onPress={() => change(w.t('keepAll.changed', { what: w.t(`keepUpAlerts.${p}` as WordKey) }), (s, t) => (t === 'person' ? applyPreset('person', p, s) : isThing(t) ? applyThing(t, p, s) : s))} testID={`keep-all-to-${p}`} />)}
        </View>
        <Text variant="label.control" accessibilityRole="header" style={{ paddingTop: space.md }}>{w.t('keepUpSettings.pause')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingVertical: space.sm }}>
          {keepUp.pauseDays.map((d) => <Button key={d} size="sm" variant="secondary" label={w.tn('keepUpSettings.pauseFor', d)} onPress={() => change(w.t('keepAll.paused', { date: w.date(until(d), { dateStyle: 'medium' }) }), (s) => ({ ...s, pausedUntil: until(d) }))} testID={`keep-all-pause-${d}`} />)}
          {[...(picked ?? [])].some((id) => isPaused(mine(id), new Date())) ? <Button size="sm" variant="secondary" label={w.t('keepUpSettings.resume')} onPress={() => change(w.t('keepAll.resumed'), (s) => ({ ...s, pausedUntil: null }))} testID="keep-all-resume" /> : null}
        </View>
      </AppSheet>
    </Page>
  );
}

/** Every country and territory with its flag, A to Z, found by typing: open at once, since choosing one is all this sheet is for. */
function PlaceList({ onChoose }: { onChoose: (code: string) => void }) {
  const { w } = useApp();
  const [query, setQuery] = useState('');
  const all = useMemo(() => [...placeOptions(w, w.lang)].sort((a, b) => compareLabels(a.label, b.label, w.lang)), [w]);
  const shown = query.trim() ? findMatches(all, query, { name: (o) => o.label, also: (o) => [o.keywords], code: (o) => o.value }) : all;
  return (
    <KeyboardGroup style={{ gap: space.sm }}>
      <TextField label={w.t('country.search')} value={query} onChangeText={setQuery} testID="keep-all-place-search" />
      <View testID="keep-all-place">
        {shown.map((o) => <Row key={o.value} leading={<Flag code={o.value} size={24} />} title={o.label} action onPress={() => onChoose(o.value)} testID={`keep-all-place-${o.value}`} />)}
        {shown.length ? null : <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" style={{ paddingVertical: space.md }}>{w.t('country.noResults', { query })}</Text>}
      </View>
    </KeyboardGroup>
  );
}
