/**
 * Storage in Settings: what YuhShi keeps on this device against the storage register's budgets (lighter
 * on Lite), and every change still waiting, with its honest status and, when needed, why and what to do.
 */
import { useEffect, useState } from 'react';
import { Linking, Platform as RNPlatform, View } from 'react-native';
import { href, ORIGIN } from '@yuhshi/registers';
import { borderWidth, radius, space } from '@yuhshi/tokens';
import type { WordKey } from '@yuhshi/i18n';
import { budgetFor, type StorageName, type Table } from '@yuhshi/sync';
import { Banner, Button, Row, SyncStatus, Text, useTheme, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

const PARTS: Array<{ table: Table; name: StorageName; label: WordKey }> = [
  { table: 'outbox', name: 'yuhshi.db:outbox', label: 'storage.outbox' },
  { table: 'drafts', name: 'yuhshi.db:drafts', label: 'storage.drafts' },
  { table: 'media', name: 'yuh_media', label: 'storage.media' },
  { table: 'data', name: 'yuhshi.db:data', label: 'storage.data' },
];

function Meter({ used, budget, label }: { used: number; budget: number; label: string }) {
  const { colors } = useTheme();
  const share = Math.min(1, used / budget);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
      style={{ height: space.sm, borderRadius: radius.full, backgroundColor: colors.background.secondary, borderWidth: borderWidth.hairline, borderColor: colors.border.control, overflow: 'hidden' }}
    >
      <View style={{ width: `${Math.max(share * 100, used ? 2 : 0)}%`, height: '100%', backgroundColor: share > 0.9 ? colors.state.warning.fill : colors.brand.fill }} />
    </View>
  );
}

export function Storage({ nav }: { nav: Navigate }) {
  const { edge } = useSpacing();
  const { w, session, snap, lite, clearSettings } = useApp();
  const [used, setUsed] = useState<Record<string, number> | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const cookiesUrl = `${ORIGIN}${href('cookies')}`;

  useEffect(() => {
    let live = true;
    void (async () => {
      const out = await session.usage();
      if (live && out) setUsed(out);
    })();
    return () => {
      live = false;
    };
  }, [session, snap.outbox]);

  const items = snap.outbox.items;
  return (
    <Page testID="storage">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('storage.hint')}</Text>
        {snap.storageTemporary ? <Banner tone="warning" icon="storage" message={w.t('storage.temporary')} testID="storage-temporary" /> : null}
      </Padded>

      <Section title={w.t('storage.waiting')}>
        {items.length === 0 ? (
          <Padded>
            <View style={{ paddingVertical: space.md }}>
              <SyncStatus state="delivered" label={w.t('storage.nothingWaiting')} />
            </View>
          </Padded>
        ) : (
          items.map((op) => (
            <View key={op.opId} testID={`waiting-${op.opId}`}>
              <View style={{ paddingHorizontal: edge, paddingTop: space.md, gap: space.xs }}>
                <Text variant="body.primary">{w.t('storage.change', { date: w.date(op.occurredAt, { dateStyle: 'medium', timeStyle: 'short' }) })}</Text>
                <SyncStatus state={op.state} label={w.t(`sync.state.${op.state}` as WordKey)} />
                {op.state === 'failed' ? (
                  <Text variant="body.secondary" tone="secondary">{w.t('storage.retrying')}</Text>
                ) : op.message ? (
                  // The reason YuhShi gave, so the person knows what to do before trying again.
                  <Text variant="body.secondary" tone="secondary">{op.message}</Text>
                ) : null}
              </View>
              {op.state === 'needs-attention' || op.state === 'failed' ? (
                <Padded>
                  {confirm === op.opId ? (
                    <View style={{ gap: space.sm, paddingVertical: space.sm }}>
                      <Text variant="body.secondary">{w.t('storage.discardConfirm')}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                        <Button size="sm" variant="destructive" label={w.t('storage.discard')} onPress={() => void session.discard(op.opId).then(() => setConfirm(null))} />
                        <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setConfirm(null)} />
                      </View>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingVertical: space.sm }}>
                      <Button size="sm" variant="secondary" label={w.t('storage.retry')} onPress={() => void session.retry(op.opId)} />
                      <Button size="sm" variant="ghost" label={w.t('storage.discard')} onPress={() => setConfirm(op.opId)} />
                    </View>
                  )}
                </Padded>
              ) : null}
            </View>
          ))
        )}
      </Section>

      <Section title={w.t('storage.title')} hint={lite ? w.t('storage.liteNote') : undefined}>
        {PARTS.map((p) => {
          const budget = budgetFor(p.name, lite);
          const n = used?.[p.table] ?? 0;
          const words = w.t('storage.used', { used: w.size(n), budget: w.size(budget) });
          return (
            <View key={p.table} style={{ paddingHorizontal: edge, paddingVertical: space.md, gap: space.sm }} testID={`storage-${p.table}`}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm }}>
                <Text variant="body.primary">{w.t(p.label)}</Text>
                <Text variant="body.secondary" tone="secondary">{words}</Text>
              </View>
              <Meter used={n} budget={budget} label={`${w.t(p.label)}: ${words}`} />
            </View>
          );
        })}
        <Padded>
          <Text variant="meta.footnote" tone="secondary">{w.t('storage.mediaRule')}</Text>
        </Padded>
      </Section>

      {/* A memory card frees space on small Android phones (Cookies Framework, Lite). Android moves the app itself. */}
      {RNPlatform.OS === 'android' ? (
        <Section title={w.t('storage.cardTitle')}>
          <Padded>
            <Text variant="body.secondary" tone="secondary">{w.t('storage.cardHint')}</Text>
            <Button label={w.t('storage.cardOpen')} variant="secondary" onPress={() => void Linking.openSettings()} testID="storage-card" />
          </Padded>
        </Section>
      ) : null}

      {/* Privacy choices live here in the apps, so there is one place, not two (Cookies Framework section 6). */}
      <Section title={w.t('storage.choicesTitle')}>
        <Padded>
          <View style={{ gap: space.lg, paddingTop: space.md }}>
            {notice ? <Banner tone="success" icon="check" message={notice} testID="storage-notice" /> : null}
            <View style={{ gap: space.xs }}>
              <Text variant="body.secondary" tone="secondary">{w.t('storage.clearSpaceHint')}</Text>
              <Button
                variant="secondary"
                label={w.t('storage.clearSpace')}
                onPress={() =>
                  void session.clearSpace().then((freed) => {
                    setNotice(w.t('storage.clearSpaceDone', { size: w.size(freed) }));
                    return session.refresh();
                  })
                }
                testID="clear-space"
              />
            </View>
            <View style={{ gap: space.xs }}>
              <Text variant="body.secondary" tone="secondary">{w.t('storage.clearSettingsHint')}</Text>
              {confirm === 'settings' ? (
                <View style={{ gap: space.sm }}>
                  <Text variant="body.secondary">{w.t('storage.clearSettingsConfirm')}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                    <Button
                      variant="destructive"
                      label={w.t('storage.clearSettings')}
                      onPress={() => {
                        clearSettings();
                        setConfirm(null);
                        setNotice(w.t('storage.clearSettingsDone'));
                      }}
                      testID="confirm-clear-settings"
                    />
                    <Button variant="ghost" label={w.t('common.cancel')} onPress={() => setConfirm(null)} />
                  </View>
                </View>
              ) : (
                <Button variant="secondary" label={w.t('storage.clearSettings')} onPress={() => setConfirm('settings')} testID="clear-settings" />
              )}
            </View>
          </View>
        </Padded>
        <Row icon="storage" title={w.t('here.kept')} detail={w.t('here.one')} onPress={() => nav.open('settings.this-device')} testID="storage-this-device" />
      </Section>

      <Section title={w.t('storage.packs')}>
        <Padded>
          <Text variant="body.secondary" tone="secondary">{w.t('storage.noPacks')}</Text>
        </Padded>
      </Section>

      <Section title={w.t('storage.optional')}>
        <Padded>
          <Text variant="body.secondary" tone="secondary">{w.t('storage.noOptional')}</Text>
        </Padded>
        <Row
          icon="storage"
          title={w.t('storage.cookiesLink')}
          {...(RNPlatform.OS === 'web' ? ({ href: cookiesUrl } as object) : {})}
          onPress={() => {
            if (RNPlatform.OS === 'web') window.open(cookiesUrl, '_blank', 'noopener');
            else void Linking.openURL(cookiesUrl);
          }}
          testID="cookies-link"
        />
      </Section>
    </Page>
  );
}
