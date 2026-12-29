/**
 * What stands at YuhShi's two addresses (registers/hosting.v1.json web, registers/addresses.v1.json hosts):
 *   app.yuhshi.com  the app's files; /staff the Console; /v1, /internal and Continue with YuhShi's discovery address the API,
 *                   so the sign-in cookie stays on one address
 *   yuhshi.com      the public site; status. and partners. go to their page there
 * What each page may use at all comes from registers/permissions.v1.json. Nothing here is kept or logged but failures.
 */
import { createServer, type OutgoingHttpHeaders } from 'node:http';
import { createServer as createServer2 } from 'node:http2';
import { resolve } from 'node:path';
import app from '../../app/app.json';
import addresses from '../../../registers/addresses.v1.json';
import navigation from '../../../registers/navigation.v1.json';
import status from '../../../registers/status.v1.json';
import { pagePolicy } from '@yuhshi/registers/permissions';
import { forward, type Req, type Res } from './forward';
import { sendFile } from './files';
import { passes } from './gate';
import { closedWatch, isOpen } from './closed';

export interface EdgeOptions {
  serve: 'app' | 'site';
  /** The API's own address, and where the Console and the site answer inside this machine. */
  api: string;
  console?: string;
  site?: string;
  /** The app's built files. */
  files?: string;
  /** The test address's password; null on live. */
  password?: string | null;
  /** Closed for maintenance without asking the API, when everything behind is off (YUHSHI_MAINTENANCE=1). */
  closed?: boolean;
  /** What proves to iPhones and Android phones that app.yuhshi.com belongs to the YuhShi app; public by design, known once the store accounts exist. */
  links?: { appleTeam?: string; androidCerts?: string[]; liteCerts?: string[] };
  /** HTTP/2 without TLS, for hosts that end TLS themselves and hand HTTP/2 on (Cloud Run): then an upload has no size limit of theirs. */
  h2c?: boolean;
}

export const APP_HEADERS: OutgoingHttpHeaders = {
  'permissions-policy': pagePolicy('app'),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'x-robots-tag': 'noindex, nofollow',
  // HTTPS only, everywhere on yuhshi.com (rule 17).
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
};

const APP_ID = app.expo.ios.bundleIdentifier;
/** The app's own screens open in the app; signing in for another company stays in the browser (apps/app/plugins/app-links.js). */
const IN_APP = [...new Set(navigation.screens.flatMap((s) => ('path' in s && s.path ? [s.path.split('/')[1]!] : [])))].filter((s) => s && s !== 'continue').concat(addresses.items.appLinks.shared).sort();

function wellKnown(name: string, links: NonNullable<EdgeOptions['links']>): object | null {
  if (name === 'apple-app-site-association' && links.appleTeam)
    return { applinks: { details: [{ appIDs: [`${links.appleTeam}.${APP_ID}`], components: IN_APP.flatMap((s) => (s === '@' ? [{ '/': '/@*' }] : [{ '/': `/${s}` }, { '/': `/${s}/*` }])) }] } };
  if (name === 'assetlinks.json') {
    // The app from the store, and YuhShi Lite (apps/lite-android), which shows this very address without an address bar.
    const says = ([[app.expo.android.package, links.androidCerts], ['com.yuhshi.lite', links.liteCerts]] as const).filter(([, certs]) => certs?.length);
    if (says.length) return says.map(([package_name, certs]) => ({ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name, sha256_cert_fingerprints: certs } }));
  }
  return null;
}

export function edge(o: EdgeOptions) {
  const root = resolve(o.files ?? '.');
  const watch = closedWatch(o.api, o.closed === true);
  const answer = async (req: Req, res: Res): Promise<void> => {
    const path = (req.url ?? '/').split('?')[0]!;
    if (path === '/health') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return void res.end('{"ok":true}');
    }
    if (!(await passes(req, res, o.password ?? null))) return;
    const hidden: OutgoingHttpHeaders = o.password ? { 'x-robots-tag': 'noindex, nofollow' } : {};
    // Short addresses of one page (status.yuhshi.com, partners.yuhshi.com) go to it on yuhshi.com, on staging too.
    const host = String(req.headers.host ?? req.headers[':authority'] ?? '').split(':')[0]!;
    const page = Object.entries(status.hosts).find(([h]) => h.split('.')[0] === host.split('.')[0])?.[1];
    if (o.serve === 'site' && page && host.endsWith('yuhshi.com')) {
      res.writeHead(308, { location: `https://${host.split('.').slice(1).join('.')}${page}`, 'cache-control': 'public, max-age=3600' });
      return void res.end();
    }
    if (!(await isOpen(req, res, watch, o.serve, o.closed === true))) return;
    if (o.serve === 'site') return forward(req, res, o.site!, hidden);
    if (/^\/(v1|internal)\//.test(path) || path === '/.well-known/openid-configuration') return forward(req, res, o.api);
    if (path === '/staff' || path.startsWith('/staff/')) return forward(req, res, o.console!);
    if (path.startsWith('/.well-known/')) {
      const file = wellKnown(path.slice('/.well-known/'.length), o.links ?? {});
      if (path.endsWith('/security.txt')) res.writeHead(302, { location: `https://${host.replace(/^app\./, '')}${path}` });
      else res.writeHead(file ? 200 : 404, { 'content-type': file ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': file ? 'public, max-age=3600' : 'no-store' });
      return void res.end(file ? JSON.stringify(file) : undefined);
    }
    return sendFile(req, res, root, APP_HEADERS);
  };
  const handle = (req: Req, res: Res) =>
    void answer(req, res).catch((err) => {
      console.error('edge', String(err));
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end();
    });
  return o.h2c ? createServer2({}, handle as never) : createServer(handle as never);
}
