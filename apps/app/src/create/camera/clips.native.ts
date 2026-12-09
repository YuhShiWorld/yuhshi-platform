/** Clips on phones (＋ Create): the camera already wrote each clip as a file; it is kept where it is until posted. */
export type Clip = { id: string; seconds: number; type: string; uri: string | null };

export async function keepClip(_id: string, _blob: Blob | null): Promise<boolean> {
  return true;
}
export async function clipFile(c: Clip): Promise<Blob | null> {
  return c.uri ? (await fetch(c.uri)).blob() : null;
}
export async function forgetClips(_ids: readonly string[]): Promise<void> {}
