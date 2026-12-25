import type { Captions } from '@yuhshi/registers/video';
import type { Platform } from '@yuhshi/registers/platforms';

/**
 * Phones make Share Out files through the YuhShi encoder module (L27), which arrives with phone builds on real
 * devices. Until then Share out is not shown on phones, so there is no dead end.
 */
export type ShareOutResult = { state: 'shared' | 'saved' | 'cancelled'; parts: number } | { state: 'unsupported' | 'failed'; parts: 0 };
export interface ShareOutRequest {
  uri: string;
  headers?: Record<string, string>;
  platform: Platform;
  username: string | null;
  captions: Captions | null;
  burnCaptions: boolean;
  viewerLang: string;
  rtl: boolean;
  lite: boolean;
  onProgress?: (k: number) => void;
}
export const canShareOut = () => false;
export function shareFileName(platform: string, part: number, parts: number): string {
  return `yuhshi-${platform}${parts > 1 ? `-part${part}of${parts}` : ''}.mp4`;
}
export async function shareOut(_req: ShareOutRequest): Promise<ShareOutResult> {
  return { state: 'unsupported', parts: 0 };
}

/** The phone apps make shared files with their device builds; until then direct posting says it is not here yet. */
export async function makeShareFiles(_req: ShareOutRequest): Promise<{ files: File[] } | { state: 'unsupported' | 'failed' }> {
  return { state: 'unsupported' };
}
