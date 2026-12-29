/**
 * Pause kindly (NOTICE 92; registers/notice.v1.json kindly): someone you don't want to be reminded of. YuhShi never asks
 * why, never brings it up again by itself, and the other one is never told. The same row stands in a chat, in Keep up
 * settings and, for everyone at once, in Settings › Safety.
 */
import { needWords } from '../needs';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, HandleField, handleText, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { useOnce } from '../use-once';
import { AppSheet } from './AppSheet';

type Person = { userId: string; displayName: string | null; username: string | null };

/** The people, and changing them. */
function useKindly() {
  const { w, session } = useApp();
  const once = useOnce();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, again] = useState(0);
  useEffect(() => {
    let on = true;
    void session.api.get<{ people: Person[] }>('/v1/me/kindly').then((r) => {
      if (!on) return;
      if (r.ok) setPeople(r.data.people);
      setProblem(r.ok ? null : w.t(r.kind === 'offline' ? 'notifications.needsConnection' : 'thing.noLoad'));
    });
    return () => void (on = false);
  }, [session, w, round]);
  const change = async (body: { person?: string; username?: string; on: boolean }): Promise<boolean> => {
    let ok = false;
    await once('kindly', async () => {
      const r = await session.api.post<{ people: Person[] }>('/v1/me/kindly', body);
      if (r.ok) setPeople(r.data.people);
      setProblem(r.ok ? null : r.kind === 'offline' ? w.t('notifications.needsConnection') : body.username ? w.t('kindly.nobody') : (r.message ?? w.t('common.somethingWrong')));
      if (r.ok) AccessibilityInfo.announceForAccessibility(w.t(body.on ? 'kindly.done' : 'kindly.back'));
      ok = r.ok;
    });
    return ok;
  };
  return { people, problem, change, clear: () => setProblem(null), retry: () => again((n) => n + 1) };
}

/** What stops and what doesn't, in the same words everywhere. */
function What({ name }: { name?: string }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="body.primary">{name ? w.t('kindly.what', { name }) : w.t('kindly.whatAll')}</Text>
      <Text variant="body.secondary" tone="secondary">{name ? w.t('kindly.stays', { name }) : w.t('kindly.staysAll')}</Text>
    </View>
  );
}

/**
 * One person: a row for a menu and the sheet it opens. The row is given as it is, never inside a part of its own, so a
 * menu that sorts itself puts it where its words belong.
 */
export function useKindlyPerson(userId: string, name: string, on_: { open?: () => void; done?: () => void } = {}) {
  const { w } = useApp();
  const { people, problem, change, clear, retry } = useKindly();
  const [open, setOpen] = useState(false);
  const on = people?.some((p) => p.userId === userId) ?? false;
  const title = w.t(on ? 'kindly.bring' : 'kindly.stop', { name });
  const show = () => {
    clear();
    if (!people) retry();
    on_.open?.();
    setOpen(true);
  };
  return {
    row: { icon: 'pause' as const, action: true, title, ...(on ? { detail: w.t('kindly.on') } : {}), onPress: show, testID: 'kindly-row' },
    sheet: open ? (
      <AppSheet
        open
        title={title}
        onClose={() => setOpen(false)}
        footer={people ? <Button fullWidth label={w.t(on ? 'kindly.bringDo' : 'kindly.stopDo')} onPress={() => void change({ person: userId, on: !on }).then((ok) => { if (!ok) return; setOpen(false); on_.done?.(); })} testID="kindly-do" /> : undefined}
        testID="kindly-sheet"
      >
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {on ? <Text variant="body.primary">{w.t('kindly.bringWhat', { name })}</Text> : <What name={name} />}
          {problem ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="kindly-problem">{problem}</Text> : null}
        </View>
      </AppSheet>
    ) : null,
  };
}
/** The same in a sheet that isn't a menu (Keep up settings). */
export function KindlyRow({ userId, name, onDone }: { userId: string; name: string; onDone: () => void }) {
  const { row, sheet } = useKindlyPerson(userId, name, { done: onDone });
  return <><Row {...row} />{sheet}</>;
}

/** Everyone, in one place (Settings › Safety). */
export function KindlyPeople({ onClose }: { onClose: () => void }) {
  const { w } = useApp();
  const { people, problem, change, clear, retry } = useKindly();
  const [name, setName] = useState('');
  const add = () => void change({ username: name, on: true }).then((ok) => ok && setName(''));
  return (
    <AppSheet open title={w.t('kindly.title')} onClose={onClose} testID="kindly-people">
      <View style={{ gap: space.lg, paddingBottom: space.md }}>
        <What />
        {people?.map((p) => {
          const said = p.displayName ?? (p.username ? handleText(p.username) : w.t('video.someone'));
          return (
            <View key={p.userId} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }} testID={`kindly-${p.userId}`}>
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2 }}>
                <Text variant="body.primary">{said}</Text>
                {p.displayName && p.username ? <Text variant="body.secondary" tone="secondary">{handleText(p.username)}</Text> : null}
              </View>
              <Button size="sm" variant="ghost" label={w.t('kindly.bringDo')} accessibilityLabel={w.t('kindly.bring', { name: said })} onPress={() => void change({ person: p.userId, on: false })} testID={`kindly-back-${p.userId}`} />
            </View>
          );
        })}
        {people ? (
          <View style={{ gap: space.md }}>
            <HandleField label={w.t('kindly.add')} status={problem ? { state: 'problem', message: problem } : { state: 'idle' }} value={name} onChangeText={(x) => { setName(x); clear(); }} onSubmitEditing={() => name.trim() && add()} testID="kindly-name" />
            <Button fullWidth label={w.t('kindly.stopDo')} needs={[needWords(w, name)]} onPress={add} testID="kindly-add" />
          </View>
        ) : problem ? (
          <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
            <Text variant="body.secondary" testID="kindly-problem">{problem}</Text>
            <Button size="sm" variant="secondary" label={w.t('common.tryAgain')} onPress={retry} testID="kindly-retry" />
          </View>
        ) : <Text variant="body.secondary" tone="secondary">{w.t('common.loading')}</Text>}
      </View>
    </AppSheet>
  );
}
