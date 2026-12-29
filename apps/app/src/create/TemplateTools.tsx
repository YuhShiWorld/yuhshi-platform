/** The templates' panel, under the picture: one row of looks, each with a small drawing of where its words go. */
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { cinemaDark, fusion, radius, space } from '@yuhshi/tokens';
import { OptionRow, Text, useMenuSort } from '@yuhshi/ui';
import { useApp } from '../context';
import type { FilterId } from './color';
import type { TextItem } from './edits';
import { TEMPLATES, templateOf, withTemplate, type Template } from './templates';
import { readyItems } from './item-pictures';

type Look = { texts: TextItem[]; filter: FilterId; strength: number };
export function TemplatePanel({ look, set, seconds, shape, testPrefix }: { look: Look; set: (l: Look) => void; seconds: number | null; shape: number; testPrefix: string }) {
  const { w, snap } = useApp();
  const sort = useMenuSort();
  const now = templateOf(look.texts) ?? 'none';
  const name = (id: string) => w.t(`template.${id}` as WordKey);
  return (
    <View style={{ gap: space.sm }} testID={`${testPrefix}-templates`}>
      <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t(now === 'none' ? 'template.hint' : 'template.write')}</Text>
      <OptionRow
        label={w.t('editor.tool.templates')}
        value={now}
        onChange={(id) => {
          const next = withTemplate(look, id === 'none' ? null : id, (k) => w.t(`template.words.${k}` as WordKey), snap.me?.country ?? null, seconds, shape);
          set(next);
          void readyItems(next.texts);
        }}
        options={[{ value: 'none', label: w.t('template.none'), preview: <Small spots={[]} /> }, ...sort(TEMPLATES, (t) => name(t.id)).map((t) => ({ value: t.id, label: name(t.id), preview: <Small spots={t.spots} /> }))]}
        testID={`${testPrefix}-template`}
      />
    </View>
  );
}

/** Where the words go, drawn small: a bar for words, a dot for the flag. */
function Small({ spots }: { spots: Template['spots'] }) {
  return (
    <View style={{ flex: 1, backgroundColor: fusion.indigo, direction: 'ltr' }}>
      {spots.map((s, i) => {
        const wide = s.flag ? 22 : Math.min(76, 26 + s.size * 420);
        return <View key={i} style={{ position: 'absolute', top: `${s.y * 100 - 7}%`, left: `${(s.x ?? 0.5) * 100 - wide / 2}%`, width: `${wide}%`, ...(s.flag ? { aspectRatio: 1 } : { height: `${Math.max(8, s.size * 130)}%` }), borderRadius: radius.full, backgroundColor: s.flag ? fusion.teal : cinemaDark.ink }} />;
      })}
    </View>
  );
}
