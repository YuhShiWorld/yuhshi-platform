/** Continue with YuhShi's button: the style sheet companies link is made only from YuhShi's own values and never drifts. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buttonHtml, continueButtonCss } from '../lib/continue-button';

describe('the Continue with YuhShi button', () => {
  it('serves exactly the style sheet made from the tokens', () => {
    const file = readFileSync(join(__dirname, '..', 'public', 'brand', 'continue-with-yuhshi.css'), 'utf8');
    expect(file).toBe(continueButtonCss());
  });
  it('carries the official emblems from yuhshi.com and the button’s words', () => {
    const html = buttonHtml({ href: 'https://example.com/signin', theme: 'auto', shape: 'full' });
    expect(html).toContain('https://yuhshi.com/brand/yuhshi-emblem-light.svg');
    expect(html).toContain('https://yuhshi.com/brand/yuhshi-emblem-dark.svg');
    expect(html).toContain('<span>Continue with YuhShi</span>');
    expect(buttonHtml({ href: '#', theme: 'dark', shape: 'round', lang: 'ar' })).toContain('dir="rtl"');
  });
});
