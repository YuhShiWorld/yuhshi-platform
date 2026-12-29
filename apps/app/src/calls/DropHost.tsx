/**
 * YuhDrop after a call (open build list B8, B9; owner, 2026-12-23: option A), mounted once with the app's call hosts.
 *
 * - The person who started a recorded call is asked "YuhDrop this call?": a title, who can see it, Drop it or Not now.
 *   Dropping makes the drop and sends their two files (asking first on mobile data). Not now forgets the recording.
 * - Everyone else in it is asked when the drop reaches them. Their phone sends the blurred, silent copy straight away
 *   (on mobile data only after asking), because the drop shows them blurred and muted from the start; their clear
 *   recording leaves the phone only when they tap Show me clearly. Remove me deletes it, here and on the server.
 * - Nothing is ever sent from a call that was not recorded, and a recording that is never dropped is forgotten.
 */
import { part } from '../part';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { video as VIDEO } from '@yuhshi/registers/video';
import { Button, Choice, Text, TextField, useSpacing } from '@yuhshi/ui';
import { promptMs, space } from '@yuhshi/tokens';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { usePopUp } from '../popups';
import { DROP_KIND_NAMES, onDropAsk, onDropRequest, type DropKind, type DropSummary } from '../drops';
import { allKept, forget, kept, keyOf, onKeptChange, sendDropFile, type Kept } from './drop-record';

const DropPlayer = part('Drops.DropPlayer', () => import('../components/Drops').then((m) => m.DropPlayer), { over: true });

const RULES = (VIDEO as unknown as { drops: { audiences: Array<'public' | 'keep-ups'>; upload: { askOnMobileData: boolean } } }).drops;
/** How often the asks are looked at while this phone keeps a recording that may be dropped. */
export const ASKS_MS = 60_000;

type Ask = DropSummary & { you: { answer: string; starter: boolean; call: string; clear: boolean; cover: boolean } | null };
type Sending = { done: number; total: number } | 'failed' | 'offline' | null;

export function DropHost() {
  const { w, session, snap, platform } = useApp();
  const { edge } = useSpacing();
  const [offer, setOffer] = useState<Kept | null>(null);
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState<'public' | 'keep-ups'>('public');
  const [ask, setAsk] = useState<Ask | null>(null);
  const [askKept, setAskKept] = useState<Kept | null>(null);
  const [metered, setMetered] = useState<null | { size: number; go: () => void }>(null);
  const [sending, setSending] = useState<Sending>(null);
  const [note, setNote] = useState<string | null>(null);
  const seen = useRef(new Set<string>());
  // A drop opened from anywhere (`openDrop`, the door in drops.ts: YuhHome's row, YuhVids' Drops side, a notice) plays
  // over everything, wherever the person is.
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => onDropRequest(setPlaying), []);
  // A passing note goes after twice the prompt timing (rule 25: notes that inform, not ask).
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), promptMs * 2);
    return () => clearTimeout(t);
  }, [note]);

  // On mobile data, ask before sending (registers/video.v1.json drops.upload.askOnMobileData).
  const whenAllowed = useCallback(
    (size: number, go: () => void) => {
      if (RULES.upload.askOnMobileData && platform.meteredData()) setMetered({ size, go });
      else go();
    },
    [platform],
  );

  const send = useCallback(
    async (dropId: string, k: Kept, parts: Array<'cover' | 'clear'>): Promise<boolean> => {
      for (const part of parts) {
        const r = await sendDropFile(session.api, dropId, part, part === 'clear' ? k.clear : k.cover, k.atMs, (done, total) => setSending({ done, total }));
        if (!r.ok) {
          setSending(r.kind === 'offline' ? 'offline' : 'failed');
          return false;
        }
      }
      setSending(null);
      return true;
    },
    [session],
  );

  // A recorded call has just ended on this phone: its starter is offered the drop.
  useEffect(() => {
    const look = () =>
      void allKept().then((list) => {
        const fresh = list.find((k) => k.starter && !seen.current.has(k.key));
        if (fresh && !offer) {
          seen.current.add(fresh.key);
          setTitle('');
          setAudience('public');
          setOffer(fresh);
        }
      });
    look();
    return onKeptChange(look);
  }, [offer]);

  const show = useCallback(
    (d: Ask, mine: Kept[]) => {
      const k = mine.find((x) => x.key === keyOf(d.kind as DropKind, d.you!.call)) ?? null;
      seen.current.add(d.id);
      setAskKept(k);
      setAsk(d);
      // The blurred copy goes at once (it is what the drop shows until they answer).
      if (k && !d.you!.cover) whenAllowed(k.cover.size, () => void send(d.id, k, ['cover']));
    },
    [send, whenAllowed],
  );
  // Opened from its notice, also after "Later"; answered or withdrawn meanwhile, the drop itself says how it stands.
  useEffect(
    () =>
      onDropAsk((id) => {
        void session.api.get<{ drops: Ask[] }>('/v1/drops/asks').then(async (r) => {
          if (!r.ok) return setNote(r.kind === 'offline' ? w.t('drops.offline') : (r.message ?? w.t('drops.sendFailed')));
          const d = r.data.drops.find((x) => x.id === id && x.you);
          if (d) show(d, await allKept());
          else setPlaying(id);
        });
      }),
    [session, show, w],
  );

  // What others dropped that this person is in, while their phone may hold a recording for it.
  useEffect(() => {
    if (snap.status !== 'signed-in') return;
    let live = true;
    const check = async () => {
      const mine = await allKept();
      if (!live) return;
      const r = await session.api.get<{ drops: Ask[] }>('/v1/drops/asks');
      if (!live || !r.ok) return;
      for (const d of r.data.drops) {
        if (!d.you || seen.current.has(d.id)) continue;
        show(d, mine);
        break;
      }
    };
    void check();
    const t = setInterval(() => void check(), ASKS_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [snap.status, session, show]);

  const offering = usePopUp('drop', offer !== null);
  const drop = async () => {
    if (!offer) return;
    const k = offer;
    setNote(w.t('drops.dropping'));
    const r = await session.api.post<{ id: string }>('/v1/drops', { kind: k.kind, ref: k.ref, title: title.trim() || null, audience });
    if (!r.ok) {
      setNote(r.kind === 'offline' ? w.t('drops.offline') : (r.message ?? w.t('drops.sendFailed')));
      return;
    }
    setOffer(null);
    whenAllowed(k.cover.size + k.clear.size, () =>
      void send(r.data.id, k, ['cover', 'clear']).then((ok) => {
        if (ok) {
          void forget(k.key);
          setNote(w.t('drops.dropped'));
        }
      }),
    );
  };
  const notNow = () => {
    if (offer) void forget(offer.key);
    setOffer(null);
    setNote(w.t('drops.notKept'));
  };

  const answerYes = async () => {
    if (!ask) return;
    const k = askKept ?? (ask.you ? await kept(keyOf(ask.kind as DropKind, ask.you.call)) : null);
    if (!k) return;
    const id = ask.id;
    setAsk(null);
    whenAllowed(k.clear.size + (ask.you?.cover ? 0 : k.cover.size), () =>
      void send(id, k, ask.you?.cover ? ['clear'] : ['cover', 'clear']).then(async (ok) => {
        if (!ok) return;
        const y = await session.api.post(`/v1/drops/${id}/yes`);
        if (y.ok) {
          void forget(k.key);
          setNote(w.t('drops.shown'));
        }
      }),
    );
  };
  const removeMe = async () => {
    if (!ask) return;
    const id = ask.id;
    const call = ask.you?.call;
    setAsk(null);
    const r = await session.api.post(`/v1/drops/${id}/remove-me`);
    if (r.ok || r.kind === 'offline') {
      if (call) void forget(keyOf(ask.kind as DropKind, call));
      setNote(w.t('drops.removed'));
    }
  };

  const name = ask?.starter?.displayName ?? (ask?.starter?.username ? `@${ask.starter.username}` : '');
  return (
    <>
      <AppSheet open={offering} title={w.t('drops.offerTitle')} onClose={notNow} testID="drop-offer">
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t('drops.offerLine')}</Text>
          <TextField label={w.t('drops.titleLabel')} hint={w.t('drops.titleHint')} value={title} onChangeText={(t: string) => setTitle(t.slice(0, 100))} maxLength={100} testID="drop-title" />
          <Choice order={{ fixed: 'scale' }} label={w.t('events.whoSees')} value={audience} onChange={(v: string) => setAudience(v as 'public' | 'keep-ups')} options={RULES.audiences.map((a) => ({ value: a, label: w.t(`events.audience.${a}` as WordKey) }))} flush testID="drop-audience" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button label={w.t('drops.drop')} onPress={() => void drop()} testID="drop-go" />
            <Button variant="secondary" label={w.t('events.notNow')} onPress={notNow} testID="drop-not-now" />
          </View>
        </View>
      </AppSheet>

      <AppSheet open={ask !== null} title={ask ? w.t('drops.askTitle', { name, kind: DROP_KIND_NAMES[ask.kind as DropKind] }) : ''} onClose={() => setAsk(null)} testID="drop-ask">
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t(askKept ? 'drops.askLine' : 'drops.notOnThisPhone')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {askKept ? <Button label={w.t('drops.yes')} onPress={() => void answerYes()} testID="drop-yes" /> : null}
            <Button variant="secondary" label={w.t('drops.removeMe')} onPress={() => void removeMe()} testID="drop-remove-me" />
            <Button variant="ghost" label={w.t('drops.later')} onPress={() => setAsk(null)} testID="drop-later" />
          </View>
        </View>
      </AppSheet>

      <AppSheet open={metered !== null} title={w.t('drops.mobileDataTitle')} onClose={() => setMetered(null)} testID="drop-metered">
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{metered ? w.t('drops.mobileDataLine', { size: w.size(metered.size) }) : ''}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button
              label={w.t('drops.sendNow')}
              onPress={() => {
                const go = metered?.go;
                setMetered(null);
                go?.();
              }}
              testID="drop-send-now"
            />
            <Button variant="secondary" label={w.t('drops.waitWifi')} onPress={() => setMetered(null)} testID="drop-wait-wifi" />
          </View>
        </View>
      </AppSheet>

      {playing ? <Suspense fallback={null}><DropPlayer id={playing} onClose={() => setPlaying(null)} /></Suspense> : null}

      {/* One quiet line while sending or after, read out politely; never over a call's tools. */}
      {sending || note ? (
        <View pointerEvents="none" style={{ position: 'absolute', bottom: edge * 6, start: edge, end: edge, alignItems: 'center' }} accessibilityLiveRegion="polite" testID="drop-note">
          <Text variant="meta.footnote" tone="secondary">
            {sending === 'failed' ? w.t('drops.sendFailed') : sending === 'offline' ? w.t('drops.offline') : sending ? w.t('drops.sending', { done: sending.done, total: sending.total }) : note}
          </Text>
        </View>
      ) : null}
    </>
  );
}
