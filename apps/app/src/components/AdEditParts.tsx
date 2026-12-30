/**
 * The parts of Create an ad that Facebook's Ads Manager has, YuhShi's way (registers/ads.v1.json, owner 2026-12-25):
 * cards, collection items and slideshow photos; the lead form; one photo in every shape; a preview in every place; lead
 * forms sent; the A/B test; and results by place. Where and when is AdWhere.tsx.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ads as R, adFormat, takesPhotos, placesOf, shapeAt, shapesOf, type AdPlace } from '@yuhshi/registers/ads';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, FoldField, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { adProblem, keepAd, type AdView, type ShownAd } from '../ads';
import { useApp } from '../context';
import { PictureImage } from './Still';
import { pickEveryShape, pickPicture, shapeUse } from '../pick-picture';
import { saveFile } from '../save/save-file';
import { isolate } from '../text-breaks';
import { AdCreator, AdExtraPart, AdOffer } from './AdExtra';
import { CarouselAd, CollectionAd, PhotoAd, SlideshowAd, VideoAd } from './AdKinds';
import { GlintPreview } from './AdParts';
import type { Navigate } from '../screens/Shell';

type Thing = { kind: string; id: string; title: string };
type Took = (r: { ok: boolean; data?: unknown; kind?: string; message?: string | null; field?: string }) => boolean;

/** Cards (a carousel), items (a collection) or photos (a slideshow): added, ordered, changed and taken out one by one. */
export function CardsEditor({ ad, things, onAd }: { ad: AdView; things: Thing[] | null; onAd: (a: AdView) => void }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const f = adFormat(ad.format);
  const k = f.cards ?? f.items ?? f.photos!;
  const kind = f.cards ? 'cards' : f.items ? 'items' : 'photos';
  const [heads, setHeads] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const cards = ad.cards ?? [];
  const took = async (p: Promise<{ ok: boolean; data?: { ad: AdView }; kind?: string; message?: string | null }>) => {
    const r = await p;
    setBusy(null);
    if (!r.ok) return setProblem(adProblem(w, r as never));
    setProblem(null);
    onAd(r.data!.ad);
  };
  const add = (body: object) => {
    setBusy('add');
    void took(session.api.post<{ ad: AdView }>(`/v1/ads/${ad.id}/cards`, body));
  };
  const picture = async (id: string) => {
    setBusy(id);
    const p = await pickPicture(shapeUse(f.shape), () => setProblem(w.t('comments.filesBlocked')));
    if (!p) return setBusy(null);
    if (typeof p !== 'string') return setBusy(null), setProblem(w.t('turn.photoWrongType'));
    const r = await session.api.post(`/v1/ads/${ad.id}/cards/${id}/picture`, { data: p });
    if (!r.ok) return setBusy(null), setProblem(adProblem(w, r));
    void took(session.api.get<{ ad: AdView }>(`/v1/ads/${ad.id}`));
  };
  const mine = (things ?? []).filter((t) => (f.items ? f.items.kinds : f.things).includes(t.kind));
  return (
    <View style={{ gap: space.sm }} testID="ad-cards">
      <Text variant="label.control" accessibilityRole="header">{w.t(`ads.${kind}` as WordKey)}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t('ads.cardsHint', { min: w.number(k.min), max: w.number(k.max) })}</Text>
      {cards.map((c, i) => (
        <View key={c.id} style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle }} testID={`ad-card-edit-${i}`}>
          <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t('ads.cardN', { n: w.number(i + 1) })}</Text>
          {f.cards ? <TextField label={w.t('ads.cardHeadline')} value={heads[c.id] ?? c.headline} onChangeText={(t) => setHeads((h) => ({ ...h, [c.id]: t }))} onBlur={() => heads[c.id] !== undefined && heads[c.id] !== c.headline && void took(session.api.put<{ ad: AdView }>(`/v1/ads/${ad.id}/cards/${c.id}`, { headline: heads[c.id] }))} maxLength={f.cards.headline} counter testID={`ad-card-headline-${i}`} /> : (
            <Text variant="body.secondary">{c.headline || w.t(`ads.thing.${c.thing?.kind ?? 'link'}` as WordKey)}</Text>
          )}
          {c.here === false ? <Text variant="meta.footnote" tone="secondary" testID={`ad-card-away-${i}`}>{w.t('ads.cardAway')}</Text> : null}
          {f.cards ? (
            <Choice flush label={w.t('ads.cardOpens')} layout="menu" value={c.link ? 'link|' : c.thing ? `${c.thing.kind}|${c.thing.id}` : null} onChange={(v) => {
              if (v === 'link|') return;
              const [kk, id] = v.split('|');
              void took(session.api.put<{ ad: AdView }>(`/v1/ads/${ad.id}/cards/${c.id}`, { thing: { kind: kk, id } }));
            }} options={[...mine.map((t) => ({ value: `${t.kind}|${t.id}`, label: isolate(t.title || w.t('learn.untitled')), hint: w.t(`ads.thing.${t.kind}` as WordKey) })), ...(c.link ? [{ value: 'link|', label: w.t('ads.thing.link') }] : [])]} testID={`ad-card-opens-${i}`} />
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {f.items ? null : <Button size="sm" variant="secondary" icon="photo" label={w.t(c.picture ? 'ads.changePicture' : 'ads.addPicture')} loading={busy === c.id} onPress={() => void picture(c.id)} testID={`ad-card-picture-${i}`} />}
            <Button size="sm" variant="ghost" icon="back" label={w.t('ads.moveUp')} disabled={i === 0} onPress={() => void took(session.api.put<{ ad: AdView }>(`/v1/ads/${ad.id}/cards/${c.id}`, { move: 'up' }))} testID={`ad-card-up-${i}`} />
            <Button size="sm" variant="ghost" icon="forward" label={w.t('ads.moveDown')} disabled={i === cards.length - 1} onPress={() => void took(session.api.put<{ ad: AdView }>(`/v1/ads/${ad.id}/cards/${c.id}`, { move: 'down' }))} testID={`ad-card-down-${i}`} />
            <Button size="sm" variant="ghost" icon="delete" label={w.t('ads.removeCard')} onPress={() => void took(session.api.del<{ ad: AdView }>(`/v1/ads/${ad.id}/cards/${c.id}`) as never)} testID={`ad-card-remove-${i}`} />
          </View>
        </View>
      ))}
      {cards.length < k.max ? (
        f.items ? (
          things === null ? <Skeleton shape="list" rows={1} /> : !mine.length ? <Text variant="body.primary" testID="ad-items-none">{w.t('ads.itemsNone')}</Text> : (
            <Choice flush label={w.t('ads.addItem')} layout="menu" value={null} onChange={(v) => { const [kk, id] = v.split('|'); add({ thing: { kind: kk, id } }); }} options={mine.filter((t) => !cards.some((c) => c.thing?.id === t.id)).map((t) => ({ value: `${t.kind}|${t.id}`, label: isolate(t.title || w.t('learn.untitled')), hint: w.t(`ads.thing.${t.kind}` as WordKey) }))} testID="ad-item-add" />
          )
        ) : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t(f.photos ? 'ads.addPhoto' : 'ads.addCard')} loading={busy === 'add'} onPress={() => add(f.cards ? { headline: '', ...(ad.link ? { link: ad.link } : mine[0] ? { thing: { kind: mine[0].kind, id: mine[0].id } } : {}) } : {})} testID="ad-card-add" /></View>
      ) : null}
      {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-cards-problem" /> : null}
    </View>
  );
}

/** One photo, every shape: chosen once and cropped round its middle; each shape can be cropped again on its own. */
export function ShapesEditor({ ad, onAd, onProblem }: { ad: AdView; onAd: (a: AdView) => void; onProblem: (m: string | null) => void }) {
  const { w, session } = useApp();
  const shapes = shapesOf(ad.format);
  const [busy, setBusy] = useState<string | null>(null);
  const reload = async () => {
    const r = await session.api.get<{ ad: AdView }>(`/v1/ads/${ad.id}`);
    if (r.ok) onAd(r.data.ad);
  };
  const send = async (shape: string, data: string) => {
    const r = await session.api.post<{ status: string }>(`/v1/ads/${ad.id}/picture`, { data, shape });
    if (!r.ok) onProblem(adProblem(w, r));
    else if (r.data.status === 'refused') onProblem(w.t('ads.why.picture'));
  };
  const all = async () => {
    setBusy('all');
    onProblem(null);
    const got = await pickEveryShape(shapes, () => onProblem(w.t('comments.filesBlocked')));
    if (got && 'wrong' in got) onProblem(w.t('turn.photoWrongType'));
    else if (got) for (const sh of shapes) if (typeof got[sh] === 'string') await send(sh, got[sh] as string);
    await reload();
    setBusy(null);
  };
  const one = async (sh: string) => {
    setBusy(sh);
    onProblem(null);
    const p = await pickPicture(shapeUse(sh), () => onProblem(w.t('comments.filesBlocked')));
    if (typeof p === 'string') await send(sh, p);
    else if (p) onProblem(w.t('turn.photoWrongType'));
    await reload();
    setBusy(null);
  };
  const have = ad.shapes ?? {};
  return (
    <View style={{ gap: space.sm }} testID="ad-shapes">
      <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="photo" label={w.t(Object.keys(have).length ? 'ads.changePicture' : 'ads.addPicture')} loading={busy === 'all'} onPress={() => void all()} testID="ad-picture-choose" /></View>
      <Text variant="meta.footnote" tone="secondary">{w.t('ads.shapesHint', { n: w.number(R.picture.minWidth) })}</Text>
      {Object.keys(have).length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {shapes.map((sh) => <Button key={sh} size="sm" variant="ghost" icon={have[sh] ? 'check' : 'photo'} label={w.t('ads.cropShape', { shape: isolate(sh) })} loading={busy === sh} onPress={() => void one(sh)} testID={`ad-shape-${sh.replace(':', '-')}`} />)}
        </View>
      ) : null}
    </View>
  );
}

/** The side of a small photo in a list. */
const PHOTO = 64;
/** More photos of the same ad (registers/ads.v1.json photos): each added in every shape, with where it stands. */
export function MorePhotos({ ad, onAd, onProblem }: { ad: AdView; onAd: (a: AdView) => void; onProblem: (m: string | null) => void }) {
  const { w, session } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const more = ad.photos?.more ?? [];
  if (!takesPhotos(ad.format) || ad.video || !ad.picture) return null;
  const spec = adFormat(ad.format);
  const shapes = spec.shapes ? shapesOf(ad.format) : [spec.shape];
  const free = Array.from({ length: R.photos.most - 1 }, (_, i) => i + 1).find((n) => !more.some((p) => p.n === n));
  const reload = async () => {
    const r = await session.api.get<{ ad: AdView }>(`/v1/ads/${ad.id}`);
    if (r.ok) onAd(r.data.ad);
  };
  const add = async () => {
    setBusy('add');
    onProblem(null);
    const got = await pickEveryShape(shapes, () => onProblem(w.t('comments.filesBlocked')));
    if (got && 'wrong' in got) onProblem(w.t('turn.photoWrongType'));
    else if (got) for (const shape of shapes) {
      const r = await session.api.post<{ status: string }>(`/v1/ads/${ad.id}/picture`, { data: got[shape], shape, n: free });
      const bad = !r.ok ? adProblem(w, r) : r.data.status === 'refused' ? w.t('ads.why.picture') : null;
      if (!bad) continue;
      // Half a photo is none: the shapes that went are taken back.
      onProblem(bad);
      await session.api.del(`/v1/ads/${ad.id}/photos/${free}`);
      break;
    }
    await reload();
    setBusy(null);
  };
  const remove = async (n: number) => {
    setBusy(String(n));
    const r = await session.api.del<{ ad: AdView }>(`/v1/ads/${ad.id}/photos/${n}`);
    if (r.ok) onAd(r.data.ad);
    else onProblem(adProblem(w, r));
    setBusy(null);
  };
  return (
    <View style={{ gap: space.sm }} testID="ad-photos">
      <Text variant="label.control" accessibilityRole="header">{w.t('ads.photos.title')}</Text>
      {more.map((p) => (
        <View key={p.n} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }} testID={`ad-photo-${p.n}`}>
          <View style={{ width: PHOTO, height: PHOTO, borderRadius: parts.ads.squareRadius, overflow: 'hidden' }}><PictureImage path={`/v1/ads/${ad.id}/picture?n=${p.n}&w=360&v=${p.id}`} /></View>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: PHOTO * 2, minWidth: 0 }}>
            <Text variant="body.primary">{w.t('ads.photos.n', { n: w.number(p.n + 1) })}</Text>
            {p.status === 'shown' ? null : <Text variant="body.secondary" tone="secondary">{w.t(p.status === 'waits' ? 'ads.photos.waits' : 'ads.photos.held')}</Text>}
          </View>
          <Button size="sm" variant="ghost" icon="delete" label={w.t('common.remove')} accessibilityLabel={`${w.t('common.remove')}: ${w.t('ads.photos.n', { n: w.number(p.n + 1) })}`} loading={busy === String(p.n)} onPress={() => void remove(p.n)} testID={`ad-photo-remove-${p.n}`} />
        </View>
      ))}
      {free ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('ads.photos.add')} loading={busy === 'add'} onPress={() => void add()} testID="ad-photo-add" /></View> : null}
      <Text variant="meta.footnote" tone="secondary">{w.t('ads.photos.hint', { n: w.number(R.photos.most) })}</Text>
    </View>
  );
}
/** Which photo does best, said once two have had enough views. */
export function PhotoResults({ ad }: { ad: AdView }) {
  const { w } = useApp();
  const all = ad.photos ? [{ n: 0, ...ad.photos.first }, ...ad.photos.more] : [];
  const had = all.filter((p) => p.views >= R.moreWords.pairViews).sort((a, b) => b.clicks / b.views - a.clicks / a.views);
  if (had.length < 2) return null;
  return (
    <Card testID="ad-photo-results">
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.photos.best')}</Text>
        {had.map((p) => {
          const says = `${w.tn('ads.views', p.views, { count: w.number(p.views) })} · ${w.tn('ads.taps', p.clicks, { count: w.number(p.clicks) })}`;
          return (
            <View key={p.n} accessible accessibilityLabel={`${w.t('ads.photos.n', { n: w.number(p.n + 1) })}: ${says}`} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <View style={{ width: PHOTO, height: PHOTO, borderRadius: parts.ads.squareRadius, overflow: 'hidden' }}><PictureImage path={`/v1/ads/${ad.id}/picture?n=${p.n}&w=360`} /></View>
              <Text variant="body.secondary" style={{ flexGrow: 1, flexShrink: 1, flexBasis: PHOTO * 2, minWidth: 0 }}>{says}</Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

/** The lead form: what it asks (only what the business chose), up to three questions of its own, and its privacy page. */
export function FormEditor({ ad, onChange, err }: { ad: AdView; onChange: (body: object) => void; err: (k: string) => { error?: string } }) {
  const { w } = useApp();
  const [qs, setQs] = useState<string[]>(() => [...(ad.questions ?? []).map((q) => q.q), '', '', ''].slice(0, R.leads.ownQuestions));
  const [picks, setPicks] = useState<string[]>(() => [...(ad.questions ?? []).map((q) => (q.options ?? []).join('\n')), '', '', ''].slice(0, R.leads.ownQuestions));
  const [words, setWords] = useState({ intro: ad.formIntro ?? '', thanks: ad.formThanks ?? '' });
  const [more, setMore] = useState(false);
  const [privacy, setPrivacy] = useState(ad.privacyUrl ?? '');
  const fields = ad.fields ?? [];
  const saveQs = () => onChange({ questions: qs.map((q, i) => ({ q: q.trim(), options: picks[i]!.split('\n').map((x) => x.trim()).filter(Boolean) })).filter((x) => x.q) });
  return (
    <View style={{ gap: space.md }} testID="ad-form">
      <Text variant="label.control" accessibilityRole="header">{w.t('ads.formFields')}</Text>
      {(R.leads.fields as string[]).map((k) => <Check key={k} flush label={w.t(`ads.field.${k}` as WordKey)} checked={fields.includes(k)} onChange={(on) => onChange({ fields: on ? [...fields, k] : fields.filter((x) => x !== k) })} testID={`ad-form-field-${k}`} />)}
      {err('fields').error ? <Text variant="meta.footnote" accessibilityRole="alert">{err('fields').error}</Text> : null}
      <Text variant="label.control" accessibilityRole="header">{w.t('ads.formQuestions')}</Text>
      {qs.map((q, i) => <TextField key={i} label={w.t('ads.formQuestion', { n: w.number(i + 1) })} value={q} onChangeText={(t) => setQs((x) => x.map((y, j) => (j === i ? t : y)))} onBlur={saveQs} maxLength={R.leads.questionMax} {...(i === 0 ? err('questions') : {})} testID={`ad-form-q-${i}`} />).flatMap((box, i) => (qs[i]!.trim() ? [box, <TextField key={`o${i}`} label={`${w.t('ads.form.options')} (${w.number(i + 1)})`} hint={w.t('ads.form.optionsHint', { n: w.number(R.leads.options.max) })} value={picks[i]!} onChangeText={(t) => setPicks((x) => x.map((y, j) => (j === i ? t : y)))} onBlur={saveQs} multiline maxLength={R.leads.options.max * (R.leads.options.textMax + 2)} testID={`ad-form-options-${i}`} />] : [box]))}
      <FoldField label={w.t('ads.form.words')} text={words.intro || words.thanks ? isolate(words.intro || words.thanks) : w.t('ads.nothingYet')} open={more} onPress={() => setMore(!more)} testID="ad-form-words" />
      {more ? (
        <>
          <TextField label={w.t('ads.form.intro')} value={words.intro} onChangeText={(intro) => setWords({ ...words, intro })} onBlur={() => onChange({ formIntro: words.intro })} multiline maxLength={R.leads.introMax} counter {...err('formIntro')} testID="ad-form-intro" />
          <TextField label={w.t('ads.form.thanks')} value={words.thanks} onChangeText={(thanks) => setWords({ ...words, thanks })} onBlur={() => onChange({ formThanks: words.thanks })} multiline maxLength={R.leads.thanksMax} counter {...err('formThanks')} testID="ad-form-thanks" />
        </>
      ) : null}
      <TextField label={w.t('ads.privacy')} hint={w.t('ads.privacyHint')} value={privacy} onChangeText={setPrivacy} onBlur={() => privacy.trim() && privacy !== ad.privacyUrl && onChange({ privacyUrl: privacy.trim() })} autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url" {...err('privacy')} testID="ad-form-privacy" />
      <Text variant="meta.footnote" tone="secondary">{w.t('ads.formRule', { days: w.number(R.leads.keepDays) })}</Text>
    </View>
  );
}

/** The ad as it will look, in every place it can show (Facebook's placement previews), with what is typed now. */
export function PlacesPreview({ ad, business, words, nav }: { ad: AdView; business: string; words: { headline: string; words: string; lang: string }; nav: Navigate }) {
  const { w } = useApp();
  const places = (ad.places?.length ? ad.places : placesOf(ad.format)) as AdPlace[];
  const [place, setPlace] = useState<AdPlace>(places[0]!);
  const shape = shapeAt(ad.format, place);
  const pic = ad.shapes?.[shape] ? shape : Object.keys(ad.shapes ?? {})[0];
  const shown: ShownAd = {
    show: 'preview', id: ad.id, format: ad.format, by: business, lang: words.lang, headline: words.headline, words: words.words, thing: { kind: ad.thing?.kind ?? null, id: ad.thing?.id ?? null }, host: null,
    why: { country: false, language: false, topic: null, search: false }, picture: pic ? `/v1/ads/${ad.id}/picture?shape=${encodeURIComponent(pic)}&v=${ad.shapes?.[pic] ?? ''}` : ad.picture ? `/v1/ads/${ad.id}/picture?v=${ad.picture}` : null, shape: pic ?? shape,
    cards: (ad.cards ?? []).map((c) => ({ id: c.id, headline: c.headline, thing: { kind: c.thing?.kind ?? null, id: c.thing?.id ?? null }, host: c.link ? c.link.replace(/^https:\/\/(www\.)?/, '').split('/')[0]! : null, picture: c.picture ? `/v1/ads/${ad.id}/cards/${c.id}/picture` : null })),
    ...(ad.button ? { button: ad.button } : {}), ...(ad.video ? { video: { id: ad.video.id, seconds: ad.video.seconds, aspect: 16 / 9, copies: { main: null, small: null } as never } } : {}),
    ...(ad.video?.by ? { creator: ad.video.by, paidLabel: business } : {}), ...(ad.extra ? { extra: (ad.extra.kind === 'countdown' ? { ...ad.extra, at: null } : { ...ad.extra, done: false }) as never } : {}),
  };
  const none = () => undefined;
  const face = ad.format === 'yarn' ? <GlintPreview video={ad.video?.id ?? null} picture={shown.picture ? `${shown.picture}&w=720` : null} by={business} headline={words.headline} words={words.words} open={ad.thing?.kind ?? 'link'} /> : ad.format === 'carousel' ? <CarouselAd ad={shown} openCard={none} /> : ad.format === 'collection' ? <CollectionAd ad={shown} nav={nav} open={none} /> : ad.format === 'slideshow' ? <SlideshowAd ad={shown} open={none} /> : ad.format === 'video' && ad.video ? <VideoAd ad={shown} open={none} /> : <PhotoAd ad={shown} open={none} />;
  return (
    <View style={{ gap: space.sm }} testID="ad-places-preview">
      {places.length > 1 ? <Choice flush label={w.t('ads.previewIn')} layout="menu" value={place} onChange={(p) => setPlace(p as AdPlace)} options={places.map((p) => ({ value: p, label: w.t(`ads.place.${p}` as WordKey) }))} testID="ad-preview-place" /> : null}
      <Card testID="ad-preview">
        <View style={{ gap: space.sm }}>
          <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '700' }}>{`${w.t('ads.mark')} · ${w.t(`ads.place.${place}` as WordKey)}`}</Text>
          {face}
          <AdCreator ad={shown} />
          <AdOffer code={ad.offer} />
          <AdExtraPart ad={shown} />
        </View>
      </Card>
    </View>
  );
}

/** Lead forms sent from this ad: only what people chose to give; kept 90 days; a table to download; one deleted at a time. */
export function LeadsCard({ ad }: { ad: AdView }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  type Lead = { id: string; answers: Record<string, string>; at: string };
  const [d, setD] = useState<{ fields: string[]; questions: Array<{ id: string; q: string }>; leads: Lead[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => void session.api.get<{ fields: string[]; questions: Array<{ id: string; q: string }>; leads: Lead[] }>(`/v1/ads/${ad.id}/leads`).then((r) => (r.ok ? setD(r.data) : setProblem(adProblem(w, r)))), [ad.id, session, w]);
  useEffect(load, [load]);
  const head = (k: string) => d?.questions.find((q) => q.id === k)?.q ?? w.t(`ads.field.${k}` as WordKey);
  const table = async () => {
    if (!d) return;
    const cols = [...d.fields, ...d.questions.map((q) => q.id)];
    const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const text = `\uFEFF${[[...cols.map(head), w.t('ads.leadSentAt')].map(cell).join(','), ...d.leads.map((l) => [...cols.map((c) => l.answers[c] ?? ''), l.at].map(cell).join(','))].join('\r\n')}\r\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    if ((await saveFile({ url, name: 'yuhads-leads.csv' })) === 'failed') setProblem(w.t('common.somethingWrong'));
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return (
    <Card testID="ad-leads">
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.leads')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('ads.leadsHint', { days: w.number(R.leads.keepDays) })}</Text>
        {d === null ? <Skeleton shape="list" rows={2} /> : !d.leads.length ? <Text variant="body.primary">{w.t('ads.leadsNone')}</Text> : (
          <>
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="download" label={w.t('ads.leadsDownload')} onPress={() => void table()} testID="ad-leads-download" /></View>
            {d.leads.slice(0, 50).map((l, i) => (
              <View key={l.id} style={{ gap: space.xxs, paddingTop: space.sm, borderTopWidth: i ? borderWidth.hairline : 0, borderTopColor: colors.border.subtle }} testID={`ad-lead-${i}`}>
                {Object.entries(l.answers).map(([k, v]) => <Text key={k} variant="body.secondary" {...({ dir: 'auto' } as object)}>{`${head(k)}: ${v}`}</Text>)}
                <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="delete" label={w.t('ads.leadDelete')} onPress={() => void session.api.del(`/v1/ads/${ad.id}/leads/${l.id}`).then(load)} testID={`ad-lead-delete-${i}`} /></View>
              </View>
            ))}
          </>
        )}
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-leads-problem" /> : null}
      </View>
    </Card>
  );
}

/** The A/B test: make version B, open either, and see which does better once both have enough views. */
export function TestCard({ ad, onOpen }: { ad: AdView; onOpen: (a: AdView) => void }) {
  const { w, session } = useApp();
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = async (id: string) => {
    const r = await session.api.get<{ ad: AdView }>(`/v1/ads/${id}`);
    if (r.ok) {
      keepAd(id);
      onOpen(r.data.ad);
    }
  };
  const make = async () => {
    setBusy(true);
    const r = await session.api.post<{ ad: AdView }>(`/v1/ads/${ad.id}/test`, { keep });
    setBusy(false);
    if (!r.ok) return setProblem(adProblem(w, r));
    keepAd(r.data.ad.id);
    onOpen(r.data.ad);
  };
  const t = ad.test;
  const me = t?.isB ? 'B' : 'A';
  return (
    <Card testID="ad-test">
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.test')}</Text>
        {t ? (
          <>
            <Text variant="body.primary">{t.won ? w.t('ads.testBetter', { v: t.won === ad.id ? me : me === 'A' ? 'B' : 'A' }) : w.t('ads.testWaiting', { n: w.number(R.abTest.minViews) })}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.testYouAre', { v: me })}</Text>
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('ads.testOpen', { v: me === 'A' ? 'B' : 'A' })} onPress={() => void open(t.other)} testID="ad-test-open" /></View>
          </>
        ) : (
          <>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.testHint')}</Text>
            <Check flush label={w.t('ads.testKeep')} checked={keep} onChange={setKeep} testID="ad-test-keep" />
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('ads.testMake')} loading={busy} onPress={() => void make()} testID="ad-test-make" /></View>
          </>
        )}
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-test-problem" /> : null}
      </View>
    </Card>
  );
}

/** Results by place: where the ad was seen and tapped. */
export function PlaceResults({ ad }: { ad: AdView }) {
  const { w } = useApp();
  const rows = ad.results.byPlace ?? [];
  if (!rows.length) return null;
  return (
    <Card testID="ad-by-place">
      <View style={{ gap: space.xs }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.r.byPlace')}</Text>
        {rows.map((p) => {
          const label = p.place === 'saved' ? w.t('ads.mineSaved') : w.t(`ads.place.${p.place}` as WordKey);
          const v = `${w.tn('ads.views', p.views, { count: w.number(p.views) })} · ${w.tn('ads.taps', p.clicks, { count: w.number(p.clicks) })}`;
          return (
            <View key={p.place} accessible accessibilityLabel={`${label}: ${v}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
              <Text variant="body.primary" tone="secondary">{label}</Text>
              <Text variant="body.primary" style={{ fontWeight: '700' }}>{v}</Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

export type { Took };
