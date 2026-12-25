/** Pause kindly (registers/notice.v1.json pauseKindly): whom someone would rather not be reminded of. No reason is asked and nobody is told. */
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Row, Skeleton, Text, handleText } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';

type Person = { userId: string; displayName: string | null; username: string | null };
type Data = { paused: Person[]; known: Person[] };
const PATH = '/v1/me/kind-pauses';

function useKindPauses() {
  const { w, session } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const took = useCallback((r: { ok: true; data: Data } | { ok: false; kind?: string; message?: string }) => {
    if (r.ok) setData({ paused: r.data.paused, known: r.data.known });
    setProblem(r.ok ? null : r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    return r.ok;
  }, [w]);
  const load = useCallback(async () => took((await session.api.get<Data>(PATH)) as never), [session, took]);
  const set = useCallback(async (person: string, on: boolean) => took((await session.api.post<Data>(PATH, { person, on })) as never), [session, took]);
  return { data, problem, load, set };
}

/** In Settings › Safety. */
export function KindPauses({ onClose }: { onClose: () => void }) {
  const { w } = useApp();
  const k = useKindPauses();
  const [began, setBegan] = useState(false);
  if (!began) {
    setBegan(true);
    void k.load();
  }
  const name = (p: Person) => p.displayName ?? (p.username ? handleText(p.username) : w.t('video.someone'));
  return (
    <AppSheet open title={w.t('kindly.title')} onClose={onClose} testID="kind-pauses">
      <View style={{ gap: space.lg, paddingBottom: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('kindly.line')}</Text>
        {k.problem ? <Banner tone="warning" icon="failed" message={k.problem} action={{ label: w.t('common.tryAgain'), onPress: () => void k.load() }} testID="kind-problem" /> : null}
        {!k.data ? (k.problem ? null : <Skeleton shape="list" rows={2} />) : (
          <>
            {k.data.paused.length === 0 ? <Text variant="body.primary" testID="kind-none">{w.t('kindly.none')}</Text> : (
              <View>
                {k.data.paused.map((p) => (
                  <Row key={p.userId} title={name(p)} detail={p.displayName && p.username ? handleText(p.username) : undefined} trailing={<Button size="sm" variant="ghost" label={w.t('kindly.again')} accessibilityHint={name(p)} onPress={() => void k.set(p.userId, false)} testID={`kind-again-${p.userId}`} />} testID={`kind-${p.userId}`} />
                ))}
              </View>
            )}
            {k.data.known.length ? (
              <Choice flush label={w.t('kindly.choose')} value={null} onChange={(id: string) => void k.set(id, true)} options={k.data.known.map((p) => ({ value: p.userId, label: name(p), ...(p.displayName && p.username ? { hint: handleText(p.username) } : {}) }))} layout="menu" testID="kind-choose" />
            ) : <Text variant="body.secondary" tone="secondary">{w.t('kindly.nobody')}</Text>}
          </>
        )}
      </View>
    </AppSheet>
  );
}

/** In one person's Keep up settings. */
export function KindPause({ userId, name }: { userId: string; name: string }) {
  const { w } = useApp();
  const k = useKindPauses();
  const [began, setBegan] = useState(false);
  if (!began) {
    setBegan(true);
    void k.load();
  }
  if (!k.data) return null;
  return (
    <>
      <Check flush label={w.t('kindly.for', { name })} hint={w.t('kindly.forHint')} checked={k.data.paused.some((p) => p.userId === userId)} onChange={(on) => void k.set(userId, on)} testID="keepup-kind-pause" />
      {k.problem ? <Text variant="body.secondary" accessibilityLiveRegion="polite">{k.problem}</Text> : null}
    </>
  );
}
