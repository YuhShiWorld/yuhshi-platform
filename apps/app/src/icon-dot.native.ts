/** The phone apps: Android puts its own dot on the icon with an alert; iPhone knows only numbers, so there is none. */
export const dotWorks = (): boolean => false;
export const useIconDot = (_on: boolean): void => undefined;
