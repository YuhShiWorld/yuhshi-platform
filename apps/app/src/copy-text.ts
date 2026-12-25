/** Copies words on the web; phones use copy-text.native.ts. False when the browser refuses, so the screen can say so. */
export async function copyText(words: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(words);
    return true;
  } catch {
    return false;
  }
}
