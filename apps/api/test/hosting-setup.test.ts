/** Rule "hosting" (registers/hosting.v1.json; rule 47): the Google Cloud set-up agrees with the registers it serves. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import hosting from '../../../registers/hosting.v1.json';
import { calls } from '@yuhshi/registers/calls';
import { now } from '@yuhshi/registers/now';
import licences from '../../../registers/licences.v1.json';

const root = join(import.meta.dirname, '..', '..', '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const svc = (id: string) => hosting.services.find((s) => s.id === id)! as (typeof hosting.services)[number] & { host?: string; ports?: Record<string, number> };

describe('rule "hosting"', () => {
  it('nothing is tied to one provider (owner, 2026-12-18)', () => {
    expect(Object.keys(hosting.providers.portable)).toEqual(['api', 'database', 'media', 'vault', 'servers']);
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
    expect(hosting.waitsFor[0]).toMatch(/^googleCloud:/);
  });
  it('every server program has a licence G10 allows (LGPL only for FFmpeg, used unchanged on the server; ClamAV is the owner’s one exception)', () => {
    expect(licences.exceptions.programs.map((p) => p.name)).toEqual(['ClamAV']);
    expect(hosting.programs.filter((p) => p.name === 'ClamAV')).toMatchObject([{ where: 'scan', licence: 'GPL-2.0-only' }]);
    for (const p of hosting.programs.filter((x) => x.name !== 'ClamAV')) {
      const ok = licences.allowed.licences.includes(p.licence) || (p.where === 'api' && licences.weakCopyleft.licences.includes(p.licence));
      expect(ok, `${p.name}: ${p.licence}`).toBe(true);
    }
  });
});
