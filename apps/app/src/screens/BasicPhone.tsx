/**
 * Settings › Basic phone (registers/basic-phone.v1.json; owner approved, 2026-12-25): the code or number to dial, text or
 * call where someone lives, one phone linked to the account, its own phone code, and what may be texted to it.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { BASIC_WANTS, basicPhone as R, type BasicWant } from '@yuhshi/registers/basic-phone';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, Skeleton, Text, TextField } from '@yuhshi/ui';
import { Padded, Page } from '../components/Chrome';
import { withConfirm } from '../components/Confirm';
import { useApp } from '../context';
import { isolate } from '../text-breaks';

type Want = BasicWant | 'names';
type Way = { number: string; cost: 'free' | 'usual' } | null;
type Data = { country: string | null; ways: { dial: Way; text: Way; call: Way }; languages: { code: string; name: string }[]; phone: { last2: string; country: string; linkedAt: string; lang: string; wants: Want[]; stopped: boolean; locked: boolean } | null };
type Answer = { ok: boolean; kind?: string; code?: string; field?: string; message?: string | null };
const WANTS: readonly Want[] = [...BASIC_WANTS, 'names'];

export function BasicPhone() {
  const { w, lang, session } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<{ field?: string | undefined; words: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [number, setNumber] = useState('');
  const [codeId, setCodeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [open, setOpen] = useState<'code' | 'unlink' | null>(null);
  const said = useCallback((r: Answer) => {
    // Closing "Confirm it's you" is not a problem to tell about.
    if (!r.ok && r.code !== 'confirmNeeded') setProblem({ field: r.field, words: r.kind === 'offline' ? w.t('basicPhone.offline') : (r.message ?? w.t('common.somethingWrong')) });
  }, [w]);
  const load = useCallback(async () => {
    setProblem(null);
    const r = await session.api.get<Data>('/v1/me/basic-phone');
    if (r.ok) setData(r.data);
    else said(r);
  }, [session, said]);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async <T,>(what: string, go: () => Promise<Answer & { data?: T }>, then: (d: T) => void) => {
    setBusy(what);
    setProblem(null);
    setNote(null);
    const r = await go();
    setBusy(null);
    if (r.ok) then(r.data as T);
    else said(r);
  };
  const err = (field: string) => (problem?.field === field ? { error: problem.words } : {});
  const p = data?.phone ?? null;

  const start = () => run<{ codeId: string }>('start', () => withConfirm(() => session.api.post('/v1/me/basic-phone/start', { to: number, country: data?.country })) as never, (d) => setCodeId(d.codeId));
  const finish = () => run<Data>('finish', () => withConfirm(() => session.api.post('/v1/me/basic-phone/finish', { codeId, code, phoneCode, lang })) as never, (d) => {
    setData(d);
    setCodeId(null);
    setNumber('');
    setCode('');
    setPhoneCode('');
  });
  const want = (x: Want, on: boolean) => {
    const before = data!;
    // After STOP everything shows off: the first one switched on is then the only one, and texts start again.
    const had = p!.stopped ? p!.wants.filter((y) => y === 'names') : p!.wants;
    const wants = on ? [...had, x] : had.filter((y) => y !== x);
    const again = on && x !== 'names';
    setData({ ...before, phone: { ...p!, wants, stopped: p!.stopped && !again } });
    setProblem(null);
    void session.api.put<Data>('/v1/me/basic-phone', { wants, ...(again ? { start: true } : {}) }).then((r) => (r.ok ? setData(r.data) : (setData(before), said(r))));
  };

  if (!data)
    return (
      <Page testID="screen-settings.basic-phone">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem.words} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="basic-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const ways = (['dial', 'text', 'call'] as const).filter((x) => data.ways[x]);
  const own = <TextField label={w.t(p ? 'basicPhone.newCodeLabel' : 'basicPhone.phoneCode')} hint={w.t('basicPhone.phoneCodeHint')} value={phoneCode} onChangeText={(v) => setPhoneCode(v.replace(/\D/g, ''))} inputMode="numeric" autoComplete="off" maxLength={R.code.digits} {...err('phoneCode')} testID="basic-phone-code" />;
  return (
    <Page testID="screen-settings.basic-phone">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t('basicPhone.intro')}</Text>
          {problem && !(problem.field && ['to', 'code', 'phoneCode'].includes(problem.field)) ? <Banner tone="warning" icon="failed" message={problem.words} testID="basic-problem" /> : null}
          {note ? <View accessibilityLiveRegion="polite"><Banner tone="success" icon="check" message={note} testID="basic-note" /></View> : null}
          {ways.length ? (
            <Card testID="basic-ways">
              <View style={{ gap: space.md }}>
                {ways.map((x) => (
                  <View key={x} testID={`basic-way-${x}`}>
                    <Text variant="body.secondary" tone="secondary">{w.t(`basicPhone.${x}Here`)}</Text>
                    <Text variant="heading.card" selectable style={{ writingDirection: 'ltr', alignSelf: 'flex-start' }}>{data.ways[x]!.number}</Text>
                    <Text variant="meta.footnote" tone="secondary">{w.t(data.ways[x]!.cost === 'free' ? 'basicPhone.free' : 'basicPhone.usual')}</Text>
                  </View>
                ))}
              </View>
            </Card>
          ) : (
            <Banner tone="info" icon="pending" message={w.t('basicPhone.noneHere')} testID="basic-none" />
          )}

          {!p ? (
            <Card testID="basic-link">
              <View style={{ gap: space.md }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t('basicPhone.linkTitle')}</Text>
                {!codeId ? (
                  <>
                    <TextField label={w.t('basicPhone.number')} hint={w.t('basicPhone.numberHint')} value={number} onChangeText={setNumber} inputMode="tel" keyboardType="phone-pad" autoComplete="tel" {...err('to')} testID="basic-number" />
                    <Button fullWidth label={w.t('basicPhone.sendCode')} loading={busy === 'start'} needs={[!number.trim() && { say: w.t('need.phone'), field: 'basic-number' }]} disabled={busy !== null} onPress={() => void start()} testID="basic-send" />
                  </>
                ) : (
                  <>
                    <TextField label={w.t('basicPhone.codeLabel')} value={code} onChangeText={setCode} inputMode="numeric" autoComplete="one-time-code" {...err('code')} testID="basic-code" />
                    {own}
                    <Button fullWidth label={w.t('basicPhone.finish')} loading={busy === 'finish'} needs={[code.trim().length < 6 && { say: w.t('need.code'), field: 'basic-code' }, phoneCode.length < R.code.digits && { say: w.t('need.digits', { n: w.number(R.code.digits) }), field: 'basic-phone-code' }]} disabled={busy !== null} onPress={() => void finish()} testID="basic-finish" />
                    <Button fullWidth variant="secondary" label={w.t('common.back')} onPress={() => { setProblem(null); setCodeId(null); setCode(''); }} testID="basic-again" />
                  </>
                )}
              </View>
            </Card>
          ) : (
            <>
              <Card testID="basic-linked">
                <View style={{ gap: space.md }}>
                  <View>
                    <Text variant="heading.card" accessibilityRole="header">{w.t('basicPhone.linked')}</Text>
                    <Text variant="body.secondary" tone="secondary">{w.t('basicPhone.linkedLine', { last2: isolate(p.last2), date: w.date(p.linkedAt, { day: 'numeric', month: 'long', year: 'numeric' }) })}</Text>
                  </View>
                  {p.locked ? <Banner tone="warning" icon="lock" message={w.t('basicPhone.lockedNow')} testID="basic-locked" /> : null}
                  {data.languages.length > 1 ? <View style={{ gap: space.xs }}><Text variant="label.control">{w.t('basicPhone.language')}</Text><Choice flush layout="menu" label={w.t('basicPhone.language')} value={p.lang} onChange={(l) => void run<Data>('lang', () => session.api.put('/v1/me/basic-phone', { lang: l }) as never, setData)} options={data.languages.map((l) => ({ value: l.code, label: l.name }))} testID="basic-language" /></View> : null}
                  {open === 'code' ? (
                    <>
                      {own}
                      <Button fullWidth label={w.t('basicPhone.saveCode')} loading={busy === 'new-code'} needs={[phoneCode.length < R.code.digits && { say: w.t('need.digits', { n: w.number(R.code.digits) }), field: 'basic-phone-code' }]} disabled={busy !== null} onPress={() => void run<Data>('new-code', () => withConfirm(() => session.api.put('/v1/me/basic-phone', { phoneCode })) as never, (d) => { setData(d); setOpen(null); setPhoneCode(''); setNote(w.t('basicPhone.saved')); })} testID="basic-save-code" />
                      <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => { setOpen(null); setPhoneCode(''); setProblem(null); }} testID="basic-cancel" />
                    </>
                  ) : open === 'unlink' ? (
                    <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
                      <Text variant="body.primary">{w.t('basicPhone.unlinkSure')}</Text>
                      <Button fullWidth variant="destructive" label={w.t('basicPhone.unlink')} loading={busy === 'unlink'} onPress={() => void run<Data>('unlink', () => session.api.del('/v1/me/basic-phone') as never, (d) => { setData(d); setOpen(null); setNote(w.t('basicPhone.unlinked')); })} testID="basic-unlink-yes" />
                      <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setOpen(null)} testID="basic-cancel" />
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      <Button size="sm" variant="secondary" icon="lock" label={w.t('basicPhone.newCode')} onPress={() => { setNote(null); setOpen('code'); }} testID="basic-new-code" />
                      <Button size="sm" variant="secondary" icon="delete" label={w.t('basicPhone.unlink')} onPress={() => { setNote(null); setOpen('unlink'); }} testID="basic-unlink" />
                    </View>
                  )}
                </View>
              </Card>
              <Card testID="basic-texts">
                <View style={{ gap: space.sm }}>
                  <Text variant="heading.card" accessibilityRole="header">{w.t('basicPhone.textsTitle')}</Text>
                  {p.stopped ? <Banner tone="info" icon="notifications" message={w.t('basicPhone.stoppedNow')} testID="basic-stopped" /> : null}
                  {WANTS.map((x) => <Check key={x} flush label={w.t(`basicPhone.want.${x}`)} hint={w.t(`basicPhone.want.${x}Hint`)} checked={p.wants.includes(x) && !(p.stopped && x !== 'names')} onChange={(on) => want(x, on)} testID={`basic-want-${x}`} />)}
                  <Text variant="meta.footnote" tone="secondary">{w.t('basicPhone.limits', { n: w.number(R.texts.perDay) })}</Text>
                </View>
              </Card>
              <Text variant="body.secondary" tone="secondary">{w.t('basicPhone.lost')}</Text>
            </>
          )}
        </View>
      </Padded>
    </Page>
  );
}
