"""Bring it to people (owner, 2026-12-25; registers/ads.v1.json bring, areas, second): screen checks read by m5.py.

The button on something of your own, its sheet from choosing to sent, and in YuhAds home the one ad over several formats
and a second person for a big daily amount.
"""
import os

C = 'm5-bring'
ADS = '/profile/business/ads'
EVENT = '/world/events/event?id=yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2'
SHEET = ['-button', '-sheet', '-sheet-foot', '-other', '-photo', '-photo-foot', '-refused', '-going', '-nobody', '-many', '-failed', '-done', '-done-money', '-done-second']
HOME = ['-home', '-formats', '-days', '-settings', '-second', '-second-set', '-second-alone', '-over', '-asks', '-asked']
# The button where it stands on each other thing of your own: another state's screen, answered as if it were yours.
ON = {'-on-item': ('m3-item', '/market', 'mine'), '-on-app': ('m3-store-app', '/market', 'mine'), '-on-service': ('m3-work-service', '/work', 'mine'), '-on-course': ('m4-course-mine', '/home/lessons', 'open'),
      '-on-shop': ('m5-shop', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', 'mine')}
STATES = [(C + n, EVENT, True, C + n) for n in SHEET] + [(C + n, ADS, True, C + n) for n in HOME] + [(C + n, p, True, C + n) for n, (_of, p, _how) in ON.items()]

TITLE = 'Jollof rice cook-along for families, its many cousins and the friendly arguments'
BUSINESS = 'Okafor and Daughters Textile Studio'
FORMATS = [('event', [], ['events', 'home']), ('photo', ['16:9', '1:1', '4:5'], ['home', 'watch', 'end']), ('break', ['1:1'], ['hop']), ('yarn', ['9:16'], ['yarns']), ('search', ['1:1'], ['search'])]
NOTHING = {'views': 0, 'clicks': 0, 'reached': None, 'spentCents': 0, 'todayCents': 0, 'byPlace': []}


def bring(st, state='team', **more):
    return {'id': 'acm_b1', 'orgId': 'org_1', 'title': TITLE, 'thing': {'kind': 'event', 'id': 'yev_1'}, 'dailyCents': 1000, 'paused': False, 'state': state, 'endsOn': '2027-01-01',
            'formats': [{'id': f'adv_b{i}', 'format': f, 'state': state, 'shapes': s if 'photo' in st or 'refused' in st else [], 'areas': a} for i, (f, s, a) in enumerate(FORMATS)], 'results': NOTHING, **more}


def second(st):
    s = {'fromCents': None, 'limitCents': None, 'totalCents': 3500, 'over': False, 'mayChoose': True, 'others': st != C + '-second-alone', 'ask': None}
    if st in (C + '-over', C + '-asks', C + '-asked', C + '-done-second', C + '-second-set'):
        s.update(fromCents=3000, limitCents=3000, over=st != C + '-second-set')
    if st in (C + '-asks', C + '-asked'):
        mine = st == C + '-asked'
        s.update(ask={'cents': 3500, 'by': 'Amara Ngozi Adaeze Okafor-Eze', 'mine': mine, 'mayAnswer': not mine})
    return s


def home(st):
    from . import m5_adsfb as fb
    h = fb.home('m5-fb-home')
    camp = {'id': 'acm_b1', 'name': TITLE, 'goal': 'traffic', 'dailyCents': 1000, 'paused': False, 'bring': {'kind': 'event', 'id': 'yev_1'}, 'sets': [{'id': 'ads_b1', 'name': TITLE}]}
    states = ['running', 'running', 'team', 'fix', 'running']
    ads = [fb.ad(f'b{i}', TITLE, format=f, cards=[], state=states[i], thing={'kind': 'event', 'id': 'yev_1', 'title': TITLE, 'live': True}, bring='acm_b1', startsOn='2026-12-20', campaign={k: camp[k] for k in ('id', 'name', 'goal', 'dailyCents')}, setId='ads_b1',
                 results={**fb.NOTHING, 'views': 2400 - i * 500, 'clicks': 61 - i * 11}) for i, (f, _s, _a) in enumerate(FORMATS)]
    return {**h, 'ads': ads + h['ads'], 'campaigns': [camp] + h['campaigns']}


def yours(x, how, top=True):
    if isinstance(x, list):
        return [yours(y, how, False) for y in x]
    if not isinstance(x, dict):
        return x
    x = {k: yours(v, how, False) for k, v in x.items()}
    if how == 'mine' and 'mine' in x:
        x['mine'] = True
    if how == 'open' and 'lessons' in x and 'status' in x:
        x['status'] = 'open'
    return x


def elsewhere(api, st, method, path, req):
    from types import SimpleNamespace
    from . import m3, m4, m5
    of, _p, how = ON[st[len(C):]]
    r = {'m3': m3, 'm4': m4, 'm5': m5}[of[:2]].answer(SimpleNamespace(**{**vars(api), 'setup': of}), method, path, req)
    return (r[0], yours(r[1], how), *r[2:]) if r and method == 'GET' else r


def said(st, method, path):
    if path == '/v1/orgs':
        one = {'id': 'org_1', 'name': BUSINESS, 'role': 'owner', 'asked': False, 'owner': {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}}
        return 200, {'ok': True, 'orgs': [] if st == C + '-nobody' else [one, {**one, 'id': 'org_2', 'name': 'Boateng Film Company', 'role': 'admin'}] if st == C + '-many' else [one]}
    if path == '/v1/ads/bring' and method == 'GET':
        if st == C + '-failed':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        return 200, {'ok': True, 'title': TITLE, 'headline': 'Jollof rice cook-along for families', 'own': {'formats': ['event'], 'areas': ['events', 'home']}, 'photo': {'formats': ['photo', 'break', 'yarn', 'search'], 'areas': ['search', 'hop', 'watch', 'end', 'yarns']},
                     'areas': {'events': 48000, 'home': 210000, 'search': 96000, 'hop': None, 'watch': 134000, 'end': 22000, 'yarns': None}, 'amounts': [500, 1000, 2000], 'leastDaily': 500, 'mostDaily': 500000, 'tap': {'low': 30, 'high': 60},
                     'leftCents': 0 if st == C + '-done-money' else 6200, 'going': bring(st, 'running', results={**NOTHING, 'views': 5400, 'clicks': 141, 'spentCents': 4230}) if st == C + '-going' else None, 'test': True}
    if path == '/v1/ads/bring':
        return 201, {'ok': True, 'bring': bring(st, 'draft')}
    if path.endswith('/picture') and method == 'POST':
        return 200, {'ok': True, 'status': 'refused' if st == C + '-refused' else 'shown'}
    if path.startswith('/v1/ads/bring/'):
        return 200, {'ok': True, 'bring': bring(st, 'running' if st == C + '-done-money' else 'team'), 'second': second(st)}
    if path.startswith('/v1/ads/second'):
        return 200, {'ok': True, 'second': second(st)}
    if path == '/v1/ads' and method == 'GET':
        return 200, home(st)
    return None


def prepare(page, setup):
    tid = page.get_by_test_id
    s = setup[len(C):]
    if s in ON:
        from . import m3, m4, m5
        {'m3': m3, 'm4': m4, 'm5': m5}[ON[s][0][:2]].prepare(page, ON[s][0])
        tid('bring').first.wait_for()
        tid('bring').first.scroll_into_view_if_needed()
        return page.wait_for_timeout(500)
    foot = lambda x: tid(x).scroll_into_view_if_needed()
    if s in SHEET:
        tid('bring').wait_for()
        foot('bring')
        if s == '-button':
            return page.wait_for_timeout(500)
        tid('bring').click()
        tid({'-nobody': 'bring-no-business', '-failed': 'bring-failed', '-going': 'bring-going'}.get(s, 'bring-amount')).wait_for()
        if s == '-other':
            tid('bring-amount').get_by_role('radio').last.click()
            tid('bring-amount-own').fill('2')
        if s in ('-photo', '-photo-foot', '-refused'):
            foot('bring-photo')
            with page.expect_file_chooser() as fc:
                tid('bring-photo').click()
            fc.value.set_files(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fixtures', 'ad-wide.jpg'))
            tid('bring-words').wait_for()
            tid('bring-words').fill('Cook with us from your own kitchen. Bring the whole family and one strong opinion.')
        if s == '-refused' or s.startswith('-done'):
            tid('bring-send').click()
            tid('bring-photo-problem' if s == '-refused' else 'bring-done').wait_for()
        if s in ('-sheet-foot', '-photo-foot'):
            foot('bring-cost')
        if s == '-photo':
            foot('bring-photo-part')
        if s == '-refused':
            foot('bring-photo-problem')
    else:
        tid('ads-bring-acm_b1').wait_for()
        if s == '-home':
            foot('ads-bring-acm_b1')
        if s == '-formats':
            tid('ads-bring-formats-acm_b1').click()
            foot('ads-bring-formats-acm_b1')
        if s == '-days':
            tid('ads-bring-days-acm_b1').click()
            tid('ads-bring-days-choice').wait_for()
        if s == '-settings':
            tid('ads-campaign-edit-acm_b1').click()
            tid('ads-campaign-budget').wait_for()
        if s.startswith('-second'):
            tid('ads-second').click()
            tid('ads-second-choice').wait_for()
            if s != '-second':
                tid('ads-second-choice').get_by_role('radio').last.click()
        if s in ('-over', '-asks', '-asked'):
            foot('ads-second-now')
    page.wait_for_timeout(700)
