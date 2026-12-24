import { describe, expect, it } from 'vitest';
import { ar, en } from '@yuhshi/i18n';
import notices from '../../../registers/notifications.v1.json';

/**
 * Every notice in the register has its words: the line itself, what a tap opens, and its name and hint in Notification
 * settings. A notice added without them broke Notification settings for everyone ("Cannot read properties of undefined"),
 * and only the screen checks saw it.
 */
describe('notice words', () => {
  const kinds = (notices as { kinds: Array<{ id: string }> }).kinds.map((k) => k.id);
  for (const [name, pack] of [['English', en], ['Arabic', ar]] as const) {
    it(`has every notice's words in ${name}`, () => {
      const words = pack as Record<string, string>;
      const missing = kinds.flatMap((id) => [`notifications.${id}`, `notifications.open.${id}`, `notifications.setting.${id}`, `notifications.settingHint.${id}`].filter((k) => !words[k]));
      expect(missing).toEqual([]);
    });
  }
});
