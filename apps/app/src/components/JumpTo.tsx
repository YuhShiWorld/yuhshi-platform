import { useContext, useEffect, useMemo, useState } from 'react';
import { Platform as RNPlatform, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { parts, space } from '@yuhshi/tokens';
import { KeyboardGroup, Row, Text, TextField, useTheme, KeyboardScroll, useInputKind, writingIn } from '@yuhshi/ui';
import { useApp } from '../context';
import { jumpTargets } from '../nav';
import { countries } from '@yuhshi/registers';
import { findMatches, foldForSearch, SEARCH_WORDS_FROM } from '@yuhshi/registers/find';
import { plainWordsFor } from '@yuhshi/registers/name-words';
import { Button } from '@yuhshi/ui';
import { openAssist } from '../assist';
import { askHardToFind } from '../hard-to-find';
import { useFound } from '../search';
import { AllPlaces } from './AllPlaces';
import { CONTENT_MAX, HomeBar, Padded, Section, TopBar } from './Chrome';
import { SearchResults } from './SearchResults';

/**
 * Search (owner, 2026-12-03: the search circle at the top right of every main screen and the viewer), also opened
 * with Ctrl+K or ⌘K (L16 section 10): screens by name in the person's language, and countries, each opening a set
 * of videos from there. Esc closes it and never counts toward Quick hide. People, videos and apps come from the server
 * (`SearchResults`; blocked people never show, and finding someone never opens a message).
 */
export function useJumpKeys(open: () => void, about?: () => void) {
  useEffect(() => {
    if (RNPlatform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      } else if (about && e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !writingIn(e.target) && !document.querySelector('[aria-modal="true"], video')) about();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, about]);
}

/** Other words people use for a screen (owner 2026-12-03: someone typing "dark" finds Appearance). */
const ALSO: Partial<Record<string, WordKey>> = { 'settings.display': 'jump.also.display', 'tab.discover': 'jump.also.vids' };

export function JumpTo({ titles, onGo, onCountry, onClose, about, onAbout }: { /** The screen Search was opened from, by its name. */ about?: string | undefined; onAbout?: (() => void) | undefined; titles: Record<string, WordKey>; onGo: (id: string) => void; onCountry: (code: string) => void; onClose: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const typed = Boolean(query.trim());
  const input = useInputKind();
  // On YuhHome the tiles float over the page: the last places stay clear of them.
  const bar = useContext(HomeBar);
  const all = useMemo(
    () =>
      jumpTargets()
        .filter((s) => titles[s.id])
        .map((s) => ({ id: s.id, title: w.t(titles[s.id]!), english: s.title, also: ALSO[s.id] ? w.t(ALSO[s.id]!) : '', where: s.parent && titles[s.parent] ? w.t(titles[s.parent]!) : null })),
    [titles, w],
  );
  // The one search rule (rule "search"): screens whose name starts with what was typed first, then other words of the
  // name, the English name (for Latin keyboards), other words for it and the screen it sits in. "securite" finds "Sécurité".
  // Yuh names are found by their plain words too ("groups" finds YuhKin). A request in plain words ("Open privacy
  // settings", "Where do I change my language?") opens the right place: the asking words are set aside and the rest
  // is searched (menu-order, improvement 6; YuhAssist uses the same path when it opens menus).
  const found = useMemo(() => {
    const by = { name: (s: (typeof all)[number]) => s.title, also: (s: (typeof all)[number]) => [s.english, s.also, s.where, ...plainWordsFor(s.title)] };
    // A Yuh name found by its own word comes first ("chat" is YuhChat, before YuhHop's "video chat").
    const own = query.trim() ? findMatches(all, query, { name: (s) => s.title.replace(/^(G-)?Yuh(?=[A-Z])/, '') }) : [];
    const direct = [...own, ...findMatches(all, query, by).filter((s) => !own.includes(s))];
    if (direct.length || !query.trim()) return direct;
    const rest = requestWords(query, w.t('jump.askingWords'));
    if (!rest.length) return direct;
    const whole = findMatches(all, rest.join(' '), by);
    if (whole.length) return whole;
    const seen = new Set<string>();
    return rest.flatMap((word) => findMatches(all, word, by)).filter((s) => !seen.has(s.id) && !!seen.add(s.id));
  }, [all, query, w]);
  const shownQuery = useMemo(() => (found.length && !findMatches(all, query, { name: (s) => s.title }).length ? requestWords(query, w.t('jump.askingWords')).join(' ') : query), [found, all, query, w]);
  const places = useMemo(() => {
    if (foldForSearch(query.trim()).length < SEARCH_WORDS_FROM) return [] as { code: string; name: string }[];
    const list = Object.keys((countries as { countries: Record<string, unknown> }).countries).map((code) => ({ code, name: w.country(code) }));
    return findMatches(list, query, { name: (c) => c.name, code: (c) => c.code }).slice(0, 8);
  }, [query, w]);
  const server = useFound(query);
  const others = server.people.length + server.videos.length + server.apps.length + server.things.length > 0;
  // "Nothing found" only once the server has answered too.
  const nothing = !found.length && !others && (server.state === 'ready' || server.state === 'idle' || server.state === 'offline' || server.state === 'slow');
  useEffect(() => setActive(0), [query]);

  // Esc closes first (captured before Quick hide sees it); arrows move; Enter opens.
  useEffect(() => {
    if (RNPlatform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => (found.length ? (a + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length : 0));
      } else if (e.key === 'Enter' && typed && found[active]) {
        e.preventDefault();
        onGo(found[active]!.id);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [found, active, onGo, onClose, typed]);

  return (
    <View
      role="dialog"
      aria-modal
      aria-label={w.t('search.title')}
      style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.background.main }}
      testID="jump"
    >
      <TopBar title={w.t('search.title')} back={{ label: w.t('common.close'), onPress: onClose }} />
      <KeyboardScroll keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: parts.page.edge + bar.room }}>
        {/* The search and its results are one group: they show under it above the keyboard (rule "keyboard"). */}
        <KeyboardGroup style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', gap: space.md }}>
        <Padded>
          <View style={{ paddingTop: space.md }}>
            <TextField
              label={w.t('search.label')}
              hint={w.t('search.hintAll')}
              value={query}
              onChangeText={setQuery}
              // On a touch screen the places show whole first; the keyboard comes with a tap in the box.
              autoFocus={input.buttons}
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityHint={w.tn('jump.count', found.length)}
              testID="jump-query"
            />
          </View>
        </Padded>
        {places.length ? (
          <View accessibilityRole="list" testID="search-countries">
            <Padded>
              <Text variant="label.control" tone="secondary">{w.t('search.countries')}</Text>
            </Padded>
            {places.map((c) => (
              <Row key={c.code} icon="world" title={c.name} detail={w.t('video.anotherCountry')} onPress={() => onCountry(c.code)} testID={`search-country-${c.code}`} />
            ))}
          </View>
        ) : null}
        {!typed && about && onAbout ? <Section><Row icon="idea" title={w.t('help.row', { screen: about })} onPress={onAbout} testID="jump-about" /></Section> : null}
        {/* All of YuhShi, until someone types (owner, 2026-12-23). */}
        {typed ? null : <AllPlaces titles={titles} onGo={onGo} />}
        {typed && found.length ? <Padded>
          <Text variant="label.control" tone="secondary">{w.t('search.screens')}</Text>
        </Padded> : null}
        {typed ? <View accessibilityRole="list" aria-live="polite">
          {found.length ? (
            found.map((s, i) => (
              <View key={s.id} style={i === active ? { backgroundColor: colors.background.secondary } : undefined}>
                <Row title={s.title} match={shownQuery} detail={s.where ?? undefined} onPress={() => onGo(s.id)} testID={`jump-${s.id}`} />
              </View>
            ))
          ) : !nothing ? null : (
            <Padded>
              <Text variant="body.primary" tone="secondary">{places.length ? w.t('jump.none') : w.t('search.none')}</Text>
              {query.trim() ? (
                <View style={{ alignItems: 'flex-start', gap: space.sm, paddingTop: space.sm }}>
                  {/* YuhAssist answers on the phone; the question is never sent. */}
                  <Button size="sm" icon="idea" label={w.t('assist.ask')} onPress={() => { onClose(); openAssist(query.trim()); }} testID="jump-assist" />
                  <Button size="sm" variant="secondary" icon="mutual-yes" label={w.t('menu.hardToFind')} onPress={() => { onClose(); askHardToFind('search', query.trim()); }} testID="jump-hard" />
                </View>
              ) : null}
            </Padded>
          )}
        </View> : null}
        {typed ? <SearchResults found={server} onGo={onGo} onClose={onClose} again={server.again} /> : null}
        </KeyboardGroup>
      </KeyboardScroll>
    </View>
  );
}

/**
 * The words of a request without the asking words ("open", "where do I change", "my"), in the reader's language: the
 * pack's `jump.askingWords` lists them, longest first so "where do i change" goes before "change".
 */
export function requestWords(query: string, asking: string): string[] {
  let q = ` ${foldForSearch(query).replace(/[?!.,;:¿¡؟،]/g, ' ')} `;
  const phrases = asking
    .split(',')
    .map((x) => foldForSearch(x.trim()))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const p of phrases) q = q.split(` ${p} `).join(' ');
  return q.split(/\s+/).filter((x) => x.length >= SEARCH_WORDS_FROM);
}
