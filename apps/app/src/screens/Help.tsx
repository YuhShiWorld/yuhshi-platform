/**
 * Get help now (G12, W4.4) and the age check before first contact (L4, W4.4).
 *
 * Get help now shows the country's emergency numbers first, then crisis lines checked against official
 * sources (registers/crisis.v1.json). It ships inside the app, so it works with no connection, before sign-in
 * too. Opening it is never logged, counted or sent anywhere; calls and messages go straight from the phone.
 *
 * The age check runs through the licensed partner. Only adult yes, method and date are kept, and nothing is
 * kept about a check that does not pass.
 */
import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { ageCheckMethods, type AgeCheckMethod } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { crisis, crisisFor } from '@yuhshi/registers';
import { parts } from '@yuhshi/tokens';
import { Banner, Button, Choice, EmptyState, Row, Text, Waiting } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { FromYuhBlog } from '../components/FromYuhShi';
import type { Navigate } from './Shell';

const open = (url: string) => void Linking.openURL(url).catch(() => undefined);

/** The help itself: used by the screen and, before sign-in, inside the sign-in page. */
export function GetHelpContent({ onChooseCountry }: { onChooseCountry?: () => void }) {
  const { w, country } = useApp();
  const entry = crisisFor(country);
  const first = entry?.emergency.find((e) => e.for === 'all') ?? entry?.emergency[0];
  const checked = entry?.lines.map((l) => l.verifiedOn).sort()[0];
  return (
    <View style={{ gap: parts.page.sectionGap }} testID="get-help">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('help.forYouOrSomeone')}</Text>
        {first ? (
          <Banner
            tone="error"
            icon="safety"
            message={w.t('help.dangerNow', { number: first.dial })}
            action={{ label: w.t('help.callEmergency', { number: first.dial }), onPress: () => open(`tel:${first.dial}`) }}
            testID="help-danger"
          />
        ) : null}
      </Padded>

      {entry ? (
        <>
          <Section title={w.t('help.emergencyTitle')}>
            {entry.emergency.map((e) => (
              <Row
                key={`${e.for}-${e.dial}`}
                icon="safety"
                title={`${w.t(`help.emergency.${e.for}` as WordKey)} · ${e.dial}`}
                detail={e.note ? w.t('help.fromMobile') : undefined}
                onPress={() => open(`tel:${e.dial}`)}
                accessibilityHint={w.t('help.call', { number: e.dial })}
                testID={`help-emergency-${e.dial}`}
              />
            ))}
          </Section>
          <Section title={w.t('help.talkNow')}>
            {entry.lines.flatMap((l) => [
              ...l.call.map((c) => (
                <Row
                  key={`${l.id}-${c.dial}`}
                  icon="audio"
                  title={l.name}
                  detail={[w.t('help.call', { number: c.display ?? c.dial }), w.t(c.free ? 'help.free' : 'help.notFree'), l.hours === '24/7' ? w.t('help.dayNight') : null].filter(Boolean).join(' · ')}
                  onPress={() => open(`tel:${c.dial}`)}
                  testID={`help-call-${c.dial}`}
                />
              )),
              ...(l.text ? [<Row key={`${l.id}-text`} icon="text" title={l.name} detail={w.t('help.text', { number: l.text })} onPress={() => open(`sms:${l.text}`)} testID={`help-text-${l.id}`} />] : []),
              ...(l.chat ? [<Row key={`${l.id}-chat`} icon="text" title={l.name} detail={w.t('help.chat')} onPress={() => open(l.chat!)} testID={`help-chat-${l.id}`} />] : []),
            ])}
          </Section>
          {checked ? (
            <Padded>
              <Text variant="meta.footnote" tone="secondary">{w.t('help.checked', { date: w.date(checked) })}</Text>
            </Padded>
          ) : null}
        </>
      ) : (
        <Padded>
          <Text variant="body.primary">{country ? w.t('help.noEntry', { country: w.country(country) }) : w.t('help.chooseCountry')}</Text>
          {!country && onChooseCountry ? <Button label={w.t('help.chooseCountryAction')} variant="secondary" onPress={onChooseCountry} /> : null}
        </Padded>
      )}

      <Section>
        <Row icon="world" title={w.t('help.directory')} detail={w.t('help.directoryHint')} onPress={() => open(crisis.directory.url)} testID="help-directory" />
      </Section>
      {/* Safety posts from YuhBlog, the newest first (atlas-help-assist-links). */}
      <FromYuhBlog query="topic=safety" testID="help-blog" />
    </View>
  );
}

export function GetHelpNow({ nav }: { nav: Navigate }) {
  return (
    <Page testID="help">
      <GetHelpContent onChooseCountry={() => nav.open('settings.language')} />
    </Page>
  );
}

type AgeState =
  | { kind: 'loading' }
  | { kind: 'choose'; methods: AgeCheckMethod[] }
  | { kind: 'waiting'; checkId: string }
  | { kind: 'not-passed' }
  | { kind: 'failed'; methods: AgeCheckMethod[] }
  | { kind: 'error' };

/** The age check before first contact: explains what is kept, then runs the partner's check. */
export function AgeCheck() {
  const { w, session, snap, platform } = useApp();
  const done = snap.me?.ageChecked === true;
  const offline = snap.connection === 'offline';
  const [state, setState] = useState<AgeState>({ kind: 'loading' });
  const [method, setMethod] = useState<AgeCheckMethod | null>(null);
  const [needMethod, setNeedMethod] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadMethods = useCallback(async (): Promise<AgeCheckMethod[] | null> => {
    const r = await session.api.get<{ methods: AgeCheckMethod[] }>('/v1/age-check/methods');
    if (!r.ok) {
      if (r.kind === 'signed-out') void session.ended();
      setState({ kind: 'error' });
      return null;
    }
    return r.data.methods.filter((m) => (ageCheckMethods as readonly string[]).includes(m));
  }, [session]);

  const finish = useCallback(async (checkId: string) => {
    setBusy(true);
    const r = await session.api.post<{ passed: boolean; status?: 'pending' | 'not-passed' | 'failed' }>(`/v1/age-check/${checkId}/finish`);
    setBusy(false);
    if (!r.ok) return setState(r.kind === 'offline' ? { kind: 'waiting', checkId } : { kind: 'error' });
    if (r.data.passed) return void session.refreshMe();
    if (r.data.status === 'pending') return setState({ kind: 'waiting', checkId });
    if (r.data.status === 'not-passed') return setState({ kind: 'not-passed' });
    setState({ kind: 'failed', methods: (await loadMethods()) ?? [] });
  }, [session, loadMethods]);

  useEffect(() => {
    if (done || offline) return;
    // Back from the partner's page: app.yuhshi.com/settings/age-check#check=…
    const back = platform.kind === 'web' ? platform.location.takeHash().check : undefined;
    if (back) void finish(back);
    else void loadMethods().then((methods) => methods && setState({ kind: 'choose', methods }));
  }, [done, offline, platform, finish, loadMethods]);

  async function start() {
    if (!method) return setNeedMethod(true);
    setBusy(true);
    const r = await session.api.post<{ passed?: boolean; checkId?: string; next?: { kind: 'redirect'; url: string } | { kind: 'on-device' } }>('/v1/age-check', { method });
    setBusy(false);
    if (!r.ok) return setState({ kind: 'error' });
    if (r.data.passed) return void session.refreshMe();
    if (r.data.next?.kind === 'redirect') return platform.location.open(r.data.next.url);
    setState({ kind: 'waiting', checkId: r.data.checkId! });
  }

  const intro = (
    <Padded>
      <Text variant="body.primary">{w.t('age.intro')}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t('age.kept')}</Text>
    </Padded>
  );

  if (done) {
    return (
      <Page testID="age-done">
        <Padded>
          <Banner tone="success" icon="check" message={w.t('age.done')} testID="age-passed" />
        </Padded>
      </Page>
    );
  }
  if (offline) {
    return (
      <Page testID="age-offline">
        {intro}
        <EmptyState kind="offline" icon="offline" title={w.t('age.title')} body={w.t('age.offline')} />
      </Page>
    );
  }
  if (state.kind === 'loading') {
    return (
      <Page testID="age-loading">
        {intro}
        <Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />
      </Page>
    );
  }
  if (state.kind === 'error') {
    return (
      <Page testID="age-error">
        {intro}
        <Padded>
          <Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => { setState({ kind: 'loading' }); void loadMethods().then((m) => m && setState({ kind: 'choose', methods: m })); } }} />
        </Padded>
      </Page>
    );
  }
  if (state.kind === 'waiting') {
    return (
      <Page testID="age-waiting">
        <Padded>
          <Waiting label={w.t('age.waiting')} longerLabel={w.t('common.takingLonger')} />
          {/* Full width, like every form action, so it lines up under the centred waiting words. */}
          <Button fullWidth label={w.t('age.checkResult')} loading={busy} onPress={() => void finish(state.checkId)} testID="age-check-result" />
        </Padded>
      </Page>
    );
  }
  if (state.kind === 'not-passed') {
    return (
      <Page testID="age-not-passed">
        <Padded>
          <Banner tone="info" icon="lock" message={w.t('age.notPassed')} testID="age-not-passed-message" />
        </Padded>
      </Page>
    );
  }
  const methods = state.methods;
  return (
    <Page testID={state.kind === 'failed' ? 'age-failed' : 'age-choose'}>
      {intro}
      {state.kind === 'failed' ? (
        <Padded>
          <Banner tone="warning" icon="failed" message={w.t('age.failed')} testID="age-failed-message" />
        </Padded>
      ) : null}
      <Padded>
        <Choice layout="list"
          label={w.t('age.choose')}
          value={method}
          onChange={(m) => { setMethod(m); setNeedMethod(false); }}
          options={methods.map((m) => ({ value: m, label: w.t(`age.method.${m}` as WordKey), hint: w.t(`age.methodHint.${m}` as WordKey) }))}
          flush
          testID="age-method"
        />
        {needMethod ? <Banner tone="warning" icon="failed" message={w.t('age.chooseFirst')} testID="age-choose-first" /> : null}
        <Button fullWidth label={state.kind === 'failed' ? w.t('age.tryAgain') : w.t('age.start')} loading={busy} onPress={() => void start()} testID="age-start" />
      </Padded>
    </Page>
  );
}
