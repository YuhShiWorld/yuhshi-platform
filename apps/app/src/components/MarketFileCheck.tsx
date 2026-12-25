/**
 * What YuhCheck says about a file (registers/market.v1.json files.virusCheck), one quiet line under its size in
 * YuhMarket, YuhWork and YuhStore alike. Someone who gets a file reads that nothing harmful was found; its maker only
 * reads what needs them.
 */
import { Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';

export type FileCheck = 'none' | 'checking' | 'clean' | 'harmful' | 'unsure';
/** `who`: the person who added it can put it right; the one who has it is told to delete it. */
export function FileCheckLine({ check, who, id }: { check?: FileCheck; who: 'mine' | 'have' | 'work'; id: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  if (!check || (check === 'clean' && who === 'mine')) return null;
  const bad = check === 'harmful';
  return (
    <Text variant="meta.footnote" {...(bad ? { color: colors.state.error.text } : { tone: 'secondary' as const })} testID={`file-check-${id}`}>
      {w.t(bad ? `market.check.harmful.${who}` : check === 'clean' ? 'yc.file.clean' : `market.check.${check}`)}
    </Text>
  );
}
