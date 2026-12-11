import mediaRegister from '../../../registers/media.v1.json';

/**
 * The one list of files people can add anywhere in YuhShi (owner, 2026-12-11; registers/media.v1.json): what a
 * device offers to pick, what reaches the server, and the lengths and sizes. Screens and the server read it here.
 */
export const media = mediaRegister;
export type MediaKindName = 'photo' | 'audioFile' | 'clip' | 'posted';

/** The picker's filter for a kind: its types and file endings, as a file input's `accept` takes them. */
export function acceptFor(kind: MediaKindName): string {
  const k = media.kinds[kind] as { picked: readonly string[]; pickedExtensions?: readonly string[] };
  return [...k.picked, ...(k.pickedExtensions ?? []).map((e) => `.${e}`)].join(',');
}

/** Whether a picked file may be offered for this kind, by its type or, when the device gives none, by its ending. */
export function pickedOk(kind: MediaKindName, file: { type?: string | null; name?: string | null }): boolean {
  const k = media.kinds[kind] as { picked: readonly string[]; pickedExtensions?: readonly string[] };
  const type = (file.type ?? '').toLowerCase().split(';')[0]!.trim();
  if (type && k.picked.includes(type)) return true;
  const ending = (file.name ?? '').toLowerCase().split('.').pop() ?? '';
  return !!ending && (k.pickedExtensions ?? []).includes(ending);
}
