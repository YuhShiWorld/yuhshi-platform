/**
 * Making an ad, the parts most ads don't need (registers/ads.v1.json moreWords, versions, cut, drafts, rights): one line,
 * More options, that opens a short list; each opens its own small sheet. Then the one sentence before sending.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { languageCodes } from '@yuhshi/registers';
import type { WordKey, Words } from '@yuhshi/i18n';
import { menuSort } from '@yuhshi/registers/menu-order';
import { ads as R, adFormat, rightsDay, takesExtra, takesOffer, spanCents, takesReady, type AdCountdown, type AdExtra, type AdRight, type AdVersion } from '@yuhshi/registers/ads';
import { space } from '@yuhshi/tokens';
import { Button, Card, Check, Choice, FoldField, Row, Slider, Text, TextField, useSpacing } from '@yuhshi/ui';
import { dayWords, usd, type AdView } from '../ads';
import { useApp } from '../context';
import { languageLabel, languageOptions } from '../lists';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { DayField } from './DayField';

type Save = (body: object) => Promise<boolean>;
type Err = (k: string) => { error?: string };
type Which = 'name' | 'button' | 'words' | 'langs' | 'rights' | 'extra' | 'offer' | 'ready';

export function MoreOptions({ ad, lang, onLang, save, err }: { ad: AdView; /** The language of the words, as chosen now. */ lang: string; onLang: (lang: string) => void; save: Save; err: Err }) {
  const { w } = useApp();
  const { edge } = useSpacing();
  const f = adFormat(ad.format);
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<Which | null>(null);
  const until = (ad.rights ?? []).map((r) => r.until).filter((x): x is string => !!x).sort()[0];
  const extra = (ad.headlines?.length ?? 0) + (ad.texts?.length ?? 0);
  const rows: Array<{ id: Which; title: string; detail: string }> = [
    { id: 'name' as const, title: w.t('ads.f.name'), detail: isolate(ad.name) },
    ...(f.button ? [{ id: 'button' as const, title: w.t('ads.f.button'), detail: ad.button ? w.t(`ads.button.${ad.button}` as WordKey) : '' }] : []),
    ...(f.headline ? [
      { id: 'langs' as const, title: w.t('ads.more.langs'), detail: [lang, ...(ad.versions ?? []).map((v) => v.lang)].map((l) => languageLabel(l, w.lang)).join(', ') },
      { id: 'words' as const, title: w.t('ads.more.words'), detail: extra ? w.number(extra) : w.t('ads.nothingYet') },
      { id: 'rights' as const, title: w.t('ads.more.rights'), detail: [ad.aiPicture ? w.t('ads.ai') : null, until ? w.t('ads.more.until', { day: dayWords(w, until) }) : null].filter(Boolean).join(' · ') || w.t('ads.nothingYet') },
      ...(takesExtra(ad.format) ? [{ id: 'extra' as const, title: w.t('ads.x.title'), detail: ad.extra ? w.t(`ads.x.${ad.extra.kind}` as WordKey) : w.t('ads.nothingYet') }] : []),
    ] : []),
    ...(takesReady(ad.format) ? [{ id: 'ready' as const, title: w.t('ads.ready.title'), detail: ad.answersReady?.length ? w.number(ad.answersReady.length) : w.t('ads.nothingYet') }] : []),
    // A code for the business's own shop: only where the ad leads out of YuhShi.
    ...(takesOffer(ad.format) && (ad.offer || ad.thing?.kind === 'link' || (ad.cards ?? []).some((c) => c.link)) ? [{ id: 'offer' as const, title: w.t('ads.more.offer'), detail: ad.offer ? isolate(ad.offer) : w.t('ads.nothingYet') }] : []),
  ];
  const close = () => setSheet(null);
  return (
    <View style={{ gap: space.sm }}>
      <FoldField label={w.t('ads.more.title')} text={w.t('ads.more.what')} open={open} onPress={() => setOpen(!open)} testID="ad-more-options" />
      {open ? <View style={{ marginHorizontal: -edge }}>{menuSort(rows, (r) => r.title, w.lang).map((r) => <Row key={r.id} title={r.title} detail={r.detail} onPress={() => setSheet(r.id)} testID={`ad-more-${r.id}`} />)}</View> : null}
      {sheet === 'name' ? <NameSheet ad={ad} save={save} err={err} onClose={close} /> : null}
      {sheet === 'button' ? (
        <AppSheet open title={w.t('ads.f.button')} onClose={close} testID="ad-more-sheet">
          <Choice flush label={w.t('ads.f.button')} layout="full" value={ad.button ?? null} onChange={(button) => { void save({ button }); close(); }} options={(R.buttons as string[]).map((b) => ({ value: b, label: w.t(`ads.button.${b}` as WordKey) }))} testID="ad-button-choose" />
        </AppSheet>
      ) : null}
      {sheet === 'words' ? <WordsSheet ad={ad} save={save} err={err} onClose={close} /> : null}
      {sheet === 'langs' ? <LanguagesSheet ad={ad} lang={lang} onLang={onLang} save={save} err={err} onClose={close} /> : null}
      {sheet === 'offer' ? <OfferCodeSheet ad={ad} save={save} err={err} onClose={close} /> : null}
      {sheet === 'ready' ? <ReadySheet ad={ad} save={save} err={err} onClose={close} /> : null}
      {sheet === 'extra' ? <ExtraSheet ad={ad} save={save} err={err} onClose={close} /> : null}
      {sheet === 'rights' ? <RightsSheet ad={ad} save={save} err={err} onClose={close} /> : null}
    </View>
  );
}

/** A small sheet with Save at its foot; it closes once the server has it. */
function SaveSheet({ title, body, save, onClose, error, onSaved, children }: { title: string; body: () => object; save: Save; onClose: () => void; error?: string | undefined; onSaved?: () => void; children: React.ReactNode }) {
  const { w } = useApp();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const ok = await save(body());
    setBusy(false);
    if (ok) {
      onSaved?.();
      onClose();
    }
  };
  return (
    <AppSheet open title={title} onClose={onClose} testID="ad-more-sheet" footer={<Button fullWidth label={w.t('ads.left.save')} loading={busy} onPress={() => void go()} testID="ad-more-save" />}>
      <View style={{ gap: space.md }}>
        {children}
        {error ? <Text variant="body.secondary" accessibilityRole="alert" testID="ad-more-problem">{error}</Text> : null}
      </View>
    </AppSheet>
  );
}

function NameSheet({ ad, save, err, onClose }: { ad: AdView; save: Save; err: Err; onClose: () => void }) {
  const { w } = useApp();
  const [name, setName] = useState(ad.name);
  return (
    <SaveSheet title={w.t('ads.f.name')} body={() => ({ name })} save={save} onClose={onClose}>
      <TextField label={w.t('ads.f.name')} hint={w.t('ads.f.nameHint')} value={name} onChangeText={setName} maxLength={R.limits.nameMax} {...err('name')} testID="ad-name" />
    </SaveSheet>
  );
}

function OfferCodeSheet({ ad, save, err, onClose }: { ad: AdView; save: Save; err: Err; onClose: () => void }) {
  const { w } = useApp();
  const [offer, setOffer] = useState(ad.offer ?? '');
  return (
    <SaveSheet title={w.t('ads.more.offer')} body={() => ({ offer: offer.trim() || null })} save={save} onClose={onClose}>
      <TextField label={w.t('ads.more.offer')} hint={w.t('ads.more.offerHint', { min: w.number(R.results.offer.min), max: w.number(R.results.offer.max) })} value={offer} onChangeText={(t) => setOffer(t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={R.results.offer.max} {...err('offer')} testID="ad-offer-code" />
    </SaveSheet>
  );
}

/** What people often ask, with the answers: always one empty pair after the written ones until there are enough. */
function ReadySheet({ ad, save, err, onClose }: { ad: AdView; save: Save; err: Err; onClose: () => void }) {
  const { w } = useApp();
  const Q = R.readyAnswers;
  const [all, setAll] = useState(ad.answersReady ?? []);
  const boxes = [...all, ...(all.length < Q.most && all.every((x) => x.q.trim() && x.a.trim()) ? [{ q: '', a: '' }] : [])];
  const change = (i: number, x: Partial<{ q: string; a: string }>) => setAll(boxes.map((b, k) => (k === i ? { ...b, ...x } : b)).filter((b, k) => b.q || b.a || k < all.length));
  return (
    <SaveSheet title={w.t('ads.ready.title')} body={() => ({ ready: all.filter((x) => x.q.trim() || x.a.trim()) })} save={save} onClose={onClose} error={err('ready').error}>
      <Text variant="body.secondary" tone="secondary">{w.t('ads.ready.hint')}</Text>
      {boxes.map((b, i) => (
        <View key={i} style={{ gap: space.sm }}>
          <TextField label={w.t('ads.ready.q', { n: w.number(i + 1) })} value={b.q} onChangeText={(q) => change(i, { q })} maxLength={Q.askMax} testID={`ad-ready-q-${i}`} />
          {b.q.trim() || b.a.trim() ? <TextField label={w.t('ads.ready.a', { n: w.number(i + 1) })} value={b.a} onChangeText={(a) => change(i, { a })} multiline maxLength={Q.answerMax} testID={`ad-ready-a-${i}`} /> : null}
        </View>
      ))}
    </SaveSheet>
  );
}

/** The ones written, and always one empty box after them until there are enough. */
function WordsSheet({ ad, save, err, onClose }: { ad: AdView; save: Save; err: Err; onClose: () => void }) {
  const { w } = useApp();
  const f = adFormat(ad.format);
  const [heads, setHeads] = useState<string[]>(ad.headlines ?? []);
  const [texts, setTexts] = useState<string[]>(ad.texts ?? []);
  const boxes = (all: string[], set: (x: string[]) => void, most: number, label: WordKey, max: number, id: string) =>
    [...all, ...(all.length < most && all.every((x) => x.trim()) ? [''] : [])].map((v, i) => (
      <TextField key={i} label={w.t(label, { n: w.number(i + 2) })} value={v} onChangeText={(t) => set(Object.assign([...all], { [i]: t }))} maxLength={max} multiline={id === 'text'} testID={`ad-more-${id}-${i}`} />
    ));
  const kept = (all: string[]) => all.map((x) => x.trim()).filter(Boolean);
  return (
    <SaveSheet title={w.t('ads.more.words')} body={() => ({ headlines: kept(heads), texts: kept(texts) })} save={save} onClose={onClose} error={err('headlines').error ?? err('texts').error}>
      <Text variant="body.secondary" tone="secondary">{w.t('ads.more.wordsHint')}</Text>
      {boxes(heads, setHeads, R.moreWords.headlines - 1, 'ads.more.headlineN', f.headline!, 'headline')}
      {boxes(texts, setTexts, R.moreWords.texts - 1, 'ads.more.textN', f.text!, 'text')}
    </SaveSheet>
  );
}

function LanguagesSheet({ ad, lang, onLang, save, err, onClose }: { ad: AdView; lang: string; onLang: (l: string) => void; save: Save; err: Err; onClose: () => void }) {
  const { w } = useApp();
  const f = adFormat(ad.format);
  const [first, setFirst] = useState(lang);
  const [all, setAll] = useState<AdVersion[]>(ad.versions ?? []);
  const search = { label: w.t('events.languageSearch'), empty: (query: string) => w.t('country.noResults', { query }) };
  const change = (i: number, x: Partial<AdVersion>) => setAll(all.map((v, k) => (k === i ? { ...v, ...x } : v)));
  return (
    <SaveSheet title={w.t('ads.more.langs')} body={() => ({ lang: first, versions: all.filter((v) => v.lang !== first) })} save={save} onSaved={() => onLang(first)} onClose={onClose} error={err('versions').error}>
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" aria-hidden>{w.t('ads.f.lang')}</Text>
        <Choice flush label={w.t('ads.f.lang')} layout="menu" value={first} onChange={setFirst} first={[w.lang]} options={languageOptions(w.lang)} search={search} testID="ad-lang" />
      </View>
      {all.map((v, i) => (
        <View key={v.lang} style={{ gap: space.sm }} testID={`ad-version-${v.lang}`}>
          <Text variant="heading.card" accessibilityRole="header">{languageLabel(v.lang, w.lang)}</Text>
          <TextField label={w.t('ads.f.headline')} value={v.headline} onChangeText={(headline) => change(i, { headline })} maxLength={f.headline!} counter testID={`ad-version-headline-${i}`} />
          <TextField label={w.t('ads.f.words')} value={v.words} onChangeText={(words) => change(i, { words })} maxLength={f.text!} counter multiline testID={`ad-version-words-${i}`} />
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="delete" label={w.t('common.remove')} accessibilityLabel={`${w.t('common.remove')}: ${languageLabel(v.lang, w.lang)}`} onPress={() => setAll(all.filter((_, k) => k !== i))} testID={`ad-version-remove-${i}`} /></View>
        </View>
      ))}
      {all.length < R.versions.max ? <Choice<string> flush label={w.t('ads.more.addLang')} layout="menu" value={null} onChange={(l) => setAll([...all, { lang: l, headline: '', words: '' }])} options={languageOptions(w.lang).filter((o) => (languageCodes as readonly string[]).includes(o.value) && o.value !== first && !all.some((v) => v.lang === o.value))} search={search} testID="ad-lang-add" /> : null}
    </SaveSheet>
  );
}

/** One of three, or none: only the boxes of the chosen one show. */
function ExtraSheet({ ad, save, err, onClose }: { ad: AdView; save: Save; err: Err; onClose: () => void }) {
  const { w } = useApp();
  const x = ad.extra ?? null;
  const X = R.extra;
  const [kind, setKind] = useState<AdExtra['kind'] | 'none'>(x?.kind ?? 'none');
  const [question, setQuestion] = useState(x && x.kind !== 'countdown' ? x.question : '');
  const [options, setOptions] = useState<string[]>(x?.kind === 'poll' ? x.options : []);
  const event = ad.thing?.kind === 'event';
  const [label, setLabel] = useState<AdCountdown>(x?.kind === 'countdown' ? x.label : event ? 'starts' : 'opens');
  const today = new Date().toISOString().slice(0, 10);
  const [day, setDay] = useState<string | null>(x?.kind === 'countdown' ? x.day : null);
  const follows = event && label === 'starts';
  const boxes = [...options, ...(options.length < X.options.max && options.every((o) => o.trim()) ? [''] : [])];
  while (boxes.length < X.options.min) boxes.push('');
  const body = () => ({ extra: kind === 'none' ? null : kind === 'countdown' ? { kind, label, day: follows ? null : day } : kind === 'question' ? { kind, question } : { kind, question, options: options.map((o) => o.trim()).filter(Boolean) } });
  return (
    <SaveSheet title={w.t('ads.x.title')} body={body} save={save} onClose={onClose} error={err('extra').error}>
      <Choice<AdExtra['kind'] | 'none'> flush label={w.t('ads.x.title')} layout="menu" value={kind} onChange={setKind} first={['none']} options={[{ value: 'none', label: w.t('ads.x.none') }, ...(X.kinds as AdExtra['kind'][]).map((k) => ({ value: k, label: w.t(`ads.x.${k}` as WordKey), hint: w.t(`ads.x.${k}Hint` as WordKey) }))]} testID="ad-extra-kind" />
      {kind === 'poll' || kind === 'question' ? <TextField label={w.t('ads.x.question')} value={question} onChangeText={setQuestion} maxLength={X.questionMax} counter testID="ad-extra-question" /> : null}
      {kind === 'poll' ? boxes.map((v, i) => <TextField key={i} label={w.t('ads.x.answerN', { n: w.number(i + 1) })} value={v} onChangeText={(t) => setOptions(Object.assign([...boxes], { [i]: t }).filter((o, k, all) => o.trim() || k < all.length - 1))} maxLength={X.options.textMax} testID={`ad-extra-answer-${i}`} />) : null}
      {kind === 'countdown' ? (
        <>
          <Choice<AdCountdown> flush label={w.t('ads.x.what')} value={label} onChange={setLabel} options={(X.countdowns as AdCountdown[]).map((l) => ({ value: l, label: w.t(`ads.x.${l}` as WordKey) }))} testID="ad-extra-label" />
          {follows ? <Text variant="body.secondary" tone="secondary" testID="ad-extra-follows">{w.t('ads.x.follows')}</Text> : <DayField today={today} fields={[{ label: w.t('ads.x.day'), value: day, onChange: setDay, min: today, max: new Date(Date.parse(today) + R.limits.aheadDays * 86_400_000).toISOString().slice(0, 10), testID: 'ad-extra-day' }]} />}
          {label === 'ends' ? <Text variant="body.secondary" tone="secondary">{w.t('ads.x.endsHint')}</Text> : null}
        </>
      ) : null}
    </SaveSheet>
  );
}

function RightsSheet({ ad, save, err, onClose }: { ad: AdView; save: Save; err: Err; onClose: () => void }) {
  const { w } = useApp();
  const [ai, setAi] = useState(ad.aiPicture === true);
  const [all, setAll] = useState<AdRight[]>(ad.rights ?? []);
  const change = (i: number, x: Partial<AdRight>) => setAll(all.map((r, k) => (k === i ? { ...r, ...x } : r)));
  const from = rightsDay(new Date());
  const far = `${Number(from.slice(0, 4)) + 10}${from.slice(4)}`.replace('-02-29', '-02-28');
  return (
    <SaveSheet title={w.t('ads.more.rights')} body={() => ({ aiPicture: ai, rights: all })} save={save} onClose={onClose} error={err('rights').error}>
      <Check flush label={w.t('ads.more.ai')} hint={w.t('ads.more.aiHint')} checked={ai} onChange={setAi} testID="ad-ai" />
      {all.map((r, i) => (
        <View key={i} style={{ gap: space.sm }} testID={`ad-right-${i}`}>
          <Choice<AdRight['what']> flush label={w.t('ads.more.what1')} value={r.what} onChange={(what) => change(i, { what })} options={(R.rights.whats as AdRight['what'][]).map((x) => ({ value: x, label: w.t(`ads.more.${x}` as WordKey) }))} testID={`ad-right-what-${i}`} />
          <TextField label={w.t('ads.more.who')} value={r.who} onChangeText={(who) => change(i, { who })} maxLength={R.rights.nameMax} testID={`ad-right-who-${i}`} />
          <DayField today={from} fields={[{ label: w.t('ads.more.lastDay'), value: r.until, onChange: (until) => change(i, { until }), min: from, max: far, none: { label: w.t('ads.b.noEnd'), onPress: () => change(i, { until: null }) }, testID: `ad-right-until-${i}` }]} />
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="delete" label={w.t('common.remove')} onPress={() => setAll(all.filter((_, k) => k !== i))} testID={`ad-right-remove-${i}`} /></View>
        </View>
      ))}
      {all.length < R.rights.max ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('ads.more.addRight')} onPress={() => setAll([...all, { what: ad.video ? 'video' : 'photo', who: '', until: null }])} testID="ad-right-add" /></View> : null}
    </SaveSheet>
  );
}

/** YuhShi's own sentences about what the ad opens (registers/ads.v1.json drafts): each tap gives the next; only the boxes are filled. */
export function useDrafts(ad: AdView | null, business: string): () => { headline: string; words: string } {
  const { w } = useApp();
  const turn = useRef(0);
  return () => {
    const f = adFormat(ad!.format);
    const n = (turn.current++ % R.drafts.each) + 1;
    const kind = ad!.thing?.kind && ['listing', 'event', 'lesson', 'course', 'experience', 'app', 'service'].includes(ad!.thing.kind) ? ad!.thing.kind : 'link';
    const fit = (t: string, max: number) => ([...t].length <= max ? t : `${[...t].slice(0, max - 1).join('').replace(/\s+\S*$/, '')}…`);
    // Without the marks that keep a name's own direction: these words are saved.
    const plain = (t: string) => t.replace(/[\u2066-\u2069]/g, '');
    const name = ad!.thing?.title || business;
    return { headline: fit(plain(w.t(`ads.draft.head${n}` as WordKey, { name })), f.headline!), words: fit(plain(w.t(`ads.draft.${kind}${n}` as WordKey, { business })), f.text!) };
  };
}

/** 6, 15 or 30 seconds of a longer video, and where they begin. */
export function CutVideo({ ad, onCut }: { ad: AdView; onCut: (cut: { from: number; seconds: number } | null) => void }) {
  const { w } = useApp();
  const whole = ad.video?.whole ?? 0;
  const cut = ad.cut ?? null;
  const [from, setFrom] = useState(cut?.from ?? 0);
  const later = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setFrom(cut?.from ?? 0), [cut?.from]);
  useEffect(() => () => void (later.current && clearTimeout(later.current)), []);
  const parts = (R.cut.seconds as number[]).filter((s) => s < whole);
  if (!ad.video || !parts.length) return null;
  const all = whole <= R.video.maxSeconds;
  return (
    <View style={{ gap: space.sm }} testID="ad-cut">
      <Choice flush label={w.t('ads.cut.title')} order={{ fixed: 'scale' }} value={cut ? String(cut.seconds) : 'all'} onChange={(v) => onCut(v === 'all' ? null : { from: Math.min(from, whole - Number(v)), seconds: Number(v) })} options={[...parts.map((s) => ({ value: String(s), label: w.t('ads.cut.seconds', { n: w.number(s) }) })), ...(all ? [{ value: 'all', label: w.t('ads.cut.all') }] : [])]} testID="ad-cut-long" />
      {cut ? <Slider label={w.t('ads.cut.from')} min={0} max={whole - cut.seconds} step={1} value={from} format={(v) => w.t('ads.cut.seconds', { n: w.number(v) })} onChange={(v) => {
        setFrom(v);
        if (later.current) clearTimeout(later.current);
        later.current = setTimeout(() => onCut({ from: v, seconds: cut.seconds }), 400);
      }} testID="ad-cut-from" /> : null}
    </View>
  );
}

/** Where, when, the most it can cost and what it may bring, in one or two plain sentences before sending. */
export function saySentence(w: Words, ad: AdView, brings: string | null): string {
  const names = (codes: string[]) => (codes.length > 3 ? w.t('ads.say.more', { list: codes.slice(0, 3).map((c) => w.country(c)).join(', '), n: w.number(codes.length - 3) }) : codes.map((c) => w.country(c)).join(', '));
  const inside = ad.countries.filter((c) => !(ad.countriesOut ?? []).includes(c));
  const where = inside.length ? names(inside) : ad.countriesOut?.length ? w.t('ads.say.without', { list: names(ad.countriesOut) }) : w.t('ads.say.everywhere');
  const hour = (h: number) => w.date(new Date(2026, 0, 1, h % 24), { hour: 'numeric', minute: '2-digit' });
  const when = ad.hours?.length === 2 ? w.t('ads.say.hours', { from: hour(ad.hours[0]!), to: hour(ad.hours[1]!) }) : w.t('ads.say.anyHour');
  const days = ad.endsOn ? Math.round((Date.parse(ad.endsOn) - Date.parse(ad.startsOn)) / 86_400_000) + 1 : null;
  const span = ad.endsOn ? w.t('ads.say.span', { from: dayWords(w, ad.startsOn), to: dayWords(w, ad.endsOn) }) : w.t('ads.say.open', { from: dayWords(w, ad.startsOn) });
  const day = ad.campaign?.dailyCents ? Math.min(ad.campaign.dailyCents, ad.dailyCents) : ad.dailyCents;
  return [w.t('ads.say.shows', { where, when, span }), days ? w.t('ads.say.total', { total: usd(w, Math.min(ad.campaign?.dailyCents ? ad.campaign.dailyCents * days : Infinity, ad.campaign?.totalCents ?? Infinity, spanCents(ad.dailyCents, ad.busy, ad.startsOn, ad.endsOn!))), day: usd(w, day) }) : w.t('ads.say.day', { day: usd(w, day) }), brings ? `${brings}.` : null].filter(Boolean).join(' ');
}
export function Sentence({ ad, brings }: { ad: AdView; brings: string | null }) {
  const { w } = useApp();
  return <Card testID="ad-sentence"><Text variant="body.primary">{saySentence(w, ad, brings)}</Text></Card>;
}

/** Which words do best, the pair people tap most first; said once there is something to compare. */
export function PairResults({ ad }: { ad: AdView }) {
  const { w } = useApp();
  const texts = [ad.words, ...(ad.texts ?? [])];
  const heads = [ad.headline, ...(ad.headlines ?? [])];
  const had = (ad.pairs ?? []).filter((p) => p.views >= R.moreWords.pairViews).sort((a, b) => b.clicks / b.views - a.clicks / a.views).slice(0, 3);
  if (had.length < 2) return null;
  return (
    <Card testID="ad-pairs">
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.more.best')}</Text>
        {had.map((p) => (
          <View key={p.pair} style={{ gap: space.xxs }}>
            <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ dir: 'auto', lang: ad.lang } as object)}>{heads[Math.floor(p.pair / texts.length)]}</Text>
            <Text variant="body.secondary" {...({ dir: 'auto', lang: ad.lang } as object)}>{texts[p.pair % texts.length]}</Text>
            <Text variant="meta.footnote" tone="secondary">{`${w.tn('ads.views', p.views, { count: w.number(p.views) })} · ${w.tn('ads.taps', p.clicks, { count: w.number(p.clicks) })}`}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}
