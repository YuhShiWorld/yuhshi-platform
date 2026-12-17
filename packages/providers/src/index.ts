export * from './email';
export * from './age';
export * from './payments';
export * from './messaging';
export * from './vault';
export * from './connection-tests';
export * from './files';
export * from './image-scan';
export * from './identity';
export * from './text-partners';
export * from './identity-partners';
export * from './translate';

import type { EmailProvider } from './email';
import type { AgeCheckProvider } from './age';
import type { PaymentsProvider } from './payments';
import type { TextMessageProvider } from './messaging';
import type { ImageScanner } from './image-scan';
import type { IdentityCheckProvider } from './identity';
import type { TextTranslator } from './translate';

/** Every outside service YuhShi uses sits behind one of these interfaces, swappable per country (Master Blueprint L4). */
export interface Providers {
  email: EmailProvider;
  ageCheck: AgeCheckProvider;
  payments: PaymentsProvider;
  textMessages: TextMessageProvider;
  /** YuhShi's own image scan (L26): never an outside service. Tests and local runs use the test scanner. */
  imageScan?: ImageScanner;
  /** The identity partner for the ID-check way back in; without it, that way is not offered. */
  identityCheck?: IdentityCheckProvider;
  /** Typed-text translation (B23) for "See in English" under comments; without it, that link is not offered. */
  translate?: TextTranslator;
}
