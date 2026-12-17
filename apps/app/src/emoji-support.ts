/**
 * Which emoji this phone's own emoji font can draw (owner, 2026-12-17: every emoji family in full, and nobody sees
 * empty boxes). Emoji up to `drawnByAll` show everywhere; newer ones show where the font has them: in browsers by
 * drawing one emoji of that version and checking it isn't an empty box; on iPhone from iOS 18.4 for Emoji 16 (and
 * newer versions as Apple ships them); on Android from Android 16 for Emoji 16.
 */
import { Platform } from 'react-native';
import { emoji } from '@yuhshi/registers/emoji';

const known = new Map<number, boolean>();

function sampleOf(version: number): string | null {
  for (const [e, v] of Object.entries(emoji.newer)) if (v === version) return e;
  return null;
}

/** Whether a browser draws `e` as a real emoji (not an empty box or two separate pieces). */
function webDraws(e: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return false;
    g.textBaseline = 'top';
    g.font = '24px sans-serif';
    const width = g.measureText(e).width;
    // A missing emoji draws as a box or splits into pieces, much wider than one emoji.
    if (width > 40 || width < 8) return false;
    g.fillText(e, 0, 0);
    const px = g.getImageData(0, 0, 32, 32).data;
    let coloured = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3]! > 0 && (Math.abs(px[i]! - px[i + 1]!) > 20 || Math.abs(px[i + 1]! - px[i + 2]!) > 20)) coloured++;
    return coloured > 10;
  } catch {
    return false;
  }
}

/** Whether this phone draws emoji of a Unicode emoji version. */
export function drawsEmojiVersion(version: number): boolean {
  if (version <= emoji.drawnByAll) return true;
  const kept = known.get(version);
  if (kept !== undefined) return kept;
  let yes = false;
  if (Platform.OS === 'web') {
    const s = sampleOf(version);
    yes = s ? webDraws(s) : false;
  } else if (Platform.OS === 'ios') {
    const [maj = 0, min = 0] = String(Platform.Version).split('.').map(Number);
    yes = version <= 16 && (maj > 18 || (maj === 18 && min >= 4));
  } else if (Platform.OS === 'android') {
    yes = version <= 16 && Number(Platform.Version) >= 36;
  }
  known.set(version, yes);
  return yes;
}
