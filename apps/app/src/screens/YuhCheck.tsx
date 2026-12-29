/**
 * YuhCheck (registers/yuhcheck.v1.json; owner, 2026-12-24): what YuhShi checks, honestly on or not running yet; a link or
 * a file someone checks themselves; and their own things that are waiting or were stopped, each leading to its place.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { checksIn, yuhcheck, type Check, type CheckId, type LinkCheck } from '@yuhshi/registers/yuhcheck';
import { menuSort } from '@yuhshi/registers/menu-order';
import { space } from '@yuhshi/tokens';
import { Banner, Button, IconTile, KeyboardGroup, Row, Skeleton, Text, TextField, type IconName } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { LinkSays } from '../components/LinkSays';
import { useApp } from '../context';
import { pickItemFile } from '../market-upload';
import { openWork } from '../work';
import type { Navigate } from './Shell';
import { needOnline, needWords } from '../needs';

type Mine = { kind: 'market' | 'work' | 'app' | 'library' | 'video' | 'picture'; id: string; name: string | null; state: 'waiting' | 'unsure' | 'stopped' };
type State = { running: Record<CheckId, boolean>; mine: Mine[] };
type FileSays = 'waiting' | 'clean' | 'harmful' | 'unsure';
const MINE_ICON: Record<Mine['kind'], IconName> = { market: 'market', work: 'edit', app: 'services', library: 'download', video: 'video', picture: 'photo' };

export function YuhCheck({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [data, setData] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Check | null>(null);
  const [last, setLast] = useState<Check>(yuhcheck.checks[0]!);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<State>('/v1/yuhcheck');
    if (r.ok) setData(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    else setFailed(true);
  }, [session]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);
  const go = (m: Mine) => (m.kind === 'work' ? openWork(nav, m.id) : nav.open(({ market: 'discover.market-selling', app: 'discover.store-making', library: 'discover.market-library', video: 'discover.mine', picture: 'profile.picture' } as const)[m.kind]));
  const name = (c: Check) => w.t(`yc.${c.id}` as WordKey);
  return (
    <Page testID="yuhcheck-page">
      <Padded><Text variant="body.secondary" tone="secondary" {...(offline ? { testID: 'yuhcheck-offline' } : {})}>{w.t(offline ? 'yc.offline' : 'yc.intro')}</Text></Padded>
      {offline ? null : failed ? <Padded><Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="yuhcheck-failed" /></Padded> : null}
      <CheckALink offline={offline} />
      <CheckAFile offline={offline} on={data?.running.files ?? (failed ? false : null)} />
      {data?.mine.length ? (
        <Section title={w.t('yc.mine')} hint={w.t('yc.mineHint')}>
          {data.mine.map((m) => <Row key={`${m.kind}-${m.id}-${m.name}`} icon={MINE_ICON[m.kind]} title={m.name ?? w.t(`yc.kind.${m.kind}` as WordKey)} detail={w.t(`yc.mine.${m.state}` as WordKey)} {...(m.state === 'stopped' ? { detailTone: 'error' as const } : {})} onPress={() => go(m)} testID={`yuhcheck-mine-${m.kind}-${m.id}`} />)}
        </Section>
      ) : null}
      {yuhcheck.groups.map((g) => (
        <Section key={g} title={w.t(`yc.group.${g}` as WordKey)}>
          {menuSort(checksIn(g), name, w.lang).map((c) => (
            <Row key={c.id} leading={<IconTile row icon={c.icon as IconName} />} title={name(c)} detail={data && !data.running[c.id] ? w.t(c.id === 'links' ? 'yc.partly' : 'yc.notYet') : w.t(`yc.${c.id}.what` as WordKey)} onPress={() => { setLast(c); setOpen(c); }} testID={`yuhcheck-${c.id}`} />
          ))}
        </Section>
      ))}
      <Padded><Text variant="meta.footnote" tone="secondary" testID="yuhcheck-promise">{w.t('yc.promise')}</Text></Padded>
      <AppSheet open={open !== null} title={name(last)} onClose={() => setOpen(null)} testID="yuhcheck-one">
        <View style={{ gap: space.md }}>
          {data && !data.running[last.id] ? <Banner tone="info" icon="pending" message={w.t(`yc.waits.${last.needs ?? 'age'}` as WordKey)} testID="yuhcheck-one-waits" /> : null}
          {([['looks', `yc.${last.id}.what`], ['finds', `yc.${last.id}.then`], ['decides', `yc.decides.${last.decides}`]] as const).map(([head, line]) => (
            <View key={head} style={{ gap: space.xxs }}>
              <Text variant="meta.footnote" tone="secondary">{w.t(`yc.${head}`)}</Text>
              <Text variant="body.secondary">{w.t(line as WordKey)}</Text>
            </View>
          ))}
        </View>
      </AppSheet>
    </Page>
  );
}

function CheckALink({ offline }: { offline: boolean }) {
  const { w, session } = useApp();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [says, setSays] = useState<LinkCheck | 'ours' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const look = async () => {
    setBusy(true);
    setProblem(null);
    setSays(null);
    const r = await session.api.post<{ ours: boolean; check: LinkCheck | null }>('/v1/yuhcheck/links', { url });
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('yc.offline') : (r.message ?? w.t('common.somethingWrong')));
    setSays(r.data.check ?? 'ours');
  };
  return (
    <Section title={w.t('yc.checkLink')}>
      <Padded>
        <KeyboardGroup>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <TextField label={w.t('yc.address')} hint={w.t('yc.addressHint')} {...(problem ? { error: problem } : {})} value={url} onChangeText={(t) => { setUrl(t); setSays(null); setProblem(null); }} onSubmitEditing={() => { if (url.trim() && !offline) void look(); }} autoCapitalize="none" autoCorrect={false} inputMode="url" maxLength={2048} testID="yuhcheck-address" />
            <Button fullWidth icon="search" label={w.t('yc.check')} needs={[needWords(w, url, { label: w.t('yc.address'), field: 'yuhcheck-address' }), needOnline(w, offline ? 'offline' : 'online')]} loading={busy} onPress={() => void look()} testID="yuhcheck-look" />
            {says === 'ours' ? <Banner tone="success" icon="check" message={w.t('yc.link.ours')} testID="yuhcheck-says-ours" /> : says ? <LinkSays check={says} testID="yuhcheck-says" /> : null}
          </View>
        </KeyboardGroup>
      </Padded>
    </Section>
  );
}

const TONE = { waiting: 'info', clean: 'success', harmful: 'error', unsure: 'warning' } as const;
const ICON = { waiting: 'pending', clean: 'check', harmful: 'block', unsure: 'idea' } as const;
function CheckAFile({ offline, on }: { offline: boolean; on: boolean | null }) {
  const { w, session } = useApp();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ id: string; name: string; says: FileSays } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  // Asked again while it is being looked at, a little less often each time.
  const [turn, setTurn] = useState(0);
  const waiting = file?.says === 'waiting' ? file.id : null;
  useEffect(() => {
    if (!waiting || offline) return;
    const t = setTimeout(() => void session.api.get<{ state: FileSays }>(`/v1/yuhcheck/files/${waiting}`).then((r) => {
      if (!live.current) return;
      if (r.ok && r.data.state !== 'waiting') setFile((f) => (f?.id === waiting ? { ...f, says: r.data.state } : f));
      else setTurn((n) => n + 1);
    }), Math.min(2000 + turn * 1000, 15_000));
    return () => clearTimeout(t);
  }, [waiting, turn, offline, session]);
  const choose = async () => {
    setProblem(null);
    const f = await pickItemFile([]).catch(() => null);
    if (!f) return;
    setFile(null);
    if (f.size > yuhcheck.own.maxBytes) return setProblem(w.t('yc.fileTooBig', { size: w.size(yuhcheck.own.maxBytes) }));
    setBusy(true);
    setTurn(0);
    const ext = /\.([a-z0-9]{1,8})$/i.exec(f.name)?.[1] ?? 'bin';
    const r = await session.api.upload<{ id: string; state: FileSays }>(`/v1/yuhcheck/files?ext=${ext}`, f.blob, 'application/octet-stream');
    if (!live.current) return;
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('yc.offline') : (r.message ?? w.t('common.somethingWrong')));
    setFile({ id: r.data.id, name: f.name, says: r.data.state });
  };
  return (
    <Section title={w.t('yc.checkFile')}>
      <Padded>
        <View style={{ gap: space.md, paddingVertical: space.md }}>
          <Text variant="body.secondary" tone="secondary">{on === false ? w.t('yc.fileNotYet') : w.t('yc.fileHint', { size: w.size(yuhcheck.own.maxBytes) })}</Text>
          {on === null && !offline ? <Skeleton shape="text" rows={1} /> : on ? <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant="secondary" icon="add" label={w.t(file ? 'yc.anotherFile' : 'yc.chooseFile')} loading={busy} onPress={() => void choose()} testID="yuhcheck-file" /> : null}
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="yuhcheck-file-problem" /> : null}
          {file ? <Banner tone={TONE[file.says]} icon={ICON[file.says]} message={`${file.name}\n${w.t(`yc.file.${file.says}` as WordKey)}`} testID={`yuhcheck-file-${file.says}`} /> : null}
        </View>
      </Padded>
    </Section>
  );
}
