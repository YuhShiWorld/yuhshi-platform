/** The words with every language already in them: for servers and tests, never for a download (`index.ts` says why). */
import { addPack } from './index';
import { MADE } from './made-list';
import { ar } from './packs/ar';

// Once the translation tool has made Arabic, its words count (`loadLanguages` brings them).
if (!MADE.some((l) => l.code === 'ar')) addPack('ar', ar);

export * from './index';
export { ar };
