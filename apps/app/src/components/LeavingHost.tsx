/**
 * "You're leaving YuhShi" (Master Blueprint L38, approved 2026-12-08): the site, what YuhCheck says about it, then the
 * browser. Mounted once in the shell; every address that leaves YuhShi comes here through `openOutside`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { siteOf, yuhcheck, type LinkCheck } from '@yuhshi/registers/yuhcheck';
import { space } from '@yuhshi/tokens';
import { Button, Check, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { onLeaving, openNow, remember, remembered, type Leaving } from '../outside';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { LinkSays } from './LinkSays';

/** Breaks a long address only after a slash, a full stop or a hyphen. */
const breakable = (s: string) => s.replace(/([/.?&=-])/g, '$1\u200b');

export function LeavingHost() {
  const { w, session, prefs, setPrefs } = useApp();
  const [to, setTo] = useState<Leaving | null>(null);
  const [check, setCheck] = useState<LinkCheck | null>(null);
  const [failed, setFailed] = useState(false);
  const [dontAsk, setDontAsk] = useState(false);
  const [reported, setReported] = useState<'no' | 'busy' | 'yes'>('no');
  const turn = useRef(0);
  const { fontScale, width } = useWindowDimensions();
  const ok = useRef(prefs.outsideOk);
  ok.current = prefs.outsideOk;

  const ask = useCallback((url: string) => {
    const n = ++turn.current;
    setCheck(null);
    setFailed(false);
    // A slow answer never holds anyone: after a while the notice says so, and the person decides.
    const slow = setTimeout(() => n === turn.current && setFailed(true), yuhcheck.links.waitMs);
    void session.api.post<{ check: LinkCheck | null }>('/v1/yuhcheck/links', { url }).then((r) => {
      clearTimeout(slow);
      if (n !== turn.current) return;
      if (r.ok && r.data.check) {
        setCheck(r.data.check);
        setFailed(false);
      } else setFailed(true);
    });
  }, [session]);
  useEffect(() => onLeaving((l) => {
    if (remembered(ok.current, l, Date.now())) return openNow(l.url);
    setDontAsk(false);
    setReported('no');
    setTo(l);
    ask(l.url);
  }), [ask]);

  if (!to) return null;
  const close = () => {
    turn.current += 1;
    setTo(null);
  };
  const blocked = check?.result === 'blocked';
  const go = () => {
    if (dontAsk) setPrefs({ outsideOk: remember(ok.current, to.url, Date.now()) });
    openNow(to.url);
    close();
  };
  const report = async () => {
    setReported('busy');
    const r = await session.api.post('/v1/yuhcheck/sites/report', { url: to.url });
    setReported(r.ok ? 'yes' : 'no');
  };
  // Large text or a tiny screen: the buttons come after what YuhCheck says, never over it.
  const cramped = fontScale > 1.3 || width < 360;
  const buttons = (
    <View style={{ gap: space.sm }}>
      {blocked ? <Button fullWidth label={w.t('yc.stay')} onPress={close} testID="leaving-stay" /> : <Button fullWidth icon="forward" label={w.t('yc.open')} loading={!check && !failed} onPress={go} testID="leaving-open" />}
      {blocked ? null : <Button fullWidth variant="secondary" label={w.t('yc.stay')} onPress={close} testID="leaving-stay" />}
    </View>
  );
  return (
    <AppSheet
      open
      title={w.t('yc.leaving')}
      onClose={close}
      testID="leaving"
      {...(cramped ? {} : { footer: buttons })}
    >
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xxs }}>
          <Text variant="heading.card" testID="leaving-site">{breakable(isolate(check?.host ?? siteOf(to.url)))}</Text>
          <Text variant="meta.footnote" tone="secondary" numberOfLines={3}>{breakable(isolate(to.url))}</Text>
        </View>
        {check ? <LinkSays check={check} testID="leaving-says" /> : failed ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="leaving-failed">{w.t('yc.linkFailed')}</Text> : <View accessibilityLabel={w.t('yc.checking')} accessible testID="leaving-checking"><Skeleton shape="text" rows={2} /></View>}
        {to.from === 'page' && (check || failed) && !blocked ? <Check flush label={w.t('yc.dontAsk')} checked={dontAsk} onChange={setDontAsk} testID="leaving-dont-ask" /> : null}
        {check && !blocked ? (
          reported === 'yes' ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="leaving-reported">{w.t('yc.reported')}</Text>
            : <Button size="sm" variant="secondary" icon="report" label={w.t('yc.report')} loading={reported === 'busy'} onPress={() => void report()} testID="leaving-report" />
        ) : null}
        {cramped ? buttons : null}
      </View>
    </AppSheet>
  );
}
