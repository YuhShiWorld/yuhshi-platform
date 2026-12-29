/**
 * Translation once Google's key is pasted in the Console and while its switch is on, without a restart either way
 * (owner, 2026-12-29: Google for everything the build needs except hosting). Until then nothing offers it.
 */
import type { Db } from '@yuhshi/db';
import { googleKey, googleToken, googleTranslator, TRANSLATION_SCOPE, vaultName, type SecretVault, type TextTranslator } from '@yuhshi/providers';
import { partnersOn } from './switches';

type Fetch = Parameters<typeof googleToken>[2];
export function connectedTranslator(o: { db: Db; vault: SecretVault; environment: 'test' | 'live'; fetch: Fetch }) {
  let made: { from: string; engine: TextTranslator } | null = null;
  let on = false;
  return {
    get engine(): TextTranslator | undefined {
      return on ? made?.engine : undefined;
    },
    /** Looks again; asked each minute. What was found stays when the vault or database doesn't answer. */
    async look(): Promise<void> {
      const text = await o.vault.get(vaultName('google-cloud', o.environment, 'serviceAccount'));
      const key = googleKey(text);
      const now = !!key && (await partnersOn(o.db, ['google-cloud'], null)).length > 0;
      if (key && made?.from !== text) made = { from: text!, engine: googleTranslator({ projectId: key.project_id, fetch: o.fetch, token: googleToken(key, TRANSLATION_SCOPE, o.fetch) }) };
      on = now;
    },
  };
}
