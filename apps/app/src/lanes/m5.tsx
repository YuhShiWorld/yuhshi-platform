/** The app screens of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { part } from '../part';
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Plans = part('Plans.Plans', () => import('../screens/Plans').then((m) => m.Plans));
const YuhCart = part('YuhCart.YuhCart', () => import('../components/YuhCart').then((m) => m.YuhCart));
const Receipts = part('Receipts.Receipts', () => import('../screens/Receipts').then((m) => m.Receipts));

const KeptFiles = part('KeptFiles.KeptFiles', () => import('../screens/KeptFiles').then((m) => m.KeptFiles));
const GiftPass = part('GiftPass.GiftPass', () => import('../screens/GiftPass').then((m) => m.GiftPass));
const Certificates = part('Certificates.Certificates', () => import('../screens/Certificates').then((m) => m.Certificates));
const Paying = part('Paying.Paying', () => import('../screens/Paying').then((m) => m.Paying));

const GettingPaid = part('GettingPaid.GettingPaid', () => import('../screens/GettingPaid').then((m) => m.GettingPaid));

const Gifts = part('Gifts.Gifts', () => import('../screens/Gifts').then((m) => m.Gifts));

const GiftCircles = part('GiftCircles.GiftCircles', () => import('../screens/GiftCircles').then((m) => m.GiftCircles));
const GiftCircle = part('GiftCircle.GiftCircle', () => import('../screens/GiftCircle').then((m) => m.GiftCircle));
const GiftAlbum = part('GiftAlbum.GiftAlbum', () => import('../screens/GiftAlbum').then((m) => m.GiftAlbum));

const Business = part('Business.Business', () => import('../screens/Business').then((m) => m.Business));
const Ads = part('Ads.Ads', () => import('../screens/Ads').then((m) => m.Ads));
const CampaignHome = part('Campaign.CampaignHome', () => import('../screens/Campaign').then((m) => m.CampaignHome));
const CampaignBrief = part('CampaignBrief.CampaignBrief', () => import('../screens/CampaignBrief').then((m) => m.CampaignBrief));
const CampaignPlace = part('CampaignPlace.CampaignPlace', () => import('../screens/CampaignPlace').then((m) => m.CampaignPlace));
const CampaignBrand = part('CampaignBrand.CampaignBrand', () => import('../screens/CampaignBrand').then((m) => m.CampaignBrand));
const CampaignCreators = part('CampaignBrand.CampaignCreators', () => import('../screens/CampaignBrand').then((m) => m.CampaignCreators));
const CampaignEdit = part('CampaignEdit.CampaignEdit', () => import('../screens/CampaignEdit').then((m) => m.CampaignEdit));
const AdsMine = part('AdsMine.AdsMine', () => import('../screens/AdsMine').then((m) => m.AdsMine));
const AdEdit = part('AdEdit.AdEdit', () => import('../screens/AdEdit').then((m) => m.AdEdit));
const BusinessTeam = part('BusinessTeam.BusinessTeam', () => import('../screens/BusinessTeam').then((m) => m.BusinessTeam));
const Insights = part('Insights.Insights', () => import('../screens/Insights').then((m) => m.Insights));
const InsightsReport = part('InsightsReport.InsightsReport', () => import('../screens/InsightsReport').then((m) => m.InsightsReport));
const InsightsResults = part('InsightsReport.InsightsResults', () => import('../screens/InsightsReport').then((m) => m.InsightsResults));
const InsightsTrends = part('InsightsReport.InsightsTrends', () => import('../screens/InsightsReport').then((m) => m.InsightsTrends));
const SurveyEdit = part('SurveyEdit.SurveyEdit', () => import('../screens/SurveyEdit').then((m) => m.SurveyEdit));
const Talent = part('Talent.Talent', () => import('../screens/Talent').then((m) => m.Talent));
const TalentEdit = part('TalentEdit.TalentEdit', () => import('../screens/TalentEdit').then((m) => m.TalentEdit));
const TalentAnswers = part('TalentAnswers.TalentAnswers', () => import('../screens/TalentAnswers').then((m) => m.TalentAnswers));
const Projects = part('Projects.Projects', () => import('../screens/Projects').then((m) => m.Projects));
const ProjectOne = part('Projects.ProjectOne', () => import('../screens/Projects').then((m) => m.ProjectOne));
const Portfolio = part('Portfolio.Portfolio', () => import('../screens/Portfolio').then((m) => m.Portfolio));
const PortfolioHome = part('PortfolioEdit.PortfolioHome', () => import('../screens/PortfolioEdit').then((m) => m.PortfolioHome));
const PieceEdit = part('PortfolioEdit.PieceEdit', () => import('../screens/PortfolioEdit').then((m) => m.PieceEdit));
const TutoringHome = part('Tutoring.TutoringHome', () => import('../screens/Tutoring').then((m) => m.TutoringHome));
const TutorPage = part('Tutoring.TutorPage', () => import('../screens/Tutoring').then((m) => m.TutorPage));
const TutorLesson = part('Tutoring.TutorLesson', () => import('../screens/Tutoring').then((m) => m.TutorLesson));
const OfferEdit = part('TutoringEdit.OfferEdit', () => import('../screens/TutoringEdit').then((m) => m.OfferEdit));
const TutorWeek = part('TutoringEdit.TutorWeek', () => import('../screens/TutoringEdit').then((m) => m.TutorWeek));
const Opportunities = part('Opportunities.Opportunities', () => import('../screens/Opportunities').then((m) => m.Opportunities));
const SurveyHome = part('Survey.SurveyHome', () => import('../screens/Survey').then((m) => m.SurveyHome));
const SurveyOne = part('Survey.SurveyOne', () => import('../screens/Survey').then((m) => m.SurveyOne));

const Shop = part('Shop.Shop', () => import('../screens/Shop').then((m) => m.Shop));
const ShopEdit = part('ShopEdit.ShopEdit', () => import('../screens/ShopEdit').then((m) => m.ShopEdit));

const DevelopersHome = part('Developers.DevelopersHome', () => import('../screens/Developers').then((m) => m.DevelopersHome));
const PartnersHome = part('Partners.PartnersHome', () => import('../screens/Partners').then((m) => m.PartnersHome));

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
