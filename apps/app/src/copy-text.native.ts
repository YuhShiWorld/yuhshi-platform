/** Copies words on phones and tablets (the web: copy-text.ts). */
import { setStringAsync } from 'expo-clipboard';

export async function copyText(words: string): Promise<boolean> {
  try {
    return await setStringAsync(words);
  } catch {
    return false;
  }
}
