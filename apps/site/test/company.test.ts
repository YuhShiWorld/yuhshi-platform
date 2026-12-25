/** About, careers, newsroom and the safety centre (registers/company-pages.v1.json). */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contacts, isLive } from '@yuhshi/registers';
import { companyPages } from '@yuhshi/registers/company-pages';
import { mailbox } from '../lib/company';
import { stepFor } from '../lib/addresses';

const root = join(__dirname, '..');
describe('company pages', () => {
  it('are live, and old and other words lead to them for good', () => {
    for (const id of ['about', 'careers', 'press', 'yuhsafe']) expect(isLive(id)).toBe(true);
    expect(stepFor('/press', '')).toEqual({ redirect: '/newsroom', status: 301 });
    expect(stepFor('/trust', '')).toEqual({ redirect: '/safety', status: 301 });
    expect(stepFor('/careers/safety-reviewer', '')).toEqual({ page: { path: '/en/careers/safety-reviewer' } });
    expect(stepFor('/newsroom/new-in-lagos-abcdefgh', '')).toEqual({ page: { path: '/en/newsroom/new-in-lagos-abcdefgh' } });
  });
  it('show an address only while its mailbox is in use', () => {
    for (const c of contacts.contacts) expect(mailbox(c.id), c.id).toBe(c.kind === 'mailbox' && c.status === 'in-use' ? c.address : null);
  });
  it('offer every official logo as SVG and PNG', () => {
    const page = readFileSync(join(root, 'app/[lang]/newsroom/page.tsx'), 'utf8');
    for (const l of companyPages.logos) {
      expect(page).toContain(`'${l}'`);
      for (const type of ['svg', 'png']) expect(existsSync(join(root, `public/brand/${l}.${type}`)), `${l}.${type}`).toBe(true);
    }
  });
});
