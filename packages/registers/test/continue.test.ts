import { describe, expect, it } from 'vitest';
import { continueRules, limits, neverReachable, readScopes } from '../src/continue';

describe('Continue with YuhShi register', () => {
  it('reads only the scopes it has, and always needs openid', () => {
    expect(readScopes('openid profile email')).toEqual(['openid', 'profile', 'email']);
    expect(readScopes('email openid adult')).toEqual(['openid', 'email', 'adult']);
    expect(readScopes('profile')).toBeNull();
    for (const n of neverReachable) expect(readScopes(`openid ${n}`)).toBeNull();
    expect(readScopes('openid messages')).toBeNull();
  });
  it('keeps the owner’s decisions', () => {
    expect(continueRules.button.words).toBe('Continue with YuhShi');
    expect(continueRules.price.free).toBe(true);
    expect(continueRules.addresses.relay).toBe('relay.yuhshi.com');
    expect(continueRules.addresses.guides).toBe('/developers/continue');
    expect(limits.codeSeconds).toBeLessThanOrEqual(60);
  });
});
