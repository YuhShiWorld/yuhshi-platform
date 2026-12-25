import { defineConfig } from 'vitest/config';

// Every test starts its own database with every migration, and the first one also loads it: over 10 s on a busy CI runner.
// Video tests run FFmpeg for every upload (frame scan and Even volume measurement), which is slower on CI runners: one
// that posts eight real videos passed 30 s there (2026-12-25). A test ends as soon as it is done; the limit only stops one
// that hangs.
export default defineConfig({ test: { testTimeout: 120_000, hookTimeout: 30_000 } });
