/**
 * A mini app running inside YuhShi. YuhShi's own bar stays above it with its name and what it can use, so it can never
 * pass itself off as YuhShi. Everything it asks for goes to the server, which answers only for what is switched on. A
 * developer trying their own file gets sample details and nothing is kept.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, View } from 'react-native';
import { borderWidth, space } from '@yuhshi/tokens';
import { Banner, Button, Skeleton, Text, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { useMediaHeaders } from '../components/MarketItemSheet';
import { MiniAppFrame } from '../components/MiniAppFrame';
import { UsesSheet } from '../components/StoreParts';
import { useApp } from '../context';
import { appName, runningApp, storeProblem, type StoreApp } from '../store';
import type { Navigate } from './Shell';

/** What a developer's app is told while they try it. */
const SAMPLE: Record<string, unknown> = { name: { name: 'Ama', username: 'ama.travels' }, languages: ['en', 'fr'], phrases: [{ words: 'Medaase', language: 'tw', meaning: 'Thank you', meaningLanguage: 'en' }] };

export function StoreRun({ nav }: { nav: Navigate }) {
  const { w, session, platform, lite } = useApp();
  const { colors, scheme } = useTheme();
  const { edge, compact } = useSpacing();
  const still = useReducedMotion();
  const headers = useMediaHeaders();
  const [run] = useState(runningApp);
  const [app, setApp] = useState<StoreApp | null>(null);
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState<'loading' | 'on' | 'failed'>('loading');
  const [turn, setTurn] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const kept = useRef<unknown>(null);
  const trying = run?.trying === true;
  const load = useCallback(async () => {
    if (!run) return setProblem(w.t('store.gone'));
    if (trying) return;
    const r = await session.api.get<{ app: StoreApp }>(`/v1/store/apps/${run.id}`);
    if (!r.ok) return setProblem(storeProblem(w, r));
    setProblem(null);
    setApp(r.data.app);
  }, [run, trying, session, w]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (run && !trying) void session.api.post(`/v1/store/apps/${run.id}/opened`);
  }, [run, trying, session]);
  // The frame waits until the app is known to be theirs and, on phones, for the session that travels in a header.
  const ready = run && (trying || app) && (platform.kind !== 'native' || headers);
  // A frame can't say why it didn't load: silence for 10 seconds means it didn't.
  useEffect(() => {
    if (state !== 'loading' || !ready) return;
    const t = setTimeout(() => setState('failed'), 10_000);
    return () => clearTimeout(t);
  }, [state, turn, ready]);
  const hello = useMemo(() => ({ lang: w.lang, dir: w.dir, dark: scheme === 'dark', lite, still, largeText: PixelRatio.getFontScale() > 1.3 }), [w, scheme, lite, still]);
  const use = async (what: string, write: unknown, writing: boolean) => {
    if (trying) {
      if (what === 'save') {
        if (writing) kept.current = write;
        return { ok: true as const, value: writing ? true : kept.current };
      }
      return what in SAMPLE ? { ok: true as const, value: SAMPLE[what] } : { ok: false as const, why: 'unknown' };
    }
    const r = await session.api.post<{ answer: { ok: true; value: unknown } | { ok: false; why: string } }>(`/v1/store/apps/${run!.id}/use`, { use: what, ...(writing ? { write } : {}) });
    return r.ok ? r.data.answer : { ok: false as const, why: r.kind === 'offline' ? 'offline' : 'not-now' };
  };
  const again = () => {
    setProblem(null);
    setState('loading');
    setTurn((n) => n + 1);
    void load();
  };
  const name = run ? appName(run) : '';
  const failed = problem ?? (state === 'failed' ? w.t('store.runFailed', { name }) : null);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.canvas }} testID="screen-discover.store-run">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingVertical: compact ? space.xs : space.sm, borderBottomWidth: borderWidth.hairline, borderBottomColor: colors.border.subtle, backgroundColor: colors.background.card }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140 }}>
          <Text variant="label.control" style={{ fontWeight: '700' }} testID="store-run-name">{name}</Text>
          {compact && !trying ? null : <Text variant="meta.footnote" tone="secondary">{trying ? w.t('store.runTry') : w.t('store.kind.mini-app')}</Text>}
        </View>
        {app?.install && app.uses.length ? <Button size="sm" variant="secondary" icon="safety" label={w.t('store.whatUses')} onPress={() => setAsking(true)} testID="store-run-uses" /> : null}
      </View>
      {failed ? (
        <View style={{ padding: edge }}><Banner tone="info" icon="offline" message={failed} action={{ label: w.t('common.tryAgain'), onPress: again }} testID="store-run-problem" /></View>
      ) : (
        <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {ready ? <MiniAppFrame key={turn} url={`${platform.apiBase}/v1/store/${trying ? 'making/' : ''}apps/${run.id}/${trying ? 'try' : 'run'}`} headers={headers} title={w.t('store.runFrame', { name: run.name })} hello={hello} onUse={use} onReady={() => setState('on')} onClose={nav.back} onFail={() => setState('failed')} /> : null}
          {state === 'loading' ? <View style={{ position: 'absolute', top: 0, start: 0, end: 0, padding: edge }}><Skeleton shape="record" /></View> : null}
        </View>
      )}
      <UsesSheet app={asking ? app : null} onClose={() => setAsking(false)} onDone={(install) => { setAsking(false); if (app) setApp({ ...app, install }); }} />
    </View>
  );
}
