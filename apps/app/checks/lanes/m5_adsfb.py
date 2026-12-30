"""YuhAds like Facebook's (owner, 2026-12-25): screen checks read by m5.py, what the pretend server says and how each picture is reached.

Campaigns with their goal, the editor's new parts (cards, a form, where and when, the reach estimate, results by place,
forms received, A/B), every new kind of ad where it shows (carousel, collection, slideshow, form, conversation, shop),
and Ads and you.
"""
import datetime
import json

C = 'm5-fb'
ADS = '/profile/business/ads'
EVENTS = '/world/events'
MINE = '/profile/ads'
OWNER = ['-home', '-campaign', '-goal', '-carousel', '-carousel-foot', '-lead-edit', '-audience', '-audience-more', '-audience-narrow', '-audience-none', '-audience-menu', '-audience-paste', '-audience-save', '-audience-update', '-budget', '-make', '-make-more', '-make-words', '-make-langs', '-make-rights', '-make-cut', '-make-poll', '-make-countdown', '-make-say', '-make-start', '-money', '-money-most', '-money-target', '-money-again', '-money-days', '-money-learn', '-money-left', '-results', '-results-foot', '-results-answers', '-run-more', '-run-calendar', '-run-out', '-run-out-touches', '-run-team', '-run-held', '-run-looks', '-run-tired', '-run-practice', '-run-ready', '-run-refused', '-run-say', '-see', '-see-best', '-see-hours', '-see-video', '-see-changed', '-see-help', '-see-offer', '-see-notes', '-see-reports', '-see-report', '-make-offer', '-make-worked',
         '-all-needs', '-all-more', '-all-rules', '-all-rule-add', '-all-always', '-all-answers', '-all-many', '-all-many-sure', '-all-file', '-all-sort', '-all-campaign', '-all-busy', '-all-worth', '-all-photos', '-all-best', '-all-copy', '-all-ready', '-all-form']
SHOWN = ['-show-ready', '-show-carousel', '-show-collection', '-show-slideshow', '-show-lead', '-show-lead-sent', '-show-message', '-show-photo', '-show-remind', '-show-poll', '-show-answered', '-show-countdown', '-show-creator', '-show-code', '-show-why', '-show-less']
MINE_S = ['-mine', '-mine-forms', '-mine-talks', '-mine-less']
# Full screen ads with a creator's video lent to the business: between people's YuhYarns, and at a break in a long video.
STAGES = ['-stage-yarn', '-stage-instream']
STATES = [(C + '-stage-yarn', '/home', True, C + '-stage-yarn'), (C + '-stage-instream', '/discover', True, C + '-stage-instream')] + [(C + n, ADS, True, C + n) for n in OWNER] + [(C + n, EVENTS, True, C + n) for n in SHOWN] + [(C + n, MINE, True, C + n) for n in MINE_S]

BUSINESS = 'Okafor and Daughters Textile Studio'
CHECKS = ['words', 'label', 'sizes', 'scams', 'landing', 'claims', 'countries', 'audience']
NOTHING = {'done': 0, 'views': 0, 'clicks': 0, 'reached': None, 'spentCents': 0, 'todayCents': 0}
CAMPAIGN = {'id': 'acm_1', 'name': 'Workshops in January', 'goal': 'leads', 'dailyCents': 2000, 'paused': False, 'sets': [{'id': 'ads_1', 'name': 'Workshops in January'}]}
CAMPAIGN2 = {'id': 'acm_2', 'name': 'Adire patterns in YuhMarket', 'goal': 'sales', 'dailyCents': None, 'paused': False, 'sets': [{'id': 'ads_2', 'name': 'Adire patterns in YuhMarket'}]}
CARDS = [
    {'id': 'acd_1', 'n': 1, 'headline': 'Indigo dye workshop', 'thing': None, 'link': 'https://okafordaughters.example/indigo', 'picture': 'pho_c1'},
    {'id': 'acd_2', 'n': 2, 'headline': 'Adire scarf, made by you', 'thing': {'kind': 'listing', 'id': 'lst_1'}, 'link': None, 'picture': 'pho_c2'},
    {'id': 'acd_3', 'n': 3, 'headline': 'Weaving for two, with tea from Kigali', 'thing': None, 'link': 'https://okafordaughters.example/two', 'picture': None},
]


def ad(i, name, **more):
    return {'id': f'adv_{i}', 'orgId': 'org_1', 'name': name, 'format': 'carousel', 'thing': None, 'link': None, 'headline': 'Learn adire from our weavers in Lagos', 'words': 'Three online workshops, cloth and dye sent to you before each one starts.', 'lang': 'en',
            'subject': 'clothes', 'searchWords': [], 'countries': ['GH', 'NG', 'DE'], 'languages': ['en'], 'topics': [], 'payBy': 'clicks', 'bidCents': 40, 'dailyCents': 1000, 'startsOn': '2026-12-26', 'endsOn': None, 'state': 'draft', 'paused': False,
            'checks': [], 'reason': None, 'note': None, 'mine': True, 'picture': None, 'pictureRefused': False, 'missing': [], 'video': None, 'tag': None, 'reward': '', 'results': NOTHING,
            'campaign': {k: CAMPAIGN[k] for k in ('id', 'name', 'goal', 'dailyCents')}, 'setId': 'ads_1', 'places': [], 'days': [], 'hours': [], 'cap': 3, 'avoid': [], 'button': 'signUp', 'fields': [], 'questions': [], 'privacyUrl': None, 'cards': CARDS, 'shapes': {}, 'test': None, **more}


SAVED = {'id': 'awc_1', 'name': 'West and Central Africa, evenings', 'changed': False}
# About how many chances a day, in whole thousands, as the server says them.
AREA = {'all': 640000, 'country': {'GH': 96000, 'NG': 180000, 'DE': 22000, 'CM': 41000, 'GA': 6000, 'SN': 18000}, 'language': {'en': 410000, 'fr': 120000}, 'topic': {'music': 60000, 'food': 45000}, 'device': {'phone': 520000, 'tablet': 30000, 'computer': 90000}, 'hour': {str(h): 27000 for h in range(24)}}


POLL = {'kind': 'poll', 'question': 'Which workshop would you join first?', 'options': ['Indigo dye', 'Weaving for two, with tea', 'Adire scarves']}


READY = [{'q': 'Do you send the cloth to Ghana?', 'a': 'Yes, to Accra and Kumasi within a week, and to other towns in about ten days.'}, {'q': 'Is the indigo workshop good for children?', 'a': 'From 10 years old, with a grown-up beside them.'}]
PHOTOS = {'first': {'views': 2410, 'clicks': 96}, 'more': [{'n': 1, 'id': 'pho_l3', 'status': 'shown', 'views': 2380, 'clicks': 164}, {'n': 2, 'id': 'pho_l4', 'status': 'held', 'views': 0, 'clicks': 0}]}
ALL_PHOTO = dict(format='photo', cards=[], picture='pho_l1', shapes={'1:1': 'pho_l1', '9:16': 'pho_l2'}, button='shopNow', link='https://okafordaughters.example/indigo', thing={'kind': 'link', 'id': None, 'title': None, 'live': True}, photos=PHOTOS, answersReady=READY, busy=None, worth={'home': 50, 'kin': 25}, may='owner')


def the_ad(st):
    if st in (C + '-all-best', C + '-all-copy'):
        return ad('1', 'Workshop sign-ups, photo', **ALL_PHOTO, state='running', sent=True, checks=[{'id': c, 'state': 'ok'} for c in CHECKS], results={**NOTHING, 'views': 4790, 'clicks': 260, 'reached': 3900, 'spentCents': 4120, 'todayCents': 310})
    if st == C + '-all-form':
        return {**the_ad(C + '-lead-edit'), 'questions': [{'id': 'q1', 'q': 'Which workshop would you like first?', 'options': ['Indigo dye', 'Weaving for two, with tea', 'Adire scarves']}], 'formIntro': 'Three short questions, then we keep a place for you.', 'formThanks': 'Thank you! We write to you before Friday.'}
    if st.startswith(C + '-all'):
        return ad('1', 'Workshop sign-ups, photo', **{**ALL_PHOTO, **({'busy': {'from': '2027-01-02', 'to': '2027-01-04', 'cents': 2500}} if st == C + '-all-busy' else {})}, **({'state': 'fix', 'sent': True, 'results': {**NOTHING, 'asks': 2}} if st == C + '-all-needs' else {}))
    if st.startswith(C + '-lead-edit'):
        return ad('1', 'Workshop sign-ups, form', format='lead', cards=[], picture='pho_l1', thing={'kind': 'form', 'id': None, 'title': None, 'live': True}, payBy='leads', bidCents=150, fields=['name', 'email', 'country'], questions=[{'id': 'q1', 'q': 'Which workshop would you like first?'}], privacyUrl='https://okafordaughters.example/privacy', button='signUp', shapes={'1:1': 'pho_l1', '9:16': 'pho_l2'})
    if st == C + '-audience-narrow':
        return ad('1', 'Workshop sign-ups, carousel', countries=['GA'], hours=[8, 13], days=[1, 3, 6], dailyCents=5000, choice=SAVED)
    if st.startswith(C + '-run'):
        # Looking after running ads (registers/ads.v1.json running).
        base = dict(format='photo', cards=[], picture='pho_l1', shapes={'1:1': 'pho_l1'}, button='shopNow', link='https://okafordaughters.example/indigo', thing={'kind': 'event', 'id': 'yev_1', 'title': 'Drum night, live from Kigali', 'live': True}, checks=[{'id': c, 'state': 'ok'} for c in CHECKS], may='owner', sent=True)
        k = st[len(C + '-run'):]
        if k == '-tired':
            return ad('1', 'Workshop sign-ups, photo', **base, state='running', tired=0.46, odd=True, results={**NOTHING, 'views': 7340, 'clicks': 412, 'reached': 3900, 'spentCents': 4120, 'todayCents': 310})
        if k == '-practice':
            return ad('1', 'Workshop sign-ups, photo', **base, state='running', practice=True, results={**NOTHING, 'views': 16800, 'clicks': 202, 'reached': 9240, 'spentCents': 5040, 'byPlace': [{'place': 'home', 'views': 8400, 'clicks': 101}, {'place': 'events', 'views': 5040, 'clicks': 61}, {'place': 'end', 'views': 3360, 'clicks': 40}]})
        if k == '-ready':
            return ad('1', 'Workshop sign-ups, photo', **{**base, 'checks': []}, ready=True)
        if k == '-refused':
            return ad('1', 'Workshop sign-ups, photo', **{**base, 'checks': [{'id': c, 'state': 'ok'} for c in CHECKS if c != 'claims'] + [{'id': 'claims', 'state': 'fix', 'why': 'takenOut', 'said': 'indigo'}]}, state='fix')
        if k == '-say':
            return ad('1', 'Workshop sign-ups, photo', **{**base, 'checks': []}, countries=[], languages=[])
        return ad('1', 'Workshop sign-ups, photo', **{**base, 'may': 'look' if k == '-looks' else 'owner'}, state='running', tired=0.46, results={**NOTHING, 'views': 7340, 'clicks': 412, 'reached': 3900, 'spentCents': 4120, 'todayCents': 310})
    if st.startswith(C + '-see'):
        return ad('1', 'Drum night, live from Kigali', format='photo', cards=[], picture='pho_l1', shapes={'1:1': 'pho_l1'}, button='shopNow', offer='OKAFOR-HARMATTAN-10', checks=[{'id': c, 'state': 'ok'} for c in CHECKS], thing={'kind': 'event', 'id': 'yev_1', 'title': 'Drum night, live from Kigali', 'live': True}, may='owner', sent=True, state='running',
                  results={**NOTHING, 'views': 48210, 'clicks': 1204, 'reached': 19000, 'spentCents': 28926, 'todayCents': 310, 'sales': 61, 'places': 74})
    if st.startswith(C + '-audience'):
        return ad('1', 'Workshop sign-ups, carousel', places=['home', 'events', 'kin'], days=[1, 2, 3, 4, 5], hours=[18, 24], cap=2, avoid=['news', 'music'], countriesOut=['SN', 'CI'], devices=['phone', 'tablet'], towns=['Douala', 'Port Harcourt'], choice={**SAVED, 'changed': True})
    if st.startswith(C + '-make') and st != C + '-make-start':
        # Making an ad (registers/ads.v1.json moreWords, versions, cut, drafts, rights).
        base = dict(format='photo', cards=[], picture='pho_l1', shapes={'1:1': 'pho_l1', '9:16': 'pho_l2'}, button='shopNow', link='https://okafordaughters.example/indigo', thing={'kind': 'link', 'id': None, 'title': None, 'live': True},
                    headlines=['Cloth and dye sent to you', 'Three evenings, one scarf'], texts=['Learn from weavers who have done this for forty years.'], versions=[{'lang': 'fr', 'headline': 'Apprenez l’adire avec nos tisserandes', 'words': 'Trois ateliers en ligne. Le tissu et la teinture arrivent chez vous avant.'}],
                    offer='OKAFOR-HARMATTAN-10', aiPicture=True, rights=[{'what': 'photo', 'who': 'Chukwuemeka Oluwaseun Adebayo', 'until': '2027-03-31'}], results=NOTHING)
        if st in (C + '-make-poll', C + '-make-countdown'):
            # A poll, a question or a countdown (registers/ads.v1.json extra).
            base['extra'] = POLL if st == C + '-make-poll' else {'kind': 'countdown', 'label': 'ends', 'day': '2027-01-08'}
        if st == C + '-make-cut':
            return ad('1', 'Drum night, live from Kigali', **{**base, 'format': 'glint', 'picture': None, 'shapes': {}, 'video': {'id': 'vid_1', 'title': 'Drum night, live from Kigali', 'seconds': 15, 'whole': 95, 'live': True}, 'cut': {'from': 40, 'seconds': 15}})
        return ad('1', 'Workshop sign-ups, photo', **base, **({'hours': [18, 24], 'endsOn': '2027-01-08'} if st == C + '-make-say' else {}))
    if st.startswith(C + '-money'):
        # A running ad that opens an event: learning, a higher amount that waits, and what is left (registers/ads.v1.json ways, learning, gather, left).
        way = {'-money-most': 'most', '-money-target': 'target'}.get(st[len(C):], 'cap')
        return ad('1', 'Drum night, live from Kigali', state='running', format='photo', cards=[], picture='pho_l1', checks=[{'id': c, 'state': 'ok'} for c in CHECKS], thing={'kind': 'event', 'id': 'yev_1', 'title': 'Drum night, live from Kigali', 'live': True},
                  bidWay=way, targetCents=2000 if way == 'target' else None, later={'dailyCents': 2500, 'bidCents': 60} if way == 'cap' else None, learning={'views': 340, 'of': 1000}, left={'costCents': 650, 'worthCents': None, 'results': 8, 'cents': 6680},
                  campaign={'id': 'acm_1', 'name': 'Drum night', 'goal': 'tickets', 'dailyCents': None}, results={**NOTHING, 'views': 7340, 'clicks': 412, 'reached': 3900, 'spentCents': 4120, 'todayCents': 310, 'sales': 8, 'places': 31})
    if st.startswith(C + '-results') or st == C + '-budget':
        return ad('1', 'Workshop sign-ups, form', format='lead', cards=[], picture='pho_l1', state='running', checks=[{'id': c, 'state': 'ok'} for c in CHECKS], thing={'kind': 'form', 'id': None, 'title': None, 'live': True}, payBy='leads', bidCents=150,
                  fields=['name', 'email', 'country'], questions=[{'id': 'q1', 'q': 'Which workshop would you like first?'}], privacyUrl='https://okafordaughters.example/privacy',
                  results={'done': 0, 'views': 21840, 'clicks': 640, 'reached': 9120, 'spentCents': 4920, 'todayCents': 610, 'leads': 37, 'messages': 0, 'installs': 0, 'saves': 12,
                           'byPlace': [{'place': 'home', 'views': 11200, 'clicks': 380}, {'place': 'events', 'views': 6400, 'clicks': 190}, {'place': 'yarns', 'views': 4240, 'clicks': 70}]},
                  test={'other': 'adv_2', 'isB': False, 'keep': False, 'won': None}, **({'extra': POLL, 'answers': [61, 24, 38]} if st == C + '-results-answers' else {}))
    return ad('1', 'Workshop sign-ups, carousel')


# What an ad brought (registers/ads.v1.json results).
FACTS = {'views': 48210, 'clicks': 1204, 'spentCents': 28926, 'watched': 9120, 'video': [21400, 15020, 11310, 9120, 7480], 'leads': None, 'messages': None, 'installs': None, 'done': None, 'has': ['places', 'sales'], 'places': 74, 'sales': 61, 'returned': None, 'offer': {'code': 'OKAFOR-HARMATTAN-10', 'count': 14, 'on': '2026-12-28'}}
BY = {'place': {'rows': [{'key': 'home', 'views': 30110, 'clicks': 802}, {'key': 'end', 'views': 18100, 'clicks': 402}], 'others': None}, 'country': {'rows': [{'key': 'GH', 'views': 25100, 'clicks': 790}, {'key': 'NG', 'views': 14200, 'clicks': 280}, {'key': 'GQ', 'views': 6010, 'clicks': 101}], 'others': {'views': 2900, 'clicks': 33}}, 'language': {'rows': [{'key': 'en', 'views': 33000, 'clicks': 900}, {'key': 'fr', 'views': 15210, 'clicks': 304}], 'others': None},
      'device': {'rows': [{'key': 'phone', 'views': 41000, 'clicks': 1010}, {'key': 'computer', 'views': 7210, 'clicks': 194}], 'others': None}, 'hour': {'rows': [{'key': str(h), 'views': 3000 + h * 300, 'clicks': 40 + h * 9} for h in range(0, 24, 3)], 'others': None}}
NOTE = {'id': 'ano_1', 'format': 'photo', 'about': 'Drum night, live from Kigali', 'words': 'Evenings in Ghana, with a person looking at us in the photo. The word workshop did better than course.', 'at': '2026-12-20T10:00:00.000Z'}
NOTE2 = {**NOTE, 'id': 'ano_2', 'words': 'Short headlines.'}
REPORT = {'name': 'Drum night', 'business': BUSINESS, 'format': 'video', 'from': '2026-12-01', 'to': '2026-12-28', 'madeAt': '2026-12-29T10:00:00.000Z', 'salesDays': 7, 'returnDays': 60, 'facts': FACTS, 'by': BY}
RESULTS = {'ok': True, 'range': {'from': '2026-12-01', 'to': '2026-12-29'}, 'facts': FACTS, 'by': BY, 'best': {'country': 'GH', 'hour': '21', 'device': 'phone'}, 'quality': {'word': 'better', 'fix': ['leave', 'taps']}, 'offer': {'code': 'OKAFOR-HARMATTAN-10', 'count': 14, 'on': '2026-12-28'}, 'notes': [NOTE, NOTE2],
           'changed': {'early': False, 'views': 0.36, 'clicks': 0, 'spent': -0.12, 'from': {'kind': 'country', 'key': 'GQ'}, 'whats': [{'day': '2026-12-26', 'what': 'amount'}, {'day': '2026-12-26', 'what': 'times'}, {'day': '2026-12-24', 'what': 'pause'}]},
           'help': {'can': True, 'now': {'out': ['GQ', 'NG', 'BA'], 'until': '2027-01-12T10:00:00.000Z', 'word': None, 'by': None}},
           'reports': [{'id': 'arp_1', 'report': REPORT, 'link': {'url': 'https://yuhshi.com/ad-report/k7fq2m9xabcdefgh', 'until': '2027-01-05T10:00:00.000Z'}}, {'id': 'arp_2', 'report': {**REPORT, 'from': '2026-11-20', 'to': '2026-12-17', 'madeAt': '2026-12-18T10:00:00.000Z'}, 'link': None}]}


def home(st):
    first = the_ad(st)
    two = {**ad('2', 'Kente and kitenge patterns, shop', format='shop', state='running', cards=[], checks=[{'id': c, 'state': 'ok'} for c in CHECKS], results={**NOTHING, 'views': 9120, 'clicks': 229}, dailyCents=2500, payBy='clicks'),
           'campaign': {k: CAMPAIGN2[k] for k in ('id', 'name', 'goal', 'dailyCents')}, 'setId': 'ads_2'}
    three = {**ad('3', 'Harmattan sale, slideshow', format='slideshow', state='ended', results={**NOTHING, 'views': 4210, 'clicks': 61}, startsOn='2026-12-01', endsOn='2026-12-10'), 'campaign': {k: CAMPAIGN2[k] for k in ('id', 'name', 'goal', 'dailyCents')}, 'setId': 'ads_2'}
    if st.startswith(C + '-all'):
        two.update(results={**two['results'], 'todayCents': 2480, 'spentCents': 9120})
    if st.startswith(C + '-run'):
        two.update(startsOn='2026-12-01', where=None, countries=['NG', 'GH'], format='photo')
        two.pop('where')
        three.update(state='running', startsOn='2026-12-10', endsOn=None, countries=['DE'])
    return {'ok': True, 'may': 'look' if st == C + '-run-looks' else 'owner', 'hold': {'cents': 80000, 'at': '2026-12-26T10:00:00.000Z'} if st == C + '-run-held' else None, 'orgId': 'org_1', 'name': BUSINESS, 'totals': {'spentCents': 6210, 'reached': 12480, 'clicks': 541, 'costPerResultCents': 11}, 'money': {'leftCents': 2350, 'backCents': 2350}, 'leastDaily': 500, 'test': True,
            'ads': [first, two, three], 'campaigns': [{**CAMPAIGN, 'totalCents': 50000, 'usedCents': 32840}, CAMPAIGN2] if st.startswith(C + '-all') else [CAMPAIGN, CAMPAIGN2]}


SHOW = {'subject': 'clothes', 'show': 'ash_1', 'id': 'adv_1', 'by': BUSINESS, 'lang': 'en', 'why': {'country': True, 'language': True, 'topic': None, 'search': False, 'hour': True}, 'host': None, 'thing': {'kind': None, 'id': None}, 'saved': False}
SHOWN_CARDS = [{'id': c['id'], 'headline': c['headline'], 'thing': c['thing'] or {'kind': 'link', 'id': None}, 'host': 'okafordaughters.example' if c['link'] else None, 'picture': f"/v1/ads/adv_1/cards/{c['id']}/picture" if c['picture'] else None, **({'priceCents': 1250} if c['thing'] else {})} for c in CARDS]


def shown(st):
    words = {'headline': 'Learn adire from our weavers in Lagos', 'words': 'Three online workshops, cloth and dye sent to you before each one starts.', 'button': 'signUp'}
    if st.endswith('-show-carousel'):
        return {**SHOW, **words, 'format': 'carousel', 'cards': SHOWN_CARDS}
    if st.endswith('-show-collection'):
        return {**SHOW, **words, 'format': 'collection', 'picture': '/v1/ads/adv_1/picture?shape=4%3A5', 'shape': '4:5', 'button': 'shopNow', 'cards': [{**c, 'picture': None, 'thing': {'kind': 'listing', 'id': f'lst_{i + 1}'}} for i, c in enumerate(SHOWN_CARDS)]}
    if st.endswith('-show-slideshow'):
        return {**SHOW, **words, 'format': 'slideshow', 'secondsEach': 3, 'button': 'learnMore', 'host': 'okafordaughters.example', 'thing': {'kind': 'link', 'id': None}, 'cards': [c for c in SHOWN_CARDS if c['picture']] * 2}
    if '-show-lead' in st:
        return {**SHOW, **words, 'format': 'lead', 'picture': '/v1/ads/adv_1/picture?shape=1%3A1', 'shape': '1:1', 'thing': {'kind': 'form', 'id': None},
                'form': {'fields': ['name', 'email', 'country'], 'questions': [{'id': 'q1', 'q': 'Which workshop would you like first?', 'options': ['Indigo dye', 'Weaving for two, with tea', 'Adire scarves']}, {'id': 'q2', 'q': 'What have you made before?'}], 'intro': 'Three short questions, then we keep a place for you.', 'thanks': 'Thank you! We write to you before Friday.', 'privacy': 'https://okafordaughters.example/privacy', 'sent': False}}
    if st.endswith('-show-ready'):
        return {**SHOW, **words, 'format': 'message', 'button': 'sendMessage', 'picture': '/v1/ads/adv_1/picture?shape=1%3A1', 'shape': '1:1', 'thing': {'kind': 'talk', 'id': None}, 'ready': READY}
    if st.endswith('-show-message'):
        return {**SHOW, **words, 'format': 'message', 'button': 'sendMessage', 'picture': '/v1/ads/adv_1/picture?shape=1%3A1', 'shape': '1:1', 'thing': {'kind': 'talk', 'id': None}}
    if st.endswith('-show-remind'):
        # An ad for a free event, with a picture made with AI (registers/ads.v1.json remind, drafts).
        return {**SHOW, **words, 'format': 'photo', 'button': 'book', 'picture': '/v1/ads/adv_1/picture?shape=1%3A1', 'shape': '1:1', 'thing': {'kind': 'event', 'id': 'yev_1'}, 'remind': True, 'ai': True}
    if st.endswith('-show-creator'):
        # A creator's video, lent with their yes (registers/ads.v1.json creators).
        return {**SHOW, **words, 'format': 'video', 'button': 'shopNow', 'thing': {'kind': 'link', 'id': None}, 'host': 'okafordaughters.example', 'creator': 'amara.ngozi.ada.okafor.eze', 'paidLabel': BUSINESS,
                'video': {'id': 'vid_V1', 'seconds': 18, 'aspect': 1.778, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': {'bytes': 980000, 'height': 360}}}}
    more = {'extra': {**POLL, 'done': st.endswith('-show-answered')}} if st.endswith(('-show-poll', '-show-answered')) else {'extra': {'kind': 'countdown', 'label': 'ends', 'day': None, 'at': (datetime.datetime.now() + datetime.timedelta(days=3)).isoformat()}} if st.endswith('-show-countdown') else {}
    if st.endswith('-show-code'):
        more = {'offer': 'OKAFOR-HARMATTAN-10'}
    words.update(more)
    return {**SHOW, **words, 'format': 'photo', 'button': 'learnMore', 'picture': '/v1/ads/adv_1/picture?shape=1%3A1', 'shape': '1:1', 'host': 'okafordaughters.example', 'thing': {'kind': 'link', 'id': None}}


def someone(n):
    name, user, country = [('Ana Souza', 'ana.souza', 'BR'), ('Kofi Boateng', 'kofi.b', 'GH'), ('Priya Nair', 'priya.k', 'IN'), ('Sofía Ramírez', 'sofia.r', 'MX'), ('Chioma Mercy', 'chiomamercy', 'NG'), ('Lena Vogt', 'lena.vogt', 'DE'), ('Amara Ngozi', 'amara.ngozi', 'NG')][n]
    return {'userId': f'usr_01JD3Z8K7Q2M4N5P6R7S8T9VS{n}', 'displayName': name, 'username': user, 'country': country}


COPIES = {'main': {'bytes': 4200000, 'height': 720}, 'small': {'bytes': 980000, 'height': 360}}


def clip(i, who, **more):
    return {'id': f'vid_{i}', 'format': 'glints', 'seconds': 12, 'aspect': 0.563, 'title': None, 'description': None, 'language': 'en', 'country': who['country'], 'creator': who, 'copies': COPIES, 'comments': 'everyone', 'engagement': None, 'mine': {'reaction': None, 'keepingUp': True, 'listed': False}, 'loudness': None,
            'captions': None, 'saveable': True, 'still': {'bytes': 20000}, 'postedAt': '2026-12-02T08:00:00.000Z', 'link': f'https://yuhshi.com/yarn/{i}', 'seen': False, 'translations': {}, 'place': None, 'replyable': False, **more}


def staged(st, path):
    yarn = st == C + '-stage-yarn'
    if path == '/v1/ads/one':
        lent = {'creator': 'amara.ngozi.ada.okafor.eze', 'paidLabel': BUSINESS, 'ai': yarn, 'headline': 'Learn adire from our weavers in Lagos', 'words': 'Three online workshops, cloth and dye sent to you before each one starts.', 'button': 'signUp'}
        return 200, {'ok': True, 'ad': {**SHOW, **lent, 'format': 'yarn' if yarn else 'instream', 'thing': {'kind': 'link', 'id': None}, 'host': 'okafordaughters.example', 'skipAfter': 5, 'video': {'id': 'vid_AD', 'seconds': 18, 'aspect': 0.563 if yarn else 1.778, 'copies': COPIES}}}
    if path == '/v1/yarns':
        return 200, {'ok': True, 'yarns': [clip(f'Y{n}', someone(n), format='yarns') for n in range(7)], 'links': {}, 'paused': []}
    if path == '/v1/videos/sets':
        items = [clip(f'Y{n}', someone(n), format='yarns') for n in range(7)] if yarn else [clip('V1', someone(1), aspect=1.778, seconds=754, title='Lagos to Accra by road: every border, every stop, every meal on the way'), clip('V2', someone(3), aspect=1.778, seconds=312, title='Day of the Dead, explained')]
        return 200, {'ok': True, 'set': {'format': 'yarns' if yarn else 'glints', 'kind': 'keep-up' if yarn else 'fresh', 'size': 20, 'countries': 2, 'complete': False, 'items': items}}
    if path.endswith('/ad-breaks'):
        return 200, {'ok': True, 'breaks': [0]}
    return None


def said(st, method, path):
    if st.startswith(C + '-stage'):
        return staged(st, path)
    if path == '/v1/ads/one':
        return 200, {'ok': True, 'ad': shown(st) if '-show-' in st else None}
    if path == '/v1/ads/shows/ash_1/lead':
        return 200, {'ok': True}
    if path == '/v1/ads/shows/ash_1/ask':
        return 200, {'ok': True, 'id': 'aak_1'}
    if path == '/v1/ads/asks/aak_1':
        return 200, {'ok': True, 'ask': {'words': 'Do you send the cloth to Ghana?', 'answer': None, 'by': BUSINESS, 'lines': [{'id': 'aln_1', 'business': True, 'words': 'Yes, to Accra and Kumasi within a week. Which workshop would you like?', 'at': '2026-12-24T10:00:00.000Z'}]}}
    if path == '/v1/me':
        return 200, {'ok': True, 'displayName': 'Ama Mensah', 'email': 'ama.mensah@example.com', 'country': 'GH'}
    if path == '/v1/me/saved-ads':
        return 200, {'ok': True, 'ads': [shown(C + '-show-photo'), {**shown(C + '-show-carousel'), 'show': 'ash_2', 'id': 'adv_2'}]}
    if path == '/v1/me/ad-forms':
        return 200, {'ok': True, 'forms': [{'id': 'ald_1', 'by': BUSINESS, 'headline': 'Learn adire from our weavers in Lagos', 'at': '2026-12-23T10:00:00.000Z', 'answers': [{'field': 'name', 'question': None, 'answer': 'Ama Mensah'}, {'field': 'email', 'question': None, 'answer': 'ama.mensah@example.com'}, {'field': 'q1', 'question': 'Which workshop would you like first?', 'answer': 'Indigo dye, please'}]}]}
    if path == '/v1/me/ad-talks':
        return 200, {'ok': True, 'talks': [{'id': 'aak_1', 'words': 'Do you send the cloth to Ghana?', 'by': BUSINESS, 'at': '2026-12-24T10:00:00.000Z', 'fresh': True}, {'id': 'aak_2', 'words': 'Is the indigo workshop good for children?', 'by': 'Boateng Film Company', 'at': '2026-12-20T10:00:00.000Z', 'fresh': False}]}
    if not path.startswith('/v1/ads'):
        return None
    if path == '/v1/ads/adv_1/estimate':
        return 200, {'ok': True, 'table': {'ready': False, 'places': {}} if st == C + '-audience-none' else {'ready': True, 'places': {p: AREA for p in ('home', 'events', 'kin')}}, 'most': 2500, 'payBy': the_ad(st)['payBy']}
    if path == '/v1/ads/adv_1/results':
        return 200, RESULTS
    if path == '/v1/ads/notes':
        return 200, {'ok': True, 'notes': [NOTE, NOTE2] if st == C + '-make-worked' else []}
    if path == '/v1/ads/team':
        return 200, {'ok': True, 'team': [{'userId': 'usr_a', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH', 'role': 'owner'}, {'userId': 'usr_b', 'username': 'chukwuemeka.oluwaseun.adebayo', 'displayName': 'Chukwuemeka Oluwaseun Adebayo', 'country': 'NG', 'role': 'make'}, {'userId': 'usr_c', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL', 'role': None}]}
    if path == '/v1/ads/rules':
        return 200, {'ok': True, 'rules': [{'id': 'aru_1', 'campaign': None, 'when': 'costOver', 'cents': 250, 'days': 3, 'does': 'pause', 'mostCents': None, 'on': True}, {'id': 'aru_2', 'campaign': {'id': 'acm_1', 'name': 'Workshops in January'}, 'when': 'costUnder', 'cents': 80, 'days': 7, 'does': 'more', 'mostCents': 5000, 'on': False}],
                     'done': [{'adId': 'adv_2', 'name': 'Kente and kitenge patterns, shop', 'day': '2026-12-28', 'did': 'more', 'wasCents': 2000, 'nowCents': 2400}, {'adId': 'adv_3', 'name': 'Harmattan sale, slideshow', 'day': '2026-12-09', 'did': 'pause', 'wasCents': None, 'nowCents': None}]}
    if path == '/v1/ads/always':
        return 200, {'ok': True, 'always': {'countriesOut': ['SN', 'CI'], 'avoid': ['home', 'clothes'], 'privacyUrl': 'https://okafordaughters.example/privacy'}}
    if path == '/v1/ads/inbox':
        t = {'adId': 'adv_1', 'ad': 'Workshop sign-ups, photo', 'lang': 'en', 'askedAt': '2026-12-28T10:00:00.000Z'}
        return 200, {'ok': True, 'talks': [
            {**t, 'id': 'aak_1', 'country': 'GH', 'words': 'Do you send the cloth to Ghana?', 'answer': 'Yes, to Accra and Kumasi within a week.', 'waits': True, 'lines': [{'id': 'aln_1', 'business': False, 'words': 'And to Tamale, before the second workshop starts?', 'at': '2026-12-29T10:00:00.000Z'}]},
            {**t, 'id': 'aak_2', 'country': None, 'words': 'Is the indigo workshop good for children?', 'answer': 'From 10 years old, with a grown-up beside them.', 'waits': False, 'lines': []}],
            'forms': [{'adId': 'adv_1', 'ad': 'Workshop sign-ups, photo', 'count': 37}]}
    if path == '/v1/ads/stops':
        if method == 'POST':
            return 200, {'ok': True, 'count': 3, 'touches': [{'id': 'adv_1', 'name': 'Workshop sign-ups, photo'}, {'id': 'adv_2', 'name': 'Kente and kitenge patterns, shop'}, {'id': 'adv_3', 'name': 'Harmattan sale, slideshow'}]}
        return 200, {'ok': True, 'stops': [{'id': 'ast_1', 'word': 'indigo', 'thing': None, 'at': '2026-12-26T10:00:00.000Z'}, {'id': 'ast_2', 'word': None, 'thing': {'kind': 'listing', 'title': 'Kente and kitenge cloth patterns, 48 seamless designs'}, 'at': '2026-12-25T10:00:00.000Z'}]}
    if path == '/v1/ads/choices':
        return 200, {'ok': True, 'choices': [{'id': 'awc_1', 'name': SAVED['name'], 'ads': 3}, {'id': 'awc_2', 'name': 'Germany, weekends', 'ads': 1}]}
    if path == '/v1/ads/choices/awc_1':
        return 200, {'ok': True, 'touches': [{'id': 'adv_2', 'name': 'Kente and kitenge patterns, shop'}, {'id': 'adv_3', 'name': 'Harmattan sale, slideshow'}]}
    if path == '/v1/ads/adv_1/leads':
        return 200, {'ok': True, 'fields': ['name', 'email', 'country'], 'questions': [{'id': 'q1', 'q': 'Which workshop would you like first?'}], 'leads': [
            {'id': 'ald_1', 'answers': {'name': 'Ama Mensah', 'email': 'ama.mensah@example.com', 'country': 'Ghana', 'q1': 'Indigo dye, please'}, 'at': '2026-12-23T10:00:00.000Z'},
            {'id': 'ald_2', 'answers': {'name': 'Lena Katharina von Hohenberg', 'email': 'lena.k@example.de', 'country': 'Germany', 'q1': 'Weaving for two'}, 'at': '2026-12-22T15:30:00.000Z'}]}
    if path == '/v1/ads/things':
        return 200, {'ok': True, 'things': [{'kind': 'listing', 'id': 'lst_1', 'title': 'Kente and kitenge cloth patterns, 48 seamless designs'}, {'kind': 'event', 'id': 'yev_1', 'title': 'Drum night, live from Kigali'}]}
    if path == '/v1/ads/videos':
        return 200, {'ok': True, 'videos': []}
    if path == '/v1/ads' and method == 'GET':
        return 200, home(st)
    if path.startswith('/v1/ads/campaigns'):
        return 200, {'ok': True, 'id': 'acm_3', 'set': 'ads_3'}
    return 200, {'ok': True, 'ad': the_ad(st)}


def prepare(page, setup):
    tid = page.get_by_test_id
    s = setup[len(C):]
    if s in STAGES:
        # One ad in any few minutes: only the place looked at gets one here.
        want = 'yarns' if s == '-stage-yarn' else 'instream'
        page.route('**/v1/ads/one', lambda r: r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(staged(setup, '/v1/ads/one')[1] if json.loads(r.request.post_data or '{}').get('place') == want else {'ok': True, 'ad': None})))
        page.reload()
        if s == '-stage-yarn':
            page.get_by_role('button', name='Ana Souza').first.click()
            tid('yarn-card').wait_for()
            for _ in range(5):
                page.keyboard.press('n')
                page.wait_for_timeout(500)
            tid('yarn-ad').wait_for(timeout=6000)
        else:
            tid('instream-ad').wait_for(timeout=9000)
        tid('ad-creator').first.wait_for()
        page.wait_for_timeout(400)
        return
    if s in ('-home', '-campaign', '-goal', '-make-start'):
        tid('ads-new-campaign').wait_for()
        if s == '-campaign':
            tid('ads-new-campaign').click()
            tid('ads-campaign-goal-menu').click()
            tid('ads-campaign-goal').get_by_role('radio').nth(3).click()
            tid('ads-campaign-name').fill('Workshops in January')
        if s == '-make-start':
            tid('ads-create').click()
            tid('ad-start-from-menu').click()
        if s == '-goal':
            tid('ads-create').click()
            tid('ad-goal-menu').click()
            tid('ad-goal').get_by_role('radio').nth(3).click()
            tid('ad-place-menu').click()
    elif s in ('-all-needs', '-all-more', '-all-rules', '-all-rule-add', '-all-always', '-all-answers', '-all-many', '-all-many-sure', '-all-file', '-all-sort', '-all-campaign'):
        tid('ads-more').wait_for()
        if s == '-all-needs':
            tid('ads-needs').scroll_into_view_if_needed()
        elif s == '-all-sort':
            tid('ads-filter').click()
            tid('ads-sort-menu').wait_for()
        elif s == '-all-campaign':
            tid('ads-campaign-edit-acm_1').click()
            tid('ads-campaign-total').scroll_into_view_if_needed()
        else:
            tid('ads-more').click()
            tid('ads-more-rules').wait_for()
            page.wait_for_timeout(300)
            if s != '-all-more':
                tid('ads-more-' + {'-all-rule-add': 'rules', '-all-many-sure': 'many'}.get(s, s[len('-all-'):])).click()
                tid({'-all-rules': 'ads-rules-did', '-all-rule-add': 'ads-rules-did', '-all-always': 'ads-always-privacy', '-all-answers': 'ads-inbox-waits', '-all-file': 'ads-file-get'}.get(s, 'ads-many-all')).wait_for()
            if s == '-all-rule-add':
                tid('ads-rule-add').click()
                tid('ads-rule-when-menu').click()
                tid('ads-rule-when-costUnder').click()
                tid('ads-rule-does-menu').click()
                tid('ads-rule-does-more').click()
            if s == '-all-many-sure':
                tid('ads-many-all').click()
                tid('ads-many-what-menu').click()
                tid('ads-many-what-delete').click()
                tid('ads-many-do').click()
                tid('ads-many-sure').wait_for()
    elif s in ('-run-more', '-run-calendar', '-run-out', '-run-out-touches', '-run-team', '-run-held', '-run-looks'):
        tid('ads-more').wait_for()
        if s not in ('-run-held', '-run-looks'):
            tid('ads-more').click()
            tid('ads-more-calendar').wait_for()
            page.wait_for_timeout(300)
        if s == '-run-calendar':
            tid('ads-more-calendar').click()
            tid('ads-calendar-day').scroll_into_view_if_needed()
        if s.startswith('-run-out'):
            tid('ads-more-out').click()
            tid('ads-out-list').wait_for()
        if s == '-run-out-touches':
            tid('ads-out-word').fill('indigo')
            tid('ads-out-find').click()
            tid('ads-out-touches').wait_for()
        if s == '-run-team':
            tid('ads-more-team').click()
            tid('ads-team-usr_b').wait_for()
    elif s in OWNER:
        tid('ad-row-adv_1').click()
        tid('ad-more-options-menu' if the_ad(setup)['state'] == 'draft' and not the_ad(setup).get('ready') else 'ad-state').wait_for()
        for step in {**{a: ['ad-next'] for a in OWNER if a.startswith('-audience')}, '-budget': ['ad-step-budget'], **{'-money' + a: ['ad-step-budget'] for a in ('', '-most', '-target', '-again', '-days')}}.get(s, []):
            tid(step).click()
            page.wait_for_timeout(300)
        if s in ('-all-busy', '-all-worth'):
            tid('ad-step-budget').click()
            if s == '-all-busy':
                tid('ad-busy-menu').click()
            else:
                tid('ad-how-menu').click()
                tid('ad-worth-menu').click()
            page.wait_for_timeout(300)
        if s == '-all-photos':
            tid('ad-photo-2').scroll_into_view_if_needed()
        if s == '-all-best':
            tid('ad-photo-results').scroll_into_view_if_needed()
        if s == '-all-copy':
            tid('ad-copy').click()
            tid('ad-copy-go').wait_for()
        if s == '-all-ready':
            tid('ad-more-options-menu').click()
            tid('ad-more-ready').click()
            tid('ad-ready-q-0').wait_for()
        if s == '-all-form':
            tid('ad-form-words-menu').click()
            tid('ad-form-options-0').scroll_into_view_if_needed()
        if s == '-audience-more':
            tid('ad-more').scroll_into_view_if_needed()
        if s == '-audience-menu':
            tid('ad-hours-menu').click()
        if s == '-audience-paste':
            tid('ad-paste').click()
            tid('ad-paste-text').fill('Cameroon, Gabon, TD, Central African Republic, Atlantis')
        if s == '-audience-save':
            tid('ad-choice-save').click()
            tid('ad-choice-name').fill('Central Africa, evenings on phones')
        if s == '-audience-update':
            tid('ad-choice-update').click()
            tid('ad-choice-touches').wait_for()
        if s == '-carousel-foot':
            tid('ad-places-preview').scroll_into_view_if_needed()
        if s in ('-make-more', '-make-words', '-make-langs', '-make-rights', '-make-poll', '-make-countdown', '-make-offer'):
            tid('ad-more-options-menu').click()
            if s == '-make-more':
                tid('ad-more-words').scroll_into_view_if_needed()
            else:
                tid('ad-more-' + ('extra' if s in ('-make-poll', '-make-countdown') else s[len('-make-'):])).click()
                tid('ad-more-sheet').wait_for()
        if s == '-make-worked':
            tid('ad-worked-open-menu').click()
        if s.startswith('-see'):
            tid('ad-see-more-menu').click()
            k = {'-see-hours': 'best', '-see-report': 'reports'}.get(s, s[len('-see-'):])
            if s == '-see':
                tid('ad-see-more-menu').scroll_into_view_if_needed()
            else:
                tid('ad-see-' + k).click()
                page.wait_for_timeout(400)
            if s == '-see-hours':
                tid('ad-see-by-menu').click()
                tid('ad-see-by').get_by_role('radio').nth(2).click()
            if s == '-see-report':
                tid('ad-report-arp_1').click()
        if s == '-make-cut':
            tid('ad-cut').scroll_into_view_if_needed()
        if s == '-make-say':
            tid('ad-step-checks').click()
            tid('ad-sentence').wait_for()
        if s == '-money-again':
            tid('ad-daily').fill('40.00')
            tid('ad-learn-again').scroll_into_view_if_needed()
        if s in ('-money', '-money-most', '-money-target'):
            tid('ad-how-menu').click()
            tid('ad-way').scroll_into_view_if_needed()
        if s == '-money-days':
            tid('ad-end-menu').click()
            tid('ad-end-none').scroll_into_view_if_needed()
        if s == '-money-left':
            tid('ad-left-open').click()
            tid('ad-left-cost').wait_for()
        if s == '-run-refused':
            tid('ad-fix-claims').click()
            tid('ad-save-send').scroll_into_view_if_needed()
        if s == '-run-say':
            tid('ad-step-audience').click()
            tid('ad-said').click()
            tid('ad-said-text').fill('Cameroon and Gabon, not Nigeria, evenings on phones')
            tid('ad-said-got').wait_for()
        if s == '-results-answers':
            tid('ad-answers').scroll_into_view_if_needed()
        if s == '-results-foot':
            tid('ad-leads').scroll_into_view_if_needed()
    elif s in SHOWN:
        page.reload()
        page.wait_for_timeout(500)
        tid('ad-events').first.wait_for(timeout=8000)
        tid('ad-events').first.scroll_into_view_if_needed()
        if s in ('-show-why', '-show-less'):
            tid('ad-mark').first.click()
            tid('ad-less').wait_for()
            if s == '-show-less':
                tid('ad-less').click()
                tid('ad-less-says').wait_for()
        if s == '-show-code':
            tid('ad-code').first.scroll_into_view_if_needed()
        if s in ('-show-poll', '-show-answered'):
            tid('ad-extra').first.scroll_into_view_if_needed()
        if s.startswith('-show-lead'):
            tid('ad-button').click()
            tid('ad-lead-sheet').wait_for()
            if s == '-show-lead-sent':
                tid('ad-lead-fill').click()
                tid('ad-lead-q1').get_by_role('radio').first.click()
                tid('ad-lead-send').click()
                tid('ad-lead-sent').wait_for()
        if s == '-show-ready':
            tid('ad-button').click()
            tid('ad-ready-0').click()
            tid('ad-ready-answer-0').wait_for()
        if s == '-show-message':
            tid('ad-button').click()
            tid('ad-ask-words').wait_for()
            tid('ad-ask-words').fill('Do you send the cloth to Ghana before the workshop?')
        if s == '-show-collection':
            tid('ad-collection-open').click()
            tid('ad-collection-page').wait_for()
    elif s in MINE_S:
        # Asked for again, so the saved ads' pictures come from the pretend server.
        if s == '-mine-less':
            page.evaluate("() => localStorage.setItem('yuh_ads_less', JSON.stringify({clothes: Date.now(), home: Date.now(), work: Date.now()}))")
        page.reload()
        tid('ads-mine-tabs').wait_for()
        if s != '-mine':
            tid('ads-mine-tabs-' + s[len('-mine-'):]).click()
    page.wait_for_timeout(700)
