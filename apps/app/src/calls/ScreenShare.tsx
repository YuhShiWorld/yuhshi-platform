/**
 * The words round showing a screen in a call (calls/screen-share.ts): why first, then the browser's own picker; while
 * it is on, one quiet line with Stop for you and a line for everyone else.
 */
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, PassThroughPill, PassThroughTile, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';

/** The tile in the call's tools: Show screen, or Stop showing while it is on. */
export function ScreenTile({ sharing, onPress }: { sharing: boolean; onPress: () => void }) {
  const { w } = useApp();
  return <PassThroughTile icon="show-screen" label={w.t(sharing ? 'call.screen.stop' : 'call.screen.show')} accessibilityLabel={w.t(sharing ? 'call.screen.stopLabel' : 'call.screen.showLabel')} onPress={onPress} compactIcon testID="call-screen" />;
}

/** Why first (registers/permissions.v1.json: YuhShi says why before the browser asks), then the browser's picker. */
export function ScreenSheet({ open, who, onClose, onGo }: { open: boolean; /** Who will see it: a name, or "everyone in the call". */ who: string; onClose: () => void; onGo: () => void }) {
  const { w } = useApp();
  return (
    <AppSheet open={open} title={w.t('call.screen.title')} onClose={onClose} testID="call-screen-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.primary">{w.t('call.screen.why', { who })}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('call.screen.kept')}</Text>
        <Button
          fullWidth
          icon="show-screen"
          label={w.t('call.screen.choose')}
          onPress={() => {
            onClose();
            onGo();
          }}
          testID="call-screen-go"
        />
      </View>
    </AppSheet>
  );
}

/** One line over the call while a screen is shown: yours with Stop, or whose it is. */
export function ScreenLine({ mine, names, onStop }: { mine: boolean; names: string[]; onStop: () => void }) {
  const { w } = useApp();
  if (!mine && !names.length) return null;
  const words = mine ? w.t('call.screen.yours') : names.length === 1 ? w.t('call.screen.theirs', { name: names[0]! }) : w.t('call.screen.someone');
  return (
    // One row where it fits; at large text Stop goes under the words rather than squeezing them.
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: space.sm, alignSelf: 'stretch' }} testID="call-screen-line">
      <PassThroughPill icon="show-screen" label={words} testID="call-screen-words" />
      {mine ? <PassThroughPill icon="close" label={w.t('call.screen.stop')} accessibilityLabel={w.t('call.screen.stopLabel')} onPress={onStop} bold testID="call-screen-stop" /> : null}
    </View>
  );
}
