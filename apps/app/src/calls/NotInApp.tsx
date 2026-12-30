/** A call the phone apps don't have yet (registers/calls.v1.json phoneApps): said plainly, with where it works now. */
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { Banner, Text } from '@yuhshi/ui';

export function NotInAppSheet({ onClose }: { onClose: () => void }) {
  const { w } = useApp();
  return (
    <AppSheet open title={w.t('phone.notHere')} onClose={onClose} testID="not-in-app">
      <Text variant="body.primary">{w.t('phone.notHereLine')}</Text>
    </AppSheet>
  );
}
export function NotInAppPage() {
  const { w } = useApp();
  return (
    <Page testID="not-in-app">
      <Padded><Banner tone="info" icon="video" message={`${w.t('phone.notHere')}\n${w.t('phone.notHereLine')}`} /></Padded>
    </Page>
  );
}
