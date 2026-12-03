/**
 * Phones save videos with the moving Orbit Mark through the Yuhshi encoder module (L27), which arrives with phone
 * builds on real devices. Until then the Save button is not shown on phones, so there is no dead end.
 */
export type SaveVideoResult = 'saved' | 'unsupported' | 'failed';
export interface SaveVideoRequest {
  uri: string;
  headers?: Record<string, string>;
  username: string | null;
  codes?: string[];
  rtl: boolean;
  /** The saver's own profile picture for the Creator Label: photo or Yuhshi avatar address, else initials. */
  pictureUri?: string | null;
  picture?: { initials: string; hue: string; onHue?: string };
  lite: boolean;
  onProgress?: (k: number) => void;
}
export const canSaveVideo = () => false;
export async function saveVideo(_req: SaveVideoRequest): Promise<SaveVideoResult> {
  return 'unsupported';
}
