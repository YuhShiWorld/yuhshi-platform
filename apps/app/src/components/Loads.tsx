/**
 * A part of YuhShi that is loaded when it is first opened. Without internet, or when a newer YuhShi came out meanwhile, it
 * may not be there: then its place says so with Try again, and everything round it goes on (registers/notice.v1.json
 * install.offline). `sheet`: something a tap opened over the page. `quiet`: something nobody asked for just now.
 */
import { Component, Suspense, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { iconSize, space } from '@yuhshi/tokens';
import { Button, Icon, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { Padded, Page } from './Chrome';

/** What browsers and the app say when a part can't be loaded; any other fault is not ours to hide. */
export const isLoadFault = (e: unknown): boolean => /loading (module|chunk|css chunk)|dynamically imported module|importing a module script|asyncrequire/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));

class Catch extends Component<{ children: ReactNode; instead: ReactNode; of?: string | undefined }, { fault: unknown; of?: string | undefined }> {
  override state = { fault: null as unknown, of: this.props.of };
  /** Another screen in the same place starts afresh. */
  static getDerivedStateFromProps(p: { of?: string | undefined }, s: { of?: string | undefined }) {
    return p.of === s.of ? null : { fault: null, of: p.of };
  }
  static getDerivedStateFromError(fault: unknown) {
    return { fault };
  }
  override render() {
    if (this.state.fault === null) return this.props.children;
    if (!isLoadFault(this.state.fault)) throw this.state.fault;
    return this.props.instead;
  }
}
const again = () => {
  if (Platform.OS === 'web') window.location.reload();
};

function Words() {
  const { w, snap } = useApp();
  const { colors } = useTheme();
  const offline = snap.connection === 'offline';
  return (
    <View style={{ gap: space.md, alignItems: 'center' }} testID="not-here">
      <Icon name="offline" size={iconSize.lg} color={colors.text.secondary} />
      <Text variant="body.primary" style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">{w.t(offline ? 'notHere.offline' : 'notHere.online')}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
        <Button variant="secondary" label={w.t('common.tryAgain')} onPress={again} testID="not-here-again" />
      </View>
    </View>
  );
}
function InSheet() {
  const { w } = useApp();
  const [open, setOpen] = useState(true);
  return open ? <AppSheet open title={w.t('notHere.title')} onClose={() => setOpen(false)} testID="not-here-sheet"><Words /></AppSheet> : null;
}

export function Loads({ children, fallback = null, as = 'page', of }: { children: ReactNode; /** Which screen this is, where one place shows several. */ of?: string; fallback?: ReactNode; as?: 'page' | 'sheet' | 'quiet' }) {
  const instead = as === 'quiet' ? null : as === 'sheet' ? <InSheet /> : <Page><Padded><View style={{ paddingVertical: space.giant }}><Words /></View></Padded></Page>;
  return <Catch instead={instead} of={of}><Suspense fallback={fallback}>{children}</Suspense></Catch>;
}
