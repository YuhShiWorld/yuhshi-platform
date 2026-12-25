/** NOTICE (registers/notice.v1.json): what the code itself must keep to. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { notice, popUp, type PopUpId } from '@yuhshi/registers/notice';

const root = join(__dirname, '../../..');

describe('NOTICE in the code', () => {
  it('costs nothing: alerts and calls never go out as text messages', () => {
    for (const f of ['apps/api/src/modules/ring.ts', 'apps/api/src/modules/push.ts']) expect(readFileSync(join(root, f), 'utf8')).not.toMatch(/textMessages/);
  });
  it('are all on the register: every host in the app, and nothing that is gone', () => {
    const files = (readdirSync(join(root, 'apps/app/src'), { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx')).map((f) => `apps/app/src/${f.replace(/\\/g, '/')}`);
    const hosts = files.filter((f) => /export function (\w+Host|IncomingCalls)\b/.test(readFileSync(join(root, f), 'utf8')));
    const known = new Set([...(Object.keys(notice.popUps.of) as PopUpId[]).map((id) => popUp(id).file), ...Object.keys(notice.popUps.hosts)]);
    expect(hosts.filter((f) => !known.has(f))).toEqual([]);
    expect([...known].filter((f) => !existsSync(join(root, f)))).toEqual([]);
    for (const id of Object.keys(notice.popUps.of) as PopUpId[]) {
      expect(notice.popUps.order).toContain(popUp(id).order);
      expect(notice.popUps.shapes).toContain(popUp(id).shape);
      // One that comes by itself waits its turn with the controller.
      if (!popUp(id).asked) expect(readFileSync(join(root, popUp(id).file), 'utf8'), id).toContain(`usePopUp('${id}'`);
    }
  });
});
