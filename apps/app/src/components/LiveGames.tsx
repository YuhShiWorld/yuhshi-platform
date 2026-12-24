/**
 * The light games YuhAssist hosts in a live when the host asks for one (registers/live-moments.v1.json `games`; Master
 * Blueprint L23): what a round says and shows, on the card and in the sheets. Each person reads it in their own language;
 * nobody sees who was right, and no number shows.
 */
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import type { Clue, GameView } from '@yuhshi/registers/live-games';
import { parts, space } from '@yuhshi/tokens';
import { Flag, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { timeIn } from '../home';
import { languageLabel } from '../lists';
import { isolate } from '../text-breaks';
import type { AskView } from './LiveMoments';

type Words = ReturnType<typeof useApp>['w'];

/** An answer in the reader's words: a place, a language, one of a pair, or what the host wrote. */
export function optionIn(w: Words, ask: AskView, i: number): string {
  const v = ask.options[i] ?? '';
  if (!ask.game) return isolate(v);
  if (ask.game.game === 'choice') return w.t(`liveGame.pair.${ask.game.about}.${v}` as WordKey);
  return ask.game.about === 'greeting' ? languageLabel(v, w.lang) : w.country(v);
}

const clock = (w: Words, offset: number) => isolate(timeIn('UTC', new Date(Date.now() + offset * 60_000), w.lang)?.time ?? '');

/** What YuhAssist asks, in the reader's language. */
export function gameAsks(w: Words, g: GameView): string {
  const c = g.clues[0];
  if (g.game === 'choice') return w.t(`liveGame.pair.${g.about}.ask` as WordKey);
  if (g.game === 'guess') return w.t('liveGame.ask.guess');
  if (g.about === 'greeting') return w.t('quiz.ask.greeting', { words: isolate(g.words ?? '') });
  if (c?.kind === 'time') return w.t('quiz.ask.time', { time: clock(w, c.offset) });
  if (c?.kind === 'phone') return w.t('quiz.ask.phone', { code: isolate(`+${c.is}`) });
  return w.t('quiz.ask.flag');
}

const clueIn = (w: Words, c: Clue): string => (c.kind === 'time' ? w.t('liveGame.clue.time', { time: clock(w, c.offset) }) : c.kind === 'phone' ? w.t('liveGame.clue.phone', { code: isolate(`+${c.is}`) }) : w.t('quiz.flagSaid'));

/** What there is to go by: the clues that are out, and the flag where there is one. `ink` over a picture. */
export function GameClues({ game, ink, center = false }: { game: GameView; ink?: string; center?: boolean }) {
  const { w } = useApp();
  const flag = game.clues.find((c) => c.kind === 'flag');
  const lines = game.game === 'guess' ? game.clues.filter((c) => c.kind !== 'flag') : [];
  if (!flag && !lines.length) return null;
  return (
    <View style={{ gap: space.xs, alignItems: center ? 'center' : 'flex-start' }} accessibilityLiveRegion="polite" testID="game-clues">
      {lines.map((c) => <Text key={c.kind} variant="body.secondary" color={ink} align={center ? 'center' : undefined}>{clueIn(w, c)}</Text>)}
      {flag && flag.kind === 'flag' ? <View accessible accessibilityRole="image" accessibilityLabel={w.t('quiz.flagSaid')}><Flag code={flag.is} size={parts.liveMoments.gameFlag} /></View> : null}
    </View>
  );
}
