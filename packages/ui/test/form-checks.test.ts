// @vitest-environment jsdom
/** Ordinary web forms on yuhshi.com and in the Console (rule "before-sending"). */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fixFor, watchForms } from '../../registers/src/form-checks';

let stop = () => {};
afterEach(() => stop());
const page = () => {
  document.body.innerHTML = '<form><div class="field"><label for="e">Email</label><input id="e" type="email" required aria-describedby="h"><p id="h">Hint</p></div><label class="check"><input id="c" type="checkbox" required><span>Yes</span></label><button>Send</button></form>';
  Element.prototype.scrollIntoView ??= () => {};
  stop = watchForms(document);
  return { form: document.querySelector('form')!, e: document.querySelector<HTMLInputElement>('#e')!, c: document.querySelector<HTMLInputElement>('#c')! };
};
const type = (el: HTMLInputElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };

describe('before a web form is sent', () => {
  it('says what to do under every box that isn’t right, and takes the person to the first', async () => {
    const { form, e, c } = page();
    expect(form.checkValidity()).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    expect([...document.querySelectorAll('.form-need')].map((x) => x.textContent)).toEqual(['Write your email address.', 'Tick this to go on.']);
    expect(document.activeElement).toBe(e);
    expect(e.getAttribute('aria-invalid')).toBe('true');
    const [hint, need] = e.getAttribute('aria-describedby')!.split(' ');
    expect(hint).toBe('h');
    expect(document.getElementById(need!)!.textContent).toBe('Write your email address.');
    // Pressed again: said once, not twice.
    form.checkValidity();
    expect(document.querySelectorAll('.form-need')).toHaveLength(2);
    c.checked = true;
    c.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.querySelectorAll('.form-need')).toHaveLength(1);
  });
  it('the words go as soon as the box is right, and leave its hint', () => {
    const { form, e } = page();
    form.checkValidity();
    type(e, 'amara');
    form.checkValidity();
    expect(document.querySelector('.form-need')!.textContent).toContain('amara@example.com');
    type(e, 'amara@example.com');
    expect(e.hasAttribute('aria-invalid')).toBe(false);
    expect(e.getAttribute('aria-describedby')).toBe('h');
  });
  it('has a sentence for every kind of box', () => {
    expect(fixFor('select', { valueMissing: true })).toBe('Choose one.');
    expect(fixFor('text', { tooShort: true }, { minLength: 20, length: 4 })).toBe('Write at least 20 letters. There are 4 now.');
    expect(fixFor('number', { rangeUnderflow: true }, { min: '5' })).toBe('Write 5 or more.');
    expect(fixFor('url', { typeMismatch: true })).toContain('https://');
  });
  it('is on every page of the site, and no form there turns it off', () => {
    const site = join(import.meta.dirname, '../../../apps/site');
    expect(readFileSync(join(site, 'app/[lang]/layout.tsx'), 'utf8')).toMatch(/<FormChecks \/>/);
    for (const d of ['app', 'components']) for (const f of readdirSync(join(site, d), { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.tsx'))) expect(readFileSync(join(site, d, f), 'utf8'), f).not.toMatch(/noValidate/);
  });
});
