/** Preview only (branch full-preview, never merged): sample content for the places M1 to M5 build. */
import type { IconName } from '@yuhshi/ui';

export type Tint = 'signature' | 'globalHorizon' | 'worldFlow' | 'discoverySpark' | 'humanFusion';
export interface Thing { id: string; art: string; tint: Tint; title: string; who: string; flag?: string; meta: string; about?: string; facts?: string[]; parts?: string[]; go?: string; done?: string; sheet?: string }
export interface Shelf { title: string; hint?: string; shape: 'tall' | 'wide' | 'list'; items: Thing[] }
export interface Hub { id: string; name: string; by: string; line: string; hero?: { art: string; tint: Tint; title: string; line: string; button: string; go?: string; thing?: Thing }; actions?: Array<{ label: string; icon: IconName; say: string }>; stats?: Array<[string, string, string]>; bars?: { title: string; hint: string; rows: Array<[string, number]> }; chips?: string[]; shelves: Shelf[]; note?: string }

const t = (id: string, art: string, tint: Tint, title: string, who: string, flag: string, meta: string, x: Partial<Thing> = {}): Thing => ({ id, art, tint, title, who, flag, meta, ...x });

const MARKET: Thing[] = [
  t('m1', 'food', 'discoverySpark', 'One-pot jollof: 24 family recipes', 'Adaeze Okafor', 'NG', '$6 · Recipe book', { facts: ['PDF, 64 pages', 'English and Igbo', 'Yours to keep'], about: 'Weeknight jollof, party jollof and the smoky bottom, each with a short video.', go: 'Buy for $6', done: 'It’s in your library' }),
  t('m2', 'drum', 'signature', 'Kumasi drum loops', 'Kwame Mensah', 'GH', '$12 · Beats', { facts: ['40 loops', 'WAV, 48 kHz', 'Commercial licence'], about: 'Recorded live with three players. Use them in your own videos and songs.', go: 'Buy for $12', done: 'It’s in your library' }),
  t('m3', 'postcard', 'worldFlow', 'Hanoi mornings: photo set', 'Mai Nguyen', 'VN', '$9 · Photos', { facts: ['30 photos', 'Personal licence', 'Full size'], about: 'Street food, bikes and early light around the Old Quarter.', go: 'Buy for $9', done: 'It’s in your library' }),
  t('m4', 'notebook', 'humanFusion', 'Tamil in 30 days: workbook', 'Priya Raman', 'IN', '$8 · Workbook', { facts: ['30 short lessons', 'Printable', 'Sound for every word'], about: 'Ten minutes a day, from hello to ordering dinner.', go: 'Buy for $8', done: 'It’s in your library' }),
  t('m5', 'sparkles', 'discoverySpark', 'Colour presets: golden hour', 'Lucía Fernández', 'MX', '$5 · Photo presets', { facts: ['12 presets', 'Works in YuhEdit'], about: 'Warm light that never changes a skin tone.', go: 'Buy for $5', done: 'It’s in YuhEdit' }),
  t('m6', 'guitar', 'globalHorizon', 'Rubab for beginners: tabs', 'Hamid Rahimi', 'AF', 'Free · Guides', { facts: ['18 pages', 'Free'], about: 'Your first three tunes.', go: 'Get it free', done: 'It’s in your library' }),
];
const LESSONS: Thing[] = [
  t('l1', 'guitar', 'signature', 'The rubab: your first three notes', 'Hamid Rahimi', 'AF', '8 min · ★ 4.9 · YuhLesson', { facts: ['8 minutes', 'Captions in your language', 'Free'], about: 'How to hold it, where to press, and one small tune by the end.', go: 'Start YuhLesson', done: 'YuhLesson started' }),
  t('l2', 'tea', 'worldFlow', 'Attaya: pouring Senegalese tea', 'Awa Diop', 'SN', '6 min · ★ 4.8 · YuhLesson', { facts: ['6 minutes', 'Free'], about: 'Three glasses, three meanings.', go: 'Start YuhLesson', done: 'YuhLesson started' }),
  t('l3', 'hello', 'discoverySpark', 'Ten Tamil words for your first day', 'Priya Raman', 'IN', '9 min · ★ 4.9 · YuhLesson', { facts: ['9 minutes', 'Say it with me', 'Free'], about: 'Hello, thank you, how much, and seven more.', go: 'Start YuhLesson', done: 'YuhLesson started' }),
];
const COURSES: Thing[] = [
  t('c1', 'language-swap', 'humanFusion', 'Spanish for real conversations', 'Lucía Fernández', 'MX', '12 lessons · ★ 4.9 · $19', { facts: ['12 YuhLessons', 'Practise with a person in YuhMeet', 'Certificate'], parts: ['Hello and goodbye', 'Ordering food', 'Asking the way', 'Telling a story'], about: 'Each lesson ends with a short YuhShi with someone from Mexico.', go: 'Join for $19', done: 'You’re in. Lesson 1 is ready' }),
  t('c2', 'food', 'discoverySpark', 'West African cooking, step by step', 'Adaeze Okafor', 'NG', '8 lessons · ★ 4.8 · $15', { facts: ['8 YuhLessons', 'Shopping lists', 'Certificate'], parts: ['The base sauce', 'Jollof', 'Egusi', 'Puff-puff'], about: 'From the pot to the plate.', go: 'Join for $15', done: 'You’re in. Lesson 1 is ready' }),
  t('c3', 'microphone', 'globalHorizon', 'Tell your story on camera', 'Tendai Moyo', 'ZW', '6 lessons · ★ 4.7 · Free', { facts: ['6 YuhLessons', 'Free'], parts: ['Find the moment', 'Light and sound', 'Your first YuhGlint'], about: 'For anyone who thinks they have nothing to say.', go: 'Join free', done: 'You’re in. Lesson 1 is ready' }),
];
const EXPLORE: Thing[] = [
  t('x1', 'food', 'discoverySpark', 'Cook dinner with Adaeze in Enugu', 'Adaeze Okafor', 'NG', 'Live · 60 min · $18', { facts: ['Up to 8 people', 'Live translation', 'Free to cancel a day before'], about: 'Shop the list, then cook together, live from her kitchen.', go: 'Book for $18', done: 'Booked. We’ll remind you' }),
  t('x2', 'fusion-spark', 'signature', 'Kente weaving, thread by thread', 'Kwame Mensah', 'GH', 'Live · 45 min · $12', { facts: ['Up to 12 people', 'Live translation'], about: 'What each colour says, and how the loom works.', go: 'Book for $12', done: 'Booked. We’ll remind you' }),
  t('x3', 'lantern', 'worldFlow', 'Lantern night in Hội An', 'Mai Nguyen', 'VN', 'Live walk · 40 min · $10', { facts: ['Up to 20 people', 'Live translation'], about: 'Walk the river with Mai after dark.', go: 'Book for $10', done: 'Booked. We’ll remind you' }),
];
const WORK: Thing[] = [
  t('w1', 'language-swap', 'humanFusion', 'Translate a menu, English to Swahili', 'Zanele Okoye', 'KE', 'From $25 · 2 days', { facts: ['Verified', 'Two rounds of changes', 'Paid when you say it’s done'], about: 'Menus, signs and captions that sound natural.', go: 'Ask Zanele', done: 'Sent. Zanele answers in YuhChat' }),
  t('w2', 'pencil', 'signature', 'A logo with your culture in it', 'Lucía Fernández', 'MX', 'From $90 · 5 days', { facts: ['Verified', '3 ideas', 'Source files'], about: 'Bold, simple marks with a story.', go: 'Ask Lucía', done: 'Sent. Lucía answers in YuhChat' }),
  t('w3', 'microphone', 'globalHorizon', 'Voice-over in Nigerian English', 'Adaeze Okafor', 'NG', 'From $40 · 1 day', { facts: ['Verified', 'Studio sound'], about: 'Warm, clear and friendly.', go: 'Ask Adaeze', done: 'Sent. Adaeze answers in YuhChat' }),
];
const JOBS: Thing[] = [
  t('j1', 'laptop', 'worldFlow', 'Portuguese and Yoruba captions', 'Casa Azul Studio', 'BR', 'Project · $300 · 3 weeks', { facts: ['Remote', 'Two people', 'Apply by 5 January'], about: '20 short videos about food and family.', go: 'Apply', done: 'Applied. You’ll hear in YuhChat' }),
  t('j2', 'music', 'discoverySpark', 'A song for a small film', 'Mai Nguyen', 'VN', 'Together · Share the credit', { facts: ['Remote', 'Musicians from any country'], about: 'One melody, played on instruments from five places.', go: 'Join in', done: 'Joined. Say hello in YuhChat' }),
];
const APPS: Thing[] = [
  t('a1', 'calendar', 'globalHorizon', 'Festival calendar', 'Global Days', 'KE', 'Free · Checked by YuhShi', { facts: ['Checked by YuhShi', 'Never sees your messages'], about: 'Every festival in the countries you follow.', go: 'Add', done: 'Added' }),
  t('a2', 'dice', 'discoverySpark', 'Two truths, two countries', 'Playroom', 'ZA', 'Free · Checked by YuhShi', { facts: ['Play in a call', 'No scores'], about: 'A game for two people who have just met.', go: 'Add', done: 'Added' }),
];

export const HUBS: Hub[] = [
  { id: 'market', name: 'YuhMarket', by: 'M3', line: 'Things people make, from everywhere', chips: ['All', 'Books', 'Music and audio', 'Art and photos', 'Video', 'Templates', 'Design', 'Software', 'Culture', 'Courses', 'Apps'],
    hero: { art: 'drum', tint: 'signature', title: 'Made in Kumasi', line: 'Drum loops recorded live by Kwame and friends', button: 'Take a look', thing: MARKET[1]! },
    actions: [{ label: 'Sell something', icon: 'add', say: 'You keep 90% of what you sell' }],
    shelves: [{ title: 'New this week', shape: 'tall', items: MARKET }, { title: 'From people you keep up with', shape: 'list', items: [MARKET[0]!, MARKET[1]!, MARKET[2]!] }, { title: 'Free to take', hint: 'Shared by their makers', shape: 'wide', items: [MARKET[5]!, LESSONS[1]!] }], note: 'Files, services and licences only. YuhShi never sells physical goods.' },
  { id: 'store', name: 'YuhStore', by: 'M3', line: 'Small apps that work inside YuhShi', shelves: [{ title: 'Checked and safe', hint: 'YuhShi checks every app before it opens here', shape: 'list', items: APPS }] },
  { id: 'learn', name: 'YuhLearn', by: 'M4', line: 'Learn from the person who lives it', chips: ['For you', 'Languages', 'Cooking', 'Music', 'Skills', 'Free'],
    hero: { art: 'language-swap', tint: 'humanFusion', title: 'Carry on: Spanish for real conversations', line: '3 of 12 done · only you see this', button: 'Lesson 4', thing: COURSES[0]! },
    actions: [{ label: 'Teach something', icon: 'learn', say: 'Three lessons can become a YuhCourse' }],
    shelves: [{ title: 'YuhLessons', hint: 'Under 10 minutes', shape: 'tall', items: LESSONS }, { title: 'YuhCourses', hint: 'Lessons that build on each other', shape: 'wide', items: COURSES }] },
  { id: 'explore', name: 'YuhExplore', by: 'M4', line: 'Live experiences, hosted by local people', chips: ['All', 'Food', 'Music', 'Crafts', 'Walks', 'Stories'],
    hero: { art: 'lantern', tint: 'worldFlow', title: 'Tonight in Hội An', line: 'Walk the lantern streets live with Mai', button: 'See the walk', thing: EXPLORE[2]! },
    shelves: [{ title: 'Starting soon', shape: 'tall', items: EXPLORE }, { title: 'Learn it first', shape: 'wide', items: [COURSES[1]!, LESSONS[1]!] }] },
  { id: 'work', name: 'YuhWork', by: 'M3', line: 'Find help, or make something together', chips: ['All', 'Translation', 'Design', 'Tutoring', 'Writing', 'Music', 'Video'],
    actions: [{ label: 'Offer a service', icon: 'add', say: 'Free to list. You’re paid when the work is done' }, { label: 'Post a project', icon: 'edit', say: 'People from any country can answer' }],
    shelves: [{ title: 'People who can help', shape: 'list', items: WORK }, { title: 'Projects to join', shape: 'list', items: JOBS }] },
  { id: 'studio', name: 'YuhStudio', by: 'Built; the overview is new', line: 'Everything you make, in one place', actions: [{ label: 'New YuhGlint', icon: 'add', say: 'Opens the ＋ camera' }, { label: 'Go live', icon: 'live', say: 'Opens ＋ › Live' }],
    stats: [['YuhViews', '12,480', 'Last 28 days'], ['YuhLikes', '3,190', 'Last 28 days'], ['New Keep ups', '214', 'Last 28 days'], ['YuhSaves', '641', 'Last 28 days']],
    bars: { title: 'Where people watch from', hint: 'Countries only, never who', rows: [['Nigeria', 34], ['Mexico', 22], ['India', 18], ['Ghana', 15], ['Brazil', 11]] },
    shelves: [{ title: 'Next steps for you', shape: 'list', items: [t('s1', 'idea', 'discoverySpark', 'Turn 4 YuhGlints into a YuhCourse', 'YuhLearn', '', 'About 5 minutes', { about: 'Your cooking YuhGlints already teach a full meal.', go: 'Make it a YuhCourse', done: 'Draft made' }), t('s2', 'gift', 'signature', 'Sell your recipe book', 'YuhMarket', '', 'You keep 90%', { about: 'People ask for it in your YuhComments.', go: 'Start a listing', done: 'Draft made' })] }], note: 'Only you see these numbers. Everyone else sees a word or a mineral.' },
  { id: 'business', name: 'YuhBusiness', by: 'M5', line: 'Run your business on YuhShi', stats: [['Orders', '38', 'Last 30 days'], ['Countries reached', '14', 'Last 30 days']],
    shelves: [{ title: 'Needs you', shape: 'list', items: [t('b1', 'mail', 'globalHorizon', 'Question about an order', 'Mai Nguyen', 'VN', '10 minutes ago', { about: 'Can I use the photos on my café menu?', go: 'Answer in YuhChat', done: 'Opens YuhChat' }), t('b2', 'checklist', 'worldFlow', 'New order: One-pot jollof', 'Lucía Fernández', 'MX', '$6 · Paid', { about: 'Delivered by itself. Nothing to do.', go: 'Send thanks', done: 'Thanks sent' })] }] },
  { id: 'ads', name: 'YuhAds', by: 'M5', line: 'Reach people without tracking them', actions: [{ label: 'Create an ad', icon: 'add', say: 'Choose where it shows first' }], stats: [['Spent', '$48', 'This month'], ['People reached', '9,300', 'This month']],
    shelves: [{ title: 'Where ads can show', shape: 'list', items: [t('d1', 'map', 'worldFlow', 'Country window', 'YuhWorld', '', 'A week on a country’s page', { about: 'Your place, food or festival, shown to people exploring that country.', go: 'Choose a country', done: 'Draft made' }), t('d2', 'compass', 'discoverySpark', 'Sponsored mission', 'YuhMissions', '', 'Something to try', { about: 'Invite people to do something small and kind.', go: 'Write a mission', done: 'Draft made' })] }], note: 'Chosen by country, language and topic only. Every ad says Ad. Never in calls, chats or YuhYarns.' },
  { id: 'campaign', name: 'YuhCampaign', by: 'M5', line: 'Brands and creators, working together', chips: ['Open', 'Applied', 'In progress', 'Done'],
    shelves: [{ title: 'Open to you', shape: 'wide', items: [t('p1', 'tea', 'worldFlow', 'Show us your morning tea', 'Hillside Tea', 'KE', '$120 · 2 YuhGlints', { facts: ['Paid on approval', 'Your own style'], about: 'How does your family make tea?', go: 'Apply', done: 'Applied' }), t('p2', 'backpack', 'globalHorizon', 'One bag, one market', 'Nomad Bags', 'MX', '$200 · 1 YuhVista video', { facts: ['Paid on approval'], about: 'Take it to your market and show what comes home.', go: 'Apply', done: 'Applied' })] }] },
  { id: 'insights', name: 'YuhInsights', by: 'M5', line: 'Understand people, never track them', stats: [['Countries', '14', 'Reached this month'], ['Repeat buyers', '31%', 'This month']], bars: { title: 'What people ask for', hint: 'Groups of 5 or more only', rows: [['Recipes', 36], ['Languages', 29], ['Music', 20], ['Crafts', 15]] }, shelves: [] },
  { id: 'tools', name: 'YuhTools', by: 'M5', line: 'Small helpers for teams', shelves: [{ title: 'Tools', shape: 'list', items: [t('o1', 'notebook', 'globalHorizon', 'YuhFiles', 'Shared files', '', 'Folders for your team', { about: 'Keep and share files with the people you work with.', go: 'Make a folder', done: 'Folder made' }), t('o2', 'checklist', 'worldFlow', 'YuhSurvey', 'Ask a few questions', '', 'Answers in groups of 5 or more', { about: 'Short surveys that anyone can answer in their own language.', go: 'Write a survey', done: 'Draft made' }), t('o3', 'handshake', 'humanFusion', 'YuhVote', 'Decide together', '', 'One person, one vote', { about: 'For a team, a class or a community.', go: 'Start a vote', done: 'Draft made' }), t('o4', 'laptop', 'signature', 'YuhDev', 'For developers', '', 'Keys, guides and tests', { about: 'Build with YuhAPI.', go: 'See the guides', done: 'Guides open here once built' })] }] },
  { id: 'assist', name: 'YuhAssist', by: 'M1', line: 'A helper that lives on your phone', hero: { art: 'idea', tint: 'signature', title: 'What do you need?', line: 'It helps you write, find and understand. You decide.', button: 'Ask something' },
    shelves: [{ title: 'Try asking', shape: 'list', items: [t('q1', 'language-swap', 'humanFusion', 'Say “see you tomorrow” in Tamil', 'On your phone', '', 'With sound', { about: 'நாளை பார்ப்போம் · Nāḷai pārppōm', go: 'Save phrase', done: 'In My phrases' }), t('q2', 'map', 'worldFlow', 'Where do I change my language?', 'On your phone', '', 'Opens the place for you', { about: 'Settings › Language and country.', go: 'Take me there', done: 'Opens Settings' }), t('q3', 'pencil', 'discoverySpark', 'Help me answer kindly', 'On your phone', '', 'Three ways to say it', { about: '“I see it differently, and I’d love to hear why you think so.”', go: 'Use this', done: 'Copied' })] }], note: 'It suggests and never decides. You can switch it off.' },
  { id: 'support', name: 'YuhSupport', by: 'M', line: 'Help from people, not walls', shelves: [{ title: 'Quick answers', hint: 'YuhFAQ', shape: 'list', items: [t('h1', 'passport', 'globalHorizon', 'I can’t sign in', 'YuhFAQ', '', '1 minute', { about: 'Try another way in, or ask two friends to confirm it’s you.', go: 'Show me how', done: 'Opens Can’t sign in?' }), t('h2', 'mail', 'signature', 'Talk to a person', 'YuhLive Support', '', 'In your language', { about: 'A person answers. Safety always comes first.', go: 'Start', done: 'Someone will be with you shortly' })] }] },
];

/** All of YuhShi (approved 8 December 2026): every place in five groups, A to Z inside each. */
export const GROUPS: Array<{ title: string; items: Array<{ name: string; about: string; icon: IconName; art: string; go: string; built: boolean }> }> = [
  { title: 'Everyday', items: [
    { name: 'Keep ups', about: 'Your people', icon: 'friends', art: 'friends', go: 'tab.keepups', built: true },
    { name: 'YuhChat', about: 'Private messages', icon: 'text', art: 'mail', go: 'full.chat', built: false },
    { name: 'YuhHop', about: 'Meet someone now', icon: 'video', art: 'yuhhop', go: 'world.now', built: true },
    { name: 'YuhLive', about: 'On right now', icon: 'live', art: 'microphone', go: 'home.live', built: true },
    { name: 'YuhMeet', about: 'Find new friends', icon: 'profile', art: 'new-friend', go: 'discover.meet', built: true },
    { name: 'YuhSave', about: 'Watch later', icon: 'rail-save', art: 'star-eyes', go: 'home.save', built: true },
    { name: 'YuhVids', about: 'Every video', icon: 'play', art: 'sparkles', go: 'tab.discover', built: true },
    { name: 'YuhWorld', about: 'Every country', icon: 'world', art: 'globe', go: 'tab.world', built: true } ] },
  { title: 'The world', items: [
    { name: 'YuhAtlas', about: '248 places', icon: 'map', art: 'map', go: 'world.countries', built: true },
    { name: 'YuhDaily', about: 'Everyday life', icon: 'sunrise', art: 'sun', go: 'world.daily', built: true },
    { name: 'YuhExchanges', about: 'Swap stories', icon: 'exchange', art: 'culture-share', go: 'discover.exchanges', built: true },
    { name: 'YuhLingo', about: 'Speak it', icon: 'phrasebook', art: 'language-swap', go: 'world.lingo', built: true },
    { name: 'YuhMissions', about: 'Things to try', icon: 'mission', art: 'compass', go: 'discover.missions', built: true },
    { name: 'YuhPassport', about: 'Your stamps', icon: 'passport', art: 'passport', go: 'world.passport', built: true },
    { name: 'YuhRoots', about: 'Where we come from', icon: 'time-capsule', art: 'leaf', go: 'world.roots', built: true },
    { name: 'YuhSpace', about: 'Communities', icon: 'friends', art: 'holding-hands', go: 'world.spaces', built: true } ] },
  { title: 'Learn, buy and do', items: [
    { name: 'YuhEvents', about: 'Join in, live', icon: 'events', art: 'calendar', go: 'world.events', built: true },
    { name: 'YuhExplore', about: 'Live experiences', icon: 'map', art: 'lantern', go: 'full.explore', built: false },
    { name: 'YuhLearn', about: 'Lessons, courses', icon: 'learn', art: 'book', go: 'full.learn', built: false },
    { name: 'YuhMarket', about: 'Made by people', icon: 'market', art: 'gift', go: 'discover.market', built: false },
    { name: 'YuhStore', about: 'Apps', icon: 'services', art: 'dice', go: 'full.store', built: false },
    { name: 'YuhWork', about: 'Help and projects', icon: 'services', art: 'briefcase', go: 'full.work', built: false } ] },
  { title: 'Create and earn', items: [
    { name: 'YuhPass', about: 'Your plan', icon: 'stamp', art: 'boarding-pass', go: 'full.pass', built: false },
    { name: 'YuhStudio', about: 'All you make', icon: 'studio', art: 'pencil', go: 'full.studio', built: false },
    { name: 'YuhWallet', about: 'Points, payouts', icon: 'wallet', art: 'sparkles', go: 'profile.wallet', built: true } ] },
  { title: 'For business', items: [
    { name: 'YuhAds', about: 'No tracking', icon: 'sky', art: 'speaker', go: 'full.ads', built: false },
    { name: 'YuhBusiness', about: 'Orders, buyers', icon: 'storage', art: 'suitcase', go: 'full.business', built: false },
    { name: 'YuhCampaign', about: 'Brand work', icon: 'mission', art: 'handshake', go: 'full.campaign', built: false },
    { name: 'YuhInsights', about: 'What people love', icon: 'speed', art: 'checklist', go: 'full.insights', built: false },
    { name: 'YuhTools', about: 'For teams', icon: 'services', art: 'laptop', go: 'full.tools', built: false } ] },
  { title: 'Help and safety', items: [
    { name: 'Safety', about: 'Report, block', icon: 'safety', art: 'take-care', go: 'settings.safety', built: true },
    { name: 'Settings', about: 'Make it yours', icon: 'settings', art: 'checklist', go: 'settings', built: true },
    { name: 'YuhAssist', about: 'Your helper', icon: 'idea', art: 'idea', go: 'full.assist', built: false },
    { name: 'YuhSupport', about: 'Talk to a person', icon: 'notifications', art: 'headphones', go: 'full.support', built: false } ] },
];

export const PLANS: Array<{ name: string; month: string; year: string; line: string; gives: string[]; tint: Tint }> = [
  { name: 'YuhPass Plus', month: '$9.99', year: '$79.99', line: 'More of everything you use', gives: ['YuhPub: go live to everyone', 'HD in YuhHop', 'Longer YuhGo video', 'YuhPoints every month'], tint: 'humanFusion' },
  { name: 'YuhPass Pro', month: '$24.99', year: '$199.99', line: 'For people who create often', gives: ['Everything in Plus', 'More YuhPub hours', 'More YuhEdit templates'], tint: 'signature' },
  { name: 'YuhPass Max', month: '$34.99', year: '$279.99', line: 'All of it', gives: ['Everything in Pro', 'The most YuhPub hours', 'The most storage'], tint: 'globalHorizon' },
  { name: 'YuhPass Fam', month: '$49.99', year: '$399.99', line: 'Max for five people', gives: ['5 places', 'Shared storage'], tint: 'worldFlow' },
];
