import type { NextConfig } from 'next';
import permissions from '../../registers/permissions.v1.json';

/** What these pages may use at all (registers/permissions.v1.json pages); the test in packages/registers keeps it like pagePolicy. */
const open: string[] = permissions.pages.site;
const policy = [...open.map((f) => `${f}=(self)`), ...permissions.pages.shut.filter((f) => !open.includes(f)).map((f) => `${f}=()`)].join(', ');

const config: NextConfig = {
  transpilePackages: ['@yuhshi/tokens', '@yuhshi/geo', '@yuhshi/contracts', '@yuhshi/registers', '@yuhshi/icons', '@yuhshi/fonts'],
  poweredByHeader: false,
  // proxy.ts puts an address right in one step; a redirect of Next's own first would make it two.
  skipTrailingSlashRedirect: true,
  // One "not found" screen with Back and Home for every unknown address (Navigation Framework L16).
  experimental: { globalNotFound: true },
  async headers() {
    return [
      // The fonts carry a mark of their content in their names (packages/fonts), so they are kept for good.
      { source: '/fonts/:piece(.*\\.woff2)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: policy },
          { key: 'X-Frame-Options', value: 'DENY' },
          // Rule 17: HTTPS only, everywhere on yuhshi.com.
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
        ],
      },
    ];
  },
};

export default config;
