/**
 * YuhPub hours in YuhPass Fam (M's list, 2026-12-23): the Go live panel says the minutes are the family's together,
 * never "this month" (bought minutes carry on), and offers Add YuhPub Hours through the one checkout when they run low.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const create = readFileSync(join(__dirname, '..', 'src', 'create', 'camera', 'Create.tsx'), 'utf8');

describe('YuhPub minutes on the Go live panel', () => {
  it('says shared with your team or your family when they are, and never this month', () => {
    expect(create).toMatch(/w\.tn\(pubMe\.team \? 'pub\.minutesTeam' : pubMe\.shared \? 'pub\.minutesShared' : 'pub\.minutesLeftNow', pubMe\.minutesLeft\)/);
    expect(create).not.toContain("w.t('pub.minutes'");
  });
  it('offers Add YuhPub Hours through the one checkout when minutes run low, then shows the new minutes', () => {
    expect(create).toMatch(/pubMe\.minutesLeft <= PUB\.warnMinutesLeft \?/);
    expect(create).toMatch(/buy\(\{ kind: 'hours', id: 'liveHours' \}\)\.then\(\(\) => void refreshPubMe\(\)\)/);
  });
});
