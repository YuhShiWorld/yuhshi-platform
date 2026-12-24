/**
 * "Show it on yuhshi.com" (registers/market.v1.json publicPages), the same on a YuhMarket item, a YuhStore app and a
 * YuhWork service: off until its maker turns it on, and kept at once, because it changes nothing people see in YuhShi.
 * Its link works either way, once a person at YuhShi has approved it.
 */
import { useEffect, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Text } from '@yuhshi/ui';
import { useApp } from '../context';

type Said = { on: boolean; link: string | null };
export function OnSite({ kind, id }: { kind: 'market' | 'app' | 'work'; id: string }) {
  const { w, session } = useApp();
  const [now, setNow] = useState<Said | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const path = `/v1/shop/${kind}/${id}/on-site`;
  useEffect(() => {
    let live = true;
    void session.api.get<Said>(path).then((r) => live && r.ok && setNow(r.data));
    return () => {
      live = false;
    };
  }, [path, session]);
  if (!now) return null;
  const turn = async (on: boolean) => {
    const before = now;
    setNote(null);
    setNow({ ...now, on });
    const r = await session.api.put<Said>(path, { on });
    if (r.ok) return setNow(r.data);
    setNow(before);
    setNote(r.kind === 'offline' ? w.t('market.offline') : (r.message ?? w.t('common.somethingWrong')));
  };
  const share = async () => {
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(now.link!);
        setCopied(w.t('video.more.copied'));
      } else await Share.share({ message: now.link! });
    } catch {
      setCopied(w.t('links.cantCopy'));
    }
  };
  return (
    <View style={{ gap: space.sm }} testID="on-site">
      <Check flush label={w.t('learn.public')} hint={w.t('learn.publicHint')} checked={now.on} onChange={(on) => void turn(on)} testID="on-site-check" />
      {now.link ? (
        <>
          <Text variant="meta.footnote" tone="secondary" selectable testID="on-site-link">{/* Breaks only after a slash (rule 13). */ now.link.replace(/^https:\/\//, '').replace(/\//g, '/\u200b')}</Text>
          <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" icon="share" label={copied ?? w.t('lists.shareLink')} onPress={() => void share()} testID="on-site-share" /></View>
        </>
      ) : null}
      {note ? <Banner tone="warning" icon="failed" message={note} testID="on-site-note" /> : null}
    </View>
  );
}
