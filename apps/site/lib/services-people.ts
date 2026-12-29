/**
 * What yuhshi.com says about the services for everyone: meeting, the world, videos, learning, tools and staying safe
 * (2026-12-29). As in services.ts, every number comes from the register the app and the server use.
 */
import { creatorShares } from '@yuhshi/contracts';
import edits from '../../../registers/edits.v1.json';
import exchanges from '../../../registers/exchanges.v1.json';
import leave from '../../../registers/leave.v1.json';
import meeting from '../../../registers/meeting.v1.json';
import now from '../../../registers/now.v1.json';
import places from '../../../registers/places.v1.json';
import safety from '../../../registers/safety.v1.json';
import { explore } from '@yuhshi/registers/explore';
import { learn } from '@yuhshi/registers/learn';
import { video } from '@yuhshi/registers/video';
import type { ServicePage } from './services';

const APP = 'https://app.yuhshi.com';
const N = places.places.length;
const min = (id: string) => (video.formats.find((f) => f.id === id)!.maxSeconds ?? 0) / 60;
const usd = (cents: number) => `$${(cents / 100).toLocaleString('en')}`;
const pct = (share: number) => `${Math.round(share * 100)}%`;
const days = (hours: number) => hours / 24;
const E = exchanges;

export type PeopleServiceId =
  | 'exchanges' | 'passport' | 'yuhchat' | 'missions' | 'world' | 'discover' | 'phrasebook' | 'yuhsearch' | 'yuhstudio' | 'yuhwallet' | 'yuhlearn'
  | 'yuhexplore' | 'yuhassist' | 'translation' | 'yuhshi-lite' | 'kind-words' | 'yuhid' | 'age-checks' | 'report' | 'report-vulnerability';

export const peopleServices: Record<PeopleServiceId, ServicePage> = {
  exchanges: {
    title: 'A YuhShi',
    lead: 'The heart of YuhShi: you share something small from your life with one person in another country. They try it, and share something of theirs.',
    cards: [
      { title: 'Share', words: 'A word, a song, a dish, a view from your window, the way you greet people.', points: ['In words, a photo, a sound file, a drawing or sign language', 'Ideas are there if you don’t know where to start'] },
      { title: 'Try', words: 'Say the word. Cook the dish. Hum the song. Getting it wrong is part of it.', points: ['Then they do the same with something of yours', 'Translation is there when you don’t share a language'] },
      { title: 'Keep in touch, or don’t', words: 'At the end each of you says privately whether you would like to.', points: ['Only two yeses connect you', 'Nobody is told about a no'] },
    ],
    door: { to: `${APP}/yuhshi`, label: 'Start a YuhShi', note: 'For adults who have checked their age.' },
    parts: [
      { title: 'At your own pace', points: ['Nobody has to be there at the same time.', `Each of you has ${days(E.matching.turnHours)} days for a turn. If life gets in the way, it ends without blame.`, `Your words are deleted after ${E.retention.turnDays} days, unless you both choose to keep them.`] },
      { title: 'Who you meet', points: ['Someone from another country who asked for a YuhShi too, in the order people asked.', 'Never by looks, popularity or money. Nobody can pay to come first.', 'You can ask for someone who shares a language or a subject with you.'] },
      { title: 'Gently, at first', points: [`In your first ${meeting.newUntil.finished} YuhShis there is no video from people you don’t know.`, 'After that, video goes only where both of you said yes to it.', 'Photos and files are checked before the other person sees them. Report and Block are always there.'] },
    ],
    beside: [{ page: 'passport', label: 'YuhPassport' }, { page: 'welcome-circle', label: 'Welcome circle' }, { page: 'yuhsafe', label: 'Staying safe' }],
  },
  passport: {
    title: 'YuhPassport',
    lead: 'Your own memory of the people and places you have met. Only you see it.',
    cards: [
      { title: 'A stamp for each place', words: 'It comes when you have both said that a YuhShi was good, or after a call of a few minutes.', points: ['Each place has a design of its own', 'Never a flag or a border'] },
      { title: 'A map that lights up', words: 'The world drawn in dots. A place lights up when you have met someone from there.', points: ['Every place counts the same, large or small'] },
      { title: 'Moments to keep', words: 'Every finished YuhShi becomes a small drawing in the colours of you both.', points: ['Add a few words that only you can read', 'Share a card of it only when you both say yes'] },
    ],
    door: { to: `${APP}/world/passport`, label: 'Open your passport', note: 'It opens without a connection too.' },
    parts: [{ title: 'What it never does', points: ['Show how many places you still lack, or what comes next.', 'Compare you with anyone.', 'Sell a stamp or a cover.', 'Tell you why a stamp didn’t come, or tell anyone else.'] }],
    beside: [{ page: 'exchanges', label: 'A YuhShi' }, { page: 'countries', label: 'Countries and territories' }],
  },
  yuhchat: {
    title: 'YuhChat',
    lead: 'Private messages between people who keep up with each other.',
    cards: [
      { title: 'Who can write', words: 'Only someone you keep up with who keeps up with you.', points: ['Stop keeping up, and nobody can write any more', 'Block someone, and the chat is gone for both'] },
      { title: 'What you can send', words: 'Words, photos, videos, sound files, stickers and GIFs.', points: ['Translate a message with one tap', `Change your words for ${edits.words.editMinutes} minutes`, 'Take a message back for everyone within a day'] },
      { title: 'You decide what shows', words: 'Whether others see that you have read something, or that you are writing.', points: ['It works both ways: switch it off, and you don’t see theirs', 'Nobody ever sees when you were last here'] },
    ],
    door: { to: `${APP}/chat`, label: 'Open YuhChat', note: 'For adults who have checked their age.' },
    parts: [
      { title: 'How private it is', points: ['Messages are encrypted on their way and where they are kept. They are not end-to-end encrypted.', 'YuhShi’s staff read a message only after someone in the chat reports it, with a few messages around it. Every look is recorded.', 'They are never used to choose ads.'] },
      { title: 'Kept safe', points: ['Photos, videos and links are checked before you see them.', 'Phone numbers, addresses and payment details can’t be sent.', 'Report a message from its own menu.'] },
    ],
    beside: [{ page: 'kind-words', label: 'Kind Words' }, { page: 'yuhsafe', label: 'Staying safe' }],
  },
  missions: {
    title: 'Missions',
    lead: 'Small things to do and show, alone, with someone or with the whole world.',
    cards: [
      { title: 'Take part', words: 'Cook what your grandmother cooked. Show the sound of your street in the morning. Teach one word.', points: ['Post a short video on the mission’s subject', 'See how people elsewhere did the same'] },
      { title: 'Make something together', words: 'Finished missions can fill one picture that the whole world makes, patch by patch.', points: ['You choose whether your patch goes in', 'Take it out at any time'] },
    ],
    door: { to: `${APP}/discover/missions`, label: 'See the missions', note: 'A mission a business pays for says so.' },
    parts: [{ title: 'What you won’t find', points: ['Countries ranked against each other.', 'How many people took part.', 'A countdown, or a reminder that you haven’t.'] }],
    beside: [{ page: 'world', label: 'YuhWorld' }, { page: 'yuhopportunity', label: 'YuhOpportunity' }],
  },
  world: {
    title: 'YuhWorld',
    lead: 'Everything that brings people from different countries together, in one place.',
    cards: [
      { title: 'Places', words: `A page for each of ${N} countries and territories, all made with the same care.`, points: ['Languages, money and the time there', 'Days that matter to the people who live there', 'Videos of everyday life, not only landmarks'] },
      { title: 'People', words: 'Meet someone new, or find people who love what you love.', points: ['YuhMeet shows only people who chose to be shown', 'Groups for an interest, spaces for a club or a class', 'Live events you join from home'] },
      { title: 'Languages', words: 'Words from people who grew up with them.', points: ['A phrase of the day', 'A phrasebook for the first words', 'Someone to practise with'] },
    ],
    door: { to: `${APP}/world`, label: 'Open YuhWorld', note: 'Looking around needs no plan.' },
    parts: [{ title: 'Every place the same', points: ['No country is ranked, scored or put first.', 'YuhShi doesn’t say how many people come from where.', 'Customs are told by the people who keep them. What is sacred is shown only with their consent.'] }],
    beside: [{ page: 'countries', label: 'Countries and territories' }, { page: 'phrasebook', label: 'Phrasebook' }, { page: 'yuhevents', label: 'YuhEvents' }, { page: 'yuhexplore', label: 'YuhExplore' }],
  },
  discover: {
    title: 'YuhVids',
    lead: 'Every video on YuhShi, from people all over the world, watched in sets that have an end.',
    cards: [
      { title: 'Glints', words: 'Upright videos, one after the other.', points: [`Up to ${min('glints')} minutes each`, 'Swipe for the next one'] },
      { title: 'YuhVista', words: 'Wide videos in a list, each with a page of its own.', points: [`YuhSagas run up to ${min('sagas')} minutes`, 'Carry on where you stopped'] },
      { title: 'Drops', words: 'Calls that people chose to share.', points: ['Shown only when everyone in it said yes', 'Anyone can take themselves out later'] },
    ],
    door: { to: `${APP}/discover`, label: 'Watch in YuhShi', note: 'Easy on your data: choose Data Saver, or listen without the picture.' },
    parts: [
      { title: 'A calmer way to watch', points: ['No numbers under a video. Everyone sees a word or a mineral, and only its maker sees the count.', 'New voices get a fair chance, whoever they are.', 'You reach an end. Then you choose whether to go on.', 'Each video can tell you why it is shown, and you can ask for less like it.'] },
      { title: 'Made for everyone', points: ['Captions, and a translation where there is one.', 'Everything works with a keyboard and a screen reader.', 'Keep a video for when you have no connection.'] },
    ],
    beside: [{ page: 'yuhstudio', label: 'YuhStudio' }, { page: 'yuhlessons', label: 'YuhLessons' }, { page: 'yuhsafe', label: 'Staying safe' }],
  },
  phrasebook: {
    title: 'Phrasebook',
    lead: 'A few sentences that open doors, and the ones you gathered yourself.',
    cards: [
      { title: 'To begin with', words: 'Hello. Nice to meet you. Where are you from? Could you say that more slowly? Thank you. Goodbye.', points: [`In ${Object.keys(now.phrasebook.languages).length} languages so far, and more follow`, 'Hear them, where your device has a voice for it'] },
      { title: 'Your own phrases', words: 'Keep a sentence you met in a message or under a video.', points: ['Only you see them', 'They sit at the top of your phrasebook'] },
      { title: 'In a call', words: 'The same sentences are one tap away while you talk with someone.', points: ['In the language of the person you are with'] },
    ],
    door: { to: `${APP}/phrasebook`, label: 'Open the phrasebook', note: 'The first sentences work without a connection.' },
    parts: [{ title: 'Good to know', points: ['People speak in many ways. A phrase may sound different one valley further on.', 'The best way to learn one is to say it to someone.'] }],
    beside: [{ page: 'translation', label: 'Translation' }, { page: 'yuhlessons', label: 'YuhLessons' }, { page: 'world', label: 'YuhWorld' }],
  },
  yuhsearch: {
    title: 'YuhSearch',
    lead: 'One search for all of YuhShi: people, places, videos, phrases, courses, events and things to buy.',
    cards: [
      { title: 'Find things', words: 'Type the start of a word. Exact matches come first.', points: ['Nobody can pay to be higher', 'Nothing is higher because it is popular'] },
      { title: 'Find your way', words: 'Before you type, it shows every place in YuhShi, each with its name.', points: ['Ask in plain words: “Where do I change my language?”', 'It opens the setting for you'] },
    ],
    door: { to: `${APP}/home`, label: 'Search in YuhShi', note: 'The magnifying glass is at the top of every main page.' },
    parts: [{ title: 'Private by design', points: ['You see only what you are allowed to see. A private video or a hidden person never turns up.', 'You choose in Settings whether people can find you by name.', 'A blocked person never finds you, and you never find them.'] }],
    beside: [{ page: 'world', label: 'YuhWorld' }, { page: 'yuhfaq', label: 'Help centre' }],
  },
  yuhstudio: {
    title: 'YuhStudio',
    lead: 'Where every video on YuhShi is finished before anyone sees it.',
    cards: [
      { title: 'Record or upload', words: 'With the camera in YuhShi, or a video you already have.', points: [`Up to ${min('sagas')} minutes`, 'A long upload carries on after a break in the connection'] },
      { title: 'Edit', words: 'YuhEdit trims, crops, adds words, music, filters and captions.', points: ['Blur what shouldn’t be seen', 'Draw on it, or start from a template', 'On your own device, before anything is sent'] },
      { title: 'Post', words: 'Give it a title and a picture, and say who may see it.', points: ['Everyone, the people who keep up with you, or only you', 'Change your mind at any time'] },
    ],
    door: { to: `${APP}/discover/mine`, label: 'Open your videos', note: 'Posting is for adults who have checked their age.' },
    parts: [
      { title: 'Yours, and fair to others', points: ['The sound is checked for music that belongs to someone. You see which part, and can change it before you post.', 'Your numbers are for you alone.', 'Saving is allowed only if you say so. A saved copy carries your name.'] },
      { title: 'Earning', points: ['Sell what you make on YuhMarket, or your time on YuhWork.', 'Businesses can pay you for a video, and the video always says so.', 'YuhShi never pays for views or likes.'] },
    ],
    beside: [{ page: 'discover', label: 'YuhVids' }, { page: 'yuhmarket', label: 'YuhMarket' }, { page: 'yuhcampaign', label: 'YuhCampaign' }],
  },
  yuhwallet: {
    title: 'YuhWallet',
    lead: 'What you bought, what you earned and your YuhPoints, in one place.',
    cards: [
      { title: 'Your money', words: 'What you sold, what is on its way to you and what was sent.', points: ['A licensed partner holds the money, never YuhShi', 'Hide the amounts with one tap'] },
      { title: 'Your receipts', words: 'Every payment has one.', points: ['Ask for your money back from the order itself', 'Show a receipt to someone without showing your name'] },
      { title: 'YuhPoints', words: 'Thank people, or spend them inside YuhShi.', points: ['1,000 YuhPoints are worth $1', 'No streaks: a missed day costs you nothing'] },
    ],
    door: { to: `${APP}/profile/wallet`, label: 'Open YuhWallet', note: 'Paying and being paid opens country by country.' },
    parts: [{ title: 'Good to know', points: ['YuhPoints you earn by taking part are for spending only. They can’t be turned into money.', 'Nobody from YuhShi asks for your card number, PIN or password.'] }],
    beside: [{ page: 'yuhmpay', label: 'YuhMPay' }, { page: 'yuhopportunity', label: 'YuhOpportunity' }],
  },
  yuhlearn: {
    title: 'YuhLearn',
    lead: 'Learn from people who know it: a language, a dish, a craft, maths, music. Or teach what you know.',
    cards: [
      { title: 'YuhLessons', big: 'Free', words: 'Short video lessons, with questions to see what stayed with you.', points: ['Stop, and carry on later where you were', 'Captions and translations where they are ready'] },
      { title: 'YuhShi Course', big: `Free, or ${usd(learn.course.paid.minCents)} to ${usd(learn.course.paid.maxCents)}`, words: 'Lessons in order, from the first step to the last.', points: ['Watch one lesson before you buy', 'Two people at YuhShi look at a paid course before it opens'] },
      { title: 'YuhShi Tutor', words: 'One-to-one lessons, live, at a time that suits you both.', points: ['Your money is held until the lesson has happened'] },
    ],
    door: { to: `${APP}/home/lessons`, label: 'Start learning', note: 'Watching lessons needs no plan.' },
    parts: [
      { title: 'If you teach', points: [`You keep ${pct(creatorShares.market.learnThroughYuhshi)} of what a course sells for, and ${pct(creatorShares.market.learnOwnLink)} when someone comes through your own link.`, 'Only you see how many people learn with you, never who.'] },
      { title: 'Fair to everyone who learns', points: [`Only people who finished can give stars, and they show from ${learn.ratings.averageFrom} on.`, 'No streaks, no leaderboards, no public counts.', 'A certificate says what you finished. It is not a school or language qualification.'] },
    ],
    beside: [{ page: 'yuhlessons', label: 'YuhLessons' }, { page: 'courses', label: 'YuhShi Course' }, { page: 'tutoring', label: 'YuhShi Tutor' }, { page: 'certificates', label: 'Certificates' }],
  },
  yuhexplore: {
    title: 'YuhExplore',
    lead: 'Live experiences led by someone who shows you their city, craft or kitchen. You join from home.',
    cards: [
      { title: 'Small groups', big: `Up to ${explore.group.max} guests`, words: 'A walk through a market, a dish cooked together, an evening of songs.', points: [`From ${Math.min(...explore.minutes)} minutes to ${Math.max(...explore.minutes) / 60} hours`, 'Every time is shown on your own clock'] },
      { title: 'Join your way', words: 'Watch and listen, or take part.', points: ['Nobody sees or hears you until you say yes', 'Only the host knows who booked'] },
      { title: 'Host one', big: `You keep ${pct(creatorShares.explore)}`, words: 'You choose the day, the group and the price.', points: [`Free, or ${usd(explore.paid.minCents)} to ${usd(explore.paid.maxCents)} a place`, 'For any adult who has checked their age'] },
    ],
    door: { to: `${APP}/world/explore`, label: 'See experiences', note: 'Everything happens online. No travel, no tickets to a place.' },
    parts: [{ title: 'If plans change', points: [`Give up your place at least ${explore.paid.moneyBackHoursBefore} hours before, and all your money comes back.`, 'If the host cancels or doesn’t come, it comes back too.', 'You can move to another time until it starts.'] }],
    beside: [{ page: 'exhibitions', label: 'Exhibitions' }, { page: 'yuhevents', label: 'YuhEvents' }, { page: 'countries', label: 'Countries and territories' }],
  },
  yuhassist: {
    title: 'YuhAssist',
    lead: 'Ask how something works in YuhShi, in your own words. The answer is worked out on your own device.',
    cards: [
      { title: 'Ask', words: '“How do I hide my profile?” “Why can’t I pay?”', points: ['It answers from YuhShi’s own help and checked posts', 'When it doesn’t know, it says so'] },
      { title: 'Get there', words: 'It opens the right screen for you when you tap.', points: ['It never sends, changes or deletes anything by itself'] },
      { title: 'Safety first', words: 'If you or someone else may be in danger, it leads to help before anything else.', points: ['The numbers of your country, where YuhShi has checked them'] },
    ],
    door: { to: `${APP}/assist`, label: 'Ask YuhAssist', note: 'Prefer a person? YuhSupport is one tap away.' },
    parts: [{ title: 'Your questions', points: ['They don’t leave your device, and are forgotten when you close it.', 'They are never used for ads.', 'It never makes up rules, prices or dates.'] }],
    beside: [{ page: 'yuhfaq', label: 'Help centre' }, { page: 'yuhsupport', label: 'YuhSupport' }],
  },
  translation: {
    title: 'Translation',
    lead: 'Two people don’t need a language in common to meet. YuhShi translates between them, and always shows that it did.',
    cards: [
      { title: 'Read each other', words: 'Messages, comments, posts, courses and video captions in your own language.', points: ['The original is always one tap away', 'See both, side by side'] },
      { title: 'Follow a call', words: 'Live captions put what the other person says into words.', points: ['Your voice becomes words on your own phone', 'Nothing of it is kept'] },
      { title: 'Learn on the way', words: 'Tap a word to see what it means.', points: ['Culture notes explain what a dictionary can’t', 'Save a phrase for later'] },
    ],
    door: { to: `${APP}/settings/language`, label: 'Choose your languages', note: 'Languages open one after another, each when it is ready.' },
    parts: [
      { title: 'Made by machine, and said so', points: ['Every translation says that it is one. Machines make mistakes, above all with humour and names.', 'Rate a translation, or write a better one. A line that many people find wrong is translated again.', 'Nobody is judged by a translation alone. A person at YuhShi looks at the original words.'] },
      { title: 'You decide', points: ['Switch it off for a language you understand.', 'Say whether your own words may be translated, and which words stay as you wrote them.'] },
    ],
    beside: [{ page: 'phrasebook', label: 'Phrasebook' }, { page: 'exchanges', label: 'A YuhShi' }],
  },
  'yuhshi-lite': {
    title: 'YuhShi Lite',
    lead: 'All of YuhShi for simple phones, small data plans and slow connections.',
    cards: [
      { title: 'Small to start', big: 'Less than 1 MB', words: 'is all the first visit brings to your phone. The rest comes piece by piece, when you open it.', points: ['Only the language you use', 'See what each part takes, and remove it'] },
      { title: 'Easy on data', words: 'Videos start small and wait until you tap them.', points: ['See how big something is before you load it', 'Listen without the picture'] },
      { title: 'Easy on your phone', words: 'Nothing moves that doesn’t need to, and nothing is see-through.', points: ['Made for phones with little memory', 'Write without a connection, and it is sent later'] },
    ],
    door: { to: `${APP}/settings/display`, label: 'Turn on Lite', note: 'Settings › Appearance › Lite mode. Turn it off whenever you like, or use it for a day.' },
    parts: [
      { title: 'The same YuhShi', points: ['One account, the same people, the same rules and the same safety.', 'It costs nothing, and no plan is needed.', 'Some things need more than Lite brings, such as editing a video. YuhShi says so and offers the other way.'] },
      { title: 'A phone with buttons and no internet?', points: ['YuhShi has a menu you can dial, text or listen to.'] },
    ],
    beside: [{ page: 'basic-phones', label: 'Basic phones' }, { page: 'accessibility', label: 'Accessibility' }],
  },
  'kind-words': {
    title: 'Kind Words',
    lead: 'Sometimes we write faster than we think. YuhShi asks once more before words that may hurt someone go out.',
    cards: [
      { title: 'Before you send', words: 'It shows you the words, names the rule and says what happens next.', points: ['Change them, or take them back', 'It reads the whole sentence, not single words'] },
      { title: 'When you receive', words: 'Hurtful words arrive covered. You decide whether to look.', points: ['Report or block from the same place'] },
      { title: 'If it goes on', words: 'Writing in that chat pauses for a while.', points: ['Only a person at YuhShi can limit an account', 'You can always ask for another look'] },
    ],
    door: { to: `${APP}/settings/safety`, label: 'Open safety settings', note: 'It starts with English and Arabic. Each language brings its own words.' },
    parts: [
      { title: 'In private messages', points: ['The check happens on your phone. YuhShi doesn’t learn what you wrote unless someone reports it.'] },
      { title: 'What it doesn’t do', points: ['Accuse you. The same word can be a joke between friends, and it knows that it can be wrong.', 'Treat your own pain as breaking a rule. If you are struggling, it shows you where to find help.'] },
    ],
    beside: [{ page: 'yuhsafe', label: 'YuhSafe' }, { page: 'guidelines', label: 'Community Guidelines' }],
  },
  yuhid: {
    title: 'YuhID',
    lead: 'Your one YuhShi account, the same on every device.',
    cards: [
      { title: 'Sign in your way', words: 'With your email or phone, or with your fingerprint, face or screen lock.', points: ['Recovery codes for the day you lose your phone', 'See every device you are signed in on, and sign any of them out'] },
      { title: 'Two names', words: 'People see the name you choose. Your real name stays private.', points: ['It is used only where the law or a payment needs it', 'Nobody can search for it'] },
      { title: 'Use it elsewhere', words: 'Continue with YuhShi signs you in to other apps and sites.', points: ['Each one gets only what you allow', 'End it at any time'] },
    ],
    door: { to: `${APP}/settings/security`, label: 'Open sign-in settings', note: 'YuhShi never asks for your password or a code in a message.' },
    parts: [
      { title: 'It is yours', points: ['Download everything YuhShi keeps about you.', `Delete your account when you want. For ${leave.waitDays} days you can still change your mind. Then it is gone.`, `The law makes us keep payment records for longer, and serious safety reports are kept for ${leave.keeps.safetyYears} years.`] },
      { title: 'It can’t be', points: ['Shared, sold or given away.', 'Made for someone under 18.'] },
    ],
    beside: [{ page: 'age-checks', label: 'Age checks' }, { page: 'privacy-choices', label: 'Privacy choices' }, { page: 'developers-continue', label: 'Continue with YuhShi' }],
  },
  'age-checks': {
    title: 'Age checks',
    lead: 'YuhShi is for adults. Before you can meet, write to or call anyone, a check makes sure that you are one.',
    cards: [
      { title: 'How it goes', words: 'A licensed partner does the check. Depending on where you live, you can choose how.', points: ['A look at your face, which guesses your age', 'Or an official document', 'You do it once'] },
      { title: 'What it costs', big: 'Nothing', words: 'YuhShi pays for every check, on every plan.', points: ['You can look around before you do it'] },
      { title: 'What YuhShi keeps', words: 'That you are an adult, how it was checked, and the day.', points: ['Never your picture, your document or your date of birth from it', 'Other people never see any of it'] },
    ],
    door: { to: `${APP}/settings/age-check`, label: 'Check your age', note: 'It opens in your country when YuhShi does.' },
    parts: [
      { title: 'If it says no by mistake', points: ['Try another of the ways offered.', 'If that doesn’t help, write to YuhSupport. A person looks at it.'] },
      { title: 'If you think someone is under 18', points: ['Report them. It is looked at first, day and night.', 'We don’t tell them who did.'] },
    ],
    beside: [{ page: 'yuhsafe', label: 'YuhSafe' }, { page: 'yuhsupport', label: 'YuhSupport' }, { page: 'yuhcheck', label: 'YuhCheck' }],
  },
  report: {
    title: 'Report something',
    lead: 'If something on YuhShi hurts someone or breaks the rules, tell us. You don’t need to be sure.',
    cards: [
      { title: 'With an account', words: 'Open the menu on the video, message, profile or whatever it is, and choose Report.', points: ['In a call, Report is always one tap away', 'Add a few words if you like'] },
      { title: 'Without an account', words: 'Write to YuhSupport on this site. You don’t need to sign in.', points: ['Paste the address of what you saw', 'Leave an email if you want an answer'] },
      { title: 'Your own work', words: 'Someone used your music, picture or video without asking?', points: ['Send a notice from Settings › Safety', 'Register your music, and YuhShi looks out for it'] },
    ],
    door: { to: `${APP}/settings/safety/report`, label: 'Report in YuhShi', note: 'If someone is in danger now, call the emergency number first.' },
    parts: [
      { title: 'What happens then', points: [`A person looks at it: within ${safety.queues.urgent.firstLookHours} hour when someone is in danger or it is about a child, within ${days(safety.queues.standard.firstLookHours)} day for the rest.`, 'You are told what was decided.', `If you don’t agree, ask for another look within ${safety.appeals.days} days. Someone else decides then.`] },
      { title: 'You stay unseen', points: ['We never tell the person who reported them.', 'They are hidden from you at once.'] },
    ],
    beside: [{ page: 'yuhsupport', label: 'Write to YuhSupport' }, { page: 'yuhsafe', label: 'Get help now' }, { page: 'transparency', label: 'What we did with reports' }],
  },
  'report-vulnerability': {
    title: 'Report a security problem',
    lead: 'Did you find a way into something on YuhShi that should be closed? Thank you for telling us first.',
    cards: [
      { title: 'What to send', words: 'Enough for us to see it ourselves.', points: ['Where it is, and what you did, step by step', 'What someone could do with it', 'Pictures or a short video, if they help'] },
      { title: 'What we do', words: 'A person reads it, tells you what we found, and tells you when it is fixed.', points: ['If you like, we name you when it is'] },
      { title: 'In good faith', words: 'If you keep to this page, we see what you did as help, not as an attack.', points: ['Not sure whether something is all right? Ask us first'] },
    ],
    parts: [
      { title: 'Please', points: ['Use only accounts of your own.', 'Stop as soon as you see someone else’s data, and don’t keep it.', 'Give us time to fix it before you tell others.'] },
      { title: 'Please don’t', points: ['Slow YuhShi down or switch it off.', 'Trick people, their phones or our staff.', 'Test our partners’ systems. They have rules of their own.'] },
      { title: 'Good to know', points: ['We don’t pay for reports yet.', 'An account of yours that was broken into is something for YuhSupport.'] },
    ],
    beside: [{ page: 'yuhsupport', label: 'Write to YuhSupport' }, { page: 'yuhcheck', label: 'YuhCheck' }, { page: 'status', label: 'Does YuhShi work?' }],
  },
};
