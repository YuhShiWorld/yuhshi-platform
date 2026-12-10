// Renders the YuhShi Orbit save ring states to preview/orbit.html for review (owner, 2026-12-10, LOCKED design).
// Run: npx vitest run --config preview/vitest.config.ts preview/orbit.preview.tsx
import { it } from 'vitest';
import { act, render } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Icon, OrbitProgress, RailButton, Text, ThemeProvider, type OrbitPhase } from '../src';

const require = createRequire(import.meta.url);
const fontDir = dirname(require.resolve('@expo-google-fonts/figtree/package.json'));
const faces = ['400Regular', '600SemiBold', '700Bold'].map((w) => `@font-face{font-family:'Figtree_${w}';src:url('file://${join(fontDir, w, `Figtree_${w}.ttf`)}')}`).join('');
const words = { progress: (n: number) => `Saving ${n}%`, saved: 'Saved' };
const states: [string, OrbitPhase, number, { rtl?: boolean; lite?: boolean }][] = [
  ['Start', 'saving', 0.02, {}],
  ['32%', 'saving', 0.32, {}],
  ['72%', 'saving', 0.72, {}],
  ['Saved', 'saved', 1, {}],
  ['Arabic, 32%', 'saving', 0.32, { rtl: true }],
  ['Lite, 32%', 'saving', 0.32, { lite: true }],
];

function Stage() {
  return (
    <View style={{ backgroundColor: '#0E0F17', padding: space.xl, gap: space.md }}>
      <Text variant="meta.footnote" color="#B9BCD0">On the video stage (player rail)</Text>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        {states.map(([label, phase, k, o]) => (
          <View key={label} style={{ alignItems: 'center', gap: space.xs, width: 96 }}>
            <RailButton icon="rail-save" accessibilityLabel="Save" onPress={() => {}} ring={{ phase, progress: k, words, ...o }} />
            <Text variant="meta.footnote" color="#FFFFFF">{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Light() {
  return (
    <View style={{ backgroundColor: '#F6F7FB', padding: space.xl, gap: space.md }}>
      <Text variant="meta.footnote" tone="secondary">On a light screen (Save button on a turn)</Text>
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        {states.slice(0, 4).map(([label, phase, k, o]) => (
          <View key={label} style={{ alignItems: 'center', gap: space.xs }}>
            <Button
              size="sm"
              variant="secondary"
              label="Save"
              leading={(color) => (
                <View style={{ marginVertical: -6, marginHorizontal: -3 }}>
                  <OrbitProgress phase={phase} progress={k} onStage={false} size={32} words={words} {...o}>
                    <Icon name="download" size={20} color={color} />
                  </OrbitProgress>
                </View>
              )}
              onPress={() => {}}
            />
            <Text variant="meta.footnote" tone="secondary">{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

it('renders the Orbit ring states', async () => {
  const { container } = render(
    <View>
      <ThemeProvider preference="dark"><Stage /></ThemeProvider>
      <ThemeProvider preference="light"><Light /></ThemeProvider>
    </View>,
  );
  // Let the arc ease to its value and the saved moment reach its tick and burst.
  await act(() => new Promise((r) => setTimeout(r, 260)));
  const rules = Array.from(document.styleSheets).flatMap((sh) => Array.from(sh.cssRules).map((r) => r.cssText)).join('\n');
  writeFileSync(join(process.cwd(), 'preview', 'orbit.html'), `<!doctype html><html><head><meta charset="utf-8"><style>${faces} body{margin:0}</style><style>${rules}</style></head><body>${container.innerHTML}</body></html>`);
});
