import { defineConfig } from 'vitest/config';

// Video tests run FFmpeg for every upload (frame scan and Even volume measurement), which is slower on CI runners.
export default defineConfig({ test: { testTimeout: 30_000 } });
