import { describe, expect, it } from 'vitest';
import { iconNames, icons, iconSvg } from '../src/index';

describe('synced YuhShi UI icons', () => {
  it('has the full v1 set', () => expect(iconNames.length).toBeGreaterThanOrEqual(66));
  it('every icon uses currentColor only', () => {
    for (const n of iconNames) expect(icons[n].svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
  it('tabs have selected versions', () => {
    for (const t of ['world', 'discover', 'yuhshi', 'phrasebook', 'profile'] as const) {
      expect(iconSvg(t, true)).toContain('fill-opacity="0.16"');
    }
  });
});

describe('synced YuhShi country flags', () => {
  it('has every one of the 247 countries and territories in one flag file, drawn at once after one load', async () => {
    const { flagCodes, loadFlag, loadFlags, isFlagCode, flagSvg, flagsReady } = await import('../src/flags/index');
    expect(flagCodes).toHaveLength(247);
    expect(isFlagCode('za')).toBe(true);
    expect(flagsReady()).toBe(false);
    expect(flagSvg('NG')).toBeUndefined();
    expect(flagSvg('XX')).toBeNull();
    const all = await loadFlags();
    expect(Object.keys(all)).toHaveLength(247);
    expect(flagSvg('ng')).toContain('aria-hidden="true"');
    expect(await loadFlag('NG')).toBe(flagSvg('NG'));
    expect(await loadFlag('XX')).toBeNull();
  });
});
