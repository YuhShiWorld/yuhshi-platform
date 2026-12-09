/**
 * YuhMarket from Discover (owner, 2026-12-08: "Market and search" at the top of Discover). Until YuhMarket opens it
 * says so honestly (Placeholder Framework), with Back to Discover; the tabs and categories come from
 * registers/market.v1.json when it is built.
 */
import { EmptyState } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page } from '../components/Chrome';

export function Market() {
  const { w } = useApp();
  return (
    <Page testID="market">
      <EmptyState kind="first-use" icon="market" title={w.t('market.title')} body={w.t('market.body')} testID="market-soon" />
    </Page>
  );
}
