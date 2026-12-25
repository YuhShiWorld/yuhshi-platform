/** On a phone the app's shell draws it last, so it is on top already. */
import type { ReactNode } from 'react';

export const OverPage = ({ children }: { children: ReactNode }): ReactNode => children;
