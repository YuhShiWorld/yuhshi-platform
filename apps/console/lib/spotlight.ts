/** A video id typed or pasted on its own, or inside a YuhShi link (YuhSpotlight, MVP2). */
export function videoIdFrom(text: string): string | null {
  return /vid_[0-9A-HJKMNP-TV-Z]{26}/.exec(text.trim())?.[0] ?? null;
}
