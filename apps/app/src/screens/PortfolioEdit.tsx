/**
 * Your portfolio (registers/portfolios.v1.json): the pieces and their order, a few words, and who can see it. Only you, until
 * you say otherwise. What was typed is kept on the device, also with no connection, until it is saved.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { PORTFOLIO_AUDIENCES, portfolios as R, type PortfolioAudience, type PortfolioThing } from '@yuhshi/registers/portfolios';
import { work } from '@yuhshi/registers/work';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, EmptyState, IconButton, Row, Skeleton, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { AppSheet } from '../components/AppSheet';
import { YearField } from '../components/DayField';
import { Padded, Page } from '../components/Chrome';
import { PieceCover, THING_ICONS } from '../components/PortfolioParts';
import { PictureImage } from '../components/Still';
import { CopyLink } from '../components/CopySecret';
import { useApp } from '../context';
import { pickPreviewPicture } from '../market-upload';
import { chosenPiece, editPiece, keepPiece, openPortfolio, portfolioProblem, thingWords, type MyPiece, type MyPortfolio } from '../portfolio';
import { isolate } from '../text-breaks';
import { kindWords } from '../work';
import { Many } from './AdEdit';
import type { Navigate } from './Shell';
import { needChange, needOnline, needWords } from '../needs';

const KEPT = 'portfolio';
type Problem = { field?: string | undefined; message: string } | null;
/** Pieces that hold nothing others can see say why, in words. */
const stateOf = (p: MyPiece): 'pf.is.off' | 'pf.is.checking' | 'pf.is.closed' | 'pf.is.bare' | null => (p.off ? 'pf.is.off' : p.shown ? null : p.pictures.length ? 'pf.is.checking' : p.thing ? 'pf.is.closed' : 'pf.is.bare');

export function PortfolioHome({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { edge } = useSpacing();
  const [d, setD] = useState<MyPortfolio | null>(null);
  const [f, setF] = useState<{ line: string; about: string; kinds: string[] } | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [things, setThings] = useState<Array<{ kind: PortfolioThing; id: string; title: string }> | null>(null);
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const take = useCallback((x: MyPortfolio) => {
    setD(x);
    void session.keep(KEPT, x);
  }, [session]);
  const load = useCallback(async () => {
    const r = await session.api.get<MyPortfolio>('/v1/portfolios/mine');
    if (r.ok) {
      take(r.data);
      setProblem(null);
      return setF((was) => was ?? { line: r.data.portfolio.line, about: r.data.portfolio.about, kinds: r.data.portfolio.kinds });
    }
    const kept = await session.kept<MyPortfolio>(KEPT);
    if (kept) {
      setD((was) => was ?? kept);
      setF((was) => was ?? { line: kept.portfolio.line, about: kept.portfolio.about, kinds: kept.portfolio.kinds });
    }
    setProblem({ message: portfolioProblem(w, r)! });
  }, [session, take, w]);
  useEffect(() => void load(), [load]);
  if (!d || !f) return <Page testID="screen-profile.portfolio"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="pf-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  if (!d.ageChecked)
    return (
      <Page testID="screen-profile.portfolio">
        <EmptyState kind="first-use" icon="safety" title={w.t('pf.age')} body={w.t('pf.ageBody')} action={{ label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="pf-age" />
      </Page>
    );
  const p = d.portfolio;
  const me = snap.me?.userId;
  const offline = snap.connection === 'offline';
  const send = async (what: string, go: () => ReturnType<typeof session.api.get<MyPortfolio>>): Promise<boolean> => {
    setBusy(what);
    const r = await go();
    setBusy(null);
    setProblem(r.ok ? null : { field: r.field, message: portfolioProblem(w, r)! });
    if (r.ok) take(r.data);
    return r.ok;
  };
  const put = (what: string, body: object) => send(what, () => session.api.put<MyPortfolio>('/v1/portfolios/mine', body));
  const move = (i: number, by: number) => {
    const ids = d.pieces.map((x) => x.id);
    ids.splice(i + by, 0, ...ids.splice(i, 1));
    // The list moves under the finger; the server's own list comes after it.
    setD({ ...d, pieces: ids.map((id) => d.pieces.find((x) => x.id === id)!) });
    void send('order', () => session.api.put<MyPortfolio>('/v1/portfolios/order', { ids })).then((ok) => ok || setD(d));
  };
  const fromYuhshi = async () => {
    setAdding(true);
    setThings(null);
    const r = await session.api.get<{ things: NonNullable<typeof things> }>('/v1/portfolios/things');
    if (r.ok) return setThings(r.data.things);
    setAdding(false);
    setProblem({ message: portfolioProblem(w, r)! });
  };
  const changed = f.line.trim() !== p.line || f.about.trim() !== p.about || f.kinds.join() !== p.kinds.join();
  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  const full = d.pieces.length >= R.piecesMax;
  return (
    <Page testID="screen-profile.portfolio">
      <Padded>
        <View style={{ gap: space.xl, paddingTop: space.sm }}>
          <View style={{ gap: space.sm }}>
            <Text variant="body.primary">{w.t('pf.intro')}</Text>
            <View accessibilityLiveRegion="polite">{problem && !problem.field ? <Banner tone="info" icon={offline ? 'offline' : 'failed'} message={problem.message} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="pf-problem" /> : null}</View>
            {d.pieces.length && me ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="show" label={w.t('pf.seeYours')} onPress={() => openPortfolio(nav, me)} testID="pf-see-mine" /></View> : null}
          </View>
          <View style={{ gap: space.md }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('pf.pieces')}</Text>
            {d.pieces.length ? null : <Text variant="body.secondary" tone="secondary" testID="pf-none">{w.t('pf.none')}</Text>}
            {d.pieces.map((x, i) => {
              const say = stateOf(x);
              return (
                <Card key={x.id} testID={`pf-piece-${x.id}`}>
                  <View style={{ gap: space.md }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-start' }}>
                      <View style={{ width: parts.work.thumb }}><PieceCover userId={me ?? ''} piece={x} /></View>
                      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0, gap: space.xxs }}>
                        <Text variant="body.primary" style={{ fontWeight: '600' }} {...({ dir: 'auto' } as object)}>{isolate(x.title)}</Text>
                        {x.part || x.year ? <Text variant="body.secondary" tone="secondary" {...({ dir: 'auto' } as object)}>{isolate([x.part, x.year ? String(x.year) : null].filter(Boolean).join(' · '))}</Text> : null}
                        {say ? <Text variant="body.secondary" testID={`pf-state-${x.id}`}>{say === 'pf.is.off' ? `${w.t(`pf.reason.${x.off}` as WordKey)} ${w.t(say)}` : w.t(say)}</Text> : null}
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                      <Button size="sm" variant="secondary" icon="edit" label={w.t('pf.edit')} accessibilityLabel={`${w.t('pf.edit')}: ${x.title}`} onPress={() => editPiece(nav, x.id)} testID={`pf-edit-${x.id}`} />
                      {i > 0 ? <IconButton icon="collapse" accessibilityLabel={w.t('pf.moveUp', { title: isolate(x.title) })} onPress={() => move(i, -1)} testID={`pf-up-${x.id}`} /> : null}
                      {i < d.pieces.length - 1 ? <IconButton icon="expand" accessibilityLabel={w.t('pf.moveDown', { title: isolate(x.title) })} onPress={() => move(i, 1)} testID={`pf-down-${x.id}`} /> : null}
                    </View>
                  </View>
                </Card>
              );
            })}
            {full ? <Text variant="body.secondary" tone="secondary">{w.t('pf.full', { n: w.number(R.piecesMax) })}</Text> : (
              <View style={{ gap: space.sm }}>
                <Button fullWidth icon="add" label={w.t('pf.addMade')} onPress={() => editPiece(nav, null)} testID="pf-add" />
                <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant="secondary" label={w.t('pf.addThing')} onPress={() => void fromYuhshi()} testID="pf-add-thing" />
              </View>
            )}
          </View>
          <View style={{ gap: space.md }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('events.whoSees')}</Text>
            <Choice flush order={{ fixed: 'scale' }} layout="list" label={w.t('events.whoSees')} value={p.audience} onChange={(audience) => void put('audience', { audience })} options={PORTFOLIO_AUDIENCES.map((v: PortfolioAudience) => ({ value: v, label: w.t(`pf.a.${v}` as WordKey), hint: w.t(`pf.aHint.${v}` as WordKey) }))} testID="pf-audience" />
            {p.audience === 'everyone' ? (
              <Card testID="pf-site">
                <View style={{ gap: space.sm }}>
                  <Check flush label={w.t('pf.site')} hint={w.t('pf.siteHint')} checked={p.onSite} onChange={(onSite) => void put('site', { onSite })} testID="pf-site-check" />
                  {p.link ? <CopyLink link={p.link} linkID="pf-link" testID="pf-link-copy" /> : null}
                </View>
              </Card>
            ) : null}
          </View>
          <View style={{ gap: space.lg }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('pf.words')}</Text>
            {p.wordsOff ? <Banner tone="warning" icon="failed" message={`${w.t(`pf.reason.${p.wordsOff}` as WordKey)} ${w.t('pf.wordsOff')}`} testID="pf-words-off" /> : null}
            <TextField label={w.t('pf.line')} hint={w.t('pf.lineHint')} value={f.line} onChangeText={(line) => { setF({ ...f, line }); setSaved(false); }} maxLength={R.words.lineMax} counter {...err('line')} testID="pf-line" />
            <TextField label={w.t('pf.about')} value={f.about} onChangeText={(about) => { setF({ ...f, about }); setSaved(false); }} multiline maxLength={R.words.aboutMax} counter {...err('about')} testID="pf-about" />
            <Many label={w.t('pf.kinds')} all={w.t('pf.addKind')} every={w.t('pf.noKinds')} value={f.kinds} onChange={(kinds) => { setF({ ...f, kinds: kinds.slice(0, R.kindsMax) }); setSaved(false); }} options={work.categories.map((c) => ({ value: c.id, label: kindWords(w, c.id) }))} testID="pf-kinds" />
            <Button fullWidth variant={changed ? 'primary' : 'secondary'} label={w.t(saved && !changed ? 'pf.saved' : 'pf.save')} loading={busy === 'words'} needs={[needChange(w, changed), needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void put('words', f).then(setSaved)} testID="pf-save" />
          </View>
        </View>
      </Padded>
      <AppSheet open={adding} title={w.t('pf.addThing')} onClose={() => setAdding(false)} testID="pf-things">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('pf.thingsHint')}</Text>
          {!things ? <Skeleton shape="list" rows={3} /> : things.length ? (
            <View style={{ marginHorizontal: -edge }}>
              {things.map((t) => <Row key={`${t.kind}-${t.id}`} icon={THING_ICONS[t.kind]} title={isolate(t.title) || thingWords(w, t.kind)} detail={w.t(`pf.kind.${t.kind}` as WordKey)} onPress={() => void send('thing', () => session.api.post<MyPortfolio>('/v1/portfolios/pieces', { thing: { kind: t.kind, id: t.id } })).then(() => setAdding(false))} testID={`pf-thing-${t.id}`} />)}
            </View>
          ) : <Text variant="body.primary" testID="pf-things-none">{w.t('pf.noThings')}</Text>}
        </View>
      </AppSheet>
    </Page>
  );
}

type Fields = { title: string; part: string; year: string; about: string };
/** What was typed last, at hand at once; the device's own draft is written a moment later. */
const typedNow = new Map<string, { me: string | undefined; f: Fields }>();
const NEW: Fields = { title: '', part: '', year: '', about: '' };
const fieldsOf = (p: MyPiece | undefined): Fields => (p ? { title: p.title, part: p.part, year: p.year ? String(p.year) : '', about: p.about } : NEW);

export function PieceEdit({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const [id, setId] = useState(chosenPiece());
  const [d, setD] = useState<MyPortfolio | null>(null);
  const [f, setF] = useState<Fields | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [back, setBack] = useState(false);
  const draft = useRef(`portfolio:${id ?? 'new'}`);
  const load = useCallback(async () => {
    const [r, drafts, kept] = await Promise.all([session.api.get<MyPortfolio>('/v1/portfolios/mine'), session.drafts(KEPT), session.kept<MyPortfolio>(KEPT)]);
    const data = r.ok ? r.data : kept;
    setProblem(r.ok ? null : { message: portfolioProblem(w, r)! });
    // A new piece can be written with no connection at all.
    if (!data && id) return;
    if (data) setD(data);
    const last = typedNow.get(draft.current);
    const typed = last && last.me === session.getSnapshot().me?.userId ? last.f : (drafts.find((x) => x.id === draft.current)?.body as Fields | undefined);
    setBack(!!typed);
    setF((was) => was ?? typed ?? fieldsOf(data?.pieces.find((x) => x.id === id)));
  }, [id, session, w]);
  useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return <Page testID="screen-profile.piece"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="piece-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const p = d?.pieces.find((x) => x.id === id);
  if (id && !p)
    return <Page testID="screen-profile.piece"><Padded><Banner tone="info" icon="photo" message={w.t('pf.pieceGone')} action={{ label: w.t('pf.title'), onPress: () => nav.open('profile.portfolio') }} testID="piece-gone" /></Padded></Page>;
  const offline = snap.connection === 'offline';
  const set = (x: Partial<Fields>) => {
    const next = { ...f, ...x };
    setF(next);
    setBack(false);
    typedNow.set(draft.current, { me: snap.me?.userId, f: next });
    void session.saveDraft(draft.current, KEPT, next);
  };
  const was = fieldsOf(p);
  const changed = (Object.keys(NEW) as Array<keyof Fields>).some((k) => f[k].trim() !== was[k]);
  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  const run = async (what: string, go: () => ReturnType<typeof session.api.get<MyPortfolio>>): Promise<MyPortfolio | null> => {
    setBusy(what);
    const r = await go();
    setBusy(null);
    setProblem(r.ok ? null : { field: r.field, message: portfolioProblem(w, r)! });
    if (!r.ok) return null;
    setD(r.data);
    void session.keep(KEPT, r.data);
    return r.data;
  };
  /** Saves the words; the piece's id, or nothing if something has to be put right first. */
  const save = async (what: string): Promise<string | null> => {
    if (id && !changed) return id;
    const body = { ...f, year: f.year.trim() || null };
    const r = await run(what, () => (id ? session.api.put<MyPortfolio>(`/v1/portfolios/pieces/${id}`, body) : session.api.post<MyPortfolio>('/v1/portfolios/pieces', body)));
    if (!r) return null;
    typedNow.delete(draft.current);
    void session.removeDraft(draft.current);
    const now = id ?? r.added!;
    draft.current = `portfolio:${now}`;
    keepPiece(now);
    setId(now);
    setF(fieldsOf(r.pieces.find((x) => x.id === now)));
    return now;
  };
  const addPicture = async () => {
    const mine = await save('picture');
    const shot = mine && (await pickPreviewPicture());
    if (!mine || !shot) return;
    if (typeof shot === 'string') return setProblem({ field: 'pictures', message: w.t(shot === 'small' ? 'market.pictureSmall' : 'market.pictureUnreadable') });
    await run('picture', () => session.api.post<MyPortfolio>(`/v1/portfolios/pieces/${mine}/pictures`, shot));
  };
  const me = snap.me?.userId ?? '';
  return (
    <Page testID="screen-profile.piece">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <View accessibilityLiveRegion="polite" style={{ gap: space.sm }}>
            {p?.off ? <Banner tone="warning" icon="failed" message={`${w.t(`pf.reason.${p.off}` as WordKey)} ${w.t('pf.offHow')}`} testID="piece-off" /> : null}
            {back ? <Banner tone="info" icon="edit" message={w.t('pf.draftBack')} testID="piece-draft" /> : null}
            {offline ? <Banner tone="info" icon="offline" message={w.t('pf.offlineKept')} testID="piece-offline" /> : problem && !problem.field ? <Banner tone="info" icon="failed" message={problem.message} testID="piece-problem" /> : null}
          </View>
          {p?.thing ? <Text variant="body.secondary" tone="secondary" testID="piece-thing">{`${w.t(`pf.kind.${p.thing.kind}` as WordKey)} · ${isolate(p.thing.title)}${p.thing.open ? '' : `\n${w.t('pf.is.closed')}`}`}</Text> : null}
          <TextField label={w.t('pf.f.title')} value={f.title} onChangeText={(title) => set({ title })} maxLength={R.words.titleMax} counter {...err('title')} testID="piece-title" />
          <TextField label={w.t('pf.f.part')} hint={w.t('pf.f.partHint')} value={f.part} onChangeText={(part) => set({ part })} maxLength={R.words.partMax} counter {...err('part')} testID="piece-part-field" />
          <YearField label={w.t('pf.f.year')} value={Number(f.year) || null} onChange={(year) => set({ year: String(year) })} min={R.firstYear} max={new Date().getFullYear()} {...(f.year ? { none: { label: w.t('pf.f.noYear'), onPress: () => set({ year: '' }) } } : {})} {...err('year')} testID="piece-year" />
          <TextField label={w.t('pf.f.about')} hint={w.t('pf.f.aboutHint')} value={f.about} onChangeText={(about) => set({ about })} multiline maxLength={R.words.pieceMax} counter {...err('about')} testID="piece-about-field" />
          <View style={{ gap: space.sm }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('work.f.pictures')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('pf.picturesHint')}</Text>
            {p?.pictures.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {p.pictures.map((x, i) => (
                  <View key={x.id} style={{ minWidth: parts.work.thumb, maxWidth: parts.work.thumb * 1.5, gap: space.xs }} testID={`piece-shot-${x.id}`}>
                    <View accessible accessibilityRole="image" accessibilityLabel={w.t('pf.pictureOf', { title: isolate(p.title), n: w.number(i + 1), total: w.number(p.pictures.length) })} style={{ height: parts.work.thumb, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
                      <PictureImage path={`/v1/portfolios/${me}/pictures/${x.id}`} />
                    </View>
                    {x.shown ? null : <Text variant="meta.footnote" tone="secondary">{w.t('market.pictureChecking')}</Text>}
                    <Button size="sm" variant="secondary" label={w.t('common.remove')} accessibilityLabel={w.t('market.removePicture', { n: w.number(i + 1) })} needs={[needOnline(w, offline ? 'offline' : 'online')]} disabled={busy !== null} onPress={() => void run('drop', () => session.api.put<MyPortfolio>(`/v1/portfolios/pieces/${p.id}`, { pictures: p.pictures.filter((y) => y.id !== x.id).map((y) => y.id) }))} testID={`piece-shot-${x.id}-remove`} />
                  </View>
                ))}
              </View>
            ) : null}
            <Button fullWidth variant="secondary" icon="photo" label={w.t('market.addPicture')} loading={busy === 'picture'} needs={[needOnline(w, offline ? 'offline' : 'online')]} disabled={busy !== null || (p?.pictures.length ?? 0) >= R.picturesMax} onPress={() => void addPicture()} testID="piece-add-picture" />
            {problem?.field === 'pictures' ? <Text variant="meta.footnote" color={colors.state.error.text}>{problem.message}</Text> : null}
          </View>
          <View style={{ gap: space.sm }}>
            <Button fullWidth label={w.t('pf.save')} loading={busy === 'save'} disabled={busy !== null} needs={[needOnline(w, offline ? 'offline' : 'online'), needChange(w, changed), needWords(w, f.title, { label: w.t('pf.f.title'), field: 'piece-title' })]} onPress={() => void save('save').then((ok) => ok && nav.back())} testID="piece-save" />
            {p ? <Button fullWidth variant="secondary" icon="delete" label={w.t('pf.remove')} disabled={busy !== null || offline} onPress={() => setRemoving(true)} testID="piece-remove" /> : null}
          </View>
        </View>
      </Padded>
      <AppSheet open={removing} title={w.t('pf.removeAsk')} onClose={() => setRemoving(false)} testID="piece-remove-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t(p?.thing ? 'pf.removeThing' : 'pf.removeMade')}</Text>
          <Button fullWidth variant="destructive" icon="delete" label={w.t('pf.remove')} loading={busy === 'remove'} onPress={() => void run('remove', () => session.api.del<MyPortfolio>(`/v1/portfolios/pieces/${p!.id}`)).then((ok) => { if (!ok) return setRemoving(false); typedNow.delete(draft.current); void session.removeDraft(draft.current); nav.back(); })} testID="piece-remove-yes" />
        </View>
      </AppSheet>
    </Page>
  );
}
