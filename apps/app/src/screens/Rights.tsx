import { CouldntLoad } from '../components/CouldntLoad';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { acceptFor, pickedOk } from '@yuhshi/registers/media';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { pickSoundFile, type ChosenSound } from '../pick-file';
import { Padded, Page, Section } from '../components/Chrome';
import { needChoice, needOnline, needTick, needWords } from '../needs';

/**
 * Register music (the copyright check's free rights registry; owner 2026-12-10, registers/rights.v1.json): anyone
 * who owns or controls the rights to a song registers it here. Only its fingerprint is kept; a legal reviewer checks it
 * before it counts, and from then on YuhShi marks it wherever it is added. The person sees their own songs and can take
 * one out at any time. Nothing here is public.
 */
type Song = { id: string; title: string; artist: string; status: 'waiting' | 'active' | 'refused'; note: string | null };
const FIELDS = ['title', 'artist', 'holder', 'contact'] as const;
type Field = (typeof FIELDS)[number];
const LABEL: Record<Field, WordKey> = { title: 'rights.songTitle', artist: 'rights.artist', holder: 'rights.holder', contact: 'rights.contact' };
const HINT: Partial<Record<Field, WordKey>> = { holder: 'rights.holderHint', contact: 'rights.contactHint' };

export function RegisterMusic() {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const offline = snap.connection === 'offline';
  const [values, setValues] = useState<Record<Field, string>>({ title: '', artist: '', holder: '', contact: '' });
  const [file, setFile] = useState<ChosenSound | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const r = await session.api.get<{ songs: Song[] }>('/v1/rights/songs');
    setFailed(!r.ok);
    if (r.ok) setSongs(r.data.songs);
  }, [session]);
  useEffect(() => {
    void load();
  }, [load]);

  async function choose() {
    const f = await pickSoundFile(acceptFor('audioFile'));
    if (f && pickedOk('audioFile', f)) setFile(f);
  }

  async function send() {
    if (!file) return;
    setProblem(null);
    setField(null);
    setBusy(true);
    const q = new URLSearchParams({ ...Object.fromEntries(FIELDS.map((k) => [k, values[k].trim()])), confirm: '1' });
    const r = await session.api.upload<{ id: string }>(`/v1/rights/songs?${q}`, file.blob, 'application/octet-stream');
    setBusy(false);
    if (!r.ok) {
      setField(r.field ?? null);
      return setProblem(r.kind === 'offline' ? w.t('rights.offline') : (r.message ?? w.t('common.somethingWrong')));
    }
    setSent(true);
    setValues({ title: '', artist: '', holder: '', contact: values.contact });
    setFile(null);
    setConfirmed(false);
    void load();
  }

  async function remove(id: string) {
    const r = await session.api.del(`/v1/rights/songs/${id}`);
    if (r.ok) setSongs((old) => (old ? old.filter((s) => s.id !== id) : old));
  }

  return (
    <Page testID="rights">
      <Padded>
        <View style={{ gap: space.lg, paddingVertical: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('rights.intro')}</Text>
          {offline ? <Banner tone="warning" icon="offline" message={w.t('rights.offline')} testID="rights-offline" /> : null}
          {sent ? <Banner tone="success" icon="check" message={w.t('rights.sent')} testID="rights-sent" /> : null}
          {FIELDS.map((k) => (
            <TextField
              key={k}
              label={w.t(LABEL[k])}
              hint={HINT[k] ? w.t(HINT[k]!) : undefined}
              error={field === k ? (problem ?? undefined) : undefined}
              value={values[k]}
              onChangeText={(v) => setValues((o) => ({ ...o, [k]: v }))}
              maxLength={200}
              {...(k === 'contact' ? { keyboardType: 'email-address' as const, autoCapitalize: 'none' as const, autoComplete: 'email' as const, inputMode: 'email' as const } : {})}
              testID={`rights-${k}`}
            />
          ))}
          <View style={{ gap: space.xs }}>
            <Button variant="secondary" icon="music" label={w.t(file ? 'rights.fileAgain' : 'rights.file')} onPress={() => void choose()} testID="rights-file" />
            <Text variant="meta.footnote" tone="secondary" testID="rights-file-hint">{file?.name ? w.t('rights.fileChosen', { name: file.name }) : w.t('rights.fileHint')}</Text>
            {field === 'data' && problem ? <Text variant="meta.footnote" color={colors.state.error.text}>{problem}</Text> : null}
          </View>
          <Check flush label={w.t('rights.confirm')} hint={w.t('rights.confirmHint')} checked={confirmed} onChange={setConfirmed} error={field === 'confirm' ? (problem ?? undefined) : undefined} testID="rights-confirm" />
          {problem && !field ? <Banner tone="warning" icon="failed" message={problem} testID="rights-problem" /> : null}
          <Button needs={[needOnline(w, offline ? 'offline' : 'online'), ...FIELDS.map((k) => needWords(w, values[k], { label: w.t(LABEL[k]), field: `rights-${k}` })), needChoice(w, file, { label: w.t('rights.file') }), needTick(w, confirmed, { label: w.t('rights.confirm'), field: 'rights-confirm' })]} fullWidth label={w.t('rights.send')} loading={busy} onPress={() => void send()} testID="rights-send" />
        </View>
      </Padded>
      <Section title={w.t('rights.mine')}>
        {songs === null ? (
          <Padded>
            {failed ? <CouldntLoad onRetry={() => void load()} testID="rights-no-load" /> : <Skeleton shape="list" rows={2} />}
          </Padded>
        ) : songs.length ? (
          songs.map((s) => (
            <Row
              key={s.id}
              icon="music"
              title={`${s.title} · ${s.artist}`}
              detail={s.status === 'refused' && s.note ? `${w.t('rights.status.refused')}: ${s.note}` : w.t(`rights.status.${s.status}` as WordKey)}
              trailing={<Button size="sm" variant="ghost" label={w.t('rights.remove')} accessibilityHint={w.t('rights.removeHint')} onPress={() => void remove(s.id)} testID={`rights-remove-${s.id}`} />}
              testID={`rights-song-${s.id}`}
            />
          ))
        ) : (
          <Padded>
            <Text variant="body.secondary" tone="secondary" testID="rights-empty">{w.t('rights.empty')}</Text>
          </Padded>
        )}
      </Section>
    </Page>
  );
}
