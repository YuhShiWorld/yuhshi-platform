/**
 * One list for every permission (rule "permissions"; registers/permissions.v1.json; build session M1): what the phone
 * builds really carry, every place in the code that could ask for something, and what each web address may use. Anything
 * not on the list fails here.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { androidAllowed, iosReasons, pagePolicy, permissions } from '@yuhshi/registers/permissions';
import app from '../app.json';

const root = join(__dirname, '../../..');
const files = (dir: string) => (readdirSync(join(root, dir), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/node_modules|\.next/.test(f)).map((f) => join(dir, f).replace(/\\/g, '/'));

describe('the phone builds', () => {
  // What `expo prebuild` would write, with every library's own additions.
  const built = JSON.parse(execFileSync('npx', ['expo', 'config', '--type', 'introspect', '--json'], { cwd: join(root, 'apps/app'), encoding: 'utf8', env: { ...process.env, EXPO_OFFLINE: '1', CI: '1' }, maxBuffer: 5e7, stdio: ['ignore', 'pipe', 'ignore'] })) as { _internal: { modResults: { android: { manifest: { manifest: { 'uses-permission': { $: Record<string, string> }[] } } }; ios: { infoPlist: Record<string, unknown> } } } };
  const { android, ios } = built._internal.modResults;
  const lines = android.manifest.manifest['uses-permission'].map((p) => p.$);
  const removed = lines.filter((p) => p['tools:node'] === 'remove').map((p) => p['android:name']!);
  const carried = lines.filter((p) => p['tools:node'] !== 'remove').map((p) => p['android:name']!).filter((n) => !removed.includes(n));

  it('Android carries nothing that is not on the list, and really has the camera and microphone', () => {
    expect(carried.filter((n) => !androidAllowed().includes(n))).toEqual([]);
    expect(carried).toEqual(expect.arrayContaining(['android.permission.CAMERA', 'android.permission.RECORD_AUDIO']));
    expect([...app.expo.android.blockedPermissions].sort()).toEqual([...permissions.takenOut.android].sort());
    expect(removed).toEqual(expect.arrayContaining(permissions.takenOut.android));
  });
  it('an iPhone shows exactly the reasons on the list', () => {
    const reasons = Object.fromEntries(Object.entries(ios.infoPlist).filter(([k]) => k.endsWith('UsageDescription')));
    expect(reasons).toEqual(iosReasons());
    expect(ios.infoPlist.UIBackgroundModes ?? []).toEqual(permissions.givenWithoutAsking.iosBackground.map((b) => b.name));
  });
});

describe('the code', () => {
  const doors: [RegExp, string[]][] = [
    // The camera and microphone open only through permissions.ts.
    [/getUserMedia/, ['apps/app/src/media-door.ts', 'apps/app/src/media-door.native.ts']],
    [/requestCameraPermissionsAsync/, ['apps/app/src/media-door.native.ts', 'apps/app/src/photograph.ts']],
    [/requestMicrophonePermissionsAsync/, ['apps/app/src/media-door.native.ts']],
    [/requestRecordingPermissionsAsync/, ['apps/app/src/create/video/Sound.tsx', 'apps/app/src/screens/Names.tsx', 'apps/app/src/screens/Sounds.tsx']],
    [/Notification\.requestPermission|Notifications\.requestPermissionsAsync/, ['apps/app/src/push.ts', 'apps/app/src/push.native.ts']],
    [/MediaLibrary\.requestPermissionsAsync/, ['apps/app/src/save/save.native.tsx']],
    [/storage\??\.persist\??\./, ['apps/app/src/media-door.ts']],
    // A screen is shown in a call only through permissions.ts (registers/calls.v1.json screenShare).
    [/getDisplayMedia/, ['apps/app/src/media-door.ts']],
    // Nobody shares a place, an address book or a calendar.
    [/navigator\.geolocation|navigator\.contacts|navigator\.bluetooth|navigator\.usb|expo-(location|contacts|calendar|tracking-transparency)/, []],
  ];
  const all = ['apps/app/src', 'apps/site/app', 'apps/site/components', 'apps/site/lib', 'apps/console/app', 'apps/console/components', 'packages/ui/src'].flatMap(files);
  for (const [what, allowed] of doors)
    it(`${what.source.slice(0, 40)} is only where the list says`, () => {
      expect(all.filter((f) => what.test(readFileSync(join(root, f), 'utf8'))).filter((f) => !allowed.includes(f))).toEqual([]);
    });
  it('those that record in their own way ask first', () => {
    for (const f of ['apps/app/src/create/video/Sound.tsx', 'apps/app/src/screens/Names.tsx', 'apps/app/src/photograph.ts']) expect(readFileSync(join(root, f), 'utf8'), f).toContain('mayStart(');
  });
  it('no package that could ask for more has been added', () => {
    const deps = Object.keys((JSON.parse(readFileSync(join(root, 'apps/app/package.json'), 'utf8')) as { dependencies: Record<string, string> }).dependencies);
    expect(deps.filter((d) => /location|contacts|calendar|sensors|bluetooth|tracking|ads/.test(d))).toEqual([]);
  });
});

it('the public site and the Console allow only what their list says', async () => {
  for (const page of ['site', 'console'] as const) {
    const config = ((await import(`../../${page}/next.config.ts`)) as { default: { headers: () => Promise<{ headers: { key: string; value: string }[] }[]> } }).default;
    const sent = (await config.headers()).flatMap((h) => h.headers).filter((h) => h.key === 'Permissions-Policy').map((h) => h.value);
    expect(sent).toEqual([pagePolicy(page)]);
  }
});
