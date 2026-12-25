/** YuhDuet's doors: any screen opens the recorder with a video's id (`DuetHost`, mounted once in the shell). */
let show: ((videoId: string) => void) | null = null;
export const onDuet = (f: (videoId: string) => void): (() => void) => {
  show = f;
  return () => {
    if (show === f) show = null;
  };
};
export const openDuet = (videoId: string): void => show?.(videoId);

/** On a posted YuhDuet: the first video and whose it is. */
export type DuetWithView = { id: string; username: string | null; displayName: string | null };
