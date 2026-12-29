/**
 * Inviting friends (registers/invites.v1.json; Master Blueprint: a blank passport with a personal note). The person
 * shares it themselves; YuhShi reads no contacts and writes to nobody. Nothing here is counted or shown to anyone else.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { earnRule } from '@yuhshi/registers/points';
import { COVERS, invites as I, type CoverId } from '@yuhshi/registers/invites';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Flag, PassportArt, Row, Skeleton, Text, TextField, pressStyle, threadHue, useReducedMotion, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { shareInvite, type Invites, type InviteView } from '../invite';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { need } from '../needs';

/** 200 YuhPoints for a friend who joined and checked their age (owner, 2026-12-24), said only while the points register gives them. */
const pointsRule = earnRule(I.points.rule);

export function InviteFriends({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [data, setData] = useState<Invites | null>(null);
  const [note, setNote] = useState('');
  const [cover, setCover] = useState<CoverId>('plain');
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ field?: string; message: string; offline?: boolean } | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<Invites>('/v1/invites');
    if (r.ok) {
      setData(r.data);
      setProblem(null);
    } else setProblem({ message: r.kind === 'offline' ? w.t('invite.offline') : (r.message ?? w.t('common.somethingWrong')), offline: true });
  }, [session, w]);
  useEffect(() => void load(), [load, snap.connection]);
  const tell = (words: string) => {
    setSaid(words);
    AccessibilityInfo.announceForAccessibility(words);
  };
  const act = async (what: string, run: () => ReturnType<typeof session.api.post<Invites>>, done: string) => {
    setBusy(what);
    setProblem(null);
    setSaid(null);
    const r = await run();
    setBusy(null);
    if (!r.ok) {
      setProblem({ ...(r.field ? { field: r.field } : {}), message: r.kind === 'offline' ? w.t('invite.offline') : (r.message ?? w.t('common.somethingWrong')) });
      return false;
    }
    setData(r.data);
    tell(done);
    return true;
  };
  const make = async () => {
    if (await act('make', () => session.api.post<Invites>('/v1/invites', { note, cover }), w.t('invite.made'))) setNote('');
  };
  const share = async (v: InviteView) => {
    const how = await shareInvite(v.link, v.note ?? w.t('invite.from', { name: snap.me?.displayName ?? w.t('invite.someone') }));
    if (how === 'copied') tell(w.t('invite.copied'));
    if (how === 'failed') setProblem({ message: w.t('links.cantCopy') });
  };
  const unchecked = Boolean(snap.me && !snap.me.ageChecked);
  const more = (data?.covers.length ?? 1) > 1;
  return (
    <Page testID="screen-profile.invite">
      <Padded>
        <Text variant="body.primary">{w.t('invite.about')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('invite.private')}</Text>
        {pointsRule.active ? <Text variant="body.secondary" tone="secondary" testID="invite-points">{w.t('invite.points', { points: w.number(pointsRule.points), n: w.number(I.points.friendsAMonth) })}</Text> : null}
        {unchecked ? <Banner tone="info" icon="safety" message={w.t('invite.age')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="invite-age" /> : null}
        {said ? <Banner tone="success" icon="check" message={said} testID="invite-said" /> : null}
        {problem && !problem.field ? <Banner tone="info" icon="offline" message={problem.message} {...(problem.offline ? { action: { label: w.t('common.tryAgain'), onPress: () => void load() } } : {})} testID="invite-problem" /> : null}
      </Padded>
      <Padded>
        <View style={{ alignItems: 'center' }}><PassportArt cover={cover} label={w.t('invite.coverSaid', { cover: w.t(`invite.cover.${cover}` as WordKey) })} /></View>
        {more ? (
          <View style={{ gap: space.sm }}>
            <Text variant="body.secondary" tone="secondary" testID="invite-thanks">{w.t('invite.coversYours')}</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel={w.t('invite.cover')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' }}>
              {(COVERS as readonly CoverId[]).filter((c) => data!.covers.includes(c)).map((c) => (
                <Pressable key={c} accessibilityRole="radio" accessibilityState={{ checked: c === cover }} aria-checked={c === cover} accessibilityLabel={w.t(`invite.cover.${c}` as WordKey)} onPress={() => setCover(c)} testID={`invite-cover-${c}`}
                  style={({ pressed }) => [{ minWidth: touchTarget.min, padding: space.xs, borderRadius: parts.card.radius, borderWidth: borderWidth.control, borderColor: c === cover ? colors.brand.fill : 'transparent', alignItems: 'center' }, pressStyle(pressed, reduced)]}>
                  <PassportArt cover={c} width={parts.passport.small / 1.4} />
                </Pressable>
              ))}
            </View>
          </View>
        ) : <Text variant="meta.footnote" tone="secondary" align="center" testID="invite-covers-later">{w.t('invite.coversLater')}</Text>}
        <TextField label={w.t('invite.note')} hint={w.t('invite.noteHint')} value={note} onChangeText={setNote} maxLength={I.note.maxChars} counter multiline error={problem?.field === 'note' ? problem.message : undefined} testID="invite-note" />
        <Button fullWidth icon="passport" label={w.t('invite.make')} needs={[{ ...need(!(unchecked), w.t('need.age')), go: { label: w.t('now.checkAge'), onPress: () => nav.open('settings.age-check') } }]} disabled={!data} loading={busy === 'make'} onPress={() => void make()} testID="invite-make" />
      </Padded>
      {!data ? (problem ? null : <Padded><Skeleton shape="list" rows={2} /></Padded>) : (
        <Section title={w.t('invite.open')}>
          {data.invites.map((v) => {
            const about = v.note ?? w.t('invite.noNote');
            return (
              <Row
                key={v.id}
                leading={<PassportArt cover={v.cover} width={36} />}
                title={about}
                detail={w.t('invite.until', { date: w.date(v.endsAt, { day: 'numeric', month: 'long' }) })}
                trailing={
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    <Button size="sm" icon="share" label={w.t('invite.share')} accessibilityLabel={w.t('invite.shareSaid', { note: about })} onPress={() => void share(v)} testID={`invite-share-${v.id}`} />
                    <Button size="sm" variant="ghost" label={w.t('invite.back')} accessibilityLabel={w.t('invite.backSaid', { note: about })} loading={busy === v.id} onPress={() => void act(v.id, () => session.api.del<Invites>(`/v1/invites/${v.id}`), w.t('invite.backDone'))} testID={`invite-back-${v.id}`} />
                  </View>
                }
                testID={`invite-${v.id}`}
              />
            );
          })}
          {!data.invites.length ? <Row icon="passport" title={w.t('invite.none')} testID="invite-none" /> : null}
        </Section>
      )}
      {data?.joined.length ? (
        <Section title={w.t('invite.joined')} hint={w.t('invite.joinedHint')}>
          {data.joined.map((p) => {
            const name = p.displayName ?? p.username ?? w.t('invite.someone');
            return <Row key={p.userId} leading={<PersonDoor person={p} inside><Avatar name={name} size={40} hue={threadHue(p.userId)} /></PersonDoor>} title={name} {...(p.username ? { detail: isolate(`@${p.username}`) } : {})} trailing={p.country ? <Flag code={p.country} size={20} /> : undefined} testID={`invite-joined-${p.userId}`} />;
          })}
        </Section>
      ) : null}
    </Page>
  );
}
