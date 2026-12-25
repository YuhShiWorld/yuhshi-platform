/**
 * Choosing a lens (registers/lenses.v1.json): one row of small pictures, None first, then A–Z. YuhShi's own come first;
 * under them the culture lenses the advisors approved, each with where it is from, what it means and who drew it, and a way to say
 * something is wrong. Nothing shows about culture lenses while there are none.
 */
import { useState } from 'react';
import { Platform, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { helloWords, isOwnLens, lenses, type LensPick, type OwnLens } from '@yuhshi/registers/lenses';
import { parts, space } from '@yuhshi/tokens';
import { Button, OptionRow, Text, TextField, useMenuSort } from '@yuhshi/ui';
import { useApp } from '../context';
import { useCultureLenses } from '../create/lens-list';
import { isolate } from '../text-breaks';
import { LensSvg } from './LensSvg';

const P = parts.optionRow.preview;
/** The part of the picture where a lens shows best, twice as large, so it reads at this size. */
const Small = ({ lens }: { lens: LensPick | null }) => {
  const low = lens && (lens.id === 'planet' || ('way' in lens && lens.way === 'foot'));
  return (
    <View style={{ width: P, height: P, overflow: 'hidden', backgroundColor: parts.lens.back, ...(Platform.OS === 'web' ? ({ backgroundImage: parts.lens.backImage } as object) : {}) }}>
      {lens ? <View style={{ position: 'absolute', left: low || lens.id === 'orbit' ? -P / 2 : 0, top: low ? -P : 0, width: P * 2, height: P * 2 }}><LensSvg lens={lens} width={P * 2} height={P * 2} /></View> : null}
    </View>
  );
};

export function LensPanel({ value, onChange, testPrefix }: { value: LensPick | null; onChange: (lens: LensPick | null) => void; testPrefix: string }) {
  const { w, snap } = useApp();
  const sort = useMenuSort();
  const culture = useCultureLenses();
  const own = (id: OwnLens): LensPick => (id === 'hello' ? { id, words: helloWords([...(snap.me?.languages ?? []), w.lang]) } : { id });
  const chosen = value && !isOwnLens(value.id) ? culture.find((c) => c.id === value.id) : undefined;
  return (
    <View style={{ gap: space.md }}>
      <OptionRow<string>
        label={w.t('lens.title')}
        value={value ? value.id : 'none'}
        onChange={(id) => onChange(id === 'none' ? null : own(id as OwnLens))}
        options={[{ value: 'none', label: w.t('lens.none'), preview: <Small lens={null} /> }, ...sort((lenses.own as OwnLens[]).map((id) => ({ value: id as string, label: w.t(`lens.own.${id}` as WordKey), preview: <Small lens={own(id)} /> })), (o) => o.label)]}
        testID={`${testPrefix}-lenses`}
      />
      {culture.length ? (
        <View style={{ gap: space.sm }}>
          <Text variant="label.control" tone="primary">{w.t('lens.culture')}</Text>
          <OptionRow<string>
            label={w.t('lens.culture')}
            value={value?.id ?? null}
            onChange={(id) => {
              const c = culture.find((x) => x.id === id)!;
              onChange({ id, way: c.way, aspect: c.aspect });
            }}
            options={sort(culture, (c) => c.name).map((c) => ({ value: c.id, label: isolate(c.name), preview: <Small lens={{ id: c.id, way: c.way, aspect: c.aspect }} /> }))}
            testID={`${testPrefix}-culture-lenses`}
          />
          {chosen ? <About key={chosen.id} id={chosen.id} lines={[chosen.origin, chosen.meaning, w.t('lens.by', { artist: isolate(chosen.artist) })]} /> : <Text variant="meta.footnote" tone="secondary">{w.t('lens.cultureHint')}</Text>}
        </View>
      ) : null}
      <Text variant="meta.footnote" tone="secondary">{w.t('lens.face')}</Text>
    </View>
  );
}

function About({ id, lines }: { id: string; lines: string[] }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/lenses/${id}/tell`, { words: words.trim() });
    setBusy(false);
    setSaid(r.ok ? w.t('lens.told') : r.kind === 'offline' ? w.t('lens.offline') : (r.message ?? w.t('common.somethingWrong')));
    if (r.ok) setOpen(false);
  };
  return (
    <View style={{ gap: space.xxs }} testID="lens-about">
      <Text variant="body.primary" style={{ fontWeight: '700' }}>{lines[0]!}</Text>
      <Text variant="body.secondary">{lines[1]!}</Text>
      <Text variant="meta.footnote" tone="secondary">{lines[2]!}</Text>
      {open ? (
        <View style={{ gap: space.sm, paddingTop: space.xs }}>
          <TextField label={w.t('lens.what')} value={words} onChangeText={setWords} multiline maxLength={lenses.culture.limits.note} testID="lens-tell-words" />
          <Button size="sm" label={w.t('lens.send')} disabled={words.trim().length < 5} loading={busy} onPress={() => void send()} testID="lens-tell-send" />
        </View>
      ) : !said ? (
        <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="report" label={w.t('lens.wrong')} onPress={() => setOpen(true)} testID="lens-tell" /></View>
      ) : null}
      {said ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{said}</Text> : null}
    </View>
  );
}
