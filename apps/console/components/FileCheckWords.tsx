/** What the virus check says about a file (registers/market.v1.json files.virusCheck), on every staff desk alike. */
export type FileCheck = 'none' | 'checking' | 'clean' | 'harmful' | 'unsure';
const WORDS: Record<FileCheck, string> = {
  none: 'Not checked by YuhCheck: its virus check isn’t connected yet. Open it with care.',
  checking: 'YuhCheck is looking for viruses',
  clean: 'YuhCheck found nothing harmful',
  harmful: 'Harmful: YuhCheck stopped it, and nobody can open it',
  unsure: 'YuhCheck couldn’t look inside. Open it with care.',
};
export function FileCheckWords({ check }: { check?: FileCheck }) {
  return check ? <span className={`small ${check === 'harmful' ? 'error' : 'muted'}`} data-testid={`file-check-${check}`}>{WORDS[check]}</span> : null;
}
