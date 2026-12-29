/** The Console tabs of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import { AdsView } from '../AdsView';
import { BankClaimsView } from '../BankClaimsView';
import { CampaignsView } from '../CampaignsView';
import { CompanyPagesView } from '../CompanyPagesView';
import { ControlView } from '../ControlView';
import { PaymentsView } from '../PaymentsView';
import { PayoutsView } from '../PayoutsView';
import { PicturesView } from '../PicturesView';
import { PortfoliosView } from '../PortfoliosView';
import { ShopsView } from '../ShopsView';
import { SurveysView } from '../SurveysView';
import { TalentView } from '../TalentView';
import { SwitchesView } from '../SwitchesView';
import { YuhdevView } from '../YuhdevView';
import { YuhpartnersView } from '../YuhpartnersView';
import type { LaneTab } from './index';

export const m5: LaneTab[] = [
  { id: 'm5-pictures', label: 'Pictures', role: 'safety', area: 'Safety', show: (announce) => <PicturesView announce={announce} /> },
  { id: 'm5-ads', label: 'YuhAds', role: 'content', area: 'Content', show: (announce) => <AdsView announce={announce} /> },
  { id: 'm5-campaigns', label: 'YuhCampaign', role: 'content', area: 'Content', show: (announce) => <CampaignsView announce={announce} /> },
  { id: 'm5-company', label: 'Careers and news', role: 'blog', area: 'Content', show: (announce) => <CompanyPagesView announce={announce} /> },
  { id: 'm5-portfolios', label: 'Portfolios', role: 'content', area: 'Content', show: (announce) => <PortfoliosView announce={announce} /> },
  { id: 'm5-shops', label: 'Shops', role: 'content', area: 'Content', show: (announce) => <ShopsView announce={announce} /> },
  { id: 'm5-dev', label: 'YuhDev', role: 'content', area: 'Content', show: (announce) => <YuhdevView announce={announce} /> },
  { id: 'm5-partners', label: 'YuhPartners', role: 'content', area: 'Content', show: (announce) => <YuhpartnersView announce={announce} /> },
  { id: 'm5-surveys', label: 'YuhSurvey', role: 'content', area: 'Content', show: (announce) => <SurveysView announce={announce} /> },
  { id: 'm5-talent', label: 'Projects', role: 'content', area: 'Content', show: (announce) => <TalentView announce={announce} /> },
  { id: 'm5-claims', label: 'Bank claims', role: 'connections', area: 'Connections', show: (announce) => <BankClaimsView announce={announce} /> },
  { id: 'm5-payments', label: 'Payments', role: 'connections', area: 'Connections', show: (announce) => <PaymentsView announce={announce} /> },
  { id: 'm5-payouts', label: 'Payouts', role: 'connections', area: 'Connections', show: (announce) => <PayoutsView announce={announce} /> },
  { id: 'm5-switches', label: 'Switches', role: 'connections', area: 'Connections', show: (announce) => <SwitchesView announce={announce} /> },
  { id: 'm5-control', label: 'YuhControl', role: 'control', area: 'Control', show: (announce) => <ControlView announce={announce} /> },
];
