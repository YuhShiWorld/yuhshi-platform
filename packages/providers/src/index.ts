export * from './email';
export * from './age';
export * from './payments';
export * from './bank-claims';
export * from './payment-partners';
export * from './payout-partners';
export * from './messaging';
export * from './vault';
export * from './connection-tests';
export * from './files';
export * from './image-scan';
export * from './identity';
export * from './text-partners';
export * from './basic-phone';
export * from './identity-partners';
export * from './translate';
export * from './gifs';

import type { EmailProvider } from './email';
import type { AgeCheckProvider } from './age';
import type { PaymentsProvider } from './payments';
import type { PayoutPartner } from './payout-partners';
import type { TextMessageProvider } from './messaging';
import type { ImageScanner } from './image-scan';
import type { IdentityCheckProvider } from './identity';
import type { TextTranslator } from './translate';
import type { GifPartner } from './gifs';

/** Every outside service YuhShi uses sits behind one of these interfaces, swappable per country (Master Blueprint L4). */
export interface Providers {
  email: EmailProvider;
  ageCheck: AgeCheckProvider;
  payments: PaymentsProvider;
  /** Paying people out, in tests only: the real partners are chosen for each country (`payouts.ts`). */
  payouts?: PayoutPartner;
  textMessages: TextMessageProvider;
  /** YuhShi's own image scan (L26): never an outside service. Tests and local runs use the test scanner. */
  imageScan?: ImageScanner;
  /** The identity partner for the ID-check way back in; without it, that way is not offered. */
  identityCheck?: IdentityCheckProvider;
  /** Typed-text translation (B23) for "See in English" under comments; without it, that link is not offered. */
  translate?: TextTranslator | undefined;
  /** Free GIF partners for the GIF tab (KLIPY); without one, the tab shows only YuhShi's own GIFs. Tests pass `testGifs`. */
  gifs?: GifPartner;
}
export * from './google';
export * from './google-key';
