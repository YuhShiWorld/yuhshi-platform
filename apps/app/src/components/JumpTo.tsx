import { useEffect, useMemo, useState } from 'react';
import { Platform as RNPlatform, ScrollView, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { parts, space } from '@yuhshi/tokens';
import { Row, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { jumpTargets } from '../nav';
import { CONTENT_MAX, Padded, TopBar } from './Chrome';

/**
 * Jump to (Ctrl+K or ⌘K, L16 section 10): go to any screen by typing its name. Only screens with an address are
 * listed, in the person's language. Esc closes it and never counts toward Quick hide.
 */
export function useJumpKeys(open: () => void) {
  useEffect(() => {
    if (RNPlatform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
}

/** Other words people use for a screen (owner 2026-12-03: someone typing "dark" finds Appearance). */
const ALSO: Partial<Record<string, WordKey>> = { 'settings.display': 'jump.also.display' };

/** Lower case without accents, so "securite" finds "Sécurité". */
function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

export function JumpTo({ titles, onGo, onClose }: { titles: Record<string, WordKey>; onGo: (id: string) => void; onClose: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const all = useMemo(
    () =>
      jumpTargets()
        .filter((s) => titles[s.id])
        .map((s) => ({ id: s.id, title: w.t(titles[s.id]!), english: s.title, also: ALSO[s.id] ? w.t(ALSO[s.id]!) : '', where: s.parent && titles[s.parent] ? w.t(titles[s.parent]!) : null })),
    [titles, w],
  );
  const found = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return all;
    // Names that start with the words come first, then names that contain them (also the English name, for Latin keyboards).
    const starts = all.filter((s) => fold(s.title).startsWith(q));
    const has = all.filter((s) => !starts.includes(s) && (fold(s.title).includes(q) || fold(s.english).includes(q) || fold(s.also).includes(q) || (s.where && fold(s.where).includes(q))));
    return [...starts, ...has];
  }, [all, query]);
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
      } else if (e.key === 'Enter' && found[active]) {
        e.preventDefault();
        onGo(found[active]!.id);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [found, active, onGo, onClose]);

  return (
    <View
      role="dialog"
      aria-modal
      aria-label={w.t('jump.title')}
      style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.background.main }}
      testID="jump"
    >
      <TopBar title={w.t('jump.title')} back={{ label: w.t('common.close'), onPress: onClose }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: parts.page.edge }}>
        <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', gap: space.md }}>
        <Padded>
          <View style={{ paddingTop: space.md }}>
            <TextField
              label={w.t('jump.label')}
              hint={w.t('jump.hint')}
              value={query}
              onChangeText={setQuery}
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityHint={w.tn('jump.count', found.length)}
              testID="jump-query"
            />
          </View>
        </Padded>
        <View accessibilityRole="list" aria-live="polite">
          {found.length ? (
            found.map((s, i) => (
              <View key={s.id} style={i === active ? { backgroundColor: colors.background.secondary } : undefined}>
                <Row title={s.title} detail={s.where ?? undefined} onPress={() => onGo(s.id)} testID={`jump-${s.id}`} />
              </View>
            ))
          ) : (
            <Padded>
              <Text variant="body.primary" tone="secondary">{w.t('jump.none')}</Text>
            </Padded>
          )}
        </View>
        </View>
      </ScrollView>
    </View>
  );
}
