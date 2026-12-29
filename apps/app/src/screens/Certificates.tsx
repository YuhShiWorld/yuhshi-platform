/**
 * Certificates (registers/certificates.v1.json; YuhAddon Certificate): what someone finished in YuhLearn, what a
 * certificate can be made of, and the ones they have. Finishing is what counts; nothing here pushes anyone to buy.
 */
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { formatMoney } from '@yuhshi/registers';
import { certificates as R } from '@yuhshi/registers/certificates';
import { iconSize, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Logo, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { languageName } from '../components/HopChoices';
import { LinkWords } from '../components/MarketLink';
import { factWords, hourWords, lengthWords, saysWords, wantedItem, wantedTaken, whatLine, whatWords, type Certificate, type Certificates as Data, type Finished, type Ready } from '../certificates';
import { useApp } from '../context';
import { shareInvite } from '../invite';
import { openOutside } from '../outside';
import { buy } from '../pay';
import { asPrice } from '../price-words';
import { saveFile } from '../save/save-file';
import { isolate } from '../text-breaks';
import { useTaken } from '../use-taken';

const web = Platform.OS === 'web';
const KEPT = 'certificates';

export function Certificates() {
  const { w, session } = useApp();
  const from = useTaken(wantedItem, wantedTaken);
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [making, setMaking] = useState<Ready | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<Data>('/v1/certificates');
    if (r.ok) {
      setData(r.data);
      void session.keep(KEPT, r.data);
      setProblem(null);
      return r.data;
    }
    // Without a connection the ones they have stay readable.
    const last = await session.kept<Data>(KEPT);
    if (last) setData({ ...last, ready: [], open: false });
    setProblem(r.kind === 'offline' ? w.t('cert.offline') : (r.message ?? w.t('common.somethingWrong')));
    return null;
  }, [session, w]);
  useEffect(() => {
    void load().then((d) => {
      if (!from || !d?.open) return;
      const have = d.certificates.find((c) => c.item === from);
      const ready = d.ready.find((x) => x.item === from);
      if (ready) setMaking(ready);
      else if (have) setOpen(have.id);
    });
  }, [from, load]);
  if (!data)
    return (
      <Page testID="screen-profile.certificates">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="cert-problem" /> : <Skeleton shape="list" />}</Padded>
      </Page>
    );
  const price = (kind: Ready['kind']) => formatMoney(data.prices[kind], data.currency, w.lang as never);
  const one = data.certificates.find((c) => c.id === open) ?? null;
  return (
    <Page testID="screen-profile.certificates">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="cert-problem" /> : null}
          {note ? <Banner tone="success" icon="check" message={note} testID="cert-note" /> : null}
          {data.open || problem ? null : <Banner tone="info" icon="pending" message={w.t('cert.closed')} testID="cert-closed" />}
          <Text variant="body.secondary" tone="secondary">{w.t('cert.intro')}</Text>
          {data.certificates.length || data.ready.length || problem ? null : <Text variant="body.primary" testID="cert-none">{w.t('cert.none', { hours: hourWords(w, R.milestones.hours[0]!) })}</Text>}
        </View>
      </Padded>
      {data.ready.length ? (
        <Section title={w.t('cert.ready')}>
          {data.ready.map((x) => (
            <Row key={x.item} icon="learn" title={whatLine(w, x)} detail={x.kind === 'course' ? (x.teacherName ? w.t('cert.course', { name: isolate(x.teacherName) }) : w.t('cert.courseAlone')) : w.t('cert.finishedOn', { date: w.date(x.finishedAt, { dateStyle: 'medium' }) })} {...(data.open ? { onPress: () => { setNote(null); setMaking(x); }, trailing: <Text variant="body.secondary" tone="secondary">{asPrice(price(x.kind))}</Text> } : {})} testID={`cert-ready-${x.item}`} />
          ))}
        </Section>
      ) : null}
      {data.certificates.length ? (
        <Section title={w.t('cert.yours')}>
          {data.certificates.map((c) => <Row key={c.id} icon="passport" title={whatLine(w, c)} detail={isolate(c.name)} onPress={() => { setNote(null); setOpen(c.id); }} testID={`cert-have-${c.id}`} />)}
        </Section>
      ) : null}
      {data.learning.length ? (
        <Section title={w.t('cert.learning')}>
          {data.learning.map((l) => <Row key={l.language} icon="yuh-lingo" title={languageName(l.language, w.lang)} detail={w.t('cert.soFar', { done: isolate(lengthWords(w, l.seconds)), hours: hourWords(w, l.next) })} testID={`cert-learning-${l.language}`} />)}
        </Section>
      ) : null}
      {making ? <Make of={making} name={data.name ?? ''} price={price(making.kind)} onClose={() => setMaking(null)} onMade={async () => { const item = making.item; setMaking(null); setNote(w.t('cert.made')); const d = await load(); const made = d && !d.ready.some((x) => x.item === item) ? d.certificates[0] : null; if (made) setOpen(made.id); }} /> : null}
      {one ? <One c={one} onClose={() => setOpen(null)} onChanged={load} /> : null}
    </Page>
  );
}

/** What the certificate says, as it will be read. */
function Paper({ f, name }: { f: Finished; name: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <Card testID="cert-paper">
      <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
        <Logo surface="app-header" height={iconSize.lg} label="" />
        <Text variant="meta.footnote" tone="secondary" align="center">{w.t('cert.heading')}</Text>
        <Text variant="heading.section" align="center" testID="cert-paper-name">{isolate(name)}</Text>
        <Text variant="body.secondary" tone="secondary" align="center">{saysWords(w, f)}</Text>
        <Text variant="heading.card" align="center">{whatWords(w, f)}</Text>
        <View>{factWords(w, f).map((x) => <Text key={x} variant="body.secondary" tone="secondary" align="center">{x}</Text>)}</View>
        <View style={{ height: 1, alignSelf: 'stretch', backgroundColor: colors.border.subtle, borderRadius: radius.sm }} />
        <Text variant="meta.footnote" tone="secondary" align="center">{w.t('cert.notQualification')}</Text>
      </View>
    </Card>
  );
}

function Make({ of, name: first, price, onClose, onMade }: { of: Ready; name: string; price: string; onClose: () => void; onMade: () => void }) {
  const { w, session } = useApp();
  const [name, setName] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await session.api.post<{ id: string }>('/v1/certificates', { kind: of.kind, item: of.item, name });
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('cert.offline') : (r.message ?? w.t('common.somethingWrong')));
    if ((await buy({ kind: 'certificate', id: r.data.id })) === 'paid') onMade();
  };
  return (
    <AppSheet open title={w.t('cert.make')} onClose={onClose} closesWithKeyboard={false} footer={<Button fullWidth label={w.t('cert.buy', { price: asPrice(price) })} needs={[!name.trim() && { say: w.t('need.name'), field: 'cert-name' }]} loading={busy} onPress={() => void go()} testID="cert-go" />} testID="cert-make">
      <View style={{ gap: space.md }}>
        <TextField label={w.t('cert.nameLabel')} hint={w.t('cert.nameHint')} value={name} onChangeText={(t) => { setName(t); setProblem(null); }} maxLength={R.name.max} error={problem ?? undefined} testID="cert-name" />
        <Paper f={of} name={name.trim() || '…'} />
        <Text variant="meta.footnote" tone="secondary">{w.t('cert.publicNote')}</Text>
      </View>
    </AppSheet>
  );
}

function One({ c, onClose, onChanged }: { c: Certificate; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const { w, session } = useApp();
  const { rtl } = useTheme();
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);
  const change = async (body: { shown?: boolean; name?: string }) => {
    setProblem(null);
    setSaid(null);
    setBusy(true);
    const r = await session.api.post(`/v1/certificates/${c.id}`, body);
    if (r.ok) await onChanged();
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('cert.offline') : (r.message ?? w.t('common.somethingWrong')));
    if (body.name) {
      setFixing(null);
      setSaid(w.t('cert.fixed'));
    }
  };
  const save = async () => {
    setBusy(true);
    setSaid(null);
    setProblem(null);
    try {
      const { certificatePdf } = await import('../certificate-file');
      const file = await certificatePdf({ heading: w.t('cert.heading'), name: isolate(c.name), says: saysWords(w, c), what: whatWords(w, c), facts: factWords(w, c), note: w.t('cert.notQualification'), check: w.t('cert.check', { address: isolate(c.link.replace('https://', '')) }), link: c.link, rtl });
      const url = URL.createObjectURL(file);
      await saveFile({ url, name: 'yuhshi-certificate.pdf' });
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setSaid(w.t('cert.saved'));
    } catch {
      setProblem(w.t('cert.saveFailed'));
    } finally {
      setBusy(false);
    }
  };
  const share = async () => {
    const r = await shareInvite(c.link, whatWords(w, c));
    if (r === 'copied') setSaid(w.t('video.more.copied'));
    if (r === 'failed') setProblem(w.t('links.cantCopy'));
  };
  return (
    <AppSheet open title={w.t('cert.heading')} onClose={onClose} closesWithKeyboard={false} testID="cert-one">
      <View style={{ gap: space.md }}>
        {said ? <Banner tone="success" icon="check" message={said} testID="cert-said" /> : null}
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="cert-one-problem" /> : null}
        <Paper f={c} name={c.name} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {web ? <Button size="sm" icon="download" label={w.t('cert.save')} loading={busy && fixing === null} onPress={() => void save()} testID="cert-save" /> : null}
          {c.shown ? <Button size="sm" variant="secondary" icon="share" label={w.t('cert.share')} onPress={() => void share()} testID="cert-share" /> : null}
          {c.shown ? <Button size="sm" variant="secondary" icon="link" label={w.t('cert.open')} onPress={() => openOutside(c.link, 'page')} testID="cert-open" /> : null}
        </View>
        <Check flush label={w.t('cert.shown')} hint={w.t('cert.shownHint')} checked={c.shown} onChange={(shown) => void change({ shown })} testID="cert-shown" />
        {c.shown ? <Text variant="meta.footnote" tone="secondary" selectable testID="cert-link"><LinkWords link={c.link} /></Text> : null}
        {!c.canFix ? null : fixing === null ? (
          <View style={{ alignItems: 'flex-start', marginStart: -space.lg }}><Button size="sm" variant="ghost" icon="edit" label={w.t('cert.fix')} onPress={() => setFixing(c.name)} testID="cert-fix" /></View>
        ) : (
          <>
            <TextField label={w.t('cert.nameLabel')} hint={w.t('cert.fixHint', { days: w.number(R.name.fixDays) })} value={fixing} onChangeText={setFixing} maxLength={R.name.max} testID="cert-fix-name" />
            <Button fullWidth label={w.t('cert.fixSave')} loading={busy} needs={[!fixing.trim() && { say: w.t('need.name'), field: 'cert-fix-name' }, (!!fixing.trim() && fixing.trim() === c.name) && { say: w.t('need.change'), field: 'cert-fix-name' }]} onPress={() => void change({ name: fixing })} testID="cert-fix-save" />
          </>
        )}
      </View>
    </AppSheet>
  );
}
