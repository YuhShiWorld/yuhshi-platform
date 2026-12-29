/**
 * Your exhibitions (registers/exhibitions.v1.json): what others ask of your works, the ones you put together, and making
 * one. Nothing hangs without its maker's yes, and nobody sees it before a person at YuhShi has read it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { exhibitions as R, lastClosing, lastOpening } from '@yuhshi/registers/exhibitions';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, IconButton, Skeleton, Text, TextField, useTheme, type Need } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { CopyLink } from '../components/CopySecret';
import { DayField } from '../components/DayField';
import { PictureImage } from '../components/Still';
import { useApp } from '../context';
import { editExhibition, keepMaking, madeExhibition, openExhibition, pictureOf, showProblem, whenOpen, type Asked, type Found, type MyExhibitions, type MyShow, type MyWork } from '../exhibitions';
import { need, needChange, needOnline, needWords } from '../needs';
import { breakable, isolate } from '../text-breaks';
import type { Navigate } from './Shell';

const AUTO = { dir: 'auto' } as object;
const KEPT = 'exhibitions';
type Problem = { field?: string | null; message: string } | null;
const nameOf = (p: { username: string | null; displayName: string | null }) => p.displayName ?? (p.username ? `@${p.username}` : '');

function Shot({ show, picture, title }: { show: string; picture: string | null; title: string }) {
  const { colors } = useTheme();
  return <View accessible accessibilityRole="image" accessibilityLabel={title} style={{ width: parts.work.thumb, height: parts.work.thumb, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary }}>{picture ? <PictureImage path={pictureOf(show, picture, 360)} /> : null}</View>;
}

export function ExhibitionsMine({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [d, setD] = useState<MyExhibitions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<MyExhibitions>('/v1/exhibitions/mine');
    setProblem(showProblem(w, r));
    if (r.ok) setD(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  if (!d) return <Page testID="screen-explore.exhibitions-mine"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="exm-problem" /> : <Skeleton shape="list" rows={3} />}</Padded></Page>;
  const answer = async (a: Asked, yes: boolean) => {
    setBusy(`${a.id}${a.piece}`);
    const r = await session.api.post<MyExhibitions>(`/v1/exhibitions/${a.id}/works/${a.piece}/answer`, { yes });
    setBusy(null);
    setProblem(showProblem(w, r));
    if (r.ok) setD(r.data);
  };
  const online = needOnline(w, snap.connection);
  const stateOf = (x: MyShow) => w.t(`exb.is.${x.state === 'waiting' ? 'waiting' : x.state === 'returned' ? 'returned' : x.state === 'draft' ? (x.now ? 'changed' : 'draft') : (x.now ?? 'draft')}` as WordKey);
  return (
    <Page testID="screen-explore.exhibitions-mine">
      <Padded>
        <View style={{ gap: space.xl, paddingTop: space.sm }}>
          <View accessibilityLiveRegion="polite">{problem ? <Banner tone="info" icon="failed" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="exm-problem" /> : null}</View>
          {d.asked.length ? (
            <View style={{ gap: space.md }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t('exb.asked')}</Text>
              {d.asked.map((a) => (
                <Card key={`${a.id}${a.piece}`} testID={`exm-asked-${a.piece}`}>
                  <View style={{ gap: space.sm }}>
                    <Text variant="body.primary" {...AUTO}>{breakable(w.t(a.answer === 'yes' ? 'exb.hangs' : 'exb.askedLine', { name: nameOf(a.by), work: isolate(a.work), title: isolate(a.title || w.t('exb.one')) }))}</Text>
                    {a.about ? <Text variant="body.secondary" tone="secondary" {...AUTO}>{isolate(a.about)}</Text> : null}
                    {a.label ? <Text variant="body.secondary" {...AUTO}>{w.t('exb.labelSays', { label: isolate(a.label) })}</Text> : null}
                    <Text variant="body.secondary" tone="secondary">{`${whenOpen(w, a, d.today)}. ${w.t(a.onSite ? 'exb.whereSite' : 'exb.whereApp')}.`}</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      {a.answer === 'waiting' ? <Button size="sm" label={w.t('exb.yes')} loading={busy === `${a.id}${a.piece}`} needs={[online]} onPress={() => void answer(a, true)} testID={`exm-yes-${a.piece}`} /> : null}
                      <Button size="sm" variant="secondary" label={w.t(a.answer === 'yes' ? 'exb.takeDown' : 'exb.no')} disabled={busy !== null} needs={[online]} onPress={() => void answer(a, false)} testID={`exm-no-${a.piece}`} />
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          ) : null}
          <View style={{ gap: space.md }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('exb.yours')}</Text>
            {d.shows.length ? null : <Text variant="body.secondary" tone="secondary" testID="exm-none">{w.t('exb.yoursNone')}</Text>}
            {d.shows.map((x) => (
              <Card key={x.id} testID={`exm-show-${x.id}`}>
                <View style={{ gap: space.sm }}>
                  <Text variant="body.primary" style={{ fontWeight: '600' }} {...AUTO}>{isolate(x.title || w.t('exb.unnamed'))}</Text>
                  <Text variant="body.secondary" tone="secondary">{stateOf(x)}</Text>
                  {x.link ? <CopyLink link={x.link} linkID="exm-link" testID="exm-link-copy" /> : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" variant="secondary" icon="edit" label={w.t('exb.change')} accessibilityLabel={`${w.t('exb.change')}: ${x.title}`} onPress={() => editExhibition(nav, x.id)} testID={`exm-edit-${x.id}`} />
                    {x.now && x.now !== 'few' ? <Button size="sm" variant="ghost" icon="show" label={w.t('exb.walk')} accessibilityLabel={`${w.t('exb.walk')}: ${x.title}`} onPress={() => openExhibition(nav, x.id)} testID={`exm-open-${x.id}`} /> : null}
                  </View>
                </View>
              </Card>
            ))}
            {!d.ageChecked ? <Banner tone="info" icon="safety" message={w.t('exb.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="exm-age" /> : d.shows.length >= R.perCurator ? <Text variant="body.secondary" tone="secondary">{w.t('exb.full', { n: w.number(R.perCurator) })}</Text> : <Button fullWidth icon="add" label={w.t('exb.make')} onPress={() => editExhibition(nav, null)} testID="exm-new" />}
          </View>
        </View>
      </Padded>
    </Page>
  );
}

type Fields = { title: string; about: string; opens: string; closes: string | null; onSite: boolean; works: MyWork[] };
const fieldsOf = (x: MyShow | undefined, today: string): Fields => (x ? { title: x.title, about: x.about, opens: x.opens, closes: x.closes, onSite: x.onSite, works: x.works } : { title: '', about: '', opens: today, closes: null, onSite: false, works: [] });
const bare = (f: Fields) => JSON.stringify([f.title.trim(), f.about.trim(), f.opens, f.closes, f.onSite, f.works.map((k) => [k.id, k.label.trim()])]);

export function ExhibitionEdit({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [id, setId] = useState(madeExhibition());
  const [d, setD] = useState<MyExhibitions | null>(null);
  const [f, setF] = useState<Fields | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [back, setBack] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [others, setOthers] = useState<Found['people']>([]);
  const draft = useRef(`exhibition:${id ?? 'new'}`);
  const me = snap.me;
  const load = useCallback(async () => {
    const [r, drafts] = await Promise.all([session.api.get<MyExhibitions>('/v1/exhibitions/mine'), session.drafts(KEPT)]);
    setProblem(r.ok ? null : { message: showProblem(w, r)! });
    if (!r.ok) return;
    setD(r.data);
    const typed = drafts.find((x) => x.id === draft.current)?.body as Fields | undefined;
    setBack(!!typed);
    setF((was) => was ?? typed ?? fieldsOf(r.data.shows.find((x) => x.id === id), r.data.today));
  }, [id, session, w]);
  useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!adding) return;
    let on = true;
    setFound(null);
    void session.api.get<Found>(`/v1/exhibitions/works${from ? `?from=${from}` : ''}`).then((r) => {
      if (!on) return;
      if (!r.ok) return setProblem({ message: showProblem(w, r)! }), setAdding(false);
      setFound(r.data);
      if (!from) setOthers(r.data.people);
    });
    return () => {
      on = false;
    };
  }, [adding, from, session, w]);
  if (!d || !f) return <Page testID="screen-explore.exhibition-edit"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="exe-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const x = d.shows.find((s) => s.id === id);
  if (id && !x) return <Page testID="screen-explore.exhibition-edit"><Padded><Banner tone="info" icon="photo" message={w.t('exb.gone')} action={{ label: w.t('exb.yours'), onPress: () => nav.open('explore.exhibitions-mine') }} testID="exe-gone" /></Padded></Page>;
  const online = needOnline(w, snap.connection);
  const changed = bare(f) !== bare(fieldsOf(x, d.today));
  const set = (v: Partial<Fields>) => {
    const next = { ...f, ...v };
    setF(next);
    setBack(false);
    void session.saveDraft(draft.current, KEPT, next);
  };
  const run = async (what: string, go: () => ReturnType<typeof session.api.get<MyExhibitions>>): Promise<MyExhibitions | null> => {
    setBusy(what);
    const r = await go();
    setBusy(null);
    setProblem(r.ok ? null : { field: r.field, message: showProblem(w, r)! });
    if (!r.ok) return null;
    setD(r.data);
    return r.data;
  };
  const save = async (what: string): Promise<MyShow | null> => {
    if (x && !changed) return x;
    const r = await run(what, () => session.api.put<MyExhibitions>(`/v1/exhibitions/${id ?? 'new'}`, { title: f.title, about: f.about, opens: f.opens, closes: f.closes, onSite: f.onSite, works: f.works.map((k) => ({ id: k.id, label: k.label })), at: x?.at ?? null }));
    if (!r) return null;
    void session.removeDraft(draft.current);
    const now = r.shows.find((s) => s.id === r.saved)!;
    draft.current = `exhibition:${now.id}`;
    keepMaking(now.id);
    setId(now.id);
    setF(fieldsOf(now, r.today));
    return now;
  };
  const ready = f.works.filter((k) => k.answer === 'yes' && !k.gone).length;
  const waits = f.works.filter((k) => k.answer === 'waiting');
  const wanted: Need[] = [
    online,
    needWords(w, f.title, { label: w.t('exb.f.title'), field: 'exe-title' }, R.words.titleMin),
    needWords(w, f.about, { label: w.t('exb.f.about'), field: 'exe-about' }, R.words.aboutMin),
    need(!f.closes || (f.closes >= f.opens && f.closes >= d.today), w.t('exb.need.closes')),
    need(ready >= R.works.min, w.t(waits.length && ready + waits.length >= R.works.min ? 'exb.need.answers' : 'exb.need.works', { n: w.number(R.works.min) })),
    { ok: !(waits.length && ready >= R.works.min), level: 'attention', words: w.t('exb.need.waiting') },
  ];
  const send = async () => {
    const s = await save('send');
    if (!s) return;
    // What only had to be seen was seen on the button.
    if (await run('send', () => session.api.post<MyExhibitions>(`/v1/exhibitions/${s.id}/send`, { at: s.at, seen: ['waiting'] }))) nav.back();
  };
  const move = (i: number, by: number) => {
    const works = [...f.works];
    works.splice(i + by, 0, ...works.splice(i, 1));
    set({ works });
  };
  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  const maker = from ? others.find((p) => p.userId === from) : null;
  return (
    <Page testID="screen-explore.exhibition-edit">
      <Padded>
        <View style={{ gap: space.xl, paddingTop: space.sm }}>
          <View accessibilityLiveRegion="polite" style={{ gap: space.sm }}>
            {x?.state === 'returned' && x.reason ? <Banner tone="warning" icon="failed" message={[w.t(`pf.reason.${x.reason}` as WordKey), x.note ? isolate(x.note) : null, w.t('exb.returnedHow')].filter(Boolean).join(' ')} testID="exe-returned" /> : null}
            {x?.state === 'waiting' && !changed ? <Banner tone="info" icon="pending" message={w.t('exb.waitingHint')} testID="exe-waiting" /> : null}
            {back ? <Banner tone="info" icon="edit" message={w.t('pf.draftBack')} testID="exe-draft" /> : null}
            {problem && !['title', 'about'].includes(problem.field ?? '') ? <Banner tone="info" icon="failed" message={problem.message} testID="exe-problem" /> : null}
          </View>
          <View style={{ gap: space.lg }}>
            <TextField label={w.t('exb.f.title')} value={f.title} onChangeText={(title) => set({ title })} maxLength={R.words.titleMax} counter {...err('title')} testID="exe-title" />
            <TextField label={w.t('exb.f.about')} hint={w.t('exb.f.aboutHint')} value={f.about} onChangeText={(about) => set({ about })} multiline maxLength={R.words.aboutMax} counter {...err('about')} testID="exe-about" />
          </View>
          <View style={{ gap: space.md }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('exb.works')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('exb.worksHint', { min: w.number(R.works.min), max: w.number(R.works.max) })}</Text>
            {f.works.map((k, i) => (
              <Card key={k.id} testID={`exe-work-${k.id}`}>
                <View style={{ gap: space.md }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-start' }}>
                    <Shot show={x?.works.some((o) => o.id === k.id) ? x.id : 'new'} picture={k.picture} title={k.title} />
                    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0, gap: space.xxs }}>
                      <Text variant="body.primary" style={{ fontWeight: '600' }} {...AUTO}>{isolate(k.title || w.t('exb.workGone'))}</Text>
                      {k.mine ? null : <Text variant="body.secondary" tone="secondary">{breakable(nameOf(k.by))}</Text>}
                      {k.gone || k.answer !== 'yes' ? <Text variant="body.secondary" testID={`exe-state-${k.id}`}>{w.t(k.gone || k.answer === 'no' ? 'exb.w.not' : x?.works.some((o) => o.id === k.id) ? 'exb.w.waiting' : 'exb.w.ask')}</Text> : null}
                    </View>
                  </View>
                  {k.gone || k.answer === 'no' ? null : <TextField label={w.t('exb.f.label')} hint={w.t('exb.f.labelHint')} value={k.label} onChangeText={(label) => set({ works: f.works.map((o) => (o.id === k.id ? { ...o, label } : o)) })} multiline maxLength={R.words.labelMax} testID={`exe-label-${k.id}`} />}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                    <Button size="sm" variant="secondary" label={w.t('exb.takeOut')} accessibilityLabel={`${w.t('exb.takeOut')}: ${k.title}`} onPress={() => set({ works: f.works.filter((o) => o.id !== k.id) })} testID={`exe-out-${k.id}`} />
                    {i > 0 ? <IconButton icon="collapse" accessibilityLabel={w.t('pf.moveUp', { title: isolate(k.title) })} onPress={() => move(i, -1)} testID={`exe-up-${k.id}`} /> : null}
                    {i < f.works.length - 1 ? <IconButton icon="expand" accessibilityLabel={w.t('pf.moveDown', { title: isolate(k.title) })} onPress={() => move(i, 1)} testID={`exe-down-${k.id}`} /> : null}
                  </View>
                </View>
              </Card>
            ))}
            {f.works.length < R.works.max ? <Button fullWidth variant="secondary" icon="add" label={w.t('exb.add')} needs={[online]} onPress={() => { setFrom(null); setAdding(true); }} testID="exe-add" /> : null}
          </View>
          <View style={{ gap: space.md }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('exb.when')}</Text>
            <DayField today={d.today} fields={[
              { label: w.t('exb.f.opens'), value: f.opens, onChange: (opens: string) => set({ opens, ...(f.closes && f.closes < opens ? { closes: null } : {}) }), min: x && x.opens < d.today ? x.opens : d.today, max: lastOpening(d.today), testID: 'exe-opens' },
              { label: w.t('exb.f.closes'), value: f.closes, onChange: (closes: string | null) => set({ closes }), min: f.opens, max: lastClosing(f.opens), none: w.t('exb.f.noEnd'), testID: 'exe-closes' },
            ] as never} />
            <Card testID="exe-site"><Check flush label={w.t('exb.site')} hint={w.t('exb.siteHint')} checked={f.onSite} onChange={(onSite) => set({ onSite })} testID="exe-site-check" /></Card>
          </View>
          <View style={{ gap: space.sm }}>
            <Text variant="body.secondary" tone="secondary">{w.t('exb.sendHint')}</Text>
            {x?.state === 'waiting' && !changed ? null : <Button fullWidth label={w.t('exb.send')} loading={busy === 'send'} disabled={busy !== null} needs={wanted} onPress={() => void send()} testID="exe-send" />}
            <Button fullWidth variant="secondary" label={w.t('pf.save')} loading={busy === 'save'} disabled={busy !== null} needs={[online, needChange(w, changed)]} onPress={() => void save('save')} testID="exe-save" />
            {x ? <Button fullWidth variant="ghost" icon="delete" label={w.t('exb.remove')} disabled={busy !== null} needs={[online]} onPress={() => setRemoving(true)} testID="exe-remove" /> : null}
          </View>
        </View>
      </Padded>
      <AppSheet open={adding} title={w.t('exb.add')} onClose={() => setAdding(false)} testID="exe-things">
        <View style={{ gap: space.md }}>
          {others.length ? <Choice flush first={['me']} label={w.t('exb.whose')} value={from ?? 'me'} onChange={(v) => setFrom(v === 'me' ? null : v)} options={[{ value: 'me', label: w.t('exb.myWorks') }, ...others.map((p) => ({ value: p.userId, label: nameOf(p) }))]} testID="exe-whose" /> : null}
          {maker ? <Text variant="body.secondary" tone="secondary">{breakable(w.t('exb.willAsk', { name: nameOf(maker) }))}</Text> : null}
          {!found ? <Skeleton shape="list" rows={3} /> : found.works.filter((k) => !f.works.some((o) => o.id === k.id)).map((k) => (
            <View key={k.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'center' }}>
              <Shot show="new" picture={k.picture} title={k.title} />
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0, gap: space.xs }}>
                <Text variant="body.primary" {...AUTO}>{isolate(k.title)}</Text>
                <Button size="sm" variant="secondary" label={w.t(maker ? 'exb.ask' : 'exb.hang')} accessibilityLabel={`${w.t(maker ? 'exb.ask' : 'exb.hang')}: ${k.title}`} disabled={f.works.length >= R.works.max} onPress={() => set({ works: [...f.works, { id: k.id, label: '', answer: maker ? 'waiting' : 'yes', title: k.title, gone: false, picture: k.picture, mine: !maker, by: maker ?? { userId: me?.userId ?? '', username: null, displayName: null } }] })} testID={`exe-thing-${k.id}`} />
              </View>
            </View>
          ))}
          {found && !found.works.length ? <View style={{ gap: space.sm }}><Text variant="body.primary" testID="exe-things-none">{w.t(maker ? 'exb.noTheirs' : 'exb.noWorks')}</Text>{maker ? null : <Button variant="secondary" label={w.t('pf.title')} onPress={() => { setAdding(false); nav.open('profile.portfolio'); }} testID="exe-portfolio" />}</View> : null}
        </View>
      </AppSheet>
      <AppSheet open={removing} title={w.t('exb.removeAsk')} onClose={() => setRemoving(false)} testID="exe-remove-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('exb.removeBody')}</Text>
          <Button fullWidth variant="destructive" icon="delete" label={w.t('exb.remove')} loading={busy === 'remove'} onPress={() => void run('remove', () => session.api.del<MyExhibitions>(`/v1/exhibitions/${x!.id}`)).then((ok) => { if (!ok) return setRemoving(false); void session.removeDraft(draft.current); nav.back(); })} testID="exe-remove-yes" />
        </View>
      </AppSheet>
    </Page>
  );
}
