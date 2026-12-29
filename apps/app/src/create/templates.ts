/**
 * Ready-made templates in YuhEdit (registers/create.v1.json editor.templates): one tap puts a look and places for words on
 * a photo or video, all of it ordinary words, flags and filters that can be moved, changed or undone. A place nobody
 * wrote in is never saved, so no example words end up in anyone's picture.
 */
import { create } from '@yuhshi/registers';
import type { FilterId } from './color';
import type { TextItem } from './edits';
import { newItem } from './text-layer';

type Spot = { words?: string; own?: boolean; flag?: boolean; x?: number; y: number; size: number; look?: TextItem['look']; colour?: TextItem['colour']; share?: [number, number] };
export type Template = { id: string; filter: FilterId; strength: number; spots: Spot[] };
export const TEMPLATES = create.editor.templates.list as unknown as Template[];

const mark = (id: string, i: number) => `tpl:${id}:${i}`;
export const isFromTemplate = (t: { id: string }) => t.id.startsWith('tpl:');
export const templateOf = (texts: readonly { id: string }[]) => texts.find(isFromTemplate)?.id.split(':')[1] ?? null;

type Look = { texts: TextItem[]; filter: FilterId; strength: number };
/** `shape` is the picture's width over its height. Puts a template on, in place of the one before it; what the person added themselves stays. Null takes it off. */
export function withTemplate(now: Look, id: string | null, words: (key: string) => string, country: string | null, seconds: number | null, shape: number): Look {
  const mine = now.texts.filter((t) => !isFromTemplate(t));
  const was = TEMPLATES.find((t) => t.id === templateOf(now.texts));
  const next = TEMPLATES.find((t) => t.id === id);
  // A filter the person chose since is theirs; the template's own goes with it.
  const plain = !was || (now.filter === was.filter && now.strength === was.strength);
  if (!next) return { texts: mine, filter: plain && was ? 'original' : now.filter, strength: plain && was ? 1 : now.strength };
  // Sizes are shares of the width, so a wide picture gets smaller words and two lines never run into each other.
  const fit = Math.min(1, 1 / shape);
  const items = next.spots.flatMap((s, i): TextItem[] => {
    if (s.flag && !country) return [];
    const [from, to] = seconds !== null && s.share ? s.share : [0, 1];
    const time = { ...(from > 0 ? { from: Math.round(from * seconds! * 100) / 100 } : {}), ...(to < 1 ? { to: Math.round(to * seconds! * 100) / 100 } : {}) };
    const place = { id: mark(next.id, i), x: s.x ?? 0.5, y: s.y, size: s.size * fit, ...time };
    return [s.flag ? newItem('flag', { ...place, code: country! }) : newItem('text', { ...place, text: words(s.words!), look: s.look ?? 'plain', colour: s.colour ?? 'white', ...(s.own ? {} : { prompt: true }) })];
  });
  return { texts: [...mine, ...items], filter: next.filter, strength: next.strength };
}

/** What is saved: places nobody wrote in are left out. */
export const written = (texts: TextItem[]): TextItem[] => texts.filter((t) => !t.prompt);
