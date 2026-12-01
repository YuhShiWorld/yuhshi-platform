import type { ConnectionMode } from '@yuhshi/contracts';

interface NetworkInfoLike {
  effectiveType?: string;
  saveData?: boolean;
}
interface NavigatorLike {
  onLine?: boolean;
  connection?: NetworkInfoLike;
}

/**
 * Online, weak or offline (Blueprint §12): 2G, slow 2G or data saver count as weak, so media and large
 * downloads wait (maySyncNow) while text and safety still go.
 */
export function connectionMode(nav: NavigatorLike | undefined = typeof navigator === 'undefined' ? undefined : (navigator as NavigatorLike)): ConnectionMode {
  if (!nav || nav.onLine === false) return nav ? 'offline' : 'online';
  const c = nav.connection;
  if (c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g') return 'weak';
  return 'online';
}
