/**
 * Discover's sections, part two (MVP2, owner 2026-12-16): YuhMeet, YuhInterests, YuhMissions and YuhSpotlight
 * (registers/meet.v1.json). Nobody is shown in YuhMeet until they choose to be; nothing is counted or ranked for others;
 * missions have no streaks and no country rankings; YuhSpotlight plays only what creators said yes to.
 */
import { online } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { coreKinId } from '@yuhshi/registers/kin';
import { meet } from '@yuhshi/registers/meet';
import { control, space } from '@yuhshi/tokens';
import type { WordKey } from '@yuhshi/i18n';
import { Banner, Button, Card, Check, Choice, Flag, handleText, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { AdSlot } from '../components/AdSlot';
import { useApp } from '../context';
import { ReportSheet } from '../components/Report';
import { Padded, Page, Section } from '../components/Chrome';
import { languageOptions, placeOptions } from '../lists';
import { requestCreate, requestWatch } from '../viewer-bus';
import { kinChosen, KinGroupPage, kinName, kinProposed, openKin, takeKinProposed, type KinGroup } from './Kin';
import { meetFilterAsked, takeMeetFilter } from '../world-bus';
import { useTaken } from '../use-taken';
import type { Navigate } from './Shell';

type Person = { userId: string; displayName: string | null; username: string | null; country: string | null; languages: string[]; interests: string[]; intro: string | null };
type MeetSettings = { visible: boolean; interests: string[]; intro: string };

const ANY = 'any';
const interestLabel = (w: ReturnType<typeof useApp>['w'], id: string) => w.t(`interest.${id}` as WordKey);

function Loading({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  const { w } = useApp();
  return error ? (
    <Padded>
      <Banner tone="warning" icon="offline" message={w.t('common.somethingWrong')} action={{ label: w.t('storage.retry'), onPress: onRetry }} />
    </Padded>
  ) : (
    <View style={{ paddingVertical: space.md }}>
      <Skeleton shape="list" />
    </View>
  );
}

function useMeetSettings() {
  const { session } = useApp();
  const [settings, setSettings] = useState<MeetSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    void session.api.get<MeetSettings>('/v1/me/meet').then((r) => (r.ok ? setSettings({ visible: r.data.visible, interests: r.data.interests, intro: r.data.intro }) : setFailed(true)));
  }, [session]);
  useEffect(load, [load]);
  return { settings, load, failed };
}

/** YuhMeet: your own switch and profile first, then the people who chose to be shown, filtered your way. */
export function YuhMeet({ nav }: { nav: Navigate }) {
  const { w, session, snap, country: here } = useApp();
  const { settings } = useMeetSettings();
  // From a country page or YuhLingo, YuhMeet opens already filtered (MVP2).
  const start = useTaken(meetFilterAsked, takeMeetFilter);
  const [country, setCountry] = useState<string>(start.country ?? ANY);
  const [language, setLanguage] = useState<string>(start.language ?? ANY);
  const [interest, setInterest] = useState<string>(start.interest ?? ANY);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState(false);
  const [asked, setAsked] = useState<Record<string, 'asked' | 'full'>>({});
  const [reporting, setReporting] = useState<Person | null>(null);
  const mine = snap.me?.country ?? here;

  const load = useCallback(() => {
    setError(false);
    setPeople(null);
    const q = [country !== ANY ? `country=${country}` : '', language !== ANY ? `language=${language}` : '', interest !== ANY ? `interest=${interest}` : ''].filter(Boolean).join('&');
    void session.api.get<{ people: Person[] }>(`/v1/meet${q ? `?${q}` : ''}`).then((r) => (r.ok ? setPeople(r.data.people) : setError(true)));
  }, [session, country, language, interest]);
  useEffect(load, [load]);

  async function ask(p: Person) {
    const ok = await session.queue('exchange.requested', newId('exchange'), { matching: 'yuhmeet', to: p.userId, length: 'classic' }, 'essential');
    setAsked((old) => ({ ...old, [p.userId]: ok ? 'asked' : 'full' }));
  }

  return (
    <Page testID="meet">
      <Section>
        <Row
          icon="friends"
          title={w.t('meet.yourProfile')}
          detail={settings === null ? undefined : settings.visible ? w.t('meet.shown') : w.t('meet.notShown')}
          onPress={() => nav.open('discover.meet-profile')}
          testID="meet-profile"
        />
      </Section>

      <Section title={w.t('meet.filters')}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <Choice first={[ANY]}
              label={w.t('meet.country')}
              value={country}
              onChange={setCountry}
              options={[{ value: ANY, label: w.t('meet.anyCountry') }, ...placeOptions(w, w.lang)]}
              layout="menu"
              search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }}
              flush
              testID="meet-country"
            />
            <Choice first={[ANY]}
              label={w.t('meet.language')}
              value={language}
              onChange={setLanguage}
              options={[{ value: ANY, label: w.t('meet.anyLanguage') }, ...languageOptions(w.lang)]}
              layout="menu"
              search={{ label: w.t('language.search'), empty: (query) => w.t('language.noResults', { query }) }}
              flush
              testID="meet-language"
            />
            <Choice first={[ANY]}
              label={w.t('meet.interest')}
              value={interest}
              onChange={setInterest}
              options={[{ value: ANY, label: w.t('meet.anyInterest') }, ...meet.interests.map((i) => ({ value: i.id, label: interestLabel(w, i.id) }))]}
              layout="menu"
              flush
              testID="meet-interest"
            />
          </View>
        </Padded>
      </Section>

      {people === null ? (
        <Loading error={error} onRetry={load} />
      ) : people.length === 0 ? (
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="meet-none">{w.t('meet.none')}</Text>
        </Padded>
      ) : (
        <Padded>
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            {people.map((p) => {
              const name = p.displayName ?? (p.username ? handleText(p.username) : w.t('video.someone'));
              const shared = settings ? p.interests.filter((i) => settings.interests.includes(i)) : [];
              const state = asked[p.userId];
              return (
                <Card key={p.userId} testID={`meet-${p.userId}`}>
                  <View style={{ gap: space.xs }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      {p.country ? <Flag code={p.country} /> : null}
                      <Text variant="heading.card" style={{ flexShrink: 1 }}>{name}</Text>
                    </View>
                    <Text variant="body.secondary" tone="secondary">{[p.username ? handleText(p.username) : null, p.country ? w.country(p.country) : null].filter(Boolean).join(' · ')}</Text>
                    {p.intro ? <Text variant="body.primary">{p.intro}</Text> : null}
                    {p.interests.length ? <Text variant="meta.footnote" tone="secondary">{p.interests.map((i) => interestLabel(w, i)).join(' · ')}</Text> : null}
                    {shared.length ? <Text variant="meta.footnote" tone="secondary" testID={`meet-shared-${p.userId}`}>{w.t('meet.shared', { list: shared.map((i) => interestLabel(w, i)).join(', ') })}</Text> : null}
                    {state === 'asked' ? (
                      <Banner tone="success" icon="check" message={w.t('meet.asked')} testID={`meet-asked-${p.userId}`} />
                    ) : state === 'full' ? (
                      <Banner tone="error" icon="storage" message={w.t('yuhshi.full')} />
                    ) : p.country && mine && p.country !== mine ? (
                      <View style={{ alignSelf: 'flex-start' }}>
                        <Button icon="exchange" label={w.t('meet.ask')} needs={[online(w, snap.connection === 'offline')]} onPress={() => void ask(p)} testID={`meet-ask-${p.userId}`} />
                      </View>
                    ) : null}
                    {/* Report (and Block, on by default in the form) for anyone shown here (MVP2 safety). */}
                    <View style={{ alignSelf: 'flex-start' }}>
                      <Button size="sm" variant="secondary" icon="report" label={w.t('video.report')} accessibilityLabel={`${w.t('video.report')} ${name}`} onPress={() => setReporting(p)} testID={`meet-report-${p.userId}`} />
                    </View>
                  </View>
                </Card>
              );
            })}
          </View>
        </Padded>
      )}
      {reporting ? (
        <ReportSheet
          nav={nav}
          open
          onClose={() => {
            setReporting(null);
            load();
          }}
          about={{ from: { kind: 'meet', id: reporting.userId }, only: { userId: reporting.userId, username: reporting.username, name: reporting.displayName ?? (reporting.username ? handleText(reporting.username) : w.t('video.someone')) } }}
          testID="meet-report-sheet"
        />
      ) : null}
    </Page>
  );
}

/** Your YuhMeet profile: shown or not, your interests and a short intro. Off until you choose. */
export function MeetProfile({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { settings, load, failed } = useMeetSettings();
  const [draft, setDraft] = useState<MeetSettings | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (settings && !draft) setDraft(settings);
  }, [settings, draft]);
  if (!draft) return <Page testID="meet-settings"><Loading error={failed} onRetry={load} /></Page>;
  const full = draft.interests.length >= meet.meet.interestsMax;

  async function save() {
    setBusy(true);
    const r = await session.api.put('/v1/me/meet', { visible: draft!.visible, interests: draft!.interests, intro: draft!.intro });
    setBusy(false);
    setNotice(r.ok ? { tone: 'success', text: w.t('meet.saved') } : { tone: 'error', text: r.message ?? w.t('common.somethingWrong') });
  }

  return (
    <Page testID="meet-settings">
      <Padded>
        <View style={{ gap: space.lg, paddingVertical: space.md }}>
          {snap.me && !snap.me.ageChecked ? (
            <Banner tone="info" icon="safety" message={w.t('meet.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="meet-age" />
          ) : null}
          {notice ? <Banner tone={notice.tone} icon={notice.tone === 'success' ? 'check' : 'storage'} message={notice.text} testID="meet-notice" /> : null}
          <Check
            label={w.t('meet.showMe')}
            hint={w.t('meet.showMeHint')}
            checked={draft.visible}
            onChange={(v) => setDraft({ ...draft, visible: v })}
            flush
            testID="meet-visible"
          />
          <View style={{ gap: space.xs }}>
            <Text variant={control.label}>{w.t('meet.interests')}</Text>
            <Text variant={control.hint} tone="secondary">{w.t('meet.interestsHint', { n: meet.meet.interestsMax })}</Text>
            {meet.interests.map((i) => {
              const on = draft.interests.includes(i.id);
              return (
                <Check
                  key={i.id}
                  label={interestLabel(w, i.id)}
                  checked={on}
                  onChange={(v) => {
                    if (v && full) return;
                    setDraft({ ...draft, interests: v ? [...draft.interests, i.id] : draft.interests.filter((x) => x !== i.id) });
                  }}
                  flush
                  testID={`meet-interest-${i.id}`}
                />
              );
            })}
          </View>
          <TextField
            label={w.t('meet.intro')}
            hint={w.t('meet.introHint')}
            value={draft.intro}
            maxLength={meet.meet.introMax}
            counter
            multiline
            onChangeText={(intro) => setDraft({ ...draft, intro })}
            testID="meet-intro"
          />
          <View style={{ alignSelf: 'flex-start' }}>
            <Button label={w.t('meet.save')} loading={busy} needs={[online(w, snap.connection === 'offline')]} onPress={() => void save()} testID="meet-save" />
          </View>
        </View>
      </Padded>
    </Page>
  );
}

/** YuhInterests: each interest plays the videos on its YuhTopics, and finds people who share it in YuhMeet. */
/**
 * YuhInterests opens YuhKin (owner 2026-12-16: "Discover › YuhInterests"): one worldwide group per interest, then the
 * groups members proposed and YuhShi approved, and your own proposals with their answers.
 */
export function YuhInterests({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [groups, setGroups] = useState<KinGroup[] | null>(null);
  const [mine, setMine] = useState<{ id: string; interest: string; name: string | null; state: string; reason: string | null }[]>([]);
  const sent = useTaken(() => kinProposed, takeKinProposed);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    void session.api.get<{ groups: KinGroup[] }>('/v1/kin').then((r) => {
      setFailed(!r.ok);
      if (r.ok) setGroups(r.data.groups);
    });
    void session.api.get<{ proposals: typeof mine }>('/v1/kin/proposals/mine').then((r) => r.ok && setMine(r.data.proposals));
  }, [session]);
  useEffect(load, [load]);
  const joined = new Set((groups ?? []).filter((g) => g.joined).map((g) => g.id));
  const others = (groups ?? []).filter((g) => !g.core);
  return (
    <Page testID="interests">
      <Padded>
        <View style={{ gap: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t('interests.intro')}</Text>
          {sent ? <Banner tone="success" icon="check" message={w.t('kin.proposed')} testID="kin-proposed" /> : null}
        </View>
      </Padded>
      <Section title={w.t('kin.groupsTitle')}>
        {meet.interests.map((i) => (
          <Row
            key={i.id}
            icon="friends"
            title={interestLabel(w, i.id)}
            detail={joined.has(coreKinId(i.id)) ? w.t('kin.member') : i.topics.join(' · ')}
            onPress={() => openKin(nav, coreKinId(i.id))}
            testID={`interest-${i.id}`}
          />
        ))}
      </Section>
      {failed ? <Padded><Banner tone="info" icon="offline" message={w.t('kin.moreNoLoad')} action={{ label: w.t('age.tryAgain'), onPress: load }} testID="kin-more-problem" /></Padded> : null}
      {others.length ? (
        <Section title={w.t('kin.moreTitle')}>
          {others.map((g) => (
            <Row key={g.id} icon="friends" title={kinName(w, g)} detail={`${interestLabel(w, g.interest)}${g.joined ? ` · ${w.t('kin.member')}` : ''}`} onPress={() => openKin(nav, g.id)} testID={`kin-group-${g.id}`} />
          ))}
        </Section>
      ) : null}
      <Section>
        <Row icon="add" title={w.t('kin.propose')} detail={w.t('kin.proposeHint')} onPress={() => nav.open('discover.kin-propose')} testID="kin-propose" />
        {mine.map((p) => (
          <Row key={p.id} icon="pending" title={kinName(w, { core: false, interest: p.interest, name: p.name })} detail={p.state === 'declined' && p.reason ? `${w.t('kin.state.declined')} · ${p.reason}` : w.t(`kin.state.${p.state}` as WordKey)} testID={`kin-mine-${p.id}`} />
        ))}
        <Row icon="friends" title={w.t('interests.people')} onPress={() => nav.open('discover.meet')} testID="interests-people" />
      </Section>
    </Page>
  );
}

/** One group; opened by its address with none chosen, the groups to choose from. */
export function YuhKin({ nav }: { nav: Navigate }) {
  return kinChosen() ? <KinGroupPage nav={nav} /> : <YuhInterests nav={nav} />;
}

/** YuhMissions: one shared list, in Discover and World. Take part on the mission's YuhTopic; see what others shared. */
export function YuhMissions({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  return (
    <Page testID="missions">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('missions.intro')}</Text>
      </Padded>
      <Section>
        <Row icon="mission" title={w.t('quilt.title')} detail={w.t('quilt.short')} onPress={() => nav.open('discover.quilt')} testID="open-quilt" />
        <Row icon="sound" title={w.t('voices.title')} detail={w.t('voices.short')} onPress={() => nav.open('discover.voices')} testID="open-voices" />
      </Section>
      <Padded>
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {/* A sponsored mission, when there is one: it says "Ad" and who pays (registers/ads.v1.json). */}
          <AdSlot nav={nav} place="missions" />
          {meet.missions.list.map((m) => (
            <Card key={m.id} testID={`mission-${m.id}`}>
              <View style={{ gap: space.xs }}>
                <Text variant="heading.card">{w.t(`mission.${m.id}` as WordKey)}</Text>
                <Text variant="body.primary">{w.t(`mission.${m.id}.what` as WordKey)}</Text>
                <Text variant="meta.footnote" tone="secondary">{m.ways.map((x) => w.t(`missions.way.${x}` as WordKey)).join(' · ')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.xs }}>
                  <Button icon="add" label={w.t('missions.takePart')} onPress={() => requestCreate('glints', m.topic)} testID={`mission-take-${m.id}`} />
                  <Button
                    variant="secondary"
                    icon="play"
                    label={w.t('missions.see')}
                    onPress={() => {
                      requestWatch({ kind: 'topic', topics: [m.topic] });
                      nav.switchTo('discover');
                    }}
                    testID={`mission-see-${m.id}`}
                  />
                </View>
              </View>
            </Card>
          ))}
        </View>
      </Padded>
    </Page>
  );
}

/** YuhSpotlight: what the community found meaningful, only with each creator's yes; never paid, ranked or counted. */
export function YuhSpotlight({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    void session.api.get<{ available: boolean }>('/v1/spotlight').then((r) => (r.ok ? setAvailable(r.data.available) : setError(true)));
  }, [session]);
  useEffect(load, [load]);
  return (
    <Page testID="spotlight">
      <Padded>
        <View style={{ gap: space.md, paddingVertical: space.md }}>
          <Text variant="body.primary">{w.t('spotlight.intro')}</Text>
          {available === null ? (
            <Loading error={error} onRetry={load} />
          ) : available ? (
            <View style={{ alignSelf: 'flex-start' }}>
              <Button size="sm"
                icon="play"
                label={w.t('spotlight.play')}
                onPress={() => {
                  requestWatch({ kind: 'spotlight' });
                  nav.switchTo('discover');
                }}
                testID="spotlight-play"
              />
            </View>
          ) : (
            <Text variant="body.secondary" tone="secondary" testID="spotlight-none">{w.t('spotlight.none')}</Text>
          )}
        </View>
      </Padded>
    </Page>
  );
}
