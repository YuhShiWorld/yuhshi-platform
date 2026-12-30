/**
 * One control shape across the whole ecosystem (owner, 2026-12-01: "Everything is supposed to be perfect and the
 * same through the entire YuhShi ecosystem"). Text boxes, username boxes, selects and buttons in the app, the staff
 * console and the public site all take their height, corners, edge, label and hint from @yuhshi/tokens `control`.
 * This test fails when any of them draws its own.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { control, parts, radius, touchTarget } from '@yuhshi/tokens';

const root = join(process.cwd(), '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === 'dist' || name === '.next') continue;
    const p = join(dir, name);
    if (statSync(join(root, p)).isDirectory()) files(p, ext, out);
    else if (ext.test(name)) out.push(p);
  }
  return out;
}

describe('one control shape', () => {
  it('is a 48 px pill with the label above and the footnote hint below', () => {
    expect(control.height).toBe(touchTarget.comfortable);
    expect(control.radius).toBe(radius.xl);
    expect(control.radius * 2).toBe(control.height);
    expect(control.label).toBe('label.control');
    expect(control.hint).toBe('meta.footnote');
  });

  it('every box and button in @yuhshi/ui takes its shape from control', () => {
    for (const c of ['TextField', 'HandleField', 'Button']) {
      const src = read(`packages/ui/src/components/${c}.tsx`);
      expect(src, c).toMatch(/borderRadius: control\.radius/);
      expect(src, c).not.toMatch(/borderRadius: radius\.(sm|md|lg)\b/);
    }
    expect(read('packages/ui/src/components/TextField.tsx')).toMatch(/minHeight: control\.height/);
    expect(read('packages/ui/src/components/HandleField.tsx')).toMatch(/minHeight: control\.height/);
  });

  it('the console and the site style their boxes and buttons only with the control variables', () => {
    const control_selector = /(^|[\s,>])(input|select|textarea|\.button|a\.primary|button\.primary|a\.secondary)\b/;
    for (const css of ['apps/console/app/globals.css', 'apps/site/app/[lang]/globals.css']) {
      const rules = read(css).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g);
      for (const [, selector, body] of rules) {
        if (!control_selector.test(selector!) || /check|type='checkbox'\]\s*$/.test(selector!.trim())) continue;
        const r = body!.match(/border-radius:\s*([^;]+)/);
        if (r) expect(r[1]!.trim(), `${css} ${selector!.trim()}`).toBe('var(--yh-control-radius)');
        const h = body!.match(/min-(?:block-size|height):\s*([^;]+)/);
        if (h) expect(h[1]!.trim(), `${css} ${selector!.trim()}`).toBe('var(--yh-control-height)');
      }
    }
  });

  it('no screen uses a placeholder (it gets cut at large text and is not a label)', () => {
    const found = [...files('apps/app/src', /\.tsx$/), ...files('apps/console/components', /\.tsx$/), ...files('apps/site', /\.tsx$/), ...files('packages/ui/src', /\.tsx$/)]
      .filter((f) => /\splaceholder=/.test(read(f)));
    expect(found).toEqual([]);
    // "Email, phone number or username" has its own one box, which fills the account name and nothing else.
    expect(read('packages/ui/src/components/AccountField.tsx')).toMatch(/<TextField \{\.\.\.props\} autoComplete="username"/);
  });

  it('side spaces come from the compact rule, never a fixed number (owner, 2026-12-02)', () => {
    const found = files('apps/app/src', /\.tsx$/).filter((f) => /padding(Horizontal|Inline|Start|End): space\.(lg|xl|xxl|xxxl)\b/.test(read(f)));
    expect(found).toEqual([]);
  });

  it('the on-video RailButton, with its dark halo, sits only on a picture; plain bars use a plain icon button (owner, 2026-12-15)', () => {
    const onPicture = ['apps/app/src/screens/Discover.tsx', 'apps/app/src/screens/YarnPlayer.tsx', 'apps/app/src/components/Floating.tsx', 'apps/app/src/calls/CallWindow.tsx', 'apps/app/src/create/camera/Create.tsx', 'apps/app/src/create/camera/QuickCamera.tsx', 'apps/app/src/screens/Now.tsx', 'apps/app/src/calls/GroupStage.tsx', 'apps/app/src/calls/LockedCall.tsx', 'apps/app/src/calls/EventStage.tsx', 'apps/app/src/calls/PubStage.tsx', 'apps/app/src/components/Chrome.tsx', 'apps/app/src/components/LessonPlayer.tsx', 'apps/app/src/components/LiveMoments.tsx', 'apps/app/src/components/LiveElsewhere.tsx', 'apps/app/src/components/WatchTogether.tsx', 'apps/app/src/components/DuetRecorder.tsx'];
    // Chrome.tsx: the bell, only with onVideo (Discover's top over a playing video, NEW UPDATE 2026-12-18).
    const found = files('apps/app/src', /\.tsx$/).filter((f) => /<RailButton\b/.test(read(f)) && !onPicture.some((p) => f.endsWith(p)));
    expect(found).toEqual([]);
  });

  it('usernames are always asked for with the one handle box', () => {
    const found = files('apps/app/src', /\.tsx$/).filter((f) => /<TextField[^>]*(username|safety\.who)/s.test(read(f)));
    expect(found).toEqual([]);
  });

  it('every shared part in @yuhshi/ui and the app frame takes its values from parts', () => {
    const uses: Record<string, RegExp[]> = {
      'packages/ui/src/components/Banner.tsx': [/borderRadius: parts\.notice\.radius/, /paddingHorizontal: parts\.notice\.paddingInline/],
      'packages/ui/src/components/Row.tsx': [/minHeight: parts\.row\.minHeight/, /paddingHorizontal: flush \? 0 : rowInline/],
      'packages/ui/src/components/Choice.tsx': [/minHeight: parts\.row\.minHeight/, /paddingHorizontal: flush \? 0 : rowInline/],
      'packages/ui/src/components/Check.tsx': [/minHeight: parts\.row\.minHeight/, /paddingHorizontal: flush \? 0 : rowInline/],
      'packages/ui/src/components/Card.tsx': [/borderRadius: parts\.card\.radius/, /padding: cardPadding \?\? space\[padding\]/],
      'packages/ui/src/spacing.ts': [/parts\.compact\.below/, /parts\.page\.edge/, /parts\.row\.paddingInline/],
      'apps/app/src/components/Chrome.tsx': [/borderRadius: parts\.chip\.radius/, /paddingHorizontal: edge/],
    };
    for (const [file, patterns] of Object.entries(uses)) for (const re of patterns) expect(read(file), file).toMatch(re);
    expect(parts.chip.radius).toBe(radius.full);
    expect(parts.compact.edge).toBeLessThan(parts.page.edge);
    expect(parts.row.minHeight).toBe(touchTarget.comfortable);
  });

  it('the console and the site use only part values for corners, edges and touch sizes', () => {
    const allowedRadius = /^(var\(--yh-(control|card|notice|chip)-radius\)|50%)$/;
    for (const css of ['apps/console/app/globals.css', 'apps/site/app/[lang]/globals.css']) {
      const text = read(css).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, v] of text.matchAll(/border-radius:\s*([^;}]+)/g)) expect(v!.trim(), `${css} border-radius`).toMatch(allowedRadius);
      for (const [, v] of text.matchAll(/min-(?:block-size|height):\s*([^;}]+)/g)) expect(v!.trim(), `${css} min height`).not.toMatch(/^\d+px$/);
      // One page edge everywhere: no screen invents its own side margins.
      expect(text, `${css} page edge`).not.toMatch(/clamp\(\s*(0\.75|1)rem,\s*[45]vw/);
      for (const [, v] of text.matchAll(/outline:\s*([^;}]+)/g)) if (!/none/.test(v!)) expect(v!.trim(), `${css} focus ring`).toMatch(/^var\(--yh-focus-width\)/);
    }
  });

  it('the console and the site take every side space from a part value, so the compact rule reaches it', () => {
    // tokens.css steps the fluid edges down below parts.compact.below; a fixed number would never step down.
    const side = /^(0|var\(--yh-[a-z-]+\)|calc\(var\(--yh-[a-z-]+\) \+ [\d.]+rem\))$/;
    const split = (v: string) => {
      const out: string[] = [];
      let cur = '';
      let depth = 0;
      for (const ch of v.trim()) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += ch;
      }
      return cur ? [...out, cur] : out;
    };
    for (const css of ['apps/console/app/globals.css', 'apps/site/app/[lang]/globals.css']) {
      const text = read(css).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, prop, v] of text.matchAll(/(padding(?:-inline(?:-start|-end)?|-left|-right)?):\s*([^;}]+)/g)) {
        const t = split(v!);
        const inline = prop === 'padding' ? (t.length === 1 ? [t[0]] : t.length === 4 ? [t[1], t[3]] : [t[1]]) : t;
        for (const x of inline) expect(x, `${css} ${prop}: ${v!.trim()}`).toMatch(side);
      }
    }
  });

  it('every sheet is the shared Sheet: none draws its own Close, handle, sheet corners or height (owner, 2026-12-10 and 2026-12-11)', () => {
    const own = [...files('apps/app/src', /\.tsx$/), ...files('apps/console', /\.tsx$/), ...files('apps/site', /\.tsx$/), ...files('packages/ui/src', /\.tsx$/)]
      .filter((f) => !f.endsWith(join('components', 'Sheet.tsx')))
      .filter((f) => /sheet-close|parts\.sheet\.(handle|radius|frame|wideShare|minHeight)|parts\.cinema\.sheetRadius/.test(read(f)));
    expect(own).toEqual([]);
  });

  it('every swipe uses the one gesture setting; controls you drag directly (sliders, trim handles, the time bar) are not swipes (owner, 2026-12-10)', () => {
    // The volume ring is a dial turned directly under the finger (owner, 2026-12-11), like a slider; the crop frame's
    // corners, move and pinch follow the finger exactly (owner, 2026-12-09), and Zoom, Across and Down sliders do the same without touch.
    const direct = [join('components', 'Slider.tsx'), join('video', 'Trim.tsx'), join('video', 'Crop.tsx'), join('components', 'Sheet.tsx'), join('screens', 'VolumeRing.tsx'), /* the YuhYarn segments are a time bar: the spark follows the finger exactly (owner, 2026-12-23) */ join('components', 'Yarn.tsx'), /* text, emoji, flags and stickers on a picture follow the finger exactly, like the crop frame (B11) */ join('create', 'TextLayer.tsx'), /* the drawing paper of a Swap Game: the line is the finger's own path */ join('components', 'DrawPad.tsx'), /* the same in YuhEdit */ join('create', 'DrawLayer.tsx')];
    const all = [...files('apps/app/src', /\.tsx?$/), ...files('packages/ui/src', /\.tsx?$/)];
    const own = all.filter((f) => /PanResponder\.create/.test(read(f)) && !direct.some((d) => f.endsWith(d)) && !/gestureEnd|gestureStarts/.test(read(f)));
    expect(own).toEqual([]);
    const numbers = all.filter((f) => !f.endsWith('gesture.ts') && /\b(SWIPE|FLICK|CLOSE_SHARE)\s*=/.test(read(f)));
    expect(numbers).toEqual([]);
  });
});
