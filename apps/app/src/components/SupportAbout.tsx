/**
 * What a ticket is about (registers/support.v1.json routing; owner, 2026-12-25): the service, then what about it, then
 * the person's own order, payment or event, if they like. YuhAssist only offers; the person chooses.
 */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { aboutGuess, aboutOf, areasOf, isAbout, itemKind, supportServices, type SupportItemKind } from '@yuhshi/registers/support';
import type { AssistWords } from '@yuhshi/registers/assist';
import { space } from '@yuhshi/tokens';
import { Button, Choice, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { AssistFace } from './AssistFace';

type W = ReturnType<typeof useApp>['w'];
export type Asked = { service: string | null; area: string | null; item: string | null };
type Item = { id: string; title: string; number: string | null; at: string };
export const serviceWord = (w: W, id: string) => w.t(`support.serviceName.${id}` as WordKey);
export const areaWord = (w: W, id: string) => w.t(`support.areaName.${id}` as WordKey);
/** "YuhMarket › A refund"; a conversation from before services has only its topic. */
export function aboutWord(w: W, c: { topic: string; service?: string | null; area?: string | null }): string {
  return c.service && c.area && isAbout(c.service, c.area) ? w.t('support.aboutTwo', { service: serviceWord(w, c.service), area: areaWord(w, c.area) }) : w.t(`support.topic.${c.topic}` as WordKey);
}

export function AboutFields({ value, onChange, words, t, also }: { value: Asked; onChange: (v: Asked) => void; /** What they wrote so far, for YuhAssist's guess; nothing is sent. */ words?: string; t?: AssistWords; also?: AssistWords }) {
  const { w, session, snap } = useApp();
  const { service, area, item } = value;
  const [list, setList] = useState<{ key: string; kind: SupportItemKind; items: Item[] } | null>(null);
  const about = service && area ? aboutOf(`${service}/${area}`) : null;
  const kind = about ? itemKind(about) : null;
  const key = `${service}/${area}`;
  const offline = snap.connection === 'offline';
  useEffect(() => {
    if (!kind || offline) return;
    let on = true;
    void session.api.get<{ items: Item[] }>(`/v1/me/support/items?service=${service}&area=${area}${item ? `&item=${encodeURIComponent(item)}` : ''}`).then((r) => {
      if (!on || !r.ok) return;
      setList({ key, kind, items: r.data.items });
      // Too old, or not theirs any more: never sent without being seen.
      if (item && !r.data.items.some((i) => i.id === item)) onChange({ service, area, item: null });
    });
    return () => void (on = false);
  }, [session, key, kind, offline]); // eslint-disable-line react-hooks/exhaustive-deps
  const services = useMemo(() => supportServices.map((s) => ({ value: s.id, label: serviceWord(w, s.id) })), [w]);
  const areas = useMemo(() => (service ? areasOf(service).map((a) => ({ value: a.id, label: areaWord(w, a.id) })) : []), [w, service]);
  const guess = useMemo(() => (words && t && !area ? aboutGuess(words, t, also, service) : null), [words, t, also, area, service]);
  // With the service chosen, only an area is news.
  const offer = guess && (!service || guess.area) ? guess : null;
  const mine = kind && list?.key === key ? list.items : [];
  return (
    <>
      <View style={{ gap: space.xs }}>
        <Text variant="label.control">{w.t('support.service')}</Text>
        <Choice flush layout="menu" label={w.t('support.service')} options={services} value={service} onChange={(s) => onChange({ service: s, area: area && isAbout(s, area) ? area : null, item: null })} testID="support-service" />
        {offer ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <AssistFace size={24} />
            <View style={{ flexShrink: 1 }}>
              <Button size="sm" variant="secondary" label={w.t('support.topicGuess', { topic: offer.area ? aboutWord(w, { topic: 'other', service: offer.service, area: offer.area }) : serviceWord(w, offer.service) })} accessibilityHint={w.t('support.topicGuessHint')} onPress={() => onChange({ service: offer.service, area: offer.area, item: null })} testID="support-topic-guess" />
            </View>
          </View>
        ) : null}
      </View>
      {service ? (
        <View style={{ gap: space.xs }}>
          <Text variant="label.control">{w.t('support.area')}</Text>
          <Choice key={service} flush layout="menu" label={w.t('support.area')} options={areas} value={area} onChange={(a) => onChange({ service, area: a, item: null })} testID="support-area" />
        </View>
      ) : null}
      {kind && mine.length ? (
        <View style={{ gap: space.xs }}>
          <Text variant="label.control">{w.t(`support.item.${kind}` as WordKey)}</Text>
          <Choice flush layout="menu" order={{ fixed: 'dates' }} label={w.t(`support.item.${kind}` as WordKey)} options={[...mine.map((i) => ({ value: i.id, label: `${isolate(i.title)} · ${w.date(i.at)}` })), { value: 'none', label: w.t('support.item.none') }]} value={item} onChange={(i) => onChange({ service, area, item: i === 'none' ? null : i })} testID="support-item" />
          <Text variant="meta.footnote" tone="secondary">{w.t('support.item.seen')}</Text>
        </View>
      ) : null}
    </>
  );
}
