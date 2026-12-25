/**
 * One cause, one line (NOTICE 96; registers/notice.v1.json cause): what isn't working, what that means, and what waits
 * because of it. It never says who or what caused it, nor when it is fixed. When it works again the same line opens the
 * same sheet, which says so.
 */
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { notice as N } from '@yuhshi/registers/notice';
import { PUBLIC_ORIGIN } from '@yuhshi/registers/links';
import { space } from '@yuhshi/tokens';
import { Button, Row, Text, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { openOutside } from '../outside';
import type { Note } from '../screens/Notifications';
import { AppSheet } from './AppSheet';

export const troubleKey = (n: Note): WordKey => (n.link.part && n.link.part in N.cause.of ? `cause.${n.link.part}${n.link.back ? (n.link.needs ? '.needs' : '.back') : ''}` : 'notifications.service-trouble') as WordKey;

export function TroubleSheet({ note, titleOf, onOpen, onClose }: { note: Note; titleOf: (n: Note) => string; onOpen: (n: Note) => void; onClose: () => void }) {
  const { w } = useApp();
  const { rowInline } = useSpacing();
  const over = !!note.link.back;
  const known = !!note.link.part && note.link.part in N.cause.of;
  const held = note.held ?? [];
  return (
    <AppSheet open title={w.t(troubleKey(note))} onClose={onClose} testID="trouble">
      <View style={{ gap: space.md, paddingBottom: space.md }}>
        {over ? <Text variant="body.primary" testID="trouble-over">{w.t('cause.over')}</Text> : (
          <>
            {known ? <Text variant="body.primary">{w.t(`cause.${note.link.part}.means` as WordKey)}</Text> : null}
            <Text variant="body.secondary" tone="secondary">{w.t('cause.nothing')}</Text>
          </>
        )}
        {!over && held.length ? (
          <View testID="trouble-held">
            <Text variant="label.control" accessibilityRole="header">{w.t('cause.held')}</Text>
            <View style={{ marginHorizontal: -rowInline }}>{held.map((n) => <Row key={n.id} title={titleOf(n)} detail={w.date(n.at, { dateStyle: 'medium', timeStyle: 'short' })} onPress={() => onOpen(n)} testID={`trouble-${n.id}`} />)}</View>
          </View>
        ) : null}
        {over ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="link" label={w.t('cause.status')} onPress={() => openOutside(`${PUBLIC_ORIGIN}${N.cause.address}`, 'page')} testID="trouble-status" /></View>}
      </View>
    </AppSheet>
  );
}
