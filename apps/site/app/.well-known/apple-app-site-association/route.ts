import { links } from '@yuhshi/registers/links';

/**
 * iOS universal links (rule 14): the addresses that open in the YuhShi app when it is installed. Served only once
 * the Apple team id is set (APPLE_TEAM_ID), so nothing half-made is ever published.
 */
export function GET(): Response {
  const team = process.env.APPLE_TEAM_ID;
  if (!team) return new Response('Not found', { status: 404 });
  const paths = [...links.kinds.map((k) => k.path.split('{')[0] + '*'), '/@*', '/*/@*'];
  return Response.json({ applinks: { details: [{ appIDs: [`${team}.com.yuhshi.app`], components: paths.map((p) => ({ '/': p })) }] } });
}
