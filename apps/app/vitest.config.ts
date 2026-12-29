import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const mock = (f: string) => fileURLToPath(new URL(`./test/mocks/${f}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // Every language at once, as on a server; parts.test.tsx tests how the app takes one when it is needed.
      { find: /^@yuhshi\/i18n$/, replacement: fileURLToPath(new URL('../../packages/i18n/src/all.ts', import.meta.url)) },
      { find: /^react-native$/, replacement: 'react-native-web' },
      { find: /^react-native-svg$/, replacement: mock('react-native-svg.tsx') },
      { find: /^expo-status-bar$/, replacement: mock('expo.tsx') },
      { find: /^react-native-safe-area-context$/, replacement: mock('safe-area.tsx') },
      { find: /^expo-font$/, replacement: mock('expo.tsx') },
      { find: /^expo-audio$/, replacement: mock('expo-audio.ts') },
      { find: /^expo-image-(picker|manipulator)$/, replacement: mock('expo-image.ts') },
      { find: /^expo-video$/, replacement: mock('expo-video.tsx') },
      { find: /^expo-document-picker$/, replacement: mock('expo-document-picker.ts') },
      { find: /^@expo-google-fonts\/figtree\/.*$/, replacement: mock('expo.tsx') },
    ],
  },
  define: { 'process.env.EXPO_PUBLIC_PREVIEW': JSON.stringify('1') },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 60000,
  },
});
