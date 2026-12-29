/**
 * What yuhshi.com says about the services for businesses and for people who earn with them (session M5, 2026-12-25). Every
 * number comes from the register or the price list that the app and the server use, so a page can never promise something else.
 */
import { creatorShares, ecosystemPrices } from '@yuhshi/contracts';
import { billing } from '@yuhshi/registers/billing';
import { business } from '@yuhshi/registers/business';
import { campaign } from '@yuhshi/registers/campaign';
import { insights } from '@yuhshi/registers/insights';
import { portfolios as P } from '@yuhshi/registers/portfolios';
import { explore } from '@yuhshi/registers/explore';
import { tutoring } from '@yuhshi/registers/tutoring';
import { talent } from '@yuhshi/registers/talent';
import { welcomeCircle } from '@yuhshi/registers/welcome-circle';

import { peopleServices, type PeopleServiceId } from './services-people';

export type ServiceId = PeopleServiceId | 'yuhmpay' | 'yuhbusiness' | 'yuhcampaign' | 'yuhinsights' | 'talent-research' | 'yuhsurvey' | 'yuhopportunity' | 'projects' | 'portfolios' | 'tutoring' | 'welcome-circle';
export type ServicePage = {
  title: string; lead: string;
  cards: ReadonlyArray<{ title: string; big?: string; words: string; points: readonly string[] }>;
  /** The door into the app, at a screen it really has. */
  door?: { to: string; label: string; note: string };
  parts: ReadonlyArray<{ title: string; points: readonly string[] }>;
  /** Pages of yuhshi.com that belong beside it. */
  beside: ReadonlyArray<{ page: string; label: string }>;
};

const usd = (cents: number) => new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const work = Object.values(creatorShares.work);
const KEEPS = `${Math.round(Math.min(...work) * 100)}% to ${Math.round(Math.max(...work) * 100)}%`;
const FEE = ecosystemPrices.insights;
const APP = 'https://app.yuhshi.com';
const S = insights.survey;
const T = insights.taking;

export const services: Record<ServiceId, ServicePage> = {
  ...peopleServices,
  yuhmpay: {
    title: 'YuhMPay',
    lead: 'How paying works on YuhShi: one checkout for everything, and what the button says is what you pay.',
    cards: [
      { title: 'When you buy', words: 'Prices are in the money of the country on your account, with any tax already in them.', points: ['You see the whole price before you pay', 'Pay for several things at once with YuhCart', 'Your card or bank details go only to a licensed payment partner, never to YuhShi'] },
      { title: 'When something renews', big: 'Off until you switch it on', words: 'A plan or a monthly app ends on its day unless you say otherwise.', points: [`We tell you ${billing.renewals.tellDaysBefore.monthly} days before a month renews and ${billing.renewals.tellDaysBefore.yearly} days before a year does`, 'One tap stops it, and you keep what you paid for until its last day'] },
      { title: 'When you sell', words: 'The partner holds the money until the buyer has received what they bought. Then it is yours to send to yourself.', points: ['You see your share before you set a price', `Send it from ${usd(billing.payouts.minimumUsd * 100)}, to a bank account or mobile money in your own name`, 'Any fee of the partner is shown first'] },
    ],
    door: { to: `${APP}/profile/wallet`, label: 'Open YuhWallet', note: 'Paying opens country by country. The app says when it is open in yours.' },
    parts: [
      { title: 'Your receipts', points: ['Every payment has one, by email and in YuhWallet.', `You can show a receipt to someone, for example your employer. The address says what was paid for, never your name, and ends after ${billing.receipts.link.days} days or when you stop it.`] },
      { title: 'When something goes wrong', points: ['If you didn’t get what you paid for, ask for your money back in the order. If you and the seller can’t agree, a person at YuhShi decides.', 'Money comes back the way you paid, in the same currency and the same amount.'] },
      { title: 'What never happens', points: ['Nobody from YuhShi asks for your card number, PIN or password, in a message or a call.', 'YuhShi doesn’t hold your money or keep your card number. Licensed partners do the paying.', 'Nothing is ticked for you, and no countdown hurries you.'] },
    ],
    beside: [{ page: 'compare-plans', label: 'Prices' }, { page: 'yuhmarket', label: 'YuhMarket' }, { page: 'yuhsafe', label: 'Staying safe' }],
  },
  yuhbusiness: {
    title: 'YuhBusiness',
    lead: 'One place on YuhShi for people who work together: a shop, a school, a museum, an agency, a charity. Making a business is free.',
    cards: [
      { title: 'Be found', words: 'YuhAds shows what you do beside things people already look at.', points: ['Chosen by place, country, language and topic, never by who someone is', 'A person or a check looks at every ad first'] },
      { title: 'Get work done', words: 'Find people whose services were checked, or pay creators to show what you make.', points: ['Projects are free to post', 'Money is held until the work is done'] },
      { title: 'Know how it goes', words: 'YuhInsights shows what you sell and to where.', points: ['Ask people with a survey', 'See what is rising on YuhShi'] },
      { title: 'One plan for the team', words: 'With YuhOrg every seat has the features of YuhPass Max.', points: ['Add and take away seats as you grow', 'One pool of live hours for everyone'] },
    ],
    door: { to: `${APP}/profile/business`, label: 'Open YuhBusiness', note: 'For adults with a YuhShi account.' },
    parts: [
      { title: 'Your team', points: ['Everyone says yes themselves before they are in, and can leave at any time.', 'There is one owner. Admins look after the team, its name and its words.', `One person can own up to ${business.limits.ownedMax} businesses.`] },
      { title: 'What stays private', points: ['A business never sees its people’s messages, calls, orders, plans or payments.', 'People in the team never see what the plan costs, or the owner’s orders.', 'Everyone keeps their own account and everything in it.'] },
    ],
    beside: [{ page: 'yuhorg', label: 'YuhOrg prices' }, { page: 'talent-research', label: 'Finding talent and user tests' }, { page: 'yuhcampaign', label: 'YuhCampaign' }, { page: 'yuhinsights', label: 'YuhInsights' }],
  },
  yuhcampaign: {
    title: 'YuhCampaign',
    lead: 'Businesses say what they would like made. Creators apply. Whoever is chosen is paid, and everyone who watches can see that it was paid for.',
    cards: [
      { title: 'For businesses', big: `${ecosystemPrices.campaign.brandFeePercent}% on top of what you pay creators`, words: 'You set what one creator is paid, and see the whole cost before you send it.', points: [`From ${usd(campaign.pay.minCents)} to ${usd(campaign.pay.maxCents)} for each creator`, `Choose from 1 to ${campaign.places.max} creators`, 'See the videos before everyone else does'] },
      { title: 'For creators', big: `You receive ${KEEPS} of the pay`, words: 'Your share depends on your YuhPass. The page shows the exact amount before you apply.', points: ['Applying is free', 'Your own idea, in your own words', 'You can stop at any time before the videos are public'] },
    ],
    door: { to: `${APP}/profile/campaigns`, label: 'Open YuhCampaign', note: 'Businesses write their briefs in YuhBusiness.' },
    parts: [
      { title: 'How it goes', points: ['A person at YuhShi reads every brief before creators see it.', 'The business pays when it chooses someone. A licensed partner holds the money.', `The business looks at the videos within ${campaign.answerDays} days, and may ask for the changes the brief allows.`, 'The creator posts, the business accepts, and the creator is paid. If something goes wrong, a person decides.'] },
      { title: 'Always said openly', points: ['Every video says “Paid partnership” with the business’s name, for as long as it is on YuhShi and in every copy that is saved.', 'Nobody pays for likes, views, reviews or people to keep up with.', 'Nobody is asked to say something they don’t think.', 'A business sees a creator’s videos, never their numbers.'] },
    ],
    beside: [{ page: 'yuhbusiness', label: 'YuhBusiness' }, { page: 'yuhopportunity', label: 'YuhOpportunity' }, { page: 'yuhads', label: 'Every ad on YuhShi' }],
  },
  yuhinsights: {
    title: 'YuhInsights',
    lead: 'What a business sells and to where, never to whom.',
    cards: [
      { title: 'Your numbers', big: 'Free', words: 'Visitors, orders and countries, over 7, 30 or 90 days or dates you choose.', points: ['Keep a report and choose who in your team may open it', 'Take it with you as a file'] },
      { title: 'Surveys and user tests', big: `From ${usd(FEE.participantPerHour.minimum)} an hour to each person`, words: 'They receive all of it. The fee comes on top.', points: [`${FEE.feePercent.company}% for companies`, `${FEE.feePercent.nonProfit}% for registered charities and universities`, 'You see the whole price before you pay'] },
      { title: 'What is rising', big: `${usd(FEE.trendsMonthly)} a month`, words: 'Topics, things to buy and events that more people turn to, country by country.', points: ['Included in YuhOrg Business', 'An order and a direction, never a number'] },
    ],
    door: { to: `${APP}/profile/business/insights`, label: 'Open YuhInsights', note: 'Your sales are yours alone until you share a report.' },
    parts: [
      { title: 'What you never see', points: [`Anything about fewer than ${insights.few} people, or about one person.`, 'Who visited, who bought, or what someone has in their cart.', 'Messages, calls, or anything people do elsewhere on YuhShi.'] },
      { title: 'Asking people', points: ['A person at YuhShi reads every survey before it opens.', 'Nobody is asked who they are, where they live or how to reach them.', `Up to ${S.questionsMax} questions and ${S.minutesMax} minutes. Money for places nobody filled comes back by itself.`] },
    ],
    beside: [{ page: 'yuhbusiness', label: 'YuhBusiness' }, { page: 'talent-research', label: 'User tests' }, { page: 'yuhsurvey', label: 'For people who answer' }],
  },
  'talent-research': {
    title: 'Finding talent and user tests',
    lead: 'Two ways to work with people from all over the world: ask someone to make something for you, or ask them to try what you made.',
    cards: [
      { title: 'Projects', big: 'Free to post', words: 'Say what you need done, in which languages, by when, and what you have set aside for it.', points: ['Only people whose service on YuhWork was checked can answer', `Up to ${talent.project.people.max} people for one project`, 'Ask the ones you like for a quote, and go on in YuhWork'] },
      { title: 'User tests', big: `From ${usd(FEE.participantPerHour.minimum)} an hour to each person`, words: 'People try your page or your pictures and say how each task went.', points: [`Up to ${insights.test.tasksMax} tasks, and questions beside them`, `Results from ${S.people.min} people on, in totals and in their own words`, `${FEE.feePercent.company}% on top for companies, ${FEE.feePercent.nonProfit}% for registered charities and universities`] },
    ],
    door: { to: `${APP}/profile/business/talent`, label: 'Start in YuhBusiness', note: 'A person at YuhShi reads every project and every test before it opens.' },
    parts: [
      { title: 'Fair to everyone who answers', points: ['It is for pieces of work with a price, not for jobs with an employer.', 'Nobody is chosen by age, gender, country, looks or belief.', 'Nobody is asked for a CV, a photo or a free sample.', 'Nobody is ranked or suggested, and there is no list of people to search. You see only those who answered you, in the order they came.'] },
      { title: 'What a test never does', points: ['It never records someone’s screen, voice or face.', 'It never asks people to sign in, pay, install something or say who they are.', 'You never learn who took part.'] },
    ],
    beside: [{ page: 'yuhbusiness', label: 'YuhBusiness' }, { page: 'yuhwork', label: 'Services on YuhWork' }, { page: 'projects', label: 'For people who answer projects' }, { page: 'yuhsurvey', label: 'For people who take tests' }],
  },
  yuhsurvey: {
    title: 'YuhSurvey',
    lead: 'Businesses ask, you choose what to answer, and you are paid for your time. They never learn who you are.',
    cards: [
      { title: 'You know first', words: 'Who asks, what for, how long it takes and what it pays, all before you start.', points: ['Stop whenever you like', `Up to ${T.perDay} in a day`] },
      { title: 'You receive all of it', big: `At least ${usd(FEE.participantPerHour.minimum)} for each hour`, words: 'YuhShi’s fee is paid by the business, never taken from you.', points: [`Paid ${T.looksDays} days after you sent your answers`, 'To your own bank account or mobile money, where payments are open'] },
      { title: 'Your answers stay yours', words: `The business sees totals from ${insights.few} people on, never your name.`, points: ['Delete your answers at any time', 'What you were paid stays yours'] },
    ],
    door: { to: `${APP}/profile/surveys`, label: 'See surveys in YuhShi', note: 'For adults who have checked their age. There isn’t always one for you.' },
    parts: [
      { title: 'If an answer is turned down', points: ['Only a person at YuhShi can do that, and always with a reason.', `You have ${T.appealDays} days to say it was a mistake. Someone else then looks at it.`] },
      { title: 'Never asked', points: ['Who or where you are, or how to reach you.', 'Your health, your beliefs or your love life.', 'To sign in somewhere, pay or install something.'] },
    ],
    beside: [{ page: 'yuhopportunity', label: 'YuhOpportunity' }, { page: 'yuhinsights', label: 'For businesses who ask' }],
  },
  yuhopportunity: {
    title: 'YuhOpportunity',
    lead: 'Paid work, learning, events and things to do together, all on one page. Each one says what it is before anything else.',
    cards: [
      { title: 'Paid work', words: 'Projects from businesses, and videos they would like made.', points: ['You see what it pays before you answer', 'Money is held until the work is done'] },
      { title: 'Paid for your time', words: 'Surveys to answer and new pages to try.', points: ['You know how long it takes and what it pays'] },
      { title: 'Learning and events', words: 'YuhShi Courses and YuhEvents from people around the world.', points: ['Each says whether it is free or what it costs'] },
      { title: 'Together', words: 'Small missions people everywhere take part in.', points: ['For the joy of it, not paid'] },
    ],
    door: { to: `${APP}/profile/opportunities`, label: 'Open YuhOpportunity', note: 'What you choose there stays on your own device.' },
    parts: [
      { title: 'What fits you, and why', points: ['Say what you would like to do or learn. That comes first, and each line says why it is there.', 'It uses your choices, the services you offer and the languages in your profile. Never your messages, calls, purchases or where you are.', 'You can switch it off, and leave out what isn’t for you.'] },
      { title: 'Never here', points: ['A promise of what you could earn.', 'Places that someone paid for.', 'Unpaid work for a business.', 'How many others answered.'] },
    ],
    beside: [{ page: 'projects', label: 'Projects' }, { page: 'yuhsurvey', label: 'YuhSurvey' }, { page: 'yuhcampaign', label: 'YuhCampaign' }, { page: 'courses', label: 'YuhShi Course' }, { page: 'yuhevents', label: 'YuhEvents' }],
  },
  tutoring: {
    title: 'YuhShi Tutor',
    lead: 'Tutoring for two, live on YuhShi. You learn from someone who knows it, or teach what you know, at a time that suits you both.',
    cards: [
      { title: 'Learn', words: 'A language, maths, a dish, a song. You see when a tutor is free on your own clock, and say what you would like to learn.', points: ['Some lessons, and some first lessons, are free', 'Choose another time if yours no longer suits you'] },
      { title: 'Teach', big: `You keep ${Math.round(creatorShares.market.learnThroughYuhshi * 100)}%`, words: `You choose what you teach, your hours and your price, free or from ${usd(tutoring.paid.minCents)} to ${usd(tutoring.paid.maxCents)} a lesson.`, points: ['Your hours stay in your own time zone', `Lessons of ${Math.min(...tutoring.minutes)} to ${Math.max(...tutoring.minutes)} minutes`] },
      { title: 'Meet', words: 'In a room on YuhShi that only the two of you can enter.', points: ['Live captions where your device has them', 'Nothing is recorded'] },
    ],
    door: { to: `${APP}/home/lessons/tutoring`, label: 'Find a tutor', note: 'For adults who have checked their age.' },
    parts: [
      { title: 'Your money', points: ['It is held until the lesson has happened.', `You get all of it back if your tutor cancels or doesn’t come, or if you cancel at least ${explore.paid.moneyBackHoursBefore} hours before.`, 'You see the price in your own money, at the price level of your country.'] },
      { title: 'Good to know', points: ['Tutors are people like you. YuhShi doesn’t say that someone is a qualified teacher.', 'No stars and no ranking: whoever is free soonest comes first.', 'Report and Block are always one tap away.', 'Never pay or write to a tutor outside YuhShi.'] },
    ],
    beside: [{ page: 'courses', label: 'YuhShi Course' }, { page: 'certificates', label: 'Certificates' }, { page: 'yuhwork', label: 'Services on YuhWork' }],
  },
  portfolios: {
    title: 'Portfolios',
    lead: 'A page of your best work, on YuhShi. You choose every piece, and who can see it.',
    cards: [
      { title: 'Something you made', words: 'A poster, a song’s cover, a repaired chair, a lesson plan: up to six pictures, its story, and which part was yours.', points: [`Up to ${P.piecesMax} pieces, in the order you like`, 'Write it with no connection, and save it later'] },
      { title: 'Something on YuhShi', words: 'Your public videos and courses, and what you offer on YuhMarket, YuhStore and YuhWork.', points: ['One tap adds it', 'It opens in its own place'] },
      { title: 'Free', words: 'On every plan, for adults who have checked their age.', points: ['Beside your shop and your services', 'Businesses see it when you answer their project, if you let them'] },
    ],
    door: { to: `${APP}/profile/portfolio`, label: 'Make your portfolio', note: 'Only you see it until you choose who else may.' },
    parts: [
      { title: 'You decide', points: ['Only you, the people you keep up with who keep up with you, or everyone on YuhShi.', 'It is on yuhshi.com only if you turn that on. Then it has an address of its own, and search engines are asked to leave it out.', 'It never shows your country there, and never a price.', 'People you blocked, or who blocked you, never see it.'] },
      { title: 'Fair to everyone', points: ['Show your own work, and say which part was yours.', 'Ask first when someone is in a picture, or when you made it for a customer.', 'Every picture is checked. Anyone can report a piece, and a person at YuhShi decides.', 'No ratings, no counts, no list of the best.'] },
    ],
    beside: [{ page: 'yuhwork', label: 'Services on YuhWork' }, { page: 'projects', label: 'Projects' }, { page: 'yuhopportunity', label: 'YuhOpportunity' }],
  },
  projects: {
    title: 'Projects',
    lead: 'Businesses say what they need done and what they have set aside for it. You answer with a service of yours and a few words.',
    cards: [
      { title: 'Before you answer', words: 'You see the work, the languages, how many people are needed, by when, and the budget for one person.', points: ['Answering is free', `Wait for up to ${talent.answer.openAtOnce} answers at a time`] },
      { title: 'When they like your answer', words: 'They ask you for a quote, and it goes on in YuhWork like any other work.', points: ['The money is held before you start', `You receive ${KEEPS} of the price, by your YuhPass`] },
    ],
    door: { to: `${APP}/work/projects`, label: 'See projects in YuhShi', note: 'You answer with a service that was checked on YuhWork.' },
    parts: [
      { title: 'What nobody may ask', points: ['Your age, gender, country, looks or belief.', 'A CV, a photo or your papers.', 'A free sample or an unpaid test.', 'To talk or pay outside YuhShi.'] },
      { title: 'Your answer', points: ['Only that business reads it. You can take it back until they answer.', `It is deleted ${talent.keptDays} days after the project ends.`] },
    ],
    beside: [{ page: 'yuhwork', label: 'Services on YuhWork' }, { page: 'yuhopportunity', label: 'YuhOpportunity' }],
  },
  'welcome-circle': {
    title: 'Welcome circle',
    lead: 'The first day somewhere new is easier when someone says hello. The welcome circle is people on YuhShi who do.',
    cards: [
      { title: 'New on YuhShi?', words: 'Start a YuhShi and choose someone from the welcome circle.', points: ['You set the pace, and a short answer is fine', 'You are told that they are a volunteer', `If nobody can within ${welcomeCircle.newPerson.waitHours} hours, you meet someone else`] },
      { title: 'Like to welcome people?', words: 'Volunteer when it suits you. Pause or stop at any time.', points: [`After ${welcomeCircle.volunteer.needs.finished} finished YuhShis and ${welcomeCircle.volunteer.needs.days} days on YuhShi`, 'You read the rules and answer five questions about them', 'A person at YuhShi reads what you sent and answers'] },
    ],
    door: { to: `${APP}/world/welcome`, label: 'Open the welcome circle', note: 'For adults with a YuhShi account.' },
    parts: [
      { title: 'How people welcome', points: ['They never ask for private things: a surname, an address, a school, work or money.', 'They stay on YuhShi, and never ask for a phone number or another app.', 'No flirting, no selling, and no pressing anyone to believe or join something.'] },
      { title: 'Kept safe', points: ['Until a YuhShi starts, a volunteer sees only your country and your languages.', 'Report and Block are on every YuhShi. A report puts a volunteer’s welcoming on hold until a person has looked.', 'Volunteers are not paid, counted or ranked. You can say thank you, and only they see it.'] },
    ],
    beside: [{ page: 'countries', label: 'Countries and places' }],
  },
};
