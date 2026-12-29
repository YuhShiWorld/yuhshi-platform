/**
 * Continue with YuhShi (registers/continue.v1.json): the screen a company's app sends people to, the same for a TV with
 * a short code, the companies listed in Connected apps with Change and Disconnect, and the company's own screen at
 * app.yuhshi.com/developers/continue. A company gets only what the person switched on, and never anything on YuhStore's
 * never-reachable list.
 */
import { createElement, Fragment, useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { continueRules as R } from '@yuhshi/registers/continue';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, HiddenDetails, Choice, Skeleton, Text, TextField } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { openOutside } from '../outside';
import { continueAsk, deviceCode, forgetContinueAsk, type AskView, type Company, type DevApp } from '../continue-ask';
import { breakable, isolate } from '../text-breaks';
import type { ApiResult } from '../api';
import type { Navigate } from './Shell';

type W = ReturnType<typeof useApp>['w'];
/** An email or web address that breaks only after @, a full stop or a slash, never mid-word, and keeps its direction. */
const address = (s: string) => isolate(breakable(s).replace(/([@/])(?=[^\s/])/g, '$1\u200B'));
const outside = (url: string) => openOutside(url, 'page');
const problemOf = (w: W, r: ApiResult<unknown>) => (r.ok ? null : r.kind === 'offline' ? w.t('continue.offline') : (r.message ?? w.t('common.somethingWrong')));

/** What the company gets, one line each; everything but the sign-in ID can be switched off. */
function Wants({ v, on, setOn, email, setEmail }: { v: AskView; on: string[]; setOn: (x: string[]) => void; email: 'relay' | 'real'; setEmail: (x: 'relay' | 'real') => void }) {
  const { w } = useApp();
  const name = isolate(v.app.name);
  const flip = (s: string) => (yes: boolean) => setOn(yes ? [...on, s] : on.filter((x) => x !== s));
  return (
    <View style={{ gap: space.sm }} testID="continue-wants">
      <Text variant="heading.card" accessibilityRole="header">{w.t('continue.gets', { name })}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t('continue.getsHint')}</Text>
      <View style={{ gap: space.xxs }} testID="continue-id">
        <Text variant="body.primary">{w.t('continue.id', { name })}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('continue.idHint')}</Text>
      </View>
      {v.wants.includes('profile') ? <Check flush label={w.t('continue.profile')} hint={w.t('continue.profileHint')} checked={on.includes('profile')} onChange={flip('profile')} testID="continue-profile" /> : null}
      {v.wants.includes('email') ? (
        <View style={{ gap: space.xs }}>
          <Check flush label={w.t('continue.email')} hint={on.includes('email') ? (email === 'real' ? w.t('continue.emailRealHint', { name }) : w.t('continue.emailRelayHint', { name })) : undefined} checked={on.includes('email')} onChange={flip('email')} testID="continue-email" />
          {on.includes('email') ? (
            v.realEmail ? (
              <Choice<'relay' | 'real'>
                label={w.t('continue.email')}
                flush
                order={{ fixed: 'pairs' }}
                value={email}
                onChange={setEmail}
                options={[
                  { value: 'relay', label: w.t('continue.emailRelay') },
                  { value: 'real', label: w.t('continue.emailReal', { email: address(v.realEmail) }) },
                ]}
                testID="continue-email-way"
              />
            ) : (
              <Text variant="meta.footnote" tone="secondary">{w.t('continue.emailNone', { name })}</Text>
            )
          ) : null}
        </View>
      ) : null}
      {v.wants.includes('adult') ? <Check flush label={w.t('continue.adult')} hint={v.adult ? w.t('continue.adultYes', { name }) : w.t('continue.adultNo', { name })} checked={on.includes('adult')} onChange={flip('adult')} testID="continue-adult" /> : null}
      <Text variant="body.secondary" testID="continue-never">{w.t('continue.never', { name })}</Text>
    </View>
  );
}

/** Report this app: words to a person at YuhShi, from the Continue screen. */
function ReportSheet({ app, open, onClose }: { app: { id: string; name: string }; open: boolean; onClose: () => void }) {
  const { w, session } = useApp();
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ good: boolean; words: string } | null>(null);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/continue/apps/${app.id}/report`, { why });
    setBusy(false);
    setNote(r.ok ? { good: true, words: w.t('continue.reported', { name: isolate(app.name) }) } : { good: false, words: problemOf(w, r)! });
    if (r.ok) setWhy('');
  };
  return (
    <AppSheet open={open} title={w.t('continue.reportTitle', { name: isolate(app.name) })} onClose={onClose} closesWithKeyboard={false} footer={<Button fullWidth label={w.t('continue.reportSend')} loading={busy} needs={[!why.trim() && { say: w.t('need.words'), field: 'continue-report-why' }]} onPress={() => void send()} testID="continue-report-send" />} testID="continue-report-sheet">
      <View style={{ gap: space.md }}>
        <TextField label={w.t('continue.reportWhy')} hint={w.t('continue.reportHint')} value={why} onChangeText={setWhy} multiline maxLength={1000} testID="continue-report-why" />
        {note ? <Banner tone={note.good ? 'success' : 'warning'} icon={note.good ? 'check' : 'failed'} message={note.words} testID="continue-report-note" /> : null}
      </View>
    </AppSheet>
  );
}

/** The one consent part, for the browser way and for a TV. */
function Consent({ v, onAnswer }: { v: AskView; onAnswer: (yes: boolean, on: string[], email: 'relay' | 'real') => Promise<void> }) {
  const { w } = useApp();
  const [on, setOn] = useState<string[]>(() => v.wants.filter((s) => s !== 'openid' && (!v.had || v.had.scopes.includes(s) || !v.had.scopes.length)));
  const [email, setEmail] = useState<'relay' | 'real'>(v.had?.email ?? 'relay');
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const [report, setReport] = useState(false);
  const name = isolate(v.app.name);
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: space.xxs }}>
        <Text variant="body.primary" testID="continue-intro">{w.t('continue.intro', { name })}</Text>
        <Text variant="body.secondary" tone="secondary" testID="continue-site">{w.t('continue.site', { site: address(v.app.siteHost) })}</Text>
      </View>
      {v.testing ? <Banner tone="info" icon="safety" message={w.t('continue.testing')} testID="continue-testing" /> : null}
      <Card>
        <Wants v={v} on={on} setOn={setOn} email={email} setEmail={setEmail} />
      </Card>
      <Button fullWidth label={w.t('continue.go')} loading={busy === 'yes'} disabled={busy !== null} onPress={async () => {
        setBusy('yes');
        await onAnswer(true, on, email);
        setBusy(null);
      }} testID="continue-go" />
      <Button fullWidth variant="secondary" label={w.t('continue.no')} loading={busy === 'no'} disabled={busy !== null} onPress={async () => {
        setBusy('no');
        await onAnswer(false, [], 'relay');
        setBusy(null);
      }} testID="continue-no" />
      <View style={{ alignItems: 'flex-start' }}>
        <Button size="sm" variant="ghost" icon="report" label={w.t('continue.report')} onPress={() => setReport(true)} testID="continue-report" />
      </View>
      <ReportSheet app={v.app} open={report} onClose={() => setReport(false)} />
    </View>
  );
}

export function ContinueAllow({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  // Read as the app started; otherwise from the address now (it is then cleaned, so the ask isn't left in history).
  const [ask] = useState(() => continueAsk() ?? platform.location.takeQuery('ask'));
  const [v, setV] = useState<AskView | null>(null);
  const [problem, setProblem] = useState<string | null>(ask ? null : w.t('continue.ended'));
  const [going, setGoing] = useState(false);
  useEffect(() => {
    if (!ask) return;
    void session.api.get<AskView>(`/v1/continue/asks/${ask}`).then((r) => {
      if (!r.ok) return setProblem(r.status === 404 ? w.t('continue.ended') : problemOf(w, r));
      setProblem(null);
      setV(r.data);
    });
  }, [ask, session, w]);
  void nav;
  const answer = async (yes: boolean, on: string[], email: 'relay' | 'real') => {
    const r = yes ? await session.api.post<{ to: string }>(`/v1/continue/asks/${ask}`, { allow: on, email }) : await session.api.post<{ to: string }>(`/v1/continue/asks/${ask}/cancel`);
    if (!r.ok) return setProblem(problemOf(w, r));
    forgetContinueAsk();
    setGoing(true);
    // The return address was checked with the app before anything was shown, so going back to it is safe.
    platform.location.open(r.data.to);
  };
  return (
    <Page testID="screen-continue.allow">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="continue-problem" /> : null}
          {going && v ? <Banner tone="info" icon="send" message={w.t('continue.going', { name: isolate(v.app.name) })} testID="continue-going" /> : null}
          {!v && !problem ? <Skeleton shape="record" /> : null}
          {v && !going ? <Consent v={v} onAnswer={answer} /> : null}
        </View>
      </Padded>
    </Page>
  );
}

export function ContinueDevice({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const [given] = useState(() => deviceCode() ?? platform.location.takeQuery('code'));
  const [code, setCode] = useState(given ?? '');
  const [v, setV] = useState<AskView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<'yes' | 'no' | null>(null);
  const [busy, setBusy] = useState(false);
  void nav;
  const find = useCallback(async (c: string) => {
    setBusy(true);
    const r = await session.api.get<AskView>(`/v1/continue/asks/device?code=${encodeURIComponent(c)}`);
    setBusy(false);
    if (!r.ok) return setProblem(r.status === 404 ? w.t('continue.ended') : problemOf(w, r));
    setProblem(null);
    setV(r.data);
  }, [session, w]);
  useEffect(() => {
    if (given) void find(given);
  }, [find, given]);
  const answer = async (yes: boolean, on: string[], email: 'relay' | 'real') => {
    const r = yes ? await session.api.post('/v1/continue/asks/device', { code, allow: on, email }) : await session.api.post('/v1/continue/asks/device/cancel', { code });
    if (!r.ok) return setProblem(problemOf(w, r));
    setDone(yes ? 'yes' : 'no');
  };
  return (
    <Page testID="screen-continue.device">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="continue-problem" /> : null}
          {done ? <Banner tone={done === 'yes' ? 'success' : 'info'} icon={done === 'yes' ? 'check' : 'safety'} message={w.t(done === 'yes' ? 'continue.deviceDone' : 'continue.deviceNo')} testID="continue-device-done" /> : null}
          {!v && !done ? (
            <View style={{ gap: space.md }}>
              <Text variant="body.primary">{w.t('continue.deviceIntro')}</Text>
              <TextField label={w.t('continue.deviceCode')} hint={w.t('continue.deviceCodeHint')} value={code} onChangeText={(x) => setCode(x.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={9} testID="continue-device-code" />
              <Button fullWidth label={w.t('continue.deviceFind')} loading={busy} needs={[code.replace(/[^A-Za-z]/g, '').length !== 8 && { say: w.t('need.letters', { n: w.number(8) }), field: 'continue-device-code' }]} onPress={() => void find(code)} testID="continue-device-find" />
            </View>
          ) : null}
          {v && !done ? <Consent v={v} onAnswer={answer} /> : null}
        </View>
      </Padded>
    </Page>
  );
}

/** "a, b and c" in the reader's language. */
function listOf(lang: string, parts: string[]): string {
  try {
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(parts);
  } catch {
    return parts.join(', ');
  }
}

/** "Sees: name, @username and picture, a forwarding address". */
export function seesWords(w: W, c: Pick<Company, 'sees' | 'email'>): string {
  const parts = c.sees.map((s) => (s === 'profile' ? w.t('continue.seeProfile') : s === 'email' ? (c.email === 'real' ? w.t('continue.seeEmailReal') : w.t('continue.seeEmailRelay')) : w.t('continue.seeAdult')));
  return w.t('continue.sees', { what: parts.length ? listOf(w.lang, parts) : w.t('continue.seesId') });
}

/** The companies someone continues with, inside Connected apps. Nothing shows when there are none. */
export function ContinueCompanies() {
  const { w, session } = useApp();
  const [items, setItems] = useState<Company[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [changing, setChanging] = useState<Company | null>(null);
  const [leaving, setLeaving] = useState<Company | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ companies: Company[] }>('/v1/continue/connected');
    if (!r.ok) return setProblem(problemOf(w, r));
    setProblem(null);
    setItems(r.data.companies);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  const day = (at: string) => w.date(at, { day: 'numeric', month: 'short', year: 'numeric' });
  const patch = async (c: Company, body: Record<string, unknown>, said: string) => {
    setBusy(true);
    const r = await session.api.put(`/v1/continue/connected/${c.id}`, body);
    setBusy(false);
    setNote(r.ok ? said : problemOf(w, r));
    await load();
  };
  if (!items?.length && !problem) return null;
  return (
    <Section title={w.t('continue.companies')} hint={w.t('continue.companiesHint')} flat>
      {note ? <Banner tone="info" icon="safety" message={note} testID="continue-companies-note" /> : null}
      {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="continue-companies-problem" /> : null}
      {items?.map((c) => (
        <Card key={c.id} testID={`continue-company-${c.id}`}>
          <View style={{ gap: space.sm }}>
            <View>
              <Text variant="heading.card" {...({ dir: 'auto' } as object)}>{isolate(c.name)}</Text>
              <Text variant="body.secondary" tone="secondary">{address(c.siteHost)}</Text>
            </View>
            {c.off ? <Banner tone="warning" icon="safety" message={w.t('continue.switchedOff', { name: isolate(c.name) })} testID={`continue-company-off-${c.id}`} /> : <Text variant="body.secondary">{seesWords(w, c)}</Text>}
            <Text variant="meta.footnote" tone="secondary">{w.t('continue.lastUsed', { day: day(c.lastUsed) })}</Text>
            {c.relay && c.email === 'relay' ? (
              <Check flush label={w.t('continue.forwarding')} hint={w.t('continue.forwardingHint', { address: address(c.relay), name: isolate(c.name) })} checked={c.relayOn} onChange={(on: boolean) => void patch(c, { relayOn: on }, w.t('continue.saved'))} testID={`continue-relay-${c.id}`} />
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {c.off ? null : <Button size="sm" variant="secondary" label={w.t('continue.change')} onPress={() => setChanging(c)} testID={`continue-change-${c.id}`} />}
              <Button size="sm" variant="secondary" label={w.t('continue.disconnect')} accessibilityLabel={w.t('continue.disconnectLabel', { name: c.name })} onPress={() => setLeaving(c)} testID={`continue-disconnect-${c.id}`} />
            </View>
          </View>
        </Card>
      ))}
      {changing ? <ChangeSheet c={changing} onClose={() => setChanging(null)} onSave={(sees, toRelay) => void patch(changing, { sees, ...(toRelay ? { email: 'relay' } : {}) }, w.t('continue.saved')).then(() => setChanging(null))} busy={busy} /> : null}
      <AppSheet
        open={Boolean(leaving)}
        title={leaving ? w.t('continue.disconnectTitle', { name: isolate(leaving.name) }) : ''}
        onClose={() => setLeaving(null)}
        footer={
          <Button fullWidth variant="destructive" label={w.t('continue.disconnect')} loading={busy} onPress={async () => {
            if (!leaving) return;
            setBusy(true);
            const r = await session.api.del(`/v1/continue/connected/${leaving.id}`);
            setBusy(false);
            setNote(r.ok ? w.t('continue.disconnected', { name: isolate(leaving.name) }) : problemOf(w, r));
            setLeaving(null);
            await load();
          }} testID="continue-disconnect-go" />
        }
        testID="continue-disconnect-sheet"
      >
        {leaving ? <Text variant="body.primary">{w.t('continue.disconnectBody', { name: isolate(leaving.name) })}</Text> : null}
      </AppSheet>
    </Section>
  );
}

function ChangeSheet({ c, onClose, onSave, busy }: { c: Company; onClose: () => void; onSave: (sees: string[], toRelay: boolean) => void; busy: boolean }) {
  const { w } = useApp();
  const [on, setOn] = useState(c.sees);
  const [toRelay, setToRelay] = useState(false);
  const label = (s: string) => (s === 'profile' ? w.t('continue.profile') : s === 'email' ? w.t('continue.email') : w.t('continue.adult'));
  return (
    <AppSheet open title={w.t('continue.changeTitle', { name: isolate(c.name) })} onClose={onClose} footer={<Button fullWidth label={w.t('continue.save')} loading={busy} onPress={() => onSave(on, toRelay)} testID="continue-change-save" />} testID="continue-change-sheet">
      <View style={{ gap: space.sm }}>
        <Text variant="body.secondary" tone="secondary">{w.t('continue.changeHint')}</Text>
        {c.sees.map((s) => <Check key={s} flush label={label(s)} checked={on.includes(s)} onChange={(yes) => setOn(yes ? [...on, s] : on.filter((x) => x !== s))} testID={`continue-change-${s}`} />)}
        {c.email === 'real' && on.includes('email') ? <Check flush label={w.t('continue.toRelay')} checked={toRelay} onChange={setToRelay} testID="continue-change-relay" /> : null}
      </View>
    </AppSheet>
  );
}

const STATE_TONE: Record<DevApp['state'], 'info' | 'success' | 'warning'> = { testing: 'info', waiting: 'info', checked: 'info', live: 'success', declined: 'warning', off: 'warning' };
const lines = (s: string) => s.split(/\n+/).map((x) => x.trim()).filter(Boolean);

/** app.yuhshi.com/developers/continue: a company's apps for Continue with YuhShi. */
export function Developers({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const [apps, setApps] = useState<DevApp[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [secret, setSecret] = useState<{ id: string; value: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  void nav;
  const load = useCallback(async () => {
    const r = await session.api.get<{ apps: DevApp[] }>('/v1/continue/apps');
    if (!r.ok) return setProblem(problemOf(w, r));
    setProblem(null);
    setApps(r.data.apps);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  return (
    <Page testID="screen-settings.developers">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t('continueDev.intro')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" icon="add" label={w.t('continueDev.new')} onPress={() => setMaking(true)} testID="dev-new" />
            <Button size="sm" variant="secondary" icon="link" label={w.t('continueDev.guides')} onPress={() => outside(`https://${new URL(platform.apiBase).hostname.replace(/^app\./, '')}${R.addresses.guides}`)} testID="dev-guides" />
          </View>
          {note ? <Banner tone="success" icon="check" message={note} testID="dev-note" /> : null}
          {secret ? <SecretCard value={secret.value} onDone={() => setSecret(null)} /> : null}
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="dev-problem" /> : null}
          {!apps && !problem ? <Skeleton shape="list" rows={2} /> : null}
          {apps && !apps.length ? <Text variant="body.primary" testID="dev-none">{w.t('continueDev.none')}</Text> : null}
          {apps?.map((a) => <DevAppCard key={a.id} a={a} onChanged={load} onSecret={(value) => setSecret({ id: a.id, value })} onNote={setNote} />)}
        </View>
      </Padded>
      {making ? <MakeSheet onClose={() => setMaking(false)} onMade={async (name, s) => {
        setMaking(false);
        setNote(w.t('continueDev.made', { name: isolate(name) }));
        if (s) setSecret({ id: '', value: s });
        await load();
      }} /> : null}
    </Page>
  );
}

function SecretCard({ value, onDone }: { value: string; onDone: () => void }) {
  const { w } = useApp();
  const c = useCopy(value);
  return (
    <Card testID="dev-secret">
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('continueDev.secret')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('continueDev.secretOnce')}</Text>
        <HiddenDetails what={w.t('continueDev.secret')} groups={[{ values: [value], testID: 'dev-secret-value' }]} testID="dev-secret-shown" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" label={c.label} onPress={c.copyNow} testID="dev-secret-copy" />
          <Button size="sm" variant="secondary" label={w.t('common.close')} onPress={onDone} testID="dev-secret-done" />
        </View>
        {c.byHand}
      </View>
    </Card>
  );
}

function ScopeChecks({ on, setOn }: { on: string[]; setOn: (x: string[]) => void }) {
  const { w } = useApp();
  const label = (s: string) => (s === 'profile' ? w.t('continue.profile') : s === 'email' ? w.t('continue.email') : w.t('continue.adult'));
  return (
    <View style={{ gap: space.xxs }}>
      <Text variant="label.control">{w.t('continueDev.asks')}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t('continueDev.asksHint')}</Text>
      {['profile', 'email', 'adult'].map((s) => <Check key={s} flush label={label(s)} checked={on.includes(s)} onChange={(yes) => setOn(yes ? [...on, s] : on.filter((x) => x !== s))} testID={`dev-scope-${s}`} />)}
    </View>
  );
}

function MakeSheet({ onClose, onMade }: { onClose: () => void; onMade: (name: string, secret: string | null) => Promise<void> }) {
  const { w, session } = useApp();
  const [name, setName] = useState('');
  const [site, setSite] = useState('https://');
  const [returns, setReturns] = useState('');
  const [isPublic, setPublic] = useState(false);
  const [scopes, setScopes] = useState<string[]>(['profile']);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    const r = await session.api.post<{ app: DevApp; secret: string | null }>('/v1/continue/apps', { name, site, returns: lines(returns), public: isPublic, scopes });
    setBusy(false);
    if (!r.ok) return setProblem(r.code === 'ageCheckNeeded' ? w.t('continueDev.ageFirst') : problemOf(w, r));
    await onMade(r.data.app.name, r.data.secret);
  };
  return (
    <AppSheet open title={w.t('continueDev.new')} onClose={onClose} closesWithKeyboard={false} footer={<Button fullWidth label={w.t('continueDev.make')} loading={busy} needs={[!name.trim() && { say: w.t('need.name'), field: 'dev-name' }, !lines(returns).length && { say: w.t('need.address'), field: 'dev-returns' }]} onPress={() => void make()} testID="dev-make" />} testID="dev-make-sheet">
      <View style={{ gap: space.md }}>
        <TextField label={w.t('continueDev.name')} hint={w.t('continueDev.nameHint')} value={name} onChangeText={setName} maxLength={60} testID="dev-name" />
        <TextField label={w.t('continueDev.site')} hint={w.t('continueDev.siteHint')} value={site} onChangeText={setSite} autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="dev-site" />
        <TextField label={w.t('continueDev.returns')} hint={w.t('continueDev.returnsHint')} value={returns} onChangeText={setReturns} autoCapitalize="none" autoCorrect={false} multiline testID="dev-returns" />
        <Check flush label={w.t('continueDev.public')} hint={w.t('continueDev.publicHint')} checked={isPublic} onChange={setPublic} testID="dev-public" />
        <ScopeChecks on={scopes} setOn={setScopes} />
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="dev-make-problem" /> : null}
      </View>
    </AppSheet>
  );
}

function DevAppCard({ a, onChanged, onSecret, onNote }: { a: DevApp; onChanged: () => Promise<void>; onSecret: (s: string) => void; onNote: (s: string) => void }) {
  const { w, session } = useApp();
  const [panel, setPanel] = useState<'edit' | 'domains' | 'testers' | 'delete' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (what: string, f: () => Promise<ApiResult<unknown>>, ok?: string) => {
    setBusy(what);
    const r = await f();
    setBusy(null);
    setProblem(problemOf(w, r));
    if (r.ok) {
      if (ok) onNote(ok);
      await onChanged();
    }
    return r;
  };
  const name = isolate(a.name);
  const why = a.state === 'declined' && a.declineReason ? w.t('continueDev.declined', { why: isolate(a.declineReason) }) : a.state === 'off' && a.offReason ? w.t('continueDev.off', { why: isolate(a.offReason) }) : null;
  return (
    <Card testID={`dev-app-${a.id}`}>
      <View style={{ gap: space.sm }}>
        <View>
          <Text variant="heading.card" {...({ dir: 'auto' } as object)}>{name}</Text>
          <Text variant="body.secondary" tone="secondary">{address(a.site)}</Text>
        </View>
        <Banner tone={STATE_TONE[a.state]} icon={a.state === 'live' ? 'check' : 'safety'} message={why ?? w.t(`continueDev.state.${a.state}`)} testID={`dev-state-${a.id}`} />
        {a.pending ? <Text variant="meta.footnote" tone="secondary">{w.t('continueDev.pending')}</Text> : null}
        <Fact label={w.t('continueDev.clientId')} value={a.id} testID={`dev-client-${a.id}`} />
        <Fact label={w.t('continueDev.discovery')} value={a.discovery} testID={`dev-discovery-${a.id}`} />
        <Text variant="meta.footnote" tone="secondary">{[w.t('continueDev.domains'), a.domains.length ? a.domains.map(address).join(', ') : '—'].join(': ')}</Text>
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID={`dev-problem-${a.id}`} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {a.state !== 'off' && (a.state !== 'waiting' && a.state !== 'checked') && (a.state !== 'live' || a.pending) ? (
            <Button size="sm" label={w.t('continueDev.send')} accessibilityHint={w.t('continueDev.sendHint')} loading={busy === 'send'} onPress={() => void run('send', () => session.api.post(`/v1/continue/apps/${a.id}/send`), w.t('continueDev.sent'))} testID={`dev-send-${a.id}`} />
          ) : null}
          <Button size="sm" variant="secondary" label={w.t('continueDev.edit')} onPress={() => setPanel('edit')} testID={`dev-edit-${a.id}`} />
          <Button size="sm" variant="secondary" label={w.t('continueDev.domains')} onPress={() => setPanel('domains')} testID={`dev-domains-${a.id}`} />
          <Button size="sm" variant="secondary" label={w.t('continueDev.testers')} onPress={() => setPanel('testers')} testID={`dev-testers-${a.id}`} />
          {a.public ? null : <Button size="sm" variant="secondary" label={w.t('continueDev.newSecret')} accessibilityHint={w.t('continueDev.newSecretBody')} loading={busy === 'secret'} onPress={async () => {
            const r = await run('secret', () => session.api.post<{ secret: string }>(`/v1/continue/apps/${a.id}/secret`));
            if (r.ok) onSecret((r.data as { secret: string }).secret);
          }} testID={`dev-secret-${a.id}`} />}
          <Button size="sm" variant="secondary" label={w.t('continueDev.delete')} onPress={() => setPanel('delete')} testID={`dev-delete-${a.id}`} />
        </View>
      </View>
      {panel === 'edit' ? <EditSheet a={a} onClose={() => setPanel(null)} onSaved={async () => {
        setPanel(null);
        await onChanged();
      }} /> : null}
      {panel === 'domains' ? <DomainsSheet a={a} onClose={() => setPanel(null)} onChanged={onChanged} /> : null}
      {panel === 'testers' ? <TestersSheet a={a} onClose={() => setPanel(null)} onChanged={onChanged} /> : null}
      <AppSheet open={panel === 'delete'} title={w.t('continueDev.deleteTitle', { name })} onClose={() => setPanel(null)} footer={<Button fullWidth variant="destructive" label={w.t('continueDev.delete')} loading={busy === 'delete'} onPress={async () => {
        const r = await run('delete', () => session.api.del(`/v1/continue/apps/${a.id}`), w.t('continueDev.deleted', { name }));
        if (r.ok) setPanel(null);
      }} testID={`dev-delete-go-${a.id}`} />} testID={`dev-delete-sheet-${a.id}`}>
        <Text variant="body.primary">{w.t('continueDev.deleteBody')}</Text>
      </AppSheet>
    </Card>
  );
}

/** What copying said: the word on the button, and below it how to copy by hand where the browser refuses. */
function useCopy(value: string) {
  const { w } = useApp();
  const [said, setSaid] = useState<boolean | null>(null);
  return {
    label: w.t(said ? 'continueDev.copied' : 'continueDev.copy'),
    copyNow: () => void copyText(value).then(setSaid),
    byHand: <View accessibilityLiveRegion="polite" style={{ width: '100%' }}>{said === false ? <Text variant="meta.footnote" tone="secondary">{w.t('dev.cantCopy')}</Text> : null}</View>,
  };
}

/**
 * A value as it is, with the places it may break. The break is the browser's own mark, never an invisible letter: a
 * record or a client ID copied by hand must be exact.
 */
function Exact({ value }: { value: string }) {
  if (Platform.OS !== 'web') return value;
  // After a full stop, slash, dash, underscore or equals sign; a long code of letters and numbers in groups of 8.
  const parts = value.split(/(?<=[./_=-])/).flatMap((run) => (run.length > 12 && /\d/.test(run) ? (run.match(/.{1,8}/g) ?? [run]) : [run]));
  return parts.map((part, i) => <Fragment key={i}>{i ? createElement('wbr') : null}{part}</Fragment>);
}

/** A value a developer copies (client ID, discovery address, a domain's record). */
function Fact({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const { w } = useApp();
  const c = useCopy(value);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: space.xxs }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 }}>
        <Text variant="meta.footnote" tone="secondary">{label}</Text>
        <Text variant="body.secondary" {...({ dir: 'ltr' } as object)} selectable style={{ flexShrink: 1 }} testID={testID}><Exact value={value} /></Text>
      </View>
      <Button size="sm" variant="ghost" label={c.label} accessibilityLabel={`${w.t('continueDev.copy')}: ${label}`} onPress={c.copyNow} testID={testID ? `${testID}-copy` : undefined} />
      {c.byHand}
    </View>
  );
}

function EditSheet({ a, onClose, onSaved }: { a: DevApp; onClose: () => void; onSaved: () => Promise<void> }) {
  const { w, session } = useApp();
  const p = (a.pending ?? {}) as Partial<{ name: string; site: string; privacy_url: string | null; returns: string[]; scopes: string[] }>;
  const [name, setName] = useState(p.name ?? a.name);
  const [site, setSite] = useState(p.site ?? a.site);
  const [privacy, setPrivacy] = useState(p.privacy_url ?? a.privacy ?? '');
  const [returns, setReturns] = useState((p.returns ?? a.returns).join('\n'));
  const [logout, setLogout] = useState(a.logoutUrl ?? '');
  const [scopes, setScopes] = useState((p.scopes ?? a.scopes).filter((s) => s !== 'openid'));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await session.api.put(`/v1/continue/apps/${a.id}`, { name, site, privacy: privacy.trim() || null, returns: lines(returns), logoutUrl: logout.trim() || null, scopes });
    setBusy(false);
    if (!r.ok) return setProblem(problemOf(w, r));
    await onSaved();
  };
  return (
    <AppSheet open title={w.t('continueDev.edit')} onClose={onClose} closesWithKeyboard={false} footer={<Button fullWidth label={w.t('continueDev.saveDetails')} loading={busy} onPress={() => void save()} testID="dev-edit-save" />} testID="dev-edit-sheet">
      <View style={{ gap: space.md }}>
        <TextField label={w.t('continueDev.name')} hint={w.t('continueDev.nameHint')} value={name} onChangeText={setName} maxLength={60} testID="dev-edit-name" />
        <TextField label={w.t('continueDev.site')} hint={w.t('continueDev.siteHint')} value={site} onChangeText={setSite} autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="dev-edit-site" />
        <TextField label={w.t('continueDev.privacy')} hint={w.t('continueDev.privacyHint')} value={privacy} onChangeText={setPrivacy} autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="dev-edit-privacy" />
        <TextField label={w.t('continueDev.returns')} hint={w.t('continueDev.returnsHint')} value={returns} onChangeText={setReturns} autoCapitalize="none" autoCorrect={false} multiline testID="dev-edit-returns" />
        <TextField label={w.t('continueDev.logout')} hint={w.t('continueDev.logoutHint')} value={logout} onChangeText={setLogout} autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="dev-edit-logout" />
        <ScopeChecks on={scopes} setOn={setScopes} />
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="dev-edit-problem" /> : null}
      </View>
    </AppSheet>
  );
}

function DomainsSheet({ a, onClose, onChanged }: { a: DevApp; onClose: () => void; onChanged: () => Promise<void> }) {
  const { w, session } = useApp();
  const [domain, setDomain] = useState('');
  const [record, setRecord] = useState<{ name: string; value: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = async () => {
    const r = await session.api.get<{ name: string; value: string }>(`/v1/continue/apps/${a.id}/domain-record?domain=${encodeURIComponent(domain.trim())}`);
    if (!r.ok) return setProblem(problemOf(w, r));
    setProblem(null);
    setRecord(r.data);
  };
  const check = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/continue/apps/${a.id}/domains`, { domain: domain.trim() });
    setBusy(false);
    setProblem(problemOf(w, r));
    if (r.ok) {
      setDomain('');
      setRecord(null);
      await onChanged();
    }
  };
  return (
    <AppSheet open title={w.t('continueDev.domains')} onClose={onClose} closesWithKeyboard={false} footer={<Button fullWidth label={w.t('continueDev.domainCheck')} loading={busy} needs={[!domain.trim() && { say: w.t('need.address'), field: 'dev-domain' }]} onPress={() => void check()} testID="dev-domain-check" />} testID="dev-domains-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('continueDev.domainsHint')}</Text>
        {a.domains.length ? <Text variant="body.secondary" {...({ dir: 'ltr' } as object)}>{a.domains.map(address).join(', ')}</Text> : null}
        <TextField label={w.t('continueDev.domain')} value={domain} onChangeText={(x) => {
          setDomain(x);
          setRecord(null);
        }} autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="dev-domain" />
        <View style={{ alignItems: 'flex-start' }}>
          <Button size="sm" variant="secondary" label={w.t('continueDev.domainShow')} needs={[!domain.trim() && { say: w.t('need.address'), field: 'dev-domain' }]} onPress={() => void show()} testID="dev-domain-show" />
        </View>
        {record ? (
          <View style={{ gap: space.sm }} testID="dev-domain-record">
            <Text variant="body.secondary">{w.t('continueDev.domainRecord')}</Text>
            <Fact label={w.t('continueDev.recordName')} value={record.name} testID="dev-domain-name" />
            <Fact label={w.t('continueDev.recordValue')} value={record.value} testID="dev-domain-value" />
          </View>
        ) : null}
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="dev-domain-problem" /> : null}
      </View>
    </AppSheet>
  );
}

function TestersSheet({ a, onClose, onChanged }: { a: DevApp; onClose: () => void; onChanged: () => Promise<void> }) {
  const { w, session } = useApp();
  const [list, setList] = useState(a.testers.map((t) => `@${t}`).join('\n'));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await session.api.put(`/v1/continue/apps/${a.id}/testers`, { testers: lines(list) });
    setBusy(false);
    setProblem(problemOf(w, r));
    if (r.ok) {
      await onChanged();
      onClose();
    }
  };
  return (
    <AppSheet open title={w.t('continueDev.testers')} onClose={onClose} closesWithKeyboard={false} footer={<Button fullWidth label={w.t('continueDev.saveTesters')} loading={busy} onPress={() => void save()} testID="dev-testers-save" />} testID="dev-testers-sheet">
      <View style={{ gap: space.md }}>
        <TextField label={w.t('continueDev.testers')} hint={w.t('continueDev.testersHint')} value={list} onChangeText={setList} autoCapitalize="none" autoCorrect={false} multiline testID="dev-testers-list" />
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="dev-testers-problem" /> : null}
      </View>
    </AppSheet>
  );
}
