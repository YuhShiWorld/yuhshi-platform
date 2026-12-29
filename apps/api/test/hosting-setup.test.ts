/** Rule "hosting" (registers/hosting.v1.json; rule 47): the Google Cloud set-up agrees with the registers it serves. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import hosting from '../../../registers/hosting.v1.json';
import { calls } from '@yuhshi/registers/calls';
import { now } from '@yuhshi/registers/now';
import addresses from '../../../registers/addresses.v1.json';
import connectors from '../../../registers/connectors.v1.json';
import licences from '../../../registers/licences.v1.json';

const root = join(import.meta.dirname, '..', '..', '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const svc = (id: string) => hosting.services.find((s) => s.id === id)! as (typeof hosting.services)[number] & { host?: string; ports?: Record<string, number> };

describe('rule "hosting"', () => {
  it('nothing is tied to one provider (owner, 2026-12-18)', () => {
    expect(Object.keys(hosting.providers.portable)).toEqual(['web', 'api', 'database', 'media', 'vault', 'servers']);
    const main = read('apps/api/src/main.ts');
    for (const setting of ['YUHSHI_VAULT', 'YUHSHI_VAULT_KEY', 'YUHSHI_FILES_BUCKET', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'DATABASE_URL']) expect(main).toContain(setting);
    for (const f of ['infra/servers/rooms-startup.sh', 'infra/servers/relay-startup.sh', 'infra/servers/scan-startup.sh']) {
      const s = read(f);
      expect(s).toContain('/etc/yuhshi/server.env');
      expect(s).toContain('metadata.google.internal');
    }
  });
  it('serves the addresses the apps already use', () => {
    expect(calls.gyuhgo.server.url).toBe(`wss://${svc('rooms').host}`);
    expect(calls.gyuhgo.server.api).toBe(`https://${svc('rooms').host}`);
    for (const u of now.calls.relay.urls) expect(u).toContain(`${svc('relay').host}:`);
    expect(now.calls.relay.urls.some((u) => u.includes(`:${svc('relay').ports!.turns}?`))).toBe(true);
    expect(now.calls.relay.urls.some((u) => u.includes(`:${svc('relay').ports!.turn}?`))).toBe(true);
  });
  it('the servers listen where the register says', () => {
    const rooms = read('infra/servers/rooms-startup.sh');
    const p = svc('rooms').ports!;
    expect(rooms).toContain(`tcp_port: ${p.rtcTcp}`);
    expect(rooms).toContain(`port_range_start: ${p.rtcUdpFrom}`);
    expect(rooms).toContain(`port_range_end: ${p.rtcUdpTo}`);
    const relay = read('infra/servers/relay-startup.sh');
    const r = svc('relay').ports!;
    expect(relay).toContain(`listening-port=${r.turn}`);
    expect(relay).toContain(`tls-listening-port=${r.turns}`);
    expect(relay).toContain(`min-port=${r.relayUdpFrom}`);
    expect(relay).toContain(`max-port=${r.relayUdpTo}`);
    // YuhPub replays: the recorder, Redis kept on the machine, and signed notices to the API route that takes them.
    expect(rooms).toContain('livekit/egress');
    expect(rooms).toContain('bind 127.0.0.1');
    expect(rooms).toContain('$api/internal/v1/rooms/notices');
    expect(read('apps/api/src/modules/pub.ts')).toContain("'/internal/v1/rooms/notices'");
    expect(read('infra/gcloud/deploy.sh')).toContain('roles/storage.objectCreator');
    // The relay never reaches private networks, and passwords are the API's time-limited ones.
    expect(relay).toContain('use-auth-secret');
    expect(relay).toContain('denied-peer-ip=10.0.0.0-10.255.255.255');
  });
  it('the vault names deploy.sh makes are the ones the API reads', () => {
    const deploy = read('infra/gcloud/deploy.sh');
    expect(deploy).toContain('sid() { echo "yuhshi__${1//\\//__}"; }');
    expect(read('packages/providers/src/google.ts')).toContain("`yuhshi__${name.replaceAll('/', '__')");
    for (const name of ['rooms/$vaultEnv/key', 'rooms/$vaultEnv/secret', 'relay/$vaultEnv/secret', 'rooms/$vaultEnv/api', 'rooms/$vaultEnv/url', 'relay/$vaultEnv/urls', 'database/$vaultEnv/url', 'scan/$vaultEnv/secret', 'scan/$vaultEnv/url']) expect(deploy).toContain(name);
    expect(read('apps/api/src/modules/rooms.ts')).toContain('`rooms/${env}/url`');
    expect(read('apps/api/src/modules/now.ts')).toContain('`relay/${env}/urls`');
    for (const n of ['url', 'secret']) expect(read('apps/api/src/market/file-check.ts')).toContain('`scan/${ctx.environment}/' + n + '`');
  });
  it('no keys in GitHub, and only what truly needs the owner waits', () => {
    expect(hosting.github.variables).toEqual(['GCP_PROJECT', 'GCP_WORKLOAD_IDENTITY_PROVIDER', 'GCP_DEPLOY_SERVICE_ACCOUNT']);
    const wf = read('.github/workflows/deploy.yml');
    for (const v of hosting.github.variables) expect(wf).toContain(`vars.${v}`);
    expect(wf).not.toMatch(/secrets\.[A-Z]/);
    expect(wf).toContain('id-token: write');
    expect(hosting.waitsFor).toHaveLength(1);
    expect(hosting.waitsFor[0]).toMatch(/^server:/);
  });
  it('every server program has a licence G10 allows (LGPL only for FFmpeg, used unchanged on the server; ClamAV is the owner’s one exception)', () => {
    expect(licences.exceptions.programs.map((p) => p.name)).toEqual(['ClamAV']);
    expect(hosting.programs.filter((p) => p.name === 'ClamAV')).toMatchObject([{ where: 'scan', licence: 'GPL-2.0-only' }]);
    for (const p of hosting.programs.filter((x) => x.name !== 'ClamAV')) {
      const ok = licences.allowed.licences.includes(p.licence) || (p.where === 'api' && licences.weakCopyleft.licences.includes(p.licence));
      expect(ok, `${p.name}: ${p.licence}`).toBe(true);
    }
  });
  it('the app, the Console and the public site have a place too, private on staging', () => {
    const web = svc('web') as unknown as { services: Record<string, string>; env: Record<string, string>; image: string };
    expect(web.services).toEqual({ app: addresses.hosts.app, site: addresses.hosts.public });
    const deploy = read('infra/gcloud/deploy.sh');
    const main = read('apps/edge/src/main.ts');
    for (const v of Object.keys(web.env)) {
      expect(deploy).toContain(v);
      expect(main).toContain(v);
    }
    // Live never asks for a password; staging always does.
    expect(deploy).toContain('door=(); [ "$env" = live ] ||');
    expect(read('.github/workflows/deploy.yml')).toContain(web.image);
    expect(`https://${svc('api').host}`).toBe(new URL(connectors.webhookBase).origin);
    // Cloud Run takes 32 MiB in one HTTP/1 request, and YuhShi sends more: HTTP/2 on both, and the API's clock stays awake.
    expect(deploy.match(/--use-http2/g)).toHaveLength(2);
    expect(deploy).toContain('--no-cpu-throttling');
    // Services are found by name, never by their place in the list.
    expect(deploy).not.toContain("['services'][");
  });
  it('the email company is kept where the Console keeps it', () => {
    const settings = read('infra/gcloud/settings.sh');
    const company = connectors.connectors.find((c) => c.id === 'email-company')!;
    for (const f of company.fields) expect(settings).toContain(`connections/email-company/$vaultEnv/${f.id}`);
    expect(settings).not.toMatch(/echo .*\$a/);
  });
  it('runs on any rented server, never on Google Cloud (owner, 2026-12-29)', () => {
    const at = 'infra/anywhere/';
    const [setup, update, compose, caddy] = ['setup.sh', 'update.sh', 'compose.yaml', 'Caddyfile'].map((f) => read(at + f)) as [string, string, string, string];
    for (const f of [setup, update, compose, caddy]) expect(f.replace(/Google Cloud is not to be used/g, '')).not.toMatch(/google|gcloud|gcr\.io/i);
    const p = hosting.anywhere.ports;
    // The room server's numbers and the relay's never meet on one machine.
    expect(p.rooms.udpTo).toBeLessThan(p.relay.udpFrom);
    for (const line of [`port_range_start: ${p.rooms.udpFrom}`, `port_range_end: ${p.rooms.udpTo}`, `min-port=${p.relay.udpFrom}`, `max-port=${p.relay.udpTo}`, `listening-port=${p.relay.turn}`, `tls-listening-port=${p.relay.turns}`]) expect(setup).toContain(line);
    // It gives the API every key the Google set-up did.
    for (const n of ['rooms/test/key', 'rooms/test/secret', 'rooms/test/api', 'rooms/test/url', 'relay/test/secret', 'relay/test/urls', 'scan/test/url', 'scan/test/secret']) expect(update).toContain(`'${n}'`);
    // Nothing but Caddy, the room server and the relay is open: every other port is this machine's own.
    for (const m of compose.matchAll(/ports: \["([^"]+)"/g)) expect(m[1]).toMatch(/^127\.0\.0\.1:/);
    // The test address always asks for its password, and the relay refuses private networks.
    expect(compose).toContain('YUHSHI_PRIVATE_PASSWORD: "${PRIVATE_PASSWORD:?}"');
    expect(setup).toContain("grep '^denied-peer-ip='");
    for (const n of hosting.anywhere.names) expect(caddy).toContain(`${n}{$DOMAIN}`);
  });
});
