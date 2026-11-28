export * from './email';

/** Every outside service Yuhshi uses sits behind one of these interfaces (Master Blueprint L4). */
export interface Providers {
  email: import('./email').EmailProvider;
}
