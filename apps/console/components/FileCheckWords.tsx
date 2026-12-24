/** What the virus check says about a file (registers/market.v1.json files.virusCheck), on every staff desk alike. */
export type FileCheck = 'none' | 'checking' | 'clean' | 'harmful' | 'unsure';
const WORDS: Record<FileCheck, string> = {
  none: 'Not checked for viruses: no scanning service is connected yet. Open it with care.',
  checking: 'Checking for viruses',
  clean: 'Virus check passed',
  harmful: 'Harmful: the virus check stopped it, and nobody can open it',
  unsure: 'Couldn’t be checked for viruses. Open it with care.',
};
export function FileCheckWords({ check }: { check?: FileCheck }) {
  return check ? <span className={`small ${check === 'harmful' ? 'error' : 'muted'}`} data-testid={`file-check-${check}`}>{WORDS[check]}</span> : null;
}
