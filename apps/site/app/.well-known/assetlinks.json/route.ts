/**
 * Android app links (rule 14): served only once the app's signing fingerprints are set (ANDROID_CERT_SHA256,
 * comma separated), so nothing half-made is ever published.
 */
export function GET(): Response {
  const prints = (process.env.ANDROID_CERT_SHA256 ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!prints.length) return new Response('Not found', { status: 404 });
  return Response.json([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.yuhshi.app', sha256_cert_fingerprints: prints } }]);
}
