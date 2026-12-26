import { describe, expect, it } from 'vitest';
import navigation from '../../../registers/navigation.v1.json';
import universal from '../../../registers/universal.v1.json';
import { helpOf, screenHelp } from '../src/screen-help';

describe('rule "screen-help"', () => {
  it('is in the shared rules', () => expect(universal.rules.map((r) => r.id)).toContain('screen-help'));
  it('says what every screen of the app is for, by itself or through the one above it', () => {
    const app = (navigation.screens as Array<{ id: string; tab?: string | null }>).filter((s) => s.tab);
    expect(app.length).toBeGreaterThan(100);
    expect(app.filter((s) => !helpOf(s.id)).map((s) => s.id)).toEqual([]);
    expect(helpOf('settings.safety.rights')).toBe('settings.safety');
  });
  it('names only screens that exist, once', () => {
    const ids = navigation.screens.map((s) => s.id);
    expect(screenHelp.screens.filter((s) => !ids.includes(s))).toEqual([]);
    expect(new Set(screenHelp.screens).size).toBe(screenHelp.screens.length);
  });
});
