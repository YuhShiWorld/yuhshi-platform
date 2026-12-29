import { useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { cases } from '@yuhshi/registers';
import { control, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page } from '../components/Chrome';
import { needOnline, needTick, needWords } from '../needs';

/**
 * Copyright, trademark and brand notices (W4, G6; registers/cases.v1.json). Open before sign-in, because rights
 * holders may not have an account. Notices need a connection: they are legal statements, so nothing is kept on
 * the phone. The answer is the same whether or not the place named exists.
 */
type FormKind = 'copyright-notice' | 'trademark-claim' | 'brand-report';
const KINDS: FormKind[] = ['copyright-notice', 'trademark-claim', 'brand-report'];
const STATEMENTS = new Set(['goodFaith', 'accurate', 'mistake', 'consent']);
const LABEL: Record<string, WordKey> = {
  work: 'legal.work',
  mark: 'legal.mark',
  registration: 'legal.registration',
  country: 'legal.country',
  where: 'legal.where',
  what: 'legal.what',
  name: 'legal.name',
  email: 'legal.email',
  goodFaith: 'legal.goodFaith',
  accurate: 'legal.accurate',
  signature: 'legal.signature',
  explanation: 'legal.explanation',
  mistake: 'legal.mistake',
  consent: 'legal.consent',
};
const HINT: Record<string, WordKey> = { work: 'legal.workHint', where: 'legal.whereHint', email: 'legal.emailHint' };
const MULTILINE = new Set(['work', 'what', 'explanation']);

/** A case number with places to wrap (after the prefix and every 7 letters), so it never breaks mid-group on small phones. */
export function caseNumber(id: string): string {
  const [prefix, rest = ''] = id.split('_');
  if (!rest) return id;
  return `${prefix}_\u200B${rest.match(/.{1,7}/g)!.join('\u200B')}`;
}

/** The fields one form shows, in the register's order, with an optional explanation for counter-notices. */
function Fields({ names, values, set, problem, testID }: { names: readonly string[]; values: Record<string, string | boolean>; set: (k: string, v: string | boolean) => void; problem: string | null; testID: string }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.lg }}>
      {names.map((n) =>
        STATEMENTS.has(n) ? (
          <Check key={n} flush label={w.t(LABEL[n]!)} checked={values[n] === true} onChange={(v) => set(n, v)} error={problem === n ? w.t('legal.tick') : undefined} testID={`${testID}-${n}`} />
        ) : (
          <TextField
            key={n}
            label={w.t(LABEL[n]!)}
            hint={HINT[n] ? w.t(HINT[n]!) : undefined}
            error={problem === n ? w.t('legal.fill') : undefined}
            value={typeof values[n] === 'string' ? (values[n] as string) : ''}
            onChangeText={(v) => set(n, v)}
            multiline={MULTILINE.has(n)}
            maxLength={4000}
            {...(n === 'email' ? { keyboardType: 'email-address' as const, autoCapitalize: 'none' as const, autoComplete: 'email' as const, inputMode: 'email' as const } : {})}
            testID={`${testID}-${n}`}
          />
        ),
      )}
    </View>
  );
}

/** What a form still needs, box by box. */
const needsOf = (w: ReturnType<typeof useApp>['w'], names: readonly string[], values: Record<string, string | boolean>, testID: string) =>
  names.filter((n) => n !== 'explanation').map((n) => (STATEMENTS.has(n) ? needTick(w, values[n], { label: w.t(LABEL[n]!), field: `${testID}-${n}` }) : needWords(w, typeof values[n] === 'string' ? (values[n] as string) : '', { label: w.t(LABEL[n]!), field: `${testID}-${n}` })));

/** The notice form, used on its own screen and from the sign-in page. */
export function LegalNoticeForm() {
  const { w, session, snap } = useApp();
  const [kind, setKind] = useState<FormKind | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const offline = snap.connection === 'offline';
  const needs = kind ? cases.kinds[kind].needs : [];

  async function send() {
    if (!kind) return;
    setProblem(null);
    setBusy(true);
    const r = await session.api.post<{ caseId: string; dueBy: string }>('/v1/legal/notices', { kind, ...values });
    setBusy(false);
    if (r.ok) {
      setNotice({ tone: 'success', text: w.t('legal.sent', { id: caseNumber(r.data.caseId), date: w.date(r.data.dueBy) }) });
      setValues({});
      return;
    }
    if (r.kind === 'offline') return setNotice({ tone: 'warning', text: w.t('legal.needsConnection') });
    if (r.code === 'rateLimited') return setNotice({ tone: 'warning', text: r.message ?? w.t('common.somethingWrong') });
    if (r.field) return setProblem(r.field);
    setNotice({ tone: 'error', text: w.t('common.somethingWrong') });
  }

  return (
    <View style={{ gap: space.xl }}>
      <Text variant="body.primary" tone="secondary">{w.t('legal.intro')}</Text>
      {offline ? <Banner tone="info" icon="offline" message={w.t('legal.needsConnection')} testID="legal-offline" /> : null}
      {notice ? <Banner tone={notice.tone} icon={notice.tone === 'success' ? 'check' : 'safety'} message={notice.text} testID="legal-notice" /> : null}
      <View style={{ gap: control.groupGap }}>
        <Text variant={control.label} aria-hidden>{w.t('legal.kind')}</Text>
        <Choice layout="list"
          label={w.t('legal.kind')}
          flush
          value={kind}
          onChange={(k) => { setKind(k); setProblem(null); setNotice(null); }}
          testID="legal-kind"
          options={KINDS.map((k) => ({ value: k, label: w.t(`legal.kind.${k}` as WordKey), hint: w.t(`legal.kind.${k}Hint` as WordKey) }))}
        />
      </View>
      {kind ? (
        <>
          <Fields names={needs} values={values} set={(k, v) => setValues((o) => ({ ...o, [k]: v }))} problem={problem} testID="legal" />
          <Button needs={[needOnline(w, offline ? 'offline' : 'online'), ...needsOf(w, needs, values, 'legal')]} fullWidth label={w.t('legal.send')} loading={busy} onPress={() => void send()} testID="legal-send" />
        </>
      ) : null}
    </View>
  );
}

export function LegalNoticeScreen() {
  return (
    <Page testID="legal">
      <Padded>
        <LegalNoticeForm />
      </Padded>
    </Page>
  );
}

/** A counter-notice to a copyright removal, in place under the decision. */
export function CounterNoticeBox({ decisionId }: { decisionId: string }) {
  const { w, session, snap } = useApp();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = ['name', 'email', 'explanation', 'mistake', 'consent', 'signature'] as const;
  const offline = snap.connection === 'offline';
  if (sent) return <Padded><Banner tone="success" icon="check" message={w.t('legal.counterSent')} testID={`counter-sent-${decisionId}`} /></Padded>;
  if (!open) {
    return (
      <Padded>
        <Button size="sm" variant="secondary" label={w.t('legal.counter')} onPress={() => setOpen(true)} testID={`counter-${decisionId}`} />
      </Padded>
    );
  }
  async function send() {
    setProblem(null);
    setBusy(true);
    const r = await session.api.post('/v1/legal/counter-notices', { decisionId, ...values });
    setBusy(false);
    if (r.ok) return setSent(true);
    if (r.kind === 'offline') return setError(w.t('legal.needsConnection'));
    if (r.field) return setProblem(r.field);
    setError(w.t('common.somethingWrong'));
  }
  return (
    <Padded>
      <View style={{ gap: space.lg }}>
        <Text variant="heading.card">{w.t('legal.counterTitle')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('legal.counterHint')}</Text>
        {offline || error ? <Banner tone="warning" icon={offline ? 'offline' : 'failed'} message={error ?? w.t('legal.needsConnection')} /> : null}
        <Fields names={names} values={values} set={(k, v) => setValues((o) => ({ ...o, [k]: v }))} problem={problem} testID={`counter-${decisionId}`} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <Button needs={[needOnline(w, offline ? 'offline' : 'online'), ...needsOf(w, names, values, `counter-${decisionId}`)]} label={w.t('legal.send')} loading={busy} onPress={() => void send()} testID={`counter-send-${decisionId}`} />
          <Button label={w.t('common.cancel')} variant="ghost" onPress={() => setOpen(false)} />
        </View>
      </View>
    </Padded>
  );
}
