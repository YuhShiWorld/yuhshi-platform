/**
 * Phones save videos with the YuhShi mark through the YuhShi encoder module (L27), which arrives with phone
 * builds on real devices. Until then the Save button is not shown on phones, so there is no dead end.
 */
/** `stopped`: the person tapped Save again while it was being made; nothing is downloaded or kept. */
export type SaveVideoResult = 'saved' | 'stopped' | 'unsupported' | 'failed';
export interface SaveVideoRequest {
  uri: string;
  headers?: Record<string, string>;
  username: string | null;
  codes?: string[];
  rtl: boolean;
  /** The saver's own profile picture for the Creator Label: photo or YuhShi avatar address, else initials. */
  pictureUri?: string | null;
  picture?: { initials: string; hue: string; onHue?: string };
  lite: boolean;
  onProgress?: (k: number) => void;
  /** A second tap on Save stops the copy being made (owner, 2026-12-11). */
  signal?: AbortSignal;
}
export const canSaveVideo = () => false;
export async function saveVideo(_req: SaveVideoRequest): Promise<SaveVideoResult> {
  return 'unsupported';
}
