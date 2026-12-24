/**
 * Settings › Notifications › Keep ups (Keep up settings, improvements 7 and 12, LOCKED; build session M1): everything
 * you keep up with and what you hear from each, your own start for new Keep ups, and one change for many at once, with
 * Undo. Works offline through the outbox; the people in it are never told anything.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { edits } from '@yuhshi/registers/edits';
import { findMatches } from '@yuhshi/registers/find';
import { applyPreset, isPaused, keepUp, presetOf, type KeepUpPreset, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { compareLabels } from '@yuhshi/registers/menu-order';
import { push as P, startSetting, STARTS, type PushPrefs } from '@yuhshi/registers/push';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Check, Choice, EmptyState, KEEP_UP_ALERT_ICONS, KeyboardGroup, Row, Skeleton, Text, TextField, threadHue } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { LetterNote } from '../components/LetterNote';
import { onKeepUpSettings, openKeepUpSettings, setKnown, settingOf } from '../components/KeepUp';
import { UndoBar, useUndo } from '../components/Undo';
import { useApp } from '../context';
import { downloadsSupported } from '../downloads';
import { roundUpOfflineOn } from '../round-up-offline';
import type { KeptPerson } from './KeepUps';
import type { Navigate } from './Shell';

const SEARCH_FROM = 10;

export function KeepUpsAll({ nav }: { nav: Navigate }) {
  const { w, session, snap, prefs, setPrefs, lite } = useApp();
  const me = snap.me?.userId ?? '';
  const [people, setPeople] = useState<KeptPerson[] | null>(null);
  const [saver, setSaver] = useState<boolean | null>(null);
  const [week, setWeek] = useState<PushPrefs['week'] | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [changing, setChanging] = useState(false);
  const [, again] = useState(0);
  const undo = useUndo(edits.deleting.undoSeconds);
  useEffect(() => onKeepUpSettings(() => again((n) => n + 1)), []);
  const load = useCallback(async () => {
    const [k, s, p] = await Promise.all([
      session.api.get<{ keepingUpWith: KeptPerson[] }>('/v1/me/keep-up'),
      session.api.get<{ settings: { target: string; targetId: string; setting: KeepUpSetting }[] }>('/v1/me/keep-up-settings'),
      session.api.get<{ prefs: PushPrefs }>('/v1/me/push'),
    ]);
    if (s.ok) for (const x of s.data.settings) if (x.target === 'person') setKnown('person', x.targetId, x.setting);
    if (p.ok) {
      setSaver(p.data.prefs.saverRoundUps);
      setWeek(p.data.prefs.week ?? 'off');
    }
    if (k.ok && s.ok) setPeople(k.data.keepingUpWith);
    setFailed(!(k.ok && s.ok));
  }, [session]);
  useEffect(() => void load(), [load]);

  const nameOf = useCallback((p: KeptPerson) => p.displayName ?? (p.username ? `@${p.username}` : w.t('video.someone')), [w]);
  const mine = (id: string) => settingOf('person', id) ?? startSetting(prefs.keepUpStart);
  const sorted = useMemo(() => [...(people ?? [])].sort((a, b) => compareLabels(nameOf(a), nameOf(b), w.lang)), [people, nameOf, w.lang]);
  const shown = query.trim() ? findMatches(sorted, query, { name: nameOf, also: (p) => [p.username] }) : sorted;
  const said = (s: KeepUpSetting) => (isPaused(s, new Date()) ? w.t('keepUpSettings.pausedUntil', { date: w.date(s.pausedUntil!, { dateStyle: 'medium' }) }) : w.t(`keepUpAlerts.${presetOf('person', s)}` as WordKey));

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
  const change = (words: string, to: (s: KeepUpSetting) => KeepUpSetting) => {
    const ids = [...(picked ?? [])];
    const was = new Map(ids.map((id) => [id, mine(id)]));
    const next = new Map(ids.map((id) => [id, to(was.get(id)!)]));
    next.forEach((s, id) => setKnown('person', id, s));
    setChanging(false);
    setPicked(null);
    undo.offer(words, () => next.forEach((setting, targetId) => void session.queue('keep_up.settings_set', me, { target: 'person', targetId, setting }, 'essential')), () => was.forEach((s, id) => setKnown('person', id, s)));
  };
  const until = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const pick = (id: string, on: boolean) => setPicked((l) => { const n = new Set(l ?? []); if (on) n.add(id); else n.delete(id); return n; });
  const every = shown.length > 0 && shown.every((p) => picked?.has(p.userId));
  const bar = picked ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingVertical: space.sm }}>
      <Button size="sm" variant="secondary" label={w.t(every ? 'keepAll.none' : 'keepAll.every')} onPress={() => setPicked(new Set(every ? [] : shown.map((p) => p.userId)))} testID="keep-all-every" />
      <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setPicked(null)} testID="keep-all-cancel" />
      {picked.size ? <Button size="sm" label={w.t('keepAll.change')} onPress={() => setChanging(true)} testID="keep-all-change-top" /> : null}
    </View>
  ) : null;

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
      ) : !people.length ? (
        <EmptyState kind="first-use" icon="mutual-yes" title={w.t('keepAll.nobodyTitle')} body={w.t('keepAll.nobodyBody')} action={{ label: w.t('keepAll.find'), onPress: () => nav.switchTo('discover') }} testID="keep-all-nobody" />
      ) : (
        <KeyboardGroup style={{ gap: parts.page.sectionGap }}>
          {people.length > SEARCH_FROM ? <Padded><TextField label={w.t('keepAll.search')} value={query} onChangeText={setQuery} testID="keep-all-search" /></Padded> : null}
          <Section title={w.t('keepAll.people')} hint={w.t('keepAll.hint')}>
            <Padded>
              {bar ?? (people.length > 1 ? <View style={{ flexDirection: 'row', paddingVertical: space.sm }}><Button size="sm" variant="secondary" icon="check" label={w.t('keepAll.many')} onPress={() => setPicked(new Set())} testID="keep-all-many" /></View> : null)}
              <UndoBar state={undo} testID="keep-all-undo" />
            </Padded>
            {!shown.length ? <Padded><Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" style={{ paddingVertical: space.md }} testID="keep-all-no-match">{w.t('chat.noMatch')}</Text></Padded> : null}
            {shown.map((p) => (
              <Row
                key={p.userId}
                leading={<Avatar name={nameOf(p)} hue={threadHue(p.userId)} size={parts.chat.face} />}
                title={nameOf(p)}
                detail={said(mine(p.userId))}
                {...(picked ? { checked: picked.has(p.userId) } : { accessibilityHint: w.t('keepAll.open') })}
                onPress={() => (picked ? pick(p.userId, !picked.has(p.userId)) : openKeepUpSettings({ target: 'person', targetId: p.userId, name: nameOf(p), hide: () => setPeople((l) => l?.filter((x) => x.userId !== p.userId) ?? null), restore: () => setPeople((l) => [...(l ?? []), p]) }))}
                testID={`keep-all-${p.userId}`}
              />
            ))}
            {/* A long list: Undo is also here, where the change was just made. */}
            {!picked && shown.length > SEARCH_FROM ? <Padded><View style={{ paddingVertical: undo.pending ? space.sm : 0 }}><UndoBar state={undo} testID="keep-all-undo-end" /></View></Padded> : null}
            {picked ? <Padded><View style={{ paddingVertical: space.md }}><Button fullWidth label={w.t('keepAll.change')} disabled={!picked.size} onPress={() => setChanging(true)} testID="keep-all-change" /></View></Padded> : null}
          </Section>
        </KeyboardGroup>
      )}
      <AppSheet open={changing} title={w.t('keepAll.changeTitle')} onClose={() => setChanging(false)} testID="keep-all-sheet">
        <View {...({ dataSet: { menu: 'keep-all-change', order: 'scale' } } as object)}>
          {STARTS.map((p) => <Row key={p} icon={KEEP_UP_ALERT_ICONS[p as keyof typeof KEEP_UP_ALERT_ICONS]} title={w.t(`keepUpAlerts.${p}` as WordKey)} detail={w.t(`keepUpAlerts.hint.${p}` as WordKey)} action onPress={() => change(w.t('keepAll.changed', { what: w.t(`keepUpAlerts.${p}` as WordKey) }), (s) => applyPreset('person', p, s))} testID={`keep-all-to-${p}`} />)}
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
