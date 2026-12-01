import type { NextConfig } from 'next';

/**
 * The staff console lives at app.yuhshi.com/staff, beside the app, so the device-bound sign-in
 * cookie (__Host-, app.yuhshi.com only, L15) reaches the API with no new cookie and no cross-site calls.
 * In production the edge sends /internal and /v1 to the API. On a laptop, YUHSHI_API_ORIGIN does the same.
 */
const api = process.env.YUHSHI_API_ORIGIN;

const config: NextConfig = {
  basePath: '/staff',
  transpilePackages: ['@yuhshi/tokens', '@yuhshi/registers', '@yuhshi/icons', '@yuhshi/brand'],
  poweredByHeader: false,
  async rewrites() {
    if (!api) return [];
    return [
      { source: '/internal/:path*', destination: `${api}/internal/:path*`, basePath: false },
      { source: '/v1/:path*', destination: `${api}/v1/:path*`, basePath: false },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self)' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default config;
