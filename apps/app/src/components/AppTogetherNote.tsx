/**
 * The one line in a G-YuhGo that says someone shows a mini app, with Join and Not now (registers/store.v1.json together).
 * It sits above the pictures like the call's other notes, never over one, and never beside a check-in (rule 72). Nobody
 * is told who chose Not now; the app stays in Mini apps for anyone who changes their mind.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { PassThroughPill, PlayPrompt, useSpacing, type PromptCue } from '@yuhshi/ui';
import { useApp } from '../context';
import { isolate } from '../market';
import type { AppTogether } from '../together';

export function AppTogetherNote({ apps, nameOf, hidden, onJoined, onGet }: { apps: AppTogether; nameOf: (userId: string) => string; hidden: boolean; onJoined: () => void; onGet?: (appId: string) => void }) {
  const { w } = useApp();
  const { compact } = useSpacing();
  const [cue, setCue] = useState<PromptCue | null>(null);
  const { shown, ended, problem } = apps;
  useEffect(() => {
    if (ended) setCue({ key: ended.key, text: w.t('store.together.ended', { app: isolate(ended.name) }), icon: 'link' });
  }, [ended, w]);
  const words = shown ? w.t('store.together.line', { name: isolate(nameOf(shown.by)), app: isolate(shown.app.name) }) : '';
  // With little room (small screens, very large text) it is one row, so the pictures keep theirs: the whole line is read out.
  const short = compact && !problem;
  return (
    <>
      {shown && !shown.seat && !apps.quiet && !hidden ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: space.sm }} testID="app-together">
          {short ? null : <PassThroughPill icon="link" label={problem ?? (shown.needsApp ? `${words} ${w.t('store.together.needs')}` : words)} testID="app-together-line" />}
          <View style={{ flexDirection: 'row', maxWidth: '100%', justifyContent: 'center', gap: space.sm }}>
            {shown.needsApp ? (
              onGet ? <PassThroughPill bold label={w.t('store.together.get')} accessibilityLabel={short ? `${words} ${w.t('store.together.needs')} ${w.t('store.together.get')}` : undefined} onPress={() => onGet(shown.app.id)} testID="app-together-get" /> : null
            ) : (
              <PassThroughPill bold label={short ? w.t('store.together.joinLabel', { app: shown.app.name }) : w.t('store.together.join')} accessibilityLabel={`${short ? `${words} ` : ''}${w.t('store.together.joinLabel', { app: shown.app.name })}`} onPress={() => void apps.join().then((ok) => ok && onJoined())} testID="app-together-join" />
            )}
            <PassThroughPill {...(short ? { icon: 'close' as const, compactIcon: true } : {})} label={w.t('store.together.notNow')} onPress={apps.notNow} testID="app-together-not-now" />
          </View>
        </View>
      ) : null}
      {/* Over the pictures, never over the call's tools at the foot. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, start: 0, end: 0, height: '50%', zIndex: 1 }}><PlayPrompt cue={cue} /></View>
    </>
  );
}
