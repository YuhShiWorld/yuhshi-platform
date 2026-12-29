/**
 * One word, fifty voices (registers/voices.v1.json; Master Blueprint D4): one word in up to fifty languages, watched as one
 * film. Say it in your language, then put it in with your own tap; take it out at any time.
 */
import { needChoice } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { voices as R, type VoiceWord } from '@yuhshi/registers/voices';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Skeleton, Text } from '@yuhshi/ui';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { requestCreate, requestWatch } from '../viewer-bus';
import type { Navigate } from './Shell';

type Film = { id: VoiceWord; topic: string; whole: boolean; plays: boolean; languages: string[]; mine: Array<{ videoId: string; lang: string }>; free: string[]; ready: Array<{ videoId: string; title: string | null }> };
type Data = { films: Film[] };

export function Voices({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<Data>('/v1/voices');
    if (r.ok) setData(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    else setFailed(true);
  }, [session]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);
  const watch = async (film: Film) => {
    setBusy(film.id);
    setNote(null);
    const r = await session.api.get<{ items: Array<{ id: string } & Record<string, unknown>> }>(`/v1/voices/${film.id}`);
    setBusy(null);
    if (!r.ok || !r.data.items.length) return setNote(w.t('common.somethingWrong'));
    requestWatch({ kind: 'play', items: r.data.items, at: 0, side: 'glints' });
    nav.switchTo('discover');
  };
  const change = async (key: string, path: string, body: object) => {
    setBusy(key);
    setNote(null);
    const r = await session.api.post<Data>(path, body);
    setBusy(null);
    if (r.ok) return setData(r.data);
    setNote(w.t(r.kind === 'refused' && r.field === 'lang' ? 'voices.taken' : 'common.somethingWrong'));
    void load();
  };
  return (
    <Page testID="voices">
      <Padded><Text variant="body.primary">{w.t('voices.intro')}</Text></Padded>
      {offline ? <Padded><Banner tone="info" icon="offline" message={w.t('voices.offline')} testID="voices-offline" /></Padded>
        : failed ? <Padded><Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="voices-failed" /></Padded>
        : !data ? <Padded><Skeleton shape="list" rows={3} /></Padded> : null}
      {note ? <Padded><Banner tone="warning" icon="failed" message={note} testID="voices-note" /></Padded> : null}
      <Padded>
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {data?.films.map((f) => <FilmCard key={f.id} f={f} busy={busy} onWatch={() => void watch(f)} onPut={(videoId, lang) => void change(videoId, `/v1/voices/${f.id}`, { videoId, lang })} onOut={(videoId) => void change(videoId, `/v1/voices/out/${videoId}`, {})} />)}
        </View>
      </Padded>
    </Page>
  );
}

function FilmCard({ f, busy, onWatch, onPut, onOut }: { f: Film; busy: string | null; onWatch: () => void; onPut: (videoId: string, lang: string) => void; onOut: (videoId: string) => void }) {
  const { w } = useApp();
  const [lang, setLang] = useState<string | null>(null);
  const name = (l: string) => languageLabel(l, w.lang);
  const listed = (l: string[]) => new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(l.map(name));
  const chosen = f.free.length === 1 ? f.free[0]! : lang;
  return (
    <Card testID={`voices-${f.id}`}>
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card">{w.t(`voices.word.${f.id}` as WordKey)}</Text>
        <Text variant="body.secondary" tone="secondary">{!f.languages.length ? w.t('voices.first') : f.whole ? w.t('voices.whole') : f.languages.length > 8 ? w.t('voices.many', { languages: f.languages.slice(0, 8).map(name).join(w.t('voices.comma')) }) : w.t('voices.so', { languages: listed(f.languages) })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {f.plays ? <Button size="sm" variant="primary" icon="play" label={w.t('voices.watch')} loading={busy === f.id} onPress={onWatch} testID={`voices-watch-${f.id}`} /> : null}
          {f.free.length ? <Button size="sm" variant="secondary" icon="add" label={w.t('voices.say')} onPress={() => requestCreate('glints', f.topic)} testID={`voices-say-${f.id}`} /> : null}
        </View>
        {!f.plays && f.languages.length ? <Text variant="meta.footnote" tone="secondary">{w.t('voices.soon')}</Text> : null}
        {f.free.length ? <Text variant="meta.footnote" tone="secondary">{w.t('voices.how', { n: String(R.maxSeconds) })}</Text> : null}
        {f.ready.length ? (
          <View style={{ gap: space.sm }} testID={`voices-ready-${f.id}`}>
            {f.free.length > 1 ? <Text variant="body.primary">{w.t('voices.which')}</Text> : null}
            {f.free.length > 1 ? <Choice flush label={w.t('voices.which')} value={lang} onChange={setLang} options={f.free.map((l) => ({ value: l, label: name(l) }))} testID={`voices-lang-${f.id}`} /> : null}
            {f.ready.map((v) => (
              <View key={v.videoId} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                <Text variant="body.primary" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160 }}>{v.title || w.t('voices.yours')}</Text>
                <Button size="sm" variant="primary" label={w.t('voices.put')} needs={[needChoice(w, chosen)]} loading={busy === v.videoId} onPress={() => onPut(v.videoId, chosen!)} testID={`voices-put-${v.videoId}`} />
              </View>
            ))}
          </View>
        ) : null}
        {f.mine.map((m) => (
          <View key={m.videoId} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            <Text variant="body.secondary" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160 }}>{w.t('voices.in', { language: name(m.lang) })}</Text>
            <Button size="sm" variant="ghost" label={w.t('quilt.takeOut')} loading={busy === m.videoId} onPress={() => onOut(m.videoId)} testID={`voices-out-${m.videoId}`} />
          </View>
        ))}
      </View>
    </Card>
  );
}
