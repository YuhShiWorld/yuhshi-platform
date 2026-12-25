"""YuhOpportunity: the screen checks (session M5), read by m5.py: what the pretend server says and how each picture is reached."""
from . import m5_insights as ins
from . import m5_talent as talent

C = 'm5-opp'
PATH = '/profile/opportunities'
STATES = [(C + n, PATH, True, C + n) for n in ['', '-foot', '-empty', '-partly', '-paid', '-together', '-no', '-looking', '-looking-foot', '-fits']]
WHO = {'userId': 'usr_go1', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'}
BRIEF = {'id': 'cmp_1', 'orgId': 'org_1', 'brand': 'Sahel Sun Hats', 'logo': None, 'title': 'Show how you keep the sun off', 'line': 'One hat, one ordinary hot day.', 'lang': 'en', 'category': 'fashion', 'post': {'kind': 'glints', 'count': 2, 'days': 14}, 'changes': 1, 'countries': [], 'languages': ['en', 'fr'], 'payCents': 15000, 'youGetCents': 15000, 'applyBy': '2027-01-06', 'place': None}


def course(n, title, subject, price):
    return {'id': f'crs_{n}', 'title': title, 'about': None, 'subject': subject, 'level': 'any', 'language': 'en', 'outcomes': [], 'audience': 'everyone', 'priceCents': price, 'link': f'https://yuhshi.com/courses/{n}', 'teacher': {'userId': 'usr_t1', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL'}, 'youTeach': False, 'status': 'open', 'reason': None, 'previewId': None, 'lessonCount': 6, 'seconds': 3600, 'still': None, 'joined': False, 'finished': False, 'share': 0, 'rating': None, 'learners': None}


def event(n, title, price):
    return {'id': f'evt_{n}', 'title': title, 'about': None, 'topic': 'workshop', 'place': 'NG', 'language': 'en', 'startsAt': '2027-01-09T18:00:00.000Z', 'minutes': 60, 'audience': 'everyone', 'spaceId': None, 'host': WHO, 'youAreHost': False, 'youAreGoing': False, 'full': False, 'live': False, 'cancelled': False, 'priceCents': price}


def said(st, method, path):
    k = st[len(C):]
    empty = k == '-empty'
    if path == '/v1/talent/projects':
        return 200, {'ok': True, 'items': [] if empty else [talent.P, talent.P2], 'more': False, 'answers': [], 'offers': True}
    if path == '/v1/campaigns':
        return ins.DOWN if k == '-partly' else (200, {'ok': True, 'items': [] if empty else [BRIEF], 'more': False, 'brand': False})
    if path == '/v1/surveys':
        return 200, {'ok': True, 'items': [] if empty else [talent.CARD, ins.card(2)]}
    if path == '/v1/learn/courses':
        return 200, {'ok': True, 'courses': [] if empty else [course(1, 'Bread from six kitchens, with what you have at home', 'cooking', 1200), course(2, 'Drawing the street you live on', 'art', None)]}
    if path == '/v1/events':
        return 200, {'ok': True, 'events': [] if empty else [event(1, 'Weaving night: aso oke for beginners', 500), event(2, 'Songs our grandmothers sang', None)]}
    if path == '/v1/work/offers':
        return 200, {'ok': True, 'seller': {}, 'services': [{'id': 'wsv_1', 'category': 'design', 'hasLive': True, 'paused': False, 'takenDown': False}]}
    return None


def prepare(page, setup):
    k = setup[len(C):]
    tid = page.get_by_test_id
    tid('opp-partly' if k == '-partly' else 'opp-mission:what-we-eat' if k == '-empty' else 'opp-tpr_1').wait_for()
    if k in ('-looking', '-looking-foot', '-fits'):
        tid('opp-looking').click()
        for part, what in (('opp-work', 'voice'), ('opp-learn', 'cooking')):
            tid(f'{part}-menu').click()
            tid(f'{part}-{what}').click()
        if k == '-looking-foot':
            ins.show(page, 'opp-fits')
        if k == '-fits':
            page.keyboard.press('Escape')
            tid('opp-chosen').wait_for()
    if k == '-foot':
        ins.show(page, 'opp-more')
    if k in ('-paid', '-empty'):
        tid('opp-kinds-paid').click()
    if k == '-empty':
        tid('opp-empty').wait_for()
    if k == '-together':
        tid('opp-kinds-together').click()
        tid('opp-mission:what-we-eat').wait_for()
    if k == '-no':
        tid('opp-no-tpr_1').click()
        tid('opp-undo-tpr_1').wait_for()
