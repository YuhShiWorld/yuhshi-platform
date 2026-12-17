/**
 * Discover's sections (MVP2, owner 2026-12-16: "Build all of this"): YuhExchanges, YuhInvites and YuhConnect, reached
 * from the section pills beside Drops · Glints. Each shows only real things: an empty part says what fills it, and
 * nothing is ranked or counted for others.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Flag, handleText, Row, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { ExchangeCard, useExchanges, type ExchangeView } from './Yuhshi';
import type { Navigate } from './Shell';

/** The five parts of YuhExchanges (MVP2 4.3), in order. */
export type ExchangeArea = 'waiting' | 'active' | 'pending' | 'completed' | 'history';
export const EXCHANGE_AREAS: readonly ExchangeArea[] = ['waiting', 'active', 'pending', 'completed', 'history'];

/**
 * Where an exchange belongs: Waiting for You when it is your turn or someone asked you; Active while it runs; Pending
 * while it looks for someone or waits for the other person; Completed when it finished; History when it ended early,
 * ran out of time or can no longer happen.
 */
export function exchangeArea(x: ExchangeView): ExchangeArea {
  if (x.next !== null || (x.role === 'invited' && (x.status === 'asked' || x.status === 'active'))) return 'waiting';
  if (x.status === 'active') return 'active';
  if (x.status === 'matching' || x.status === 'asked') return 'pending';
  if (x.status === 'completed') return 'completed';
  return 'history';
}

/** Invitations still waiting for an answer: someone asked you directly. */
export function invitesOf(list: ExchangeView[]): ExchangeView[] {
  return list.filter((x) => x.role === 'invited' && x.status === 'asked');
}

function Loading({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  const { w } = useApp();
  return error ? (
    <Padded>
      <View style={{ paddingVertical: space.md }}>
        <Banner tone="warning" icon="offline" message={w.t('common.somethingWrong')} action={{ label: w.t('storage.retry'), onPress: onRetry }} />
      </View>
    </Padded>
  ) : (
    <View style={{ paddingVertical: space.md }}>
      <Skeleton shape="list" />
    </View>
  );
}

function Empty({ text, testID }: { text: string; testID: string }) {
  return (
    <Padded>
      <View style={{ paddingVertical: space.md }}>
        <Text variant="body.secondary" tone="secondary" testID={testID}>{text}</Text>
      </View>
    </Padded>
  );
}

/** YuhExchanges: every exchange in its part, with Start an Exchange first. */
export function YuhExchanges({ nav }: { nav: Navigate }) {
  const { w, snap } = useApp();
  const { list, error, load } = useExchanges();
  return (
    <Page testID="exchanges">
      {snap.connection === 'offline' ? (
        <Padded>
          <Banner tone="info" icon="offline" message={w.t('yuhshi.offline')} />
        </Padded>
      ) : null}
      <Padded>
        <View style={{ gap: space.xs }}>
          <Text variant="body.secondary" tone="secondary">{w.t('exchanges.intro')}</Text>
          <View style={{ alignSelf: 'flex-start' }}>
            <Button size="sm" icon="exchange" label={w.t('exchanges.start')} onPress={() => nav.open('discover.exchange')} testID="exchanges-start" />
          </View>
        </View>
      </Padded>
      {list === null ? (
        <Loading error={error} onRetry={() => void load()} />
      ) : list.length === 0 ? (
        <Empty text={w.t('yuhshi.none')} testID="exchanges-none" />
      ) : (
        EXCHANGE_AREAS.map((area) => {
          const here = list.filter((x) => exchangeArea(x) === area);
          if (!here.length) return null;
          return (
            <Section key={area} title={w.t(`exchanges.area.${area}`)} flat>
              <Padded>
                <View style={{ gap: space.md, paddingVertical: space.md }} testID={`exchanges-${area}`}>
                  {here.map((x) => (
                    <ExchangeCard key={x.id} x={x} nav={nav} />
                  ))}
                </View>
              </Padded>
            </Section>
          );
        })
      )}
    </Page>
  );
}

/** YuhInvites: exchanges someone asked you to, with their profile and wishes on the card before you answer. */
export function YuhInvites({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const { list, error, load } = useExchanges();
  const invites = list ? invitesOf(list) : null;
  return (
    <Page testID="invites">
      {invites === null ? (
        <Loading error={error} onRetry={() => void load()} />
      ) : invites.length === 0 ? (
        <Empty text={w.t('invites.none')} testID="invites-none" />
      ) : (
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {invites.map((x) => (
              <ExchangeCard key={x.id} x={x} nav={nav} />
            ))}
          </View>
        </Padded>
      )}
    </Page>
  );
}

type Friend = { userId: string; displayName: string | null; username: string | null; country: string | null };

/** YuhConnect: the people you both chose to stay connected with. Never from finishing an exchange alone. */
export function YuhConnect({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [error, setError] = useState(false);
  const load = () => {
    setError(false);
    void session.api.get<{ friends: Friend[] }>('/v1/friends').then((r) => (r.ok ? setFriends(r.data.friends) : setError(true)));
  };
  useEffect(load, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Page testID="connect">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('connect.intro')}</Text>
      </Padded>
      {friends === null ? (
        <Loading error={error} onRetry={load} />
      ) : friends.length === 0 ? (
        <Empty text={w.t('connect.none')} testID="connect-none" />
      ) : (
        <Section flat>
          {friends.map((f) => {
            const name = f.displayName ?? (f.username ? handleText(f.username) : w.t('video.someone'));
            return (
              <Row
                key={f.userId}
                leading={f.country ? <Flag code={f.country} /> : undefined}
                icon={f.country ? undefined : 'friends'}
                title={name}
                detail={[f.username ? handleText(f.username) : null, f.country ? w.country(f.country) : null].filter(Boolean).join(' · ')}
                onPress={() => nav.open('discover.exchange')}
                testID={`connect-${f.userId}`}
              />
            );
          })}
        </Section>
      )}
    </Page>
  );
}
