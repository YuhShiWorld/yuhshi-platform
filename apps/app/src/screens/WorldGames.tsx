/**
 * Spin the World and the world quiz (registers/world-games.v1.json; Master Blueprint L23): a surprise place, every one as
 * often as any other, and five questions made on the device. No score, clock, streak or ranking; nothing is sent or kept.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, PixelRatio, Platform, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { places } from '@yuhshi/registers';
import { greetingOf, quizRound, spinner, type QuizQuestion } from '@yuhshi/registers/world-games';
import { parts, promptMs, space } from '@yuhshi/tokens';
import { Banner, Button, Card, DayGlobe, Flag, MenuGroup, Row, Text, useMenuSort, useReducedMotion } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { timeIn } from '../home';
import { languageLabel } from '../lists';
import { isolate } from '../text-breaks';
import { requestWatch } from '../viewer-bus';
import type { Navigate } from './Shell';
import { openPlace } from './WorldSections';

const G = parts.worldGames;
/** A fair draw: the device's own random numbers. */
const random = () => {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } }).crypto;
  return c?.getRandomValues ? c.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32 : Math.random();
};
/** One pile for as long as YuhShi is open: leaving the screen and coming back doesn't start it again. */
const spin = spinner(random);
let landed: string | null = null;

const canSpeak = Platform.OS === 'web' && typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis;
function say(words: string, lang: string) {
  try {
    const u = new SpeechSynthesisUtterance(words);
    u.lang = lang;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {
    // The device has no voice for it: nothing is said, nothing breaks.
  }
}

export function SpinWorld({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const reduced = useReducedMotion();
  const narrow = useWindowDimensions().width < 300;
  const globe = narrow ? G.globeSmall : G.globe;
  const [code, setCode] = useState<string | null>(landed);
  const [passing, setPassing] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const go = () => {
    const to = spin();
    const land = () => {
      stop.current?.();
      stop.current = null;
      landed = to;
      setPassing(null);
      setCode(to);
      AccessibilityInfo.announceForAccessibility(w.t('spin.landed', { country: w.country(to) }));
    };
    if (reduced) return land();
    // Flags pass by for the one prompt time, then the place is there; a second tap lands at once.
    setCode(null);
    setPassing(places[Math.floor(random() * places.length)]!.code);
    const flick = setInterval(() => setPassing(places[Math.floor(random() * places.length)]!.code), G.flickMs);
    const end = setTimeout(land, promptMs);
    stop.current = () => {
      clearInterval(flick);
      clearTimeout(end);
    };
    landNow.current = land;
  };
  const landNow = useRef<() => void>(() => {});
  const p = code ? places.find((x) => x.code === code) : undefined;
  const hello = code ? greetingOf(code) : null;
  const time = p?.timeZones.length === 1 ? timeIn(p.timeZones[0]!, new Date(), w.lang) : null;
  const shown = passing ?? code;
  return (
    <Page testID="screen-world.spin">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('spin.about')}</Text>
        <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: space.md }}>
          <DayGlobe size={globe} />
          {shown ? <View style={{ position: 'absolute', opacity: passing ? 0.85 : 1 }} testID={passing ? 'spin-passing' : 'spin-flag'}><Flag code={shown} size={G.flag} /></View> : null}
        </View>
        {p ? (
          <View style={{ gap: space.xs, alignItems: 'center' }} testID="spin-landed">
            {/* On a very narrow screen or at very large text the name is a card heading, so one long word (Herzegovina, Liechtenstein) stays on the screen. */}
            <Text variant={narrow || PixelRatio.getFontScale() > 1.4 ? 'heading.card' : 'heading.screen'} accessibilityRole="header" align="center" testID="spin-country">{w.country(p.code)}</Text>
            {hello ? (
              <>
                <Text variant="body.primary" align="center" style={{ fontWeight: '700' }} {...({ lang: hello.lang } as object)}>{hello.words}</Text>
                <Text variant="meta.footnote" tone="secondary" align="center">{w.t('spin.hello', { language: languageLabel(hello.lang, w.lang) })}</Text>
                {canSpeak ? <View style={{ alignItems: 'center', paddingVertical: space.xs }}><Button size="sm" variant="secondary" icon="sound" label={w.t('home.hear')} onPress={() => say(hello.words, hello.lang)} testID="spin-hear" /></View> : null}
              </>
            ) : null}
            {p.languages.length ? <Text variant="body.secondary" tone="secondary" align="center">{w.t('spin.languages', { list: p.languages.map((l) => languageLabel(l, w.lang)).join(', ') })}</Text> : null}
            {time ? <Text variant="body.secondary" tone="secondary" align="center">{w.t('spin.time', { time: isolate(time.time) })}</Text> : null}
          </View>
        ) : null}
        <Button fullWidth icon="world" label={w.t(p ? 'spin.again' : 'spin.go')} onPress={() => (passing ? landNow.current() : go())} testID="spin-go" />
      </Padded>
      <Section>
        <MenuGroup>
          {p ? <Row icon="map" title={w.t('spin.page', { country: w.country(p.code) })} detail={w.t('spin.pageHint')} onPress={() => openPlace(nav, p.code)} testID="spin-page" /> : null}
          {p ? (
            <Row icon="play" title={w.t('spin.videos')} detail={w.t('spin.videosHint')} onPress={() => {
              requestWatch({ kind: 'country', country: p.code });
              nav.switchTo('discover');
            }} testID="spin-videos" />
          ) : null}
          {p ? <Row icon="mission" title={w.t('spin.mission')} detail={w.t('spin.missionHint')} onPress={() => nav.open('discover.missions')} testID="spin-mission" /> : null}
          <Row icon="idea" title={w.t('quiz.title')} detail={w.t('spin.quizHint')} onPress={() => nav.open('world.quiz')} testID="spin-quiz" />
        </MenuGroup>
      </Section>
    </Page>
  );
}

/** A round under way is still there after visiting a place, for as long as YuhShi is open. */
let going: { round: { at: Date; questions: QuizQuestion[] } | null; n: number; picked: string | null } = { round: null, n: 0, picked: null };

export function WorldQuiz({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  // Very large text or a very narrow screen: ticks and icons step aside, so a long name (Liechtenstein) never breaks.
  const { width } = useWindowDimensions();
  const roomy = width >= 300 && PixelRatio.getFontScale() <= 1.6;
  const sort = useMenuSort();
  const [round, setRound] = useState(going.round);
  const [n, setN] = useState(going.n);
  const [picked, setPicked] = useState(going.picked);
  useEffect(() => {
    going = { round, n, picked };
  }, [round, n, picked]);
  const q = round?.questions[n];
  const label = (kind: QuizQuestion['kind'], v: string) => (kind === 'greeting' ? languageLabel(v, w.lang) : w.country(v));
  const choices = useMemo(() => (q ? sort(q.choices, (c) => label(q.kind, c)) : []), [q, w.lang]);
  const start = () => {
    const at = new Date();
    setRound({ at, questions: quizRound(at, random, w.lang) });
    setN(0);
    setPicked(null);
  };
  if (!round) {
    return (
      <Page testID="screen-world.quiz">
        <Padded>
          <Text variant="body.primary">{w.t('quiz.about')}</Text>
          <Button fullWidth label={w.t('quiz.start')} onPress={start} testID="quiz-start" />
        </Padded>
      </Page>
    );
  }
  if (!q) {
    const met = round.questions.filter((x) => x.kind !== 'greeting').map((x) => x.answer);
    return (
      <Page testID="screen-world.quiz">
        <Section title={w.t('quiz.end')} hint={w.t('quiz.endHint')}>
          <MenuGroup>{met.map((c) => <Row key={c} leading={<Flag code={c} size={32} />} title={w.country(c)} onPress={() => openPlace(nav, c)} testID={`quiz-met-${c}`} />)}</MenuGroup>
        </Section>
        <Padded><Button fullWidth label={w.t('quiz.again')} onPress={start} testID="quiz-again" /></Padded>
      </Page>
    );
  }
  const ask =
    q.kind === 'phone' ? w.t('quiz.ask.phone', { code: isolate(`+${q.ask}`) })
    : q.kind === 'greeting' ? w.t('quiz.ask.greeting', { words: isolate(q.ask) })
    : q.kind === 'time' ? w.t('quiz.ask.time', { time: isolate(timeIn(q.ask, round.at, w.lang)?.time ?? '') })
    : w.t('quiz.ask.flag');
  const answer = label(q.kind, q.answer);
  const said = picked ? w.t(picked === q.answer ? 'quiz.yes' : 'quiz.answer', { answer }) : null;
  return (
    <Page testID="screen-world.quiz">
      <Padded>
        <Text variant="meta.footnote" tone="secondary">{w.t('quiz.at', { n: w.number(n + 1), all: w.number(round.questions.length) })}</Text>
        <Card>
          <View style={{ gap: space.md }}>
            <Text variant="heading.section" accessibilityRole="header" testID="quiz-ask">{ask}</Text>
            {q.kind === 'flag' ? <View accessible accessibilityRole="image" accessibilityLabel={w.t('quiz.flagSaid')} style={{ alignItems: 'center' }}><Flag code={q.ask} size={G.askFlag} /></View> : null}
            <View>
              {choices.map((c) => (
                <Row key={c} action={!picked} title={label(q.kind, c)} {...(picked ? (roomy ? { chosen: c === q.answer } : {}) : { onPress: () => {
                  setPicked(c);
                  AccessibilityInfo.announceForAccessibility(w.t(c === q.answer ? 'quiz.yes' : 'quiz.answer', { answer }));
                } })} testID={`quiz-choice-${c}`} />
              ))}
            </View>
            {!said ? null : roomy ? <Banner tone="info" icon="check" message={said} testID="quiz-said" /> : <Text variant="body.secondary" testID="quiz-said">{said}</Text>}
          </View>
        </Card>
        {picked ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button label={w.t(n + 1 < round.questions.length ? 'quiz.next' : 'quiz.finish')} onPress={() => {
              setPicked(null);
              setN(n + 1);
            }} testID="quiz-next" />
            {q.kind === 'greeting' ? (canSpeak ? <Button variant="secondary" icon="sound" label={w.t('home.hear')} onPress={() => say(q.ask, q.answer)} testID="quiz-hear" /> : null) : <Button variant="secondary" icon={roomy ? 'map' : undefined} label={w.t('quiz.visit', { country: answer })} onPress={() => openPlace(nav, q.answer)} testID="quiz-visit" />}
          </View>
        ) : null}
      </Padded>
    </Page>
  );
}
