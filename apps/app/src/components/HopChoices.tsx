/**
 * YuhHop choices (owner, 2026-12-10: "All the exact preferences to be set should be set in same + area within the same
 * box … the preferences should be asked each time to ensure user is always aware of the connection about to be
 * established"). One part for both places, the ＋ Go live box and YuhHop in World, so the two never drift apart:
 * who you'd like to meet, how you describe yourself, the language you practise, and the short safety line.
 * - The last choices are filled in, so it is one tap when nothing changes; nothing connects until the start button.
 * - Gender choices appear only where gender-based matching is switched on (counsel clears each country); elsewhere
 *   only the language. Both people's choices must match; choices are never shown publicly or searchable.
 */
import type { CallAbout } from '@yuhshi/registers/calls';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { now as NOW, type Gender, type GenderPreference } from '@yuhshi/registers/now';
import { space } from '@yuhshi/tokens';
import { Choice, Text, useCinema, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { languageLabel, languageOptions, placeOptions } from '../lists';

export type HopCallView = {
  id: string;
  startedAt: string;
  other: { userId: string; username: string | null; displayName: string | null; country: string | null; languages: string[] } | null;
  youReady: boolean;
  theyReady: boolean;
  ended: { at: string; reason: string } | null;
  makesOffer: boolean;
  /** hop: YuhHop; go: YuhGo with someone you keep up with both ways (registers/calls.v1.json). */
  kind?: 'hop' | 'go';
  /** YuhGo: ringing until the other person answers. */
  ringing?: boolean;
  answeredAt?: string | null;
  youCalled?: boolean;
  youBreak?: boolean;
  theyBreak?: boolean;
  /** A weak connection: from when the call goes to sound only, for each side (registers/calls.v1.json weakConnection). */
  youWeakFrom?: string | null;
  theyWeakFrom?: string | null;
  /** Someone chose Keep video during a countdown: the call is not switched again. */
  videoKept?: boolean;
  /** YuhGo on Free: video seconds left today (sound never runs out); null when unlimited. */
  videoSecondsLeft?: number | null;
  /** Wrap Up in 5 Minutes (YuhCheck): when the countdown ends; nothing ends with it. */
  wrapUntil?: string | null;
  /** Why the caller calls (registers/calls.v1.json incoming.about). */
  about?: CallAbout | null;
  /** Which connection: a new one once the call moved to another device. */
  line?: number;
  /** The call went on on another device of this person. */
  movedAway?: boolean;
};
export type HopStatus = {
  open: boolean;
  preview: boolean;
  ageChecked: boolean;
  plus: boolean;
  gender: Gender | null;
  genderMatching: { open: boolean; womenOnlyFree?: boolean };
  callsLeftToday: number | null;
  quality: { wifi: number; mobile: number };
  ads: boolean;
  call: HopCallView | null;
};

/** Which wants a person may pick: Plus picks any; women may pick women for free; otherwise only Anyone. */
export function wantsChoices(s: Pick<HopStatus, 'plus' | 'gender' | 'genderMatching'>): { value: GenderPreference; locked: boolean }[] {
  return (NOW.gender.preferences as readonly GenderPreference[]).map((value) => ({
    value,
    locked: value !== 'anyone' && !(s.genderMatching.open && (s.plus || (value === 'women' && s.gender === 'woman'))),
  }));
}

/** A language's name in the reader's language (CLDR, or the register's English name). */
export function languageName(code: string, ui: string): string {
  return languageLabel(code, ui);
}

/** The choices themselves, kept from last time (filled in, never assumed). */
export function useHopChoices() {
  const { prefs, setPrefs } = useApp();
  const [wants, setWantsState] = useState<GenderPreference>(prefs.nowWants ?? 'anyone');
  const [learning, setLearningState] = useState<string | null>(prefs.nowLearning ?? null);
  const setWants = useCallback(
    (v: GenderPreference) => {
      setWantsState(v);
      setPrefs({ nowWants: v });
    },
    [setPrefs],
  );
  const setLearning = useCallback(
    (v: string | null) => {
      setLearningState(v);
      setPrefs({ nowLearning: v });
    },
    [setPrefs],
  );
  /** A kept choice that is no longer allowed (a plan ended, a country closed it) falls back to Anyone. */
  const fit = useCallback((s: HopStatus) => {
    setWantsState((cur) => (wantsChoices(s).find((c) => c.value === cur)?.locked !== false ? 'anyone' : cur));
  }, []);
  return { wants, setWants, learning, setLearning, fit };
}

/** The YuhHop status (open, age, plan, gender switch), loaded once where the choices show. */
export function useHopStatus(active = true) {
  const { session, w } = useApp();
  const [status, setStatus] = useState<HopStatus | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<HopStatus>('/v1/now');
    if (!r.ok) return setFailed(r.kind === 'offline' ? w.t('now.offline') : (r.message ?? w.t('now.failed')));
    setFailed(null);
    setStatus(r.data);
  }, [session, w]);
  useEffect(() => {
    if (active) void load();
  }, [active, load]);
  return { status, setStatus, failed, reload: load };
}

export function HopChoices({
  status,
  wants,
  onWants,
  learning,
  onLearning,
  country,
  onCountry,
  onGender,
  onLocked,
  onStage = false,
  safety = true,
  testID = 'hop-choices',
}: {
  status: HopStatus;
  wants: GenderPreference;
  onWants: (v: GenderPreference) => void;
  learning: string | null;
  onLearning: (v: string | null) => void;
  /** Meet someone from one country (B9: "Meet someone from <country> now"), or anywhere (null). */
  country?: string | null;
  onCountry?: (c: string | null) => void;
  onGender: (g: Gender) => void;
  /** A locked choice was tapped: the honest reason (Plus, or not cleared in this country yet). */
  onLocked: (reason: string) => void;
  /** Inside the dark ＋ box (cinema ink) or on a page. */
  onStage?: boolean;
  /** The short safety line (the ＋ box already shows it under its own words). */
  safety?: boolean;
  testID?: string;
}) {
  const { w, snap } = useApp();
  const cinema = useCinema();
  const { colors } = useTheme();
  const ink = onStage ? cinema.ink : colors.text.primary;
  const soft = onStage ? cinema.inkSoft : colors.text.secondary;
  const choices = wantsChoices(status);
  // All 122 languages minus the person's own (owner, 2026-12-10): chooseable as soon as they are in the register.
  const learnable = languageOptions(w.lang, snap.me?.languages ?? []);
  const gendered = status.genderMatching.open;
  const heading = (title: WordKey, hint: WordKey) => (
    <View style={{ gap: space.xxs }}>
      <Text variant="heading.card" color={ink} accessibilityRole="header">{w.t(title)}</Text>
      <Text variant="body.secondary" color={soft}>{w.t(hint)}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.lg }} testID={testID}>
      {gendered ? (
        <View style={{ gap: space.sm }}>
          {heading('now.whoTitle', 'now.whoHint')}
          <Choice
            label={w.t('now.wants')}
            value={wants}
            onChange={(v) => {
              const c = choices.find((x) => x.value === v);
              if (c?.locked) return onLocked(w.t('now.plusOnly'));
              onWants(v);
            }}
            options={choices.map((c) => ({ value: c.value, label: w.t(`now.wants.${c.value}` as WordKey), hint: c.locked ? w.t('now.lockedPlus') : undefined }))}
            layout="menu"
            flush
            testID={`${testID}-wants`}
          />
          <Text variant="meta.footnote" color={soft} testID={`${testID}-wants-note`}>{w.t('now.bothAgree')}</Text>
        </View>
      ) : null}
      {gendered ? (
        <View style={{ gap: space.sm }}>
          {heading('now.youTitle', 'now.youHint')}
          <Choice
            label={w.t('now.you')}
            value={status.gender ?? 'prefer-not-to-say'}
            onChange={onGender}
            options={(NOW.gender.choices as readonly Gender[]).map((g) => ({ value: g, label: w.t(`now.gender.${g}` as WordKey) }))}
            layout="menu"
            flush
            testID={`${testID}-gender`}
          />
        </View>
      ) : null}
      {onCountry ? (
        <View style={{ gap: space.sm }}>
          {heading('now.fromTitle', 'now.fromHint')}
          <Choice first={['any']}
            label={w.t('now.from')}
            value={country ?? 'any'}
            onChange={(v) => onCountry(v === 'any' ? null : v)}
            options={[{ value: 'any', label: w.t('now.from.any') }, ...placeOptions(w, w.lang).filter((o) => o.value !== snap.me?.country)]}
            layout="menu"
            search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }}
            flush
            testID={`${testID}-from`}
          />
        </View>
      ) : null}
      <View style={{ gap: space.sm }}>
        {heading('now.languageTitle', 'now.languageHint')}
        <Choice first={['none']}
          label={w.t('now.learning')}
          value={learning ?? 'none'}
          onChange={(v) => onLearning(v === 'none' ? null : v)}
          options={[{ value: 'none', label: w.t('now.learning.none') }, ...learnable]}
          layout="menu"
          search={{ label: w.t('language.search'), empty: (query) => w.t('language.noResults', { query }) }}
          flush
          testID={`${testID}-learning`}
        />
      </View>
      {safety ? <Text variant="meta.footnote" color={soft} testID={`${testID}-safety`}>{w.t('create.live.nowSafety')}</Text> : null}
    </View>
  );
}
