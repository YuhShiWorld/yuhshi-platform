"""YuhInsights' and YuhSurvey's screen checks (session M5), read by m5.py: what the pretend server says and how each picture is reached."""
import datetime

C = 'm5-ins'
HOME = '/profile/business/insights'
SURVEYS = '/profile/surveys'
DOWN = (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'})
OWNER = ['', '-list', '-quarter', '-quiet', '-read', '-table', '-custom', '-keep', '-share', '-share-none', '-empty', '-none', '-error', '-admin', '-member', '-biz', '-report', '-report-foot', '-report-delete', '-results', '-results-words', '-results-few', '-results-wrong', '-edit', '-edit-foot', '-edit-declined', '-edit-ready', '-edit-opened', '-edit-problem', '-trends', '-trends-foot', '-trends-closed']
TAKER = ['-s', '-s-empty', '-s-error', '-s-one', '-s-one-foot', '-s-cannot', '-s-ask', '-s-ask-foot', '-s-needs', '-s-stop', '-s-sent', '-s-refused', '-s-appeal', '-s-paid', '-s-report']
STATES = [(C + n, '/profile/business' if n == '-biz' else HOME, True, C + n) for n in OWNER] + [(C + n, SURVEYS, True, C + n) for n in TAKER]

TEAM = [
    {'userId': 'usr_go1', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG', 'role': 'admin'},
    {'userId': 'usr_go2', 'username': 'kwesi.films', 'displayName': 'Kwesi Boateng', 'country': 'GH', 'role': 'member'},
    {'userId': 'usr_go3', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL', 'role': 'member'},
]
QUESTIONS = [
    {'ask': 'What do you cook with most?', 'kind': 'one', 'options': ['Gas', 'Wood or charcoal', 'Electric', 'Something else'], 'skip': False},
    {'ask': 'When do you cook at home on a working day?', 'kind': 'several', 'options': ['Morning', 'Noon', 'Evening'], 'skip': False},
    {'ask': 'How easy is it to find a pot that lasts?', 'kind': 'scale', 'options': [], 'skip': False},
    {'ask': 'What would you change about the pot you use every day?', 'kind': 'words', 'options': [], 'skip': True},
]
SAID = ['A handle that stays cool', 'A lid that fits. Mine has been too small since the day I bought it, and the steam goes everywhere.', 'Lighter, please', 'Make it easier to scrub', 'Nothing, it was my grandmother’s', 'Sell the lid on its own', 'Thicker at the bottom']


def series(days):
    end = datetime.date(2026, 12, 24)
    step = 1 if days <= 31 else 7
    first = end - datetime.timedelta(days=days - 1)
    shape = [2, 3, 1, 5, 4, 6, 8, 3, 2, 7, 9, 6, 4, 5, 12, 8, 6, 3, 9, 11, 7, 5, 10, 14, 9, 6, 8, 13, 16, 11]
    out = []
    for i in range(0, days, step):
        a = first + datetime.timedelta(days=i)
        b = first + datetime.timedelta(days=min(i + step, days) - 1)
        out.append({'from': a.isoformat(), 'to': b.isoformat(), 'orders': shape[(i // step) % 30] * (1 if step == 1 else 6)})
    return out


def numbers(days=30, quiet=False):
    if quiet:
        return {'visitors': None, 'orders': 0, 'repeat': 0, 'countries': None, 'series': [{**s, 'orders': 0} for s in series(days)], 'byCountry': [], 'others': 0}
    s = series(days)
    total = sum(x['orders'] for x in s)
    per = [('NG', 0.34), ('GH', 0.22), ('GB', 0.14), ('BA', 0.09), ('PL', 0.06)]
    by = [{'country': c, 'orders': round(total * x)} for c, x in per]
    return {'visitors': 4812, 'orders': total, 'repeat': 61, 'countries': 23, 'series': s, 'byCountry': by, 'others': total - sum(x['orders'] for x in by)}


LIST = [
    {'id': 'irp_1', 'kind': 'report', 'name': 'December, for the bank', 'at': '2026-12-24T09:00:00.000Z', 'state': None, 'sharedWith': ['usr_go1', 'usr_go2', 'usr_go3']},
    {'id': 'svy_1', 'kind': 'survey', 'name': 'How you cook at home', 'at': '2026-12-20T09:00:00.000Z', 'state': 'open', 'sharedWith': ['usr_go2']},
    {'id': 'svy_2', 'kind': 'survey', 'name': 'Names for our new pepper sauce', 'at': '2026-12-19T09:00:00.000Z', 'state': 'draft', 'sharedWith': []},
    {'id': 'irp_2', 'kind': 'report', 'name': 'Before and after the market in Kumasi', 'at': '2026-11-30T09:00:00.000Z', 'state': None, 'sharedWith': []},
]


def home(k, days):
    role = 'admin' if k == '-admin' else 'member' if k == '-member' else 'owner'
    mine = [{**x, 'sharedWith': None} for x in LIST[:2]] if role == 'member' else [x for x in LIST if x['kind'] == 'survey'] + [{**LIST[0], 'sharedWith': None}] if role == 'admin' else LIST
    s = series(days)
    return {'ok': True, 'orgId': 'org_1', 'name': 'Adom Foods', 'kind': 'nonprofit' if k.startswith('-edit') else 'company', 'role': role, 'days': days, 'from': s[0]['from'], 'to': s[-1]['to'], 'first': '2026-06-28', 'today': '2026-12-24', 'numbers': numbers(days, k in ('-quiet', '-empty')) if role == 'owner' else None, 'list': [] if k == '-empty' else mine, 'team': [] if role == 'member' or k == '-share-none' else TEAM if role == 'owner' else TEAM[1:], 'trends': None if role == 'member' else {'until': None, 'included': k == '-trends'}}


def draft(state='draft', **more):
    return {'id': 'svy_2', 'kind': 'survey', 'address': None, 'pictures': [], 'orgId': 'org_1', 'title': 'How you cook at home', 'purpose': 'We make pots, and want to know what people cook with before we design the next one.', 'lang': 'en', 'countries': ['GH', 'NG'], 'questions': QUESTIONS, 'minutes': 5, 'hourCents': 1200, 'people': 100, 'openDays': 14, 'registered': '', 'state': state, 'reason': None, 'note': None, 'payCents': 100, 'feeCents': 35, 'totalCents': 13500, 'lowFee': False, 'missing': [], 'closesAt': None, **more}


def card(i=1):
    x = {1: ('How you cook at home', 'Adom Foods', 5, 100, 4), 2: ('The sounds you wake up to in the city', 'Okafor and Daughters Textile Studio', 12, 240, 14)}[i]
    return {'id': f'svy_{i}', 'kind': 'survey', 'site': None, 'pictures': 0, 'tasks': 0, 'business': x[1], 'title': x[0], 'purpose': 'We make pots, and want to know what people cook with before we design the next one. Your answers decide its size and its lid.', 'lang': 'en', 'minutes': x[2], 'payCents': x[3], 'questions': x[4], 'closesAt': '2027-01-07T10:00:00.000Z'}


def take(state, i=1, **more):
    c = card(i)
    return {'id': f'svt_{state}', 'kind': 'survey', 'surveyId': c['id'], 'title': c['title'], 'business': c['business'], 'state': state, 'payCents': c['payCents'], 'sentAt': None if state == 'started' else '2026-12-24T09:00:00.000Z', 'until': '2026-12-24T10:30:00.000Z', 'paysBy': None if state == 'started' else '2026-12-27T09:00:00.000Z', 'reason': 'notRead' if state in ('refused', 'appealed', 'final') else None, 'appealBy': '2026-12-31T09:00:00.000Z' if state == 'refused' else None, 'kept': True, **more}


ONE = {'-s-ask': 'started', '-s-ask-foot': 'started', '-s-needs': 'started', '-s-stop': 'started', '-s-sent': 'sent', '-s-refused': 'refused', '-s-appeal': 'refused', '-s-paid': 'paid'}


def said(st, method, path):
    k = st[len(C):]
    if path == '/v1/orgs' and k == '-none':
        return 200, {'ok': True, 'orgs': []}
    if path == '/v1/insights':
        return DOWN if k == '-error' else (200, home(k, 90 if k == '-quarter' else 30))
    if path.startswith('/v1/insights/shares/'):
        return 200, {'ok': True, 'sharedWith': ['usr_go2']}
    if path.startswith('/v1/insights/reports'):
        s = series(30)
        return 200, {'ok': True, 'report': {'id': 'irp_1', 'orgId': 'org_1', 'business': 'Adom Foods', 'name': 'December, for the bank', 'days': 30, 'from': s[0]['from'], 'to': s[-1]['to'], 'numbers': numbers(), 'at': '2026-12-24T09:00:00.000Z', 'mine': True, 'sharedWith': ['usr_go1', 'usr_go2']}}
    if path.startswith('/v1/insights/surveys/'):
        few = k == '-results-few'
        totals = [{'kind': 'one', 'answered': 40, 'counts': [19, 14, 5, 2], 'words': []}, {'kind': 'several', 'answered': 40, 'counts': [22, 9, 37], 'words': []}, {'kind': 'scale', 'answered': 40, 'counts': [4, 7, 12, 11, 6], 'words': []}, {'kind': 'words', 'answered': len(SAID), 'counts': [], 'words': SAID}]
        return 200, {'ok': True, 'survey': {'id': 'svy_1', 'kind': 'survey', 'orgId': 'org_1', 'title': 'How you cook at home', 'lang': 'en', 'state': 'open', 'people': 100, 'questions': QUESTIONS, 'closesAt': '2027-01-07T10:00:00.000Z', 'manage': True, 'sharedWith': ['usr_go2']}, 'results': {'answered': 3 if few else 42, 'shown': 0 if few else 40, 'totals': None if few else totals, 'countries': [] if few else [{'country': 'GH', 'answered': 22}, {'country': 'NG', 'answered': 18}]}}
    if path == '/v1/insights/trends':
        on = k != '-trends-closed'
        rows = lambda *x: [{'name': n, 'level': l} for n, l in x]
        return 200, {'ok': True, 'orgId': 'org_1', 'owner': True, 'open': on, 'until': '2027-01-24T10:00:00.000Z' if on else None, 'included': on, 'country': '', 'day': '2026-12-24' if on else None, 'kinds': {'topics': rows(('Jollof', 'fast'), ('Street dance', 'growing'), ('Learning Kiswahili', 'new'), ('Sunrise', 'steady'), ('Old family recipes', 'slowing')) if on else [], 'market': rows(('ebooks', 'growing'), ('comics', 'steady')) if on else [], 'events': []}}
    if path == '/v1/surveys/mine':
        if k in ('-s-empty',):
            return 200, {'ok': True, 'items': []}
        return 200, {'ok': True, 'items': [take(ONE[k])] if k in ONE else [take('sent'), take('paid', 2), take('refused', 1, id='svt_x', surveyId='svy_9', title='Names for our new pepper sauce')]}
    if path == '/v1/surveys' and method == 'GET':
        return DOWN if k == '-s-error' else (200, {'ok': True, 'items': [] if k == '-s-empty' else [card(1), card(2)]})
    if path.endswith('/edit'):
        return 200, {'ok': True, 'survey': draft('declined', reason='unclear', note='Say what “easy to find” means: near you, or for a fair price?') if k == '-edit-declined' else draft('ready') if k == '-edit-ready' else draft('open') if k == '-edit-opened' else draft()}
    if path == '/v1/surveys' or (path.startswith('/v1/surveys/') and method == 'PUT'):
        return 422, {'ok': False, 'code': 'invalid', 'field': 'questions', 'message': 'Question 1 can’t ask for or share phone numbers, addresses, other apps, links or payment details.'}
    if path.startswith('/v1/surveys/') and method == 'GET':
        t = take(ONE[k]) if k in ONE else None
        return 200, {'ok': True, 'survey': {**card(1), 'words': True, 'take': t, 'cannot': 'language' if k == '-s-cannot' else None, **({'ask': QUESTIONS} if t and t['state'] == 'started' else {})}}
    if path.startswith('/v1/surveys/'):
        return 200, {'ok': True}
    return None


def show(page, name):
    page.get_by_test_id(name).first.scroll_into_view_if_needed()


def prepare(page, setup):
    k = setup[len(C):]
    tid = page.get_by_test_id
    tap = lambda *names: [tid(n).first.click() for n in names]
    if k == '-biz':
        show(page, 'biz-insights')
    elif k in TAKER:
        if k == '-s-error':
            tid('surveys-problem').wait_for()
        elif k == '-s-empty':
            tid('surveys-empty').wait_for()
        elif k != '-s':
            tid('survey-see-svy_1').first.click() if k not in ONE else tid('survey-mine-svy_1').click()
            tid('screen-survey.one').first.wait_for()
            tid('ask-0' if ONE.get(k) == 'started' else f'survey-now-{ONE[k]}' if k in ONE else 'survey-pairs').wait_for()
            if k == '-s-one-foot':
                show(page, 'survey-start')
            if k == '-s-cannot':
                show(page, 'survey-cannot')
            if k == '-s-ask':
                tap('ask-0-one-1', 'ask-1-several-2', 'ask-2-scale-4')
                show(page, 'ask-0')
            if k == '-s-ask-foot':
                show(page, 'survey-one-send')
            if k == '-s-needs':
                show(page, 'survey-one-send')
                tap('survey-one-send')
                tid('ask-0-problem').wait_for()
                show(page, 'ask-0')
            if k == '-s-stop':
                show(page, 'survey-one-stop')
                tap('survey-one-stop')
                tid('survey-gone-yes').wait_for()
            if k == '-s-appeal':
                tap('survey-appeal')
                tid('survey-appeal-words').wait_for()
            if k == '-s-report':
                show(page, 'survey-report')
                tap('survey-report')
                tid('work-report-send').wait_for()
    else:
        tid({'-error': 'ins-problem', '-none': 'ins-none'}.get(k, 'ins-how')).wait_for()
        if k == '-quarter':
            tap('ins-days-90')
            page.wait_for_timeout(400)
            show(page, 'ins-chart')
        if k in ('-list', '-empty', '-admin', '-member'):
            show(page, 'ins-empty' if k == '-empty' else 'ins-row-svy_1')
        if k in ('-read', '-table'):
            show(page, 'ins-chart')
            tap('ins-bar-20' if k == '-read' else 'ins-chart-turn')
        if k == '-custom':
            tap('ins-days-custom')
            tid('ins-days-show').wait_for()
        if k == '-keep':
            show(page, 'ins-keep')
            tap('ins-keep')
            tid('ins-keep-name').wait_for()
        if k in ('-report', '-report-foot', '-report-delete', '-share', '-share-none'):
            show(page, 'ins-row-irp_1')
            tap('ins-row-irp_1')
            tid('report-under').wait_for()
            if k != '-report':
                show(page, 'report-delete')
            if k == '-report-delete':
                tap('report-delete')
                tid('report-delete-yes').wait_for()
            if k.startswith('-share'):
                tap('report-share')
                tid('ins-share-sheet').wait_for()
        if k.startswith('-results'):
            show(page, 'ins-row-svy_1')
            tap('ins-row-svy_1')
            tid('results-state').wait_for()
            if k in ('-results-words', '-results-wrong'):
                tid('ins-answers').last.scroll_into_view_if_needed()
            if k == '-results-wrong':
                tap('ins-not-right-0')
                tid('results-report-yes').wait_for()
        if k.startswith('-edit'):
            show(page, 'ins-new-survey' if k in ('-edit', '-edit-problem') else 'ins-row-svy_2')
            tap('ins-new-survey' if k in ('-edit', '-edit-problem') else 'ins-row-svy_2')
            tid('survey-results' if k == '-edit-opened' else 'survey-title').wait_for()
            if k == '-edit':
                show(page, 'survey-q-0')
            if k == '-edit-foot':
                show(page, 'survey-cost')
            if k == '-edit-problem':
                show(page, 'survey-send')
                tap('survey-send')
                tid('survey-problem-questions').wait_for()
                show(page, 'survey-problem-questions')
        if k.startswith('-trends'):
            show(page, 'ins-trends')
            tap('ins-trends')
            tid('trends-closed' if k == '-trends-closed' else 'trend-topics-0').wait_for()
            if k == '-trends-foot':
                show(page, 'trends-until')
    page.wait_for_timeout(600)
