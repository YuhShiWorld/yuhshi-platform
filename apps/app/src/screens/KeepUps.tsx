/**
 * Keep Ups (owner, 2026-12-08, YuhShi 2.0): the fourth button of the bottom bar. Top to bottom: YuhGo invites and Live
 * Calls, messages with people who keep up with each other (YuhChat), the people you keep up with (with their YuhYarns and a set
 * of their new YuhGlints), and how many keep up with you, shown only to you and only from 5. The list is private: only
 * you see it. Messages are your newest YuhChats and the way to all of them.
 */
import { CouldntLoad } from '../components/CouldntLoad';
import { openYarns } from '../yarns';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Icon, PersonName, Row, Skeleton, Text, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Section } from '../components/Chrome';
import { requestWatch } from '../viewer-bus';
import { openKeepUpSettings } from '../components/KeepUp';
import { ChatsInKeepUps } from '../components/ChatRows';
import type { Navigate } from './Shell';

import { watchPub, type PubLive } from '../calls/pub';
import { MeetSomeoneNow } from '../calls/MeetNow';
import { needOnline } from '../needs';

export type KeptPerson = { userId: string; displayName: string | null; username: string | null; country?: string | null; /** Unavailable now and not letting this person through (only in /v1/go/people). */ away?: boolean };

/** What waits to be built, said plainly with its icon. */
function Soon({ icon, words, testID }: { icon: IconName; words: string; testID: string }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  return (
    <View style={{ paddingHorizontal: edge, paddingVertical: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }} testID={testID}>
      <Icon name={icon} color={colors.text.secondary} />
      <Text variant="body.secondary" tone="secondary" style={{ flex: 1 }}>{words}</Text>
    </View>
  );
}

export function KeepUps({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { edge } = useSpacing();
  const [keeping, setKeeping] = useState<KeptPerson[] | null>(null);
  const [withYou, setWithYou] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [live, setLive] = useState<PubLive[] | null>(null);
  useEffect(() => {
    void session.api.get<{ live: PubLive[] }>('/v1/pub/live').then((r) => r.ok && setLive(r.data.live));
  }, [session]);
  useEffect(() => {
    void session.api.get<{ keepingUpWith: KeptPerson[]; withYou: number | null }>('/v1/me/keep-up').then((k) => {
      if (!k.ok) return setFailed(true);
      setFailed(false);
      setKeeping(k.data.keepingUpWith);
      setWithYou(k.data.withYou);
    });
  }, [session, round]);
  const me = snap.me?.userId ?? '';
  const offline = snap.connection === 'offline';
  const nameOf = (c: KeptPerson) => c.displayName ?? (c.username ? `@${c.username}` : w.t('video.someone'));

  return (
    <Page testID="keepups">
      <Section title={w.t('keepups.calls')}>
        {/* YuhHop's place in Keep ups (open build list B9): meet someone new, anywhere. */}
        <MeetSomeoneNow open={() => nav.open('world.now')} testID="keepups-meet-now" />
        {/* YuhPubs live now from people you keep up with first; never a count (rule 31). */}
        {live?.length ? (
          live.map((p) => (
            <Row
              key={p.id}
              icon="live"
              title={p.title ?? w.t('pub.liveFrom', { name: p.host.displayName ?? (p.host.username ? `@${p.host.username}` : w.t('video.someone')) })}
              detail={p.title ? `${w.t('pub.liveNow')} · ${p.host.displayName ?? (p.host.username ? `@${p.host.username}` : w.t('video.someone'))}` : w.t('pub.liveNow')}
              onPress={() => watchPub(p.id)}
              testID={`keepups-pub-${p.id}`}
            />
          ))
        ) : (
          <Soon icon="live" words={w.t('keepups.callsEmpty')} testID="keepups-calls" />
        )}
      </Section>

      <Section title={w.t('keepups.messages')}>
        <ChatsInKeepUps nav={nav} />
      </Section>

      <Section title={w.t('keepups.people')} hint={w.t('keepups.hint')}>
        <View style={{ paddingHorizontal: edge, paddingVertical: space.md, gap: space.md }}>
          {keeping === null ? (
            failed ? <CouldntLoad onRetry={() => setRound((n) => n + 1)} message={w.t('video.needsConnection')} testID="keepups-offline" /> : <Skeleton shape="list" rows={3} />
          ) : keeping.length === 0 ? (
            <Text variant="body.secondary" tone="secondary" testID="keepups-none">{w.t('video.keepingNone')}</Text>
          ) : (
            <>
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]}
                fullWidth
                icon="video"
                label={w.t('keepups.watch')}
               
                onPress={() => {
                  requestWatch({ kind: 'keep-up' });
                  nav.switchTo('discover');
                }}
                testID="keepups-watch"
              />
              {keeping.map((c) => (
                <View key={c.userId} style={{ gap: space.xs }} testID={`keeping-${c.userId}`}>
                  <PersonName displayName={c.displayName} username={c.username} fallback={w.t('video.someone')} />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    <Button needs={[needOnline(w, offline ? 'offline' : 'online')]}
                      size="sm"
                      variant="secondary"
                      icon="video"
                      label={w.t('keepups.yarns', { name: nameOf(c) })}
                     
                      onPress={() => {
                        openYarns({ from: c.userId });
                        nav.switchTo('discover');
                      }}
                      testID={`yarns-${c.userId}`}
                    />
                    {/* Keep up settings (rule 40): how much, when, where, pause, and Stop keeping up with Undo inside. */}
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="settings"
                      label={w.t('keepUpSettings.settings')}
                      onPress={() => {
                        const at = keeping.findIndex((x) => x.userId === c.userId);
                        openKeepUpSettings({
                          target: 'person',
                          targetId: c.userId,
                          name: nameOf(c),
                          hide: () => setKeeping((l) => (l ?? []).filter((x) => x.userId !== c.userId)),
                          restore: () => setKeeping((l) => { const n = [...(l ?? [])]; n.splice(Math.max(0, at), 0, c); return n; }),
                        });
                      }}
                      testID={`keepup-settings-${c.userId}`}
                    />
                  </View>
                </View>
              ))}
            </>
          )}
        </View>
      </Section>

      {keeping === null ? null : (
        <Section>
          <Soon icon="lock" words={withYou !== null ? w.t('keepups.withYou', { n: String(withYou) }) : w.t('keepups.withYouFew')} testID="keepups-with-you" />
        </Section>
      )}
    </Page>
  );
}
