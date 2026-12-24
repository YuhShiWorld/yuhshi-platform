/**
 * What people wrote in YuhMarket, YuhStore and YuhWork, in the reader's language (rule 40): the server says which words
 * it can give (apps/api/src/market/words.ts), and this shows them with the one quiet line and its sheet. Words nothing is
 * said about stay as written, so a page reads the same with no connection or no translator.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context';
import { openLanguageSettings, TranslatedLine, TranslationSheet } from './Translation';

type Said = { id: string; kind: 'market-listings' | 'messages'; from: string; texts: Record<string, string>; improved: boolean };
type Seen = Said & { original: boolean; both: boolean };
export type ShopWords = {
  /** The words to show for one field; `as` is what was written. */
  say: (id: string, field: string, as: string) => string;
  /** The line under them, or nothing when they are not translated. */
  line: (id: string) => React.ReactNode;
  /** Whether any of these is shown translated now. */
  has: (ids: readonly string[]) => boolean;
  /** The sheet, once on the page. `as` gives the original of a group for Tap a word. */
  sheet: (as: (id: string) => string) => React.ReactNode;
};

/** `path` answers POST {path}/translate; null when there is nothing by someone else to read. `mark` changes when words do. */
export function useShopWords(path: string | null, mark: string): ShopWords {
  const { w, session } = useApp();
  const [seen, setSeen] = useState<Record<string, Seen>>({});
  const [rating, setRating] = useState<string | null>(null);
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    if (!path) return setSeen({});
    void session.api.post<{ said?: Said[] }>(`${path}/translate`, { to: w.lang.split('-')[0]! }).then((r) => {
      if (mine !== turn.current || !r.ok) return;
      setSeen((was) => Object.fromEntries((r.data.said ?? []).map((s) => [s.id, { ...s, original: was[s.id]?.original ?? false, both: was[s.id]?.both ?? false }])));
    });
  }, [path, mark, session, w.lang]);
  const change = useCallback((id: string, over: Partial<Seen>) => setSeen((s) => (s[id] ? { ...s, [id]: { ...s[id]!, ...over } } : s)), []);
  const say = (id: string, field: string, as: string) => {
    const s = seen[id];
    const there = s?.texts[field];
    if (!s || there === undefined || s.original) return as;
    return s.both ? `${there}\n\n${as}` : there;
  };
  const line = (id: string) => {
    const s = seen[id];
    return s ? <TranslatedLine from={s.from} showingOriginal={s.original} improved={s.improved} onToggle={() => change(id, { original: !s.original })} onRate={() => setRating(id)} testID={`shop-translated-${id}`} /> : null;
  };
  const sheet = (as: (id: string) => string) => {
    const s = rating ? seen[rating] : undefined;
    if (!s) return null;
    return (
      <TranslationSheet
        open
        onClose={() => setRating(null)}
        textKind={s.kind}
        textId={s.id}
        original={as(s.id)}
        from={s.from}
        to={w.lang}
        showingOriginal={s.original}
        onToggle={() => change(s.id, { original: !s.original })}
        both={s.both}
        onBoth={(both) => change(s.id, { both, ...(both ? { original: false } : {}) })}
        onNever={(on) => setSeen((all) => Object.fromEntries(Object.entries(all).map(([k, x]) => [k, x.from === s.from ? { ...x, original: on } : x])))}
        onSettings={() => {
          setRating(null);
          openLanguageSettings();
        }}
        onOffensive={() => change(s.id, { original: true })}
      />
    );
  };
  return { say, line, sheet, has: (ids) => ids.some((id) => Boolean(seen[id])) };
}
