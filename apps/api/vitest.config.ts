import { defineConfig } from 'vitest/config';

// Every test starts its own database with every migration, and the first one also loads it: over 10 s on a busy CI runner.
// Video tests run FFmpeg for every upload (frame scan and Even volume measurement), which is slower on CI runners.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 30_000 } });
