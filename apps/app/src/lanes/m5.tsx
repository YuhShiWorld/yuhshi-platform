/** The app screens of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Plans = lazy(() => import('../screens/Plans').then((m) => ({ default: m.Plans })));
const YuhCart = lazy(() => import('../components/YuhCart').then((m) => ({ default: m.YuhCart })));
const Receipts = lazy(() => import('../screens/Receipts').then((m) => ({ default: m.Receipts })));

const KeptFiles = lazy(() => import('../screens/KeptFiles').then((m) => ({ default: m.KeptFiles })));
const GiftPass = lazy(() => import('../screens/GiftPass').then((m) => ({ default: m.GiftPass })));
const Certificates = lazy(() => import('../screens/Certificates').then((m) => ({ default: m.Certificates })));
const Paying = lazy(() => import('../screens/Paying').then((m) => ({ default: m.Paying })));

const GettingPaid = lazy(() => import('../screens/GettingPaid').then((m) => ({ default: m.GettingPaid })));

const Gifts = lazy(() => import('../screens/Gifts').then((m) => ({ default: m.Gifts })));

const GiftCircles = lazy(() => import('../screens/GiftCircles').then((m) => ({ default: m.GiftCircles })));
const GiftCircle = lazy(() => import('../screens/GiftCircle').then((m) => ({ default: m.GiftCircle })));
const GiftAlbum = lazy(() => import('../screens/GiftAlbum').then((m) => ({ default: m.GiftAlbum })));

const Business = lazy(() => import('../screens/Business').then((m) => ({ default: m.Business })));
const Ads = lazy(() => import('../screens/Ads').then((m) => ({ default: m.Ads })));
const CampaignHome = lazy(() => import('../screens/Campaign').then((m) => ({ default: m.CampaignHome })));
const CampaignBrief = lazy(() => import('../screens/CampaignBrief').then((m) => ({ default: m.CampaignBrief })));
const CampaignPlace = lazy(() => import('../screens/CampaignPlace').then((m) => ({ default: m.CampaignPlace })));
const CampaignBrand = lazy(() => import('../screens/CampaignBrand').then((m) => ({ default: m.CampaignBrand })));
const CampaignCreators = lazy(() => import('../screens/CampaignBrand').then((m) => ({ default: m.CampaignCreators })));
const CampaignEdit = lazy(() => import('../screens/CampaignEdit').then((m) => ({ default: m.CampaignEdit })));
const AdsMine = lazy(() => import('../screens/AdsMine').then((m) => ({ default: m.AdsMine })));
const AdEdit = lazy(() => import('../screens/AdEdit').then((m) => ({ default: m.AdEdit })));
const BusinessTeam = lazy(() => import('../screens/BusinessTeam').then((m) => ({ default: m.BusinessTeam })));
const Insights = lazy(() => import('../screens/Insights').then((m) => ({ default: m.Insights })));
const InsightsReport = lazy(() => import('../screens/InsightsReport').then((m) => ({ default: m.InsightsReport })));
const InsightsResults = lazy(() => import('../screens/InsightsReport').then((m) => ({ default: m.InsightsResults })));
const InsightsTrends = lazy(() => import('../screens/InsightsReport').then((m) => ({ default: m.InsightsTrends })));
const SurveyEdit = lazy(() => import('../screens/SurveyEdit').then((m) => ({ default: m.SurveyEdit })));
const Talent = lazy(() => import('../screens/Talent').then((m) => ({ default: m.Talent })));
const TalentEdit = lazy(() => import('../screens/TalentEdit').then((m) => ({ default: m.TalentEdit })));
const TalentAnswers = lazy(() => import('../screens/TalentAnswers').then((m) => ({ default: m.TalentAnswers })));
const Projects = lazy(() => import('../screens/Projects').then((m) => ({ default: m.Projects })));
const ProjectOne = lazy(() => import('../screens/Projects').then((m) => ({ default: m.ProjectOne })));
const Portfolio = lazy(() => import('../screens/Portfolio').then((m) => ({ default: m.Portfolio })));
const PortfolioHome = lazy(() => import('../screens/PortfolioEdit').then((m) => ({ default: m.PortfolioHome })));
const PieceEdit = lazy(() => import('../screens/PortfolioEdit').then((m) => ({ default: m.PieceEdit })));
const TutoringHome = lazy(() => import('../screens/Tutoring').then((m) => ({ default: m.TutoringHome })));
const TutorPage = lazy(() => import('../screens/Tutoring').then((m) => ({ default: m.TutorPage })));
const TutorLesson = lazy(() => import('../screens/Tutoring').then((m) => ({ default: m.TutorLesson })));
const OfferEdit = lazy(() => import('../screens/TutoringEdit').then((m) => ({ default: m.OfferEdit })));
const TutorWeek = lazy(() => import('../screens/TutoringEdit').then((m) => ({ default: m.TutorWeek })));
const Opportunities = lazy(() => import('../screens/Opportunities').then((m) => ({ default: m.Opportunities })));
const SurveyHome = lazy(() => import('../screens/Survey').then((m) => ({ default: m.SurveyHome })));
const SurveyOne = lazy(() => import('../screens/Survey').then((m) => ({ default: m.SurveyOne })));

const Shop = lazy(() => import('../screens/Shop').then((m) => ({ default: m.Shop })));
const ShopEdit = lazy(() => import('../screens/ShopEdit').then((m) => ({ default: m.ShopEdit })));

const DevelopersHome = lazy(() => import('../screens/Developers').then((m) => ({ default: m.DevelopersHome })));
const PartnersHome = lazy(() => import('../screens/Partners').then((m) => ({ default: m.PartnersHome })));

export const m5: LaneScreens = {
  'dev.home': { title: 'dev.title', show: (nav) => <DevelopersHome nav={nav} /> },
  'partners.home': { title: 'partners.title', show: (nav) => <PartnersHome nav={nav} /> },
  'learn.tutoring': { title: 'tutor.word', show: (nav) => <TutoringHome nav={nav} /> },
  'learn.tutor': { title: 'tutor.pageTitle', show: (nav) => <TutorPage nav={nav} /> },
  'learn.tutor-lesson': { title: 'tutor.lessonTitle', show: (nav) => <TutorLesson nav={nav} /> },
  'learn.tutor-edit': { title: 'tutor.editTitle', show: (nav) => <OfferEdit nav={nav} /> },
  'learn.tutor-week': { title: 'tutor.week', show: (nav) => <TutorWeek nav={nav} /> },
  'discover.shop': { title: 'shop.word', show: (nav) => <Shop nav={nav} /> },
  'discover.shop-edit': { title: 'shop.yours', show: (nav) => <ShopEdit nav={nav} /> },
  'ads.home': { title: 'ads.title', show: (nav) => <Ads nav={nav} /> },
  'ads.edit': { title: 'ads.one', show: (nav) => <AdEdit nav={nav} /> },
  'ads.mine': { title: 'ads.mineTitle', show: (nav) => <AdsMine nav={nav} /> },
  'campaign.home': { title: 'camp.title', show: (nav) => <CampaignHome nav={nav} /> },
  'campaign.brief': { title: 'camp.e.brief', show: (nav) => <CampaignBrief nav={nav} /> },
  'campaign.place': { title: 'camp.col.campaign', show: (nav) => <CampaignPlace nav={nav} /> },
  'campaign.brand': { title: 'camp.yourBriefs', show: (nav) => <CampaignBrand nav={nav} /> },
  'campaign.creators': { title: 'camp.e.brief', show: (nav) => <CampaignCreators nav={nav} /> },
  'campaign.edit': { title: 'camp.e.brief', show: (nav) => <CampaignEdit nav={nav} /> },
  'insights.home': { title: 'ins.title', show: (nav) => <Insights nav={nav} /> },
  'insights.report': { title: 'ins.aReport', show: (nav) => <InsightsReport nav={nav} /> },
  'insights.results': { title: 'ins.results', show: (nav) => <InsightsResults nav={nav} /> },
  'insights.edit': { title: 'ins.aSurvey', show: (nav) => <SurveyEdit nav={nav} /> },
  'insights.trends': { title: 'ins.trendsTitle', show: (nav) => <InsightsTrends nav={nav} /> },
  'profile.portfolio': { title: 'pf.title', show: (nav) => <PortfolioHome nav={nav} /> },
  'profile.piece': { title: 'pf.pieceTitle', show: (nav) => <PieceEdit nav={nav} /> },
  'discover.portfolio': { title: 'pf.one', show: (nav) => <Portfolio nav={nav} /> },
  'opportunity.home': { title: 'opp.title', show: (nav) => <Opportunities nav={nav} /> },
  'survey.home': { title: 'sur.title', show: (nav) => <SurveyHome nav={nav} /> },
  'survey.one': { title: 'sur.title', show: (nav) => <SurveyOne nav={nav} /> },
  'business.home': { title: 'biz.title', show: (nav) => <Business nav={nav} /> },
  'business.talent': { title: 'talent.title', show: (nav) => <Talent nav={nav} /> },
  'business.project': { title: 'talent.one', show: (nav) => <TalentEdit nav={nav} /> },
  'business.answers': { title: 'talent.answers', show: (nav) => <TalentAnswers nav={nav} /> },
  'business.test': { title: 'tst.one', show: (nav) => <SurveyEdit nav={nav} kind="test" /> },
  'discover.projects': { title: 'talent.projects', show: (nav) => <Projects nav={nav} /> },
  'discover.project': { title: 'talent.one', show: (nav) => <ProjectOne nav={nav} /> },
  'business.team': { title: 'biz.team', show: (nav) => <BusinessTeam nav={nav} /> },
  'profile.cart': { title: 'cart.title', show: (nav) => <YuhCart nav={nav} /> },
  'profile.receipts': { title: 'receipts.title', show: (nav) => <Receipts nav={nav} /> },
  'profile.kept': { title: 'kept.title', show: (nav) => <KeptFiles nav={nav} /> },
  'profile.gift-pass': { title: 'giftPass.title', show: () => <GiftPass /> },
  'profile.paying': { title: 'paying.title', show: () => <Paying /> },
  'profile.getting-paid': { title: 'payouts.title', show: (nav) => <GettingPaid nav={nav} /> },
  'profile.gifts': { title: 'giftShop.title', show: (nav) => <Gifts nav={nav} /> },
  'profile.certificates': { title: 'cert.title', show: () => <Certificates /> },
  'profile.gift-circles': { title: 'circle.title', show: (nav) => <GiftCircles nav={nav} /> },
  'profile.gift-circle': { title: 'circle.oneTitle', show: (nav) => <GiftCircle nav={nav} /> },
  'profile.gift-album': { title: 'album.title', show: () => <GiftAlbum /> },
  'profile.plans': { title: 'plans.title', show: (nav) => <Plans nav={nav} /> },
};
