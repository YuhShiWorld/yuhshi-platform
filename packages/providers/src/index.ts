export * from './email';
export * from './age';
export * from './payments';
export * from './messaging';
export * from './vault';
export * from './connection-tests';
export * from './files';
export * from './images';

import type { EmailProvider } from './email';
import type { AgeCheckProvider } from './age';
import type { PaymentsProvider } from './payments';
import type { TextMessageProvider } from './messaging';
import type { ImageSafetyProvider } from './images';

/** Every outside service Yuhshi uses sits behind one of these interfaces, swappable per country (Master Blueprint L4). */
export interface Providers {
  email: EmailProvider;
  ageCheck: AgeCheckProvider;
  payments: PaymentsProvider;
  textMessages: TextMessageProvider;
  /** Profile and cover photo checks (L26). Tests and local runs use the test partner when none is given. */
  imageSafety?: ImageSafetyProvider;
}
