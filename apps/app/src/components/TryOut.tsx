/**
 * Try it before you switch it on (NOTICE 41; registers/notice.v1.json tryOut): how an alert looks and sounds, and which of
 * the person's own last week would have come with the choices on this screen. It is worked out on the device; nothing is
 * kept, sent or asked of the phone or browser until the person taps the button at the foot.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { groupOf, notice as N, NOTICE_MODES, type NoticeMode } from '@yuhshi/registers/notice';
import { push as P, tryOut, type Ends, type LastWeek, type PushPrefs } from '@yuhshi/registers/push';
import { borderWidth, radius, space } from '@yuhshi/tokens';
import { Button, Check, Choice, Icon, Skeleton, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { hearTone, stopTone } from '../tones/play';
import { choiceFor, readChoices, type Choice as ToneChoice } from '../tones/store';
import { useOnce } from '../use-once';
import { AppSheet } from './AppSheet';
import type { usePush } from './PushSettings';
import { FromTo } from './QuietWeek';

type Item = LastWeek & { title: string };
type Tried = Pick<PushPrefs, 'mode' | 'names' | 'quiet'>;
const same = (a: Tried, b: Tried) => a.mode === b.mode && a.names === b.names && a.quiet?.from === b.quiet?.from && a.quiet?.to === b.quiet?.to;

/** An alert as a locked screen shows it. */
function AlertLook({ title, when }: { title: string; when: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={`${w.t('try.example')}: ${title}`} testID="try-alert" style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: space.md, borderRadius: radius.md, borderWidth: borderWidth.control, borderColor: colors.border.control, backgroundColor: colors.background.canvas }}>
      <Icon name="notifications" color={colors.brand.fill} />
      <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
        <Text variant="body.primary" style={{ fontWeight: '700' }}>{title}</Text>
        <Text variant="meta.footnote" tone="secondary">{when}</Text>
      </View>
    </View>
  );
}
function Lines({ id, title, none, items, says }: { id: 'comes' | 'waits'; title: string; none: string; items: Item[]; says: (i: Item) => string }) {
  const { w } = useApp();
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, N.tryOut.show);
  return (
    <View style={{ gap: space.sm }} testID={`try-${id}`}>
      <Text variant="label.control" accessibilityRole="header">{title}</Text>
      {items.length ? null : <Text variant="body.secondary" tone="secondary">{none}</Text>}
      {shown.map((i) => (
        <View key={i.id} accessible style={{ gap: space.xxs }} testID={`try-${id}-${i.id}`}>
          <Text variant="body.primary">{i.title}</Text>
          <Text variant="meta.footnote" tone="secondary">{says(i)}</Text>
        </View>
      ))}
      {items.length > shown.length ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" label={w.t('try.all')} accessibilityLabel={`${w.t('try.all')}: ${title}`} onPress={() => setAll(true)} testID={`try-${id}-all`} /></View> : null}
    </View>
  );
}

export function TryOut({ push, onClose, onOn }: { push: ReturnType<typeof usePush>; onClose: () => void; /** Alerts were switched on from here. */ onOn?: () => void }) {
  const { w, session, snap, prefs: device } = useApp();
  const me = snap.me?.userId ?? '';
  const once = useOnce();
  const kept = push.data!.prefs;
  const [tried, setTried] = useState<Tried>({ mode: kept.mode ?? 'everything', names: kept.names, quiet: kept.quiet });
  const [week, setWeek] = useState<{ zone: string | null; items: Item[] } | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [tone, setTone] = useState<ToneChoice | null>(null);
  const [heard, setHeard] = useState(false);
  const load = useCallback(async () => {
    setMissing(null);
    const r = await session.api.get<{ zone: string | null; items: Item[] }>(`/v1/me/push/last-week?lang=${encodeURIComponent(w.lang)}`);
    if (r.ok) setWeek(r.data);
    else setMissing(w.t(r.kind === 'offline' ? 'notifications.needsConnection' : 'try.missing'));
  }, [session, w]);
  useEffect(() => void load(), [load]);
  useEffect(() => stopTone, []);

  const ends = useMemo(() => tryOut(week?.items ?? [], { ...kept, ...tried }, week?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone), [week, kept, tried]);
  const say = (i: Item): Item => ({ ...i, title: device.discreet ? w.t('notice.plain') : tried.names ? i.title : w.t('push.something') });
  const items = (week?.items ?? []).map(say);
  const comes = items.filter((i) => ends.get(i.id) === 'comes');
  const waits = items.filter((i) => ends.get(i.id) !== 'comes');
  const example = comes[0] ?? say({ id: 'example', kind: 'chat', at: '', title: w.t('notifications.chat', { name: w.t('video.someone') }) });
  const when = (i: Item) => w.date(i.at, { weekday: 'short', dateStyle: undefined, timeStyle: undefined, hour: 'numeric', minute: '2-digit' });
  const why = (i: Item) => `${when(i)} · ${w.t(`try.why.${ends.get(i.id) as Exclude<Ends, 'comes'>}` as WordKey)}`;
  const hear = async () => {
    const c = choiceFor(await readChoices(me), groupOf(example.kind), example.kind);
    setTone(c);
    await hearTone(me, c).then(() => setHeard(true), () => setHeard(false));
  };
  const changed = !same(tried, { mode: kept.mode ?? 'everything', names: kept.names, quiet: kept.quiet });
  const off = push.state === 'off';
  const go = () => once('try-go', async () => {
    // The phone or browser is asked first: only a tap allows that. The choices are kept only once alerts are on.
    if (off && !(await push.turnOn())) return;
    if (changed && !(await push.send('/v1/me/push/prefs', tried))) return;
    if (off) onOn?.();
    onClose();
  });
  return (
    <AppSheet
      open
      title={w.t('try.title')}
      onClose={onClose}
      testID="try-out"
      footer={off || changed ? (
        <>
          {push.state === 'blocked' || push.problem ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="try-problem">{push.state === 'blocked' ? w.t('push.blocked') : push.problem}</Text> : null}
          <Button fullWidth icon={off ? 'notifications' : 'check'} label={w.t(off ? 'push.turnOn' : 'try.use')} loading={push.busy} onPress={() => void go()} testID="try-go" />
        </>
      ) : undefined}
    >
      <View style={{ gap: space.lg, paddingBottom: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('try.what')}</Text>
        <View style={{ gap: space.sm }}>
          <AlertLook title={example.title} when={example.at ? when(example) : w.t('try.example')} />
          {kept.sounds ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="sound" label={w.t('try.hear')} onPress={() => void hear()} testID="try-hear" /></View> : <Text variant="meta.footnote" tone="secondary" testID="try-silent">{w.t('try.silent')}</Text>}
          {heard && tone ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="try-heard">{w.t(tone.tone === 'device' ? 'try.heardDevice' : tone.tone === 'silent' ? 'try.silent' : tone.tone === 'vibrate' ? 'try.vibrates' : 'try.heardYours')}</Text> : null}
        </View>
        <View style={{ gap: space.xs }}>
          <Text variant="label.control" aria-hidden>{w.t('notice.mode')}</Text>
          <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t('notice.mode')} options={NOTICE_MODES.map((m) => ({ value: m, label: w.t(`notice.mode.${m}`) }))} value={tried.mode} onChange={(mode: NoticeMode) => setTried({ ...tried, mode })} testID="try-mode" />
        </View>
        <View>
          <Check flush label={w.t('push.names')} checked={tried.names} onChange={(names) => setTried({ ...tried, names })} testID="try-names" />
          <Check flush label={w.t('push.quiet')} checked={!!tried.quiet} onChange={(on) => setTried({ ...tried, quiet: on ? (kept.quiet ?? P.quietHours.suggested) : null })} testID="try-quiet" />
          {tried.quiet ? <FromTo value={tried.quiet} onChange={(quiet) => setTried({ ...tried, quiet })} testID="try-quiet" /> : null}
        </View>
        {missing ? (
          <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
            <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="try-missing">{missing}</Text>
            <Button size="sm" variant="secondary" label={w.t('common.tryAgain')} onPress={() => void load()} testID="try-again" />
          </View>
        ) : !week ? <Skeleton shape="list" rows={3} /> : !items.length ? <Text variant="body.secondary" tone="secondary" testID="try-none">{w.t('try.none')}</Text> : (
          <>
            <Lines id="comes" title={w.t('try.comes')} none={w.t('try.noneComes')} items={comes} says={when} />
            {waits.length ? <Lines id="waits" title={w.t('try.waits')} none="" items={waits} says={why} /> : null}
            <Text variant="meta.footnote" tone="secondary">{w.t('try.calls')}</Text>
          </>
        )}
      </View>
    </AppSheet>
  );
}
