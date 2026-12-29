/**
 * Also live on (registers/live-elsewhere.v1.json; Master Blueprint L22, "During a live"): a Public YuhPub that also goes
 * out on the host's own accounts at the same time. One sheet everywhere: chosen before Go live, looked after while live,
 * and, for someone on screen, their own choice to be shown there too (off until they say yes). Plain words, no numbers.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { liveAddressKinds, liveElsewhere as L, outsideProblems, streamServerProblem, type LiveAddressKind, type LiveShape, type OutsideState } from '@yuhshi/registers/live-elsewhere';
import { iconSize, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, PassThroughPill, RailButton, Row, Skeleton, Text, TextField, useCinema, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { need, needChoice, needOnline, needWords } from '../needs';
import { openOutside } from '../outside';
import { connectAccount } from '../share-direct';
import { AppSheet } from './AppSheet';
import { Section } from './Chrome';

type Account = { account: string; name: string; shape: LiveShape; handle: string | null; onlyFor: string | null; state: 'not-set-up' | 'off' | 'again' | 'allow' | 'ready' };
type Saved = { id: string; kind: LiveAddressKind; name: string; shape: LiveShape; host: string };
type Earlier = { id: string; name: string; link: string | null; startedAt: string; title: string | null };
type Places = { accounts: Account[]; saved: Saved[]; kinds: LiveAddressKind[]; earlier: Earlier[] };
export type OutsidePlace = { id: string; place: string; name: string; shape: LiveShape; state: OutsideState; link: string | null; problem: string | null };
export type Chosen = { accounts: string[]; saved: string[]; shapes: Record<string, LiveShape> };
export const NOTHING: Chosen = { accounts: [], saved: [], shapes: {} };
export const chosenCount = (c: Chosen) => c.accounts.length + c.saved.length;
const POLL = 4000;

/** Places in the reader's own way of listing ("Facebook, Twitch and YouTube"). */
export const namesIn = (w: Words, names: string[]) => new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(names);
const problemWords = (w: Words, p: string | null) => (p ? ((outsideProblems as readonly string[]).includes(p) ? w.t(`liveTo.problem.${p}` as WordKey) : p) : null);

/** The places someone has, asked again when the window comes back from a platform's own sign-in. */
function usePlaces(open: boolean) {
  const { session } = useApp();
  const [places, setPlaces] = useState<Places | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<Places>('/v1/pub/outside');
    setFailed(!r.ok);
    if (r.ok) setPlaces(r.data);
  }, [session]);
  useEffect(() => {
    if (!open) return;
    void load();
    if (typeof window === 'undefined' || !window.addEventListener) return;
    const again = () => void load();
    window.addEventListener('focus', again);
    window.addEventListener('message', again);
    return () => {
      window.removeEventListener('focus', again);
      window.removeEventListener('message', again);
    };
  }, [open, load]);
  return { places, failed, load, setPlaces };
}

function AddAddress({ kinds, onAdded }: { kinds: LiveAddressKind[]; onAdded: (s: Saved) => void }) {
  const { w, session, snap } = useApp();
  const [kind, setKind] = useState<LiveAddressKind | null>(null);
  const [name, setName] = useState('');
  const [server, setServer] = useState('');
  const [key, setKey] = useState('');
  const [shape, setShape] = useState<LiveShape>('wide');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const starts = w.t('liveTo.serverHint', { a: 'rtmp://', b: 'rtmps://' });
  const label = (k: LiveAddressKind) => liveAddressKinds.find((x) => x.id === k)?.name ?? w.t('liveTo.kind.other');
  const choose = (k: LiveAddressKind) => {
    const r = liveAddressKinds.find((x) => x.id === k)!;
    setKind(k);
    setShape(r.shape);
    setServer(r.server ?? '');
    setNote(null);
  };
  const how = kind && kind !== 'other' && kind !== 'twitch' && kind !== 'kick' && kind !== 'linkedin' ? w.t(`liveTo.keyNew.${kind}` as WordKey) : null;
  const save = async () => {
    setBusy(true);
    setNote(null);
    const r = await session.api.post<{ saved: Saved }>('/v1/pub/outside/addresses', { kind, name, server, key, shape });
    setBusy(false);
    // The key leaves this screen whatever happened to it.
    if (!r.ok) return setNote(r.message ?? w.t('common.somethingWrong'));
    setKey('');
    onAdded(r.data.saved);
  };
  return (
    <View style={{ gap: space.md }} testID="outside-add-form">
      <Text variant="heading.card" accessibilityRole="header">{w.t('liveTo.addTitle')}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t('liveTo.addressesHint')}</Text>
      <Choice<LiveAddressKind> label={w.t('liveTo.where')} value={kind} onChange={choose} options={kinds.map((k) => ({ value: k, label: label(k) }))} layout="menu" flush testID="outside-kind" />
      {kind ? (
        <>
          {how ? <Text variant="meta.footnote" tone="secondary" testID="outside-how">{how}</Text> : null}
          {kind === 'other' ? <TextField label={w.t('liveTo.name')} value={name} onChangeText={setName} maxLength={L.address.nameMaxChars} testID="outside-name" /> : null}
          <TextField label={w.t('liveTo.server')} hint={starts} value={server} onChangeText={setServer} maxLength={L.address.serverMaxChars} autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="outside-server" />
          <TextField label={w.t('liveTo.key')} hint={w.t('liveTo.keyHint')} secret="typed" value={key} onChangeText={setKey} maxLength={L.address.keyMaxChars} autoCapitalize="none" autoCorrect={false} testID="outside-key" />
          <ShapeChoice name={kind === 'other' ? name.trim() || label(kind) : label(kind)} value={shape} onChange={setShape} testID="outside-shape-new" />
        </>
      ) : null}
      {note ? <Banner tone="warning" icon="failed" message={note} testID="outside-add-note" /> : null}
      <Button
        fullWidth
        variant="secondary"
        icon="check"
        label={w.t('liveTo.save')}
        loading={busy}
        needs={[
          needOnline(w, snap.connection),
          needChoice(w, kind, { field: 'outside-kind', label: w.t('liveTo.where') }),
          ...(kind === 'other' ? [needWords(w, name, { field: 'outside-name', label: w.t('liveTo.name') })] : []),
          need(streamServerProblem(server) === null, starts, 'outside-server', w.t('liveTo.server')),
          needWords(w, key, { field: 'outside-key', label: w.t('liveTo.key') }),
        ]}
        onPress={() => void save()}
        testID="outside-save"
      />
    </View>
  );
}

function ShapeChoice({ name, value, onChange, testID }: { name: string; value: LiveShape; onChange: (s: LiveShape) => void; testID: string }) {
  const { w } = useApp();
  const label = w.t('liveTo.shape', { place: name });
  return (
    <View style={{ gap: space.xs, width: '100%' }}>
      <Text variant="meta.footnote" tone="secondary" aria-hidden>{label}</Text>
      <Choice<LiveShape> order={{ fixed: 'pairs' }} label={label} value={value} onChange={onChange} options={(['wide', 'tall'] as const).map((s) => ({ value: s, label: w.t(`liveTo.shape.${s}` as WordKey) }))} flush testID={testID} />
    </View>
  );
}

/** Ticks for every place that can take the live, and what is missing for the others. */
function PickPlaces({ chosen, onChange, open, not = [] }: { chosen: Chosen; onChange: (c: Chosen) => void; open: boolean; /** Places already on. */ not?: string[] }) {
  const { w, session, snap } = useApp();
  const { places, failed, load, setPlaces } = usePlaces(open);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!places) return failed ? <Banner tone="warning" icon="weak-connection" message={w.t('liveTo.failed')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="outside-failed" /> : <Skeleton shape="list" />;
  const full = chosenCount(chosen) + not.length >= L.maxPlaces;
  const toggle = (list: 'accounts' | 'saved', id: string, on: boolean) => {
    if (on && full) return setNote(w.t('liveTo.most', { count: w.number(L.maxPlaces) }));
    setNote(null);
    onChange({ ...chosen, [list]: on ? [...chosen[list], id] : chosen[list].filter((x) => x !== id) });
  };
  const shapeOf = (id: string, own: LiveShape) => chosen.shapes[id] ?? own;
  const setShape = (id: string, s: LiveShape) => onChange({ ...chosen, shapes: { ...chosen.shapes, [id]: s } });
  const connect = async (a: Account) => {
    setAsking(a.account);
    const r = await connectAccount(session.api, a.account, true);
    setAsking(null);
    if (!r.ok) setNote(r.message ?? w.t('common.somethingWrong'));
  };
  const accounts = places.accounts.filter((a) => !not.includes(a.account)).sort((a, b) => a.name.localeCompare(b.name, w.lang));
  const remove = async (s: Saved) => {
    const r = await session.api.del(`/v1/pub/outside/addresses/${s.id}`);
    if (!r.ok) return setNote(r.message ?? w.t('common.somethingWrong'));
    setPlaces({ ...places, saved: places.saved.filter((x) => x.id !== s.id) });
    onChange({ ...chosen, saved: chosen.saved.filter((x) => x !== s.id) });
    setNote(w.t('liveTo.removed', { place: s.name }));
  };
  return (
    <View style={{ gap: space.md }} testID="outside-pick">
      <Text variant="heading.card" accessibilityRole="header">{w.t('liveTo.accounts')}</Text>
      {accounts.map((a) =>
        a.state === 'ready' ? (
          <View key={a.account} style={{ gap: space.sm }}>
            <Check flush label={a.name} {...(a.handle ? { hint: a.handle } : {})} checked={chosen.accounts.includes(a.account)} onChange={(on) => toggle('accounts', a.account, on)} testID={`outside-account-${a.account}`} />
            {chosen.accounts.includes(a.account) ? <ShapeChoice name={a.name} value={shapeOf(a.account, a.shape)} onChange={(s) => setShape(a.account, s)} testID={`outside-shape-${a.account}`} /> : null}
          </View>
        ) : (
          <View key={a.account} style={{ gap: space.xs, alignItems: 'flex-start' }} testID={`outside-account-${a.account}`}>
            <Text variant="label.control">{a.name}</Text>
            <Text variant="meta.footnote" tone="secondary">
              {a.state === 'not-set-up' ? w.t('liveTo.notSetUp', { place: a.name }) : a.state === 'again' ? w.t('liveTo.again', { place: a.name }) : a.state === 'allow' ? w.t('liveTo.allow', { place: a.name }) : a.onlyFor === 'page' ? w.t('liveTo.connectPage') : w.t('liveTo.connectHint', { place: a.name })}
            </Text>
            {a.state === 'not-set-up' ? null : <Button size="sm" variant="secondary" icon="link" label={w.t('liveTo.connect')} accessibilityLabel={w.t('liveTo.connectTo', { place: a.name })} needs={[needOnline(w, snap.connection)]} loading={asking === a.account} onPress={() => void connect(a)} testID={`outside-connect-${a.account}`} />}
          </View>
        ),
      )}
      <Text variant="heading.card" accessibilityRole="header">{w.t('liveTo.addresses')}</Text>
      {places.saved.map((s) => (
        <View key={s.id} style={{ gap: space.sm }}>
          <Check flush label={s.name} hint={s.host} checked={chosen.saved.includes(s.id)} onChange={(on) => toggle('saved', s.id, on)} testID={`outside-saved-${s.id}`} />
          <View style={{ alignItems: 'flex-start' }}>
            {chosen.saved.includes(s.id) ? <ShapeChoice name={s.name} value={shapeOf(s.id, s.shape)} onChange={(x) => setShape(s.id, x)} testID={`outside-shape-${s.id}`} /> : null}
            {chosen.saved.includes(s.id) ? null : <Button size="sm" variant="secondary" icon="delete" label={w.t('common.remove')} accessibilityLabel={w.t('liveTo.remove', { place: s.name })} onPress={() => void remove(s)} testID={`outside-remove-${s.id}`} />}
          </View>
        </View>
      ))}
      {note ? <Banner tone="info" icon="idea" message={note} testID="outside-note" /> : null}
      {adding ? (
        <AddAddress
          kinds={places.kinds}
          onAdded={(s) => {
            setAdding(false);
            setNote(null);
            setPlaces({ ...places, saved: [...places.saved, s] });
            if (!full) onChange({ ...chosen, saved: [...chosen.saved, s.id] });
          }}
        />
      ) : places.saved.length < L.maxSaved ? (
        <Button size="sm" variant="secondary" icon="link" label={w.t('liveTo.add')} onPress={() => setAdding(true)} testID="outside-add" />
      ) : null}
      <Text variant="meta.footnote" tone="secondary">{w.t('liveTo.music')}</Text>
    </View>
  );
}

/** Before Go live: one line that says where this live goes, opening the sheet. */
export function LiveElsewhereRow({ value, onChange }: { value: Chosen; onChange: (c: Chosen) => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const [open, setOpen] = useState(false);
  const { places } = usePlaces(open || chosenCount(value) > 0);
  const names = places ? [...places.accounts.filter((a) => value.accounts.includes(a.account)), ...places.saved.filter((s) => value.saved.includes(s.id))].map((x) => x.name) : [];
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }} testID="create-live-outside">
      <Text variant="label.control" color={cinema.ink}>{w.t('liveTo.title')}</Text>
      <Button size="sm" variant="secondary" icon="share" label={names.length ? namesIn(w, names) : w.t('liveTo.only')} accessibilityLabel={`${w.t('liveTo.title')}. ${names.length ? namesIn(w, names) : w.t('liveTo.only')}`} onPress={() => setOpen(true)} testID="create-live-outside-open" />
      <AppSheet open={open} title={w.t('liveTo.title')} onClose={() => setOpen(false)} footer={<Button fullWidth label={w.t('liveTo.done')} onPress={() => setOpen(false)} testID="outside-done" />} testID="outside-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('liveTo.intro')}</Text>
          <PickPlaces chosen={value} onChange={onChange} open={open} />
        </View>
      </AppSheet>
    </View>
  );
}

/** What one live has going out, asked while it is on: every few seconds while something is getting ready or the sheet is open. */
export function useOutside(pubId: string, on: boolean, ask: boolean) {
  const { session } = useApp();
  const [places, setPlaces] = useState<OutsidePlace[]>([]);
  const [you, setYou] = useState<{ ok: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const at = `/v1/pub/${pubId}/outside`;
  const take = useCallback((r: { ok: boolean; data?: { places?: OutsidePlace[]; you?: { ok: boolean } | null } }) => {
    if (!r.ok || !r.data) return;
    setPlaces(r.data.places ?? []);
    setYou(r.data.you ?? null);
  }, []);
  const quick = open || places.some((p) => p.state === 'starting');
  useEffect(() => {
    if (!on || !ask) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The first half minute is asked often: what was ticked before Go live is only just starting.
    let early = 8;
    const poll = async () => {
      const r = await session.api.get<{ places: OutsidePlace[]; you: { ok: boolean } | null }>(at);
      if (!live) return;
      take(r);
      timer = setTimeout(() => void poll(), quick || early-- > 0 ? POLL : POLL * 4);
    };
    void poll();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [at, on, ask, quick, session, take]);
  return { at, places, you, open, setOpen, take };
}
export type Outside = ReturnType<typeof useOutside>;

const stillOn = (p: OutsidePlace) => p.state === 'live' || p.state === 'starting';

/** The door in the top bar beside Asking the room: no new row of tools (compact screens open it from the people sheet). */
export function OutsideButton({ m, host }: { m: Outside; host: boolean }) {
  const { w } = useApp();
  // Where there is little room the bar keeps its name: the host's door is in the people sheet, a guest's is OutsideLine.
  if (useSpacing().compact) return null;
  // Someone on screen sees it only when the live goes out somewhere.
  if (!host && !(m.you && m.places.length)) return null;
  const on = m.places.filter((p) => !host || stillOn(p)).map((p) => p.name);
  return <RailButton icon="share" size={iconSize.md + 4} selected={m.open} accessibilityLabel={on.length ? w.t('liveTo.door', { places: namesIn(w, on) }) : w.t('liveTo.title')} onPress={() => m.setOpen(true)} testID="live-outside" />;
}

/** Someone asked onto the screen, or on it where there is little room: where else the live goes, one line that opens their own choice. */
export function OutsideLine({ m }: { m: Outside }) {
  const { w } = useApp();
  return m.places.length ? <PassThroughPill icon="share" label={w.t('liveTo.guest', { places: namesIn(w, m.places.map((p) => p.name)) })} onPress={() => m.setOpen(true)} testID="pub-invited-outside" /> : null;
}

/** The same door as a row, in the host's people sheet. */
export function OutsideRow({ m }: { m: Outside }) {
  const { w } = useApp();
  const on = m.places.filter(stillOn).map((p) => p.name);
  return <Row icon="share" title={w.t('liveTo.title')} detail={on.length ? namesIn(w, on) : w.t('liveTo.nowhere')} onPress={() => m.setOpen(true)} testID="live-outside-row" />;
}

const STATE: Record<OutsideState, WordKey> = { starting: 'liveTo.starting', live: 'liveTo.live', ended: 'liveTo.ended', failed: 'liveTo.failedState' };

/** While live: the host looks after each place; someone on screen chooses only for themselves. */
export function OutsideSheet({ m, host, isPublic }: { m: Outside; host: boolean; isPublic: boolean }) {
  const { w, session, snap } = useApp();
  const [chosen, setChosen] = useState<Chosen>(NOTHING);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const close = () => {
    m.setOpen(false);
    setNote(null);
  };
  const tell = async (run: () => Promise<Parameters<Outside['take']>[0] & { message?: string | null }>) => {
    setBusy(true);
    setNote(null);
    const r = await run();
    setBusy(false);
    if (r.ok) m.take(r);
    else setNote(r.message ?? w.t('common.somethingWrong'));
    return r.ok;
  };
  if (!host)
    return (
      <AppSheet open={m.open} title={w.t('liveTo.title')} onClose={close} testID="outside-guest-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('liveTo.guest', { places: namesIn(w, m.places.map((p) => p.name)) })}</Text>
          <Check flush label={w.t('liveTo.guestCheck')} hint={w.t('liveTo.guestHint')} checked={m.you?.ok === true} onChange={(yes) => void tell(() => session.api.post(`${m.at}/me`, { yes }))} testID="outside-me" />
          {note ? <Banner tone="warning" icon="failed" message={note} /> : null}
        </View>
      </AppSheet>
    );
  const on = m.places.filter(stillOn);
  return (
    <AppSheet
      open={m.open}
      title={w.t('liveTo.title')}
      onClose={close}
      footer={
        isPublic ? (
          <Button
            fullWidth
            icon="live"
            label={w.t('liveTo.go')}
            loading={busy}
            needs={[needOnline(w, snap.connection), needChoice(w, chosenCount(chosen))]}
            onPress={() => void tell(() => session.api.post(m.at, chosen)).then((ok) => ok && setChosen(NOTHING))}
            testID="outside-go"
          />
        ) : undefined
      }
      testID="outside-live-sheet"
    >
      <View style={{ gap: space.md }}>
        {isPublic ? null : <Banner tone="info" icon="lock" message={w.t('liveTo.publicOnly')} testID="outside-not-public" />}
        {m.places.length ? (
          <View style={{ gap: space.sm }} accessibilityLiveRegion="polite" testID="outside-now">
            <Text variant="heading.card" accessibilityRole="header">{w.t('liveTo.now')}</Text>
            {m.places.map((p) => (
              <View key={p.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }} testID={`outside-place-${p.id}`}>
                <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160 }}>
                  <Text variant="label.control">{p.name}</Text>
                  <Text variant="meta.footnote" tone="secondary">{[w.t(STATE[p.state]), problemWords(w, p.problem)].filter(Boolean).join('. ')}</Text>
                </View>
                {p.link && stillOn(p) ? <Button size="sm" variant="secondary" icon="link" label={w.t('liveTo.open', { place: p.name })} onPress={() => openOutside(p.link!)} testID={`outside-open-${p.id}`} /> : null}
                {stillOn(p) ? <Button size="sm" variant="secondary" icon="close" label={w.t('liveTo.stopShort')} accessibilityLabel={w.t('liveTo.stop', { place: p.name })} onPress={() => void tell(() => session.api.del(`${m.at}/${p.id}`))} testID={`outside-stop-${p.id}`} /> : null}
              </View>
            ))}
          </View>
        ) : isPublic ? (
          <Text variant="body.secondary" tone="secondary">{w.t('liveTo.intro')}</Text>
        ) : null}
        {note ? <Banner tone="warning" icon="failed" message={note} testID="outside-live-note" /> : null}
        {isPublic && on.length < L.maxPlaces ? <PickPlaces chosen={chosen} onChange={setChosen} open={m.open} not={on.map((p) => p.place)} /> : null}
      </View>
    </AppSheet>
  );
}

/** On YuhPub replays: where lives of the last 30 days also went, with their address there. */
export function EarlierOutside() {
  const { w } = useApp();
  const { places } = usePlaces(true);
  if (!places?.earlier?.length) return null;
  return (
    <Section title={w.t('liveTo.earlier')} hint={w.t('liveTo.earlierHint')}>
      {places.earlier.map((e) => (
        <Row key={e.id} icon="share" title={e.title ?? w.t('replays.untitled')} detail={w.t('liveTo.earlierRow', { place: e.name, date: w.date(e.startedAt) })} {...(e.link ? { onPress: () => openOutside(e.link!) } : {})} testID={`outside-earlier-${e.id}`} />
      ))}
    </Section>
  );
}
