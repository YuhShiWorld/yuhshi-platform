/** The words with every language already in them: for servers and tests, never for a download (`index.ts` says why). */
import { addPack } from './index';
import { ar } from './packs/ar';

addPack('ar', ar);

export * from './index';
export { ar };
