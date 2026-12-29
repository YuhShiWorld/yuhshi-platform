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
