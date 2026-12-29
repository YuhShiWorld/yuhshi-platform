import type { Pack } from './pack';

/**
 * Languages made by the translation tool (tools/translate). Each is a file of its own, fetched only when someone uses
 * that language, so the app's download holds English and nothing it doesn't need.
 */
export interface MadeLanguage {
  code: string;
  /** Passed all 11 checks at 100%. */
  tested: boolean;
  load: () => Promise<Record<string, string>>;
}

const loaded = new Map<string, Pack>();
export const madePack = (code: string): Pack | undefined => loaded.get(code);
export function keepPack(code: string, pack: Record<string, string>): void {
  loaded.set(code, pack as Pack);
}
