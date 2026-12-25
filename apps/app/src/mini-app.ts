/**
 * One running mini app (registers/store.v1.json miniApp): what it is, what it may use, and whether it is up. The app's
 * own page (screens/StoreRun.tsx) and the sheet over a G-YuhGo (components/CallApps.tsx) both run it through here, so an
 * app gets the same answers and the same seal wherever it opens. Everything it asks for goes to the server, which
 * answers only for what is switched on.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio } from 'react-native';
import type { Shared } from '@yuhshi/registers/together';
import { useReducedMotion, useTheme } from '@yuhshi/ui';
import { useMediaHeaders } from './components/MarketItemSheet';
import type { FrameProps } from './components/MiniAppFrame.types';
import { useApp } from './context';
import { appName, storeProblem, type StoreApp } from './store';

/** What a developer's app is told while they try it. */
const SAMPLE: Record<string, unknown> = { name: { name: 'Ama', username: 'ama.travels' }, languages: ['en', 'fr'], phrases: [{ words: 'Medaase', language: 'tw', meaning: 'Thank you', meaningLanguage: 'en' }] };

export type MiniRun = { id: string; name: string; trying: boolean; /** Tried with two people: the developer lets it be shown to everyone. */ two?: boolean };
export type MiniApp = { app: StoreApp | null; setApp: (a: StoreApp) => void; loading: boolean; failed: string | null; again: () => void; turn: number; frame: Omit<FrameProps, 'onClose'> | null };

/** `shared` is what the copies share while it is shown to everyone in a G-YuhGo (together.ts). */
export function useMiniApp(run: MiniRun | null, shared: Shared | null = null): MiniApp {
  const { w, session, platform, lite } = useApp();
  const { scheme } = useTheme();
  const still = useReducedMotion();
  const headers = useMediaHeaders();
  const [app, setApp] = useState<StoreApp | null>(null);
  const [state, setState] = useState<'loading' | 'on' | 'failed'>('loading');
  const [turn, setTurn] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const kept = useRef<unknown>(null);
  const trying = run?.trying === true;
  // Someone who joined an app they don't have uses it while it is shown: nothing is kept, and nothing can be asked for.
  const has = Boolean(app?.install);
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
    if (run && !trying && has) void session.api.post(`/v1/store/apps/${run.id}/opened`);
  }, [run, trying, session, has]);
  // The frame waits until the app is known to be theirs and, on phones, for the session that travels in a header.
  const ready = run !== null && (trying || app !== null) && (platform.kind !== 'native' || Boolean(headers));
  // A frame can't say why it didn't load: silence for 10 seconds means it didn't.
  useEffect(() => {
    if (state !== 'loading' || !ready) return;
    const t = setTimeout(() => setState('failed'), 10_000);
    return () => clearTimeout(t);
  }, [state, turn, ready]);
  const hello = useMemo(() => ({ lang: w.lang, dir: w.dir, dark: scheme === 'dark', lite, still, largeText: PixelRatio.getFontScale() > 1.3, together: Boolean(shared) }), [w, scheme, lite, still, shared]);
  const onUse = async (what: string, write: unknown, writing: boolean) => {
    if (what === 'together') return shared ? shared.fromApp(write) : { ok: false as const, why: 'not-now' };
    if (trying) {
      if (what === 'save') {
        if (writing) kept.current = write;
        return { ok: true as const, value: writing ? true : kept.current };
      }
      return what in SAMPLE ? { ok: true as const, value: SAMPLE[what] } : { ok: false as const, why: 'unknown' };
    }
    if (!has) return { ok: false as const, why: 'not-allowed' };
    const r = await session.api.post<{ answer: { ok: true; value: unknown } | { ok: false; why: string } }>(`/v1/store/apps/${run!.id}/use`, { use: what, ...(writing ? { write } : {}) });
    return r.ok ? r.data.answer : { ok: false as const, why: r.kind === 'offline' ? 'offline' : 'not-now' };
  };
  return {
    app,
    setApp,
    loading: state === 'loading',
    failed: problem ?? (state === 'failed' && run ? w.t('store.runFailed', { name: appName(run) }) : null),
    again: () => {
      setProblem(null);
      setState('loading');
      setTurn((n) => n + 1);
      void load();
    },
    turn,
    frame: ready ? { url: `${platform.apiBase}/v1/store/${trying ? 'making/' : ''}apps/${run.id}/${trying ? 'try' : 'run'}`, headers, title: w.t('store.runFrame', { name: run.name }), hello, onUse, shared, onReady: () => setState('on'), onFail: () => setState('failed') } : null,
  };
}
