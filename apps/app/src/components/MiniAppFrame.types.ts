import type { Shared } from '@yuhshi/registers/together';

export type FrameProps = {
  /** The page to run, on YuhShi's own server. */
  url: string;
  headers: Record<string, string> | undefined;
  title: string;
  /** Said to the app when it is ready: the language, direction and look the person uses. */
  hello: Record<string, unknown>;
  onUse: (use: string, write: unknown, writing: boolean) => Promise<{ ok: true; value: unknown } | { ok: false; why: string }>;
  /** Shown to everyone in a G-YuhGo: what the copies share, told to the app as it changes. */
  shared?: Shared | null;
  onReady: () => void;
  onClose: () => void;
  onFail: () => void;
};
