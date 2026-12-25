"""Finding talent and user tests: the screen checks (session M5), read by m5.py: what the pretend server says and how each picture is reached."""
from . import m5_insights as ins

C = 'm5-tal'
HOME = '/profile/business/talent'
PROJECTS = '/work/projects'
DOWN = ins.DOWN
BIZ = ['', '-empty', '-none', '-error', '-biz', '-new', '-new-foot', '-new-problem', '-declined', '-answers', '-answers-foot', '-answers-none', '-no', '-close', '-test', '-test-try', '-test-foot', '-test-problem', '-results']
PEOPLE = ['-p', '-p-foot', '-p-empty', '-p-first', '-p-one', '-p-one-foot', '-p-short', '-p-service', '-p-sent', '-p-asked', '-p-back']
TAKER = ['-t', '-t-one', '-t-one-foot', '-t-ask', '-t-pictures', '-t-bigger', '-t-tasks', '-t-needs']
STATES = [(C + n, '/profile/business' if n == '-biz' else HOME, True, C + n) for n in BIZ] + [(C + n, PROJECTS, True, C + n) for n in PEOPLE] + [(C + n, ins.SURVEYS, True, C + n) for n in TAKER]

BRIEF = 'We bottle six pepper sauces in Kumasi and need a label for each, in Twi and English.\n\nAt the end we want six files ready for the printer. The names and the recipes are ready; the drawings are not.'
P = {'id': 'tpr_1', 'business': 'Adom Foods', 'title': 'Labels for six pepper sauces', 'brief': BRIEF, 'lang': 'en', 'category': 'design', 'languages': ['en', 'ak'], 'people': 2, 'budget': 12000, 'wantedDays': 14, 'closesAt': '2027-01-04T10:00:00.000Z'}
P2 = {**P, 'id': 'tpr_2', 'business': 'Okafor and Daughters Textile Studio', 'title': 'A warm voice for a two-minute film about weaving, in Igbo', 'category': 'voice', 'languages': ['ig'], 'people': 1, 'budget': 45000, 'wantedDays': None}
P3 = {**P, 'id': 'tpr_3', 'title': 'Our menu in French and Portuguese', 'category': 'translation', 'budget': 8000}
TEAM = {'orgId': 'org_1', 'openDays': 14, 'state': 'open', 'reason': None, 'note': None, 'missing': [], 'isNew': False}
PERSON = [
    {'userId': 'usr_go1', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'},
    {'userId': 'usr_go2', 'username': 'kwesi.films', 'displayName': 'Kwesi Boateng', 'country': 'GH'},
    {'userId': 'usr_go3', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL'},
]
SAID = ['I would start with the hottest one and let the other five follow from it. I have drawn labels for two honey makers in Enugu, in English and Igbo; a friend in Kumasi checks my Twi.', 'Six labels, two rounds of drawings, ready for the printer in ten days.', 'I draw by hand first. Your names make me think of six small fires.']
GIVEN = [
    {'id': 'tan_1', 'state': 'sent', 'person': PERSON[0], 'words': SAID[0], 'isNew': True, 'serviceId': 'wsv_1', 'service': 'Labels and packaging people read', 'from': 9000, 'jobId': None},
    {'id': 'tan_2', 'state': 'asked', 'person': PERSON[1], 'words': SAID[1], 'isNew': False, 'serviceId': 'wsv_2', 'service': 'Print design', 'from': None, 'jobId': 'wjb_1'},
    {'id': 'tan_3', 'state': 'no', 'person': PERSON[2], 'words': SAID[2], 'isNew': False, 'serviceId': None, 'service': 'Hand-drawn pictures', 'from': 15000, 'jobId': None},
]
MINE = {'id': 'tan_9', 'projectId': 'tpr_3', 'title': P3['title'], 'business': 'Adom Foods', 'category': 'translation', 'state': 'sent', 'jobId': None, 'words': 'Both are languages I grew up with. I would keep the names of the dishes and explain them in a line below.', 'at': '2026-12-24T09:00:00.000Z'}
TASKS = [
    {'ask': 'Find out which sauce is the hottest', 'kind': 'task', 'options': [], 'skip': False},
    {'ask': 'Put two bottles of it in the basket', 'kind': 'task', 'options': [], 'skip': False},
    {'ask': 'How clear was the price?', 'kind': 'scale', 'options': [], 'skip': False},
    {'ask': 'What held you up?', 'kind': 'words', 'options': [], 'skip': True},
]
PICS = [{'id': 'pho_1', 'status': 'shown', 'width': 390, 'height': 844}, {'id': 'pho_2', 'status': 'shown', 'width': 390, 'height': 844}]
TEST = {**ins.draft(), 'id': 'svy_5', 'kind': 'test', 'address': 'https://try.adom-foods.example/new-shop', 'pictures': PICS, 'title': 'Order a sauce on our new page', 'purpose': 'We are changing our shop page and want to see where people get stuck before it opens.', 'questions': TASKS, 'minutes': 5}
CARD = {**ins.card(1), 'id': 'svy_5', 'kind': 'test', 'site': 'try.adom-foods.example', 'pictures': 2, 'tasks': 2, 'questions': 2, 'title': TEST['title'], 'purpose': TEST['purpose']}
PICTURE = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 844"><rect width="390" height="844" fill="#FFF7ED"/><rect x="24" y="60" width="200" height="28" rx="6" fill="#9A3412"/><rect x="24" y="120" width="342" height="260" rx="20" fill="#FDBA74"/><rect x="24" y="410" width="260" height="20" rx="6" fill="#7C2D12"/><rect x="24" y="446" width="320" height="14" rx="6" fill="#FED7AA"/><rect x="24" y="470" width="280" height="14" rx="6" fill="#FED7AA"/><rect x="24" y="540" width="342" height="56" rx="28" fill="#C2410C"/></svg>'


def said(st, method, path):
    k = st[len(C):]
    if path == '/v1/orgs' and k == '-none':
        return 200, {'ok': True, 'orgs': []}
    if path == '/v1/talent':
        if k == '-error':
            return DOWN
        empty = k in ('-empty', '-new', '-new-foot', '-new-problem')
        return 200, {'ok': True, 'orgId': 'org_1', 'name': 'Adom Foods', 'projects': [] if empty else [{**P, **TEAM, 'isNew': True}, {**P3, **TEAM, 'state': 'declined' if k == '-declined' else 'team'}, {**P2, **TEAM, 'state': 'closed', 'title': 'A voice for our radio spot'}], 'tests': [] if empty else [{'id': 'svy_5', 'title': TEST['title'], 'state': 'open' if k == '-results' else 'draft', 'closesAt': '2027-01-07T10:00:00.000Z'}]}
    if path.endswith('/answers'):
        if k == '-declined':
            return 200, {'ok': True, 'project': {**P3, **TEAM, 'state': 'declined', 'reason': 'personal', 'note': 'Leave out the age. Say which kind of French you need instead.'}, 'answers': []}
        return 200, {'ok': True, 'project': {**P, **TEAM}, 'answers': [] if k == '-answers-none' else GIVEN}
    if path == '/v1/talent/projects' and method == 'POST':
        return 422, {'ok': False, 'code': 'invalid', 'field': 'brief', 'message': 'A project can’t share phone numbers, addresses, other apps, links or payment details. Everything stays in YuhShi.'}
    if path == '/v1/talent/projects':
        none = k in ('-p-empty', '-p-first')
        return 200, {'ok': True, 'items': [] if k == '-p-empty' else [P, P2], 'more': k == '-p-foot', 'answers': [] if none else [MINE, {**MINE, 'id': 'tan_8', 'projectId': 'tpr_8', 'title': 'Names for our new pepper sauce', 'state': 'no'}], 'offers': k != '-p-first'}
    if path == '/v1/talent/projects/tpr_3' or (path == '/v1/talent/projects/tpr_1' and method == 'GET'):
        mine = {**MINE, 'state': 'asked', 'jobId': 'wjb_1'} if k == '-p-asked' else MINE if k in ('-p-sent', '-p-back') else None
        return 200, {'ok': True, 'project': {**(P3 if mine else P), 'answer': mine, 'cannot': 'service' if k == '-p-service' else None, 'services': [] if k == '-p-service' else [{'id': 'wsv_1', 'title': 'Labels and packaging people read', 'category': 'design'}, {'id': 'wsv_2', 'title': 'Hand-drawn pictures for books', 'category': 'design'}]}}
    if path.startswith('/v1/talent/'):
        return 422, {'ok': False, 'code': 'invalid', 'field': 'words', 'message': 'Say a little more about how you would do it.'}
    if path.startswith('/v1/insights/surveys/'):
        totals = [{'kind': 'task', 'answered': 40, 'counts': [31, 6, 3], 'words': []}, {'kind': 'task', 'answered': 40, 'counts': [12, 17, 11], 'words': []}, {'kind': 'scale', 'answered': 40, 'counts': [4, 7, 12, 11, 6], 'words': []}, {'kind': 'words', 'answered': 3, 'counts': [], 'words': ['The basket is at the very bottom', 'I thought the picture was the button', 'Nothing']}]
        return 200, {'ok': True, 'survey': {'id': 'svy_5', 'kind': 'test', 'orgId': 'org_1', 'title': TEST['title'], 'lang': 'en', 'state': 'open', 'people': 100, 'questions': TASKS, 'closesAt': '2027-01-07T10:00:00.000Z', 'manage': True, 'sharedWith': []}, 'results': {'answered': 42, 'shown': 40, 'totals': totals, 'countries': []}}
    if path.startswith('/v1/insights'):
        return 200, ins.home('', 30)
    if path.endswith('/edit'):
        return 200, {'ok': True, 'survey': TEST}
    if path.startswith('/v1/surveys/') and method == 'PUT':
        return 422, {'ok': False, 'code': 'invalid', 'field': 'address', 'message': 'Write the whole address of the page. It has to start with https://'}
    if path == '/v1/surveys/mine':
        return 200, {'ok': True, 'items': [{**ins.take('started'), 'kind': 'test', 'surveyId': 'svy_5', 'title': TEST['title']}] if k in ('-t-ask', '-t-pictures', '-t-bigger', '-t-tasks', '-t-needs') else []}
    if path == '/v1/surveys':
        return 200, {'ok': True, 'items': [CARD, ins.card(2)]}
    if path.startswith('/v1/surveys/') and method == 'GET':
        on = k in ('-t-ask', '-t-pictures', '-t-bigger', '-t-tasks', '-t-needs')
        return 200, {'ok': True, 'survey': {**CARD, 'words': True, 'take': {**ins.take('started'), 'kind': 'test', 'surveyId': 'svy_5', 'title': TEST['title']} if on else None, 'cannot': None, **({'ask': TASKS, 'try': {'address': TEST['address'], 'pictures': PICS}} if on else {})}}
    return None


show = ins.show


def prepare(page, setup):
    k = setup[len(C):]
    # The pictures of a user test: a drawing of a shop page on a phone.
    page.route('**/v1/surveys/*/pictures/*', lambda r: r.fulfill(status=200, content_type='image/svg+xml', body=PICTURE))
    tid = page.get_by_test_id
    tap = lambda *names: [tid(n).first.click() for n in names]
    if k == '-biz':
        show(page, 'biz-talent')
    elif k in TAKER:
        if k != '-t':
            on = k in ('-t-ask', '-t-pictures', '-t-bigger', '-t-tasks', '-t-needs')
            tap('survey-mine-svy_5' if on else 'survey-see-svy_5')
            tid('survey-try' if on else 'survey-pairs').wait_for()
            show(page, {'-t-one': 'survey-one-purpose', '-t-one-foot': 'survey-start', '-t-ask': 'survey-until', '-t-pictures': 'survey-picture-0'}.get(k, 'ask-0'))
            if k == '-t-bigger':
                show(page, 'survey-picture-1')
                tap('survey-picture-1-size')
            if k == '-t-tasks':
                tap('ask-0-task-0', 'ask-1-task-2')
            if k == '-t-needs':
                show(page, 'survey-one-send')
                tap('survey-one-send')
                tid('ask-0-problem').wait_for()
                show(page, 'ask-0')
        else:
            tid('survey-see-svy_5').wait_for()
    elif k in PEOPLE:
        tid('projects-empty' if k == '-p-empty' else 'project-see-tpr_1').wait_for()
        if k == '-p-foot':
            show(page, 'project-mine-tpr_8')
        elif k not in ('-p', '-p-empty', '-p-first'):
            if k in ('-p-sent', '-p-back', '-p-asked'):
                show(page, 'project-mine-tpr_3')
                tap('project-mine-tpr_3')
                tid('project-answer-asked' if k == '-p-asked' else 'project-answer-sent').wait_for()
                if k == '-p-back':
                    tap('project-take-back')
                    tid('project-back-yes').wait_for()
            else:
                tap('project-see-tpr_1')
                tid('project-one-brief').wait_for()
                if k == '-p-service':
                    show(page, 'project-cannot')
                if k == '-p-one-foot':
                    show(page, 'project-words')
                if k == '-p-short':
                    tid('project-words').first.fill('I would love to do this!!')
                    show(page, 'project-answer-send')
                    tap('project-answer-send')
                    page.get_by_text('Say a little more').first.wait_for()
                    show(page, 'project-words')
    else:
        tid({'-none': 'talent-none', '-error': 'talent-problem'}.get(k, 'talent-find')).wait_for()
        if k.startswith('-new'):
            tap('talent-post')
            tid('project-title').wait_for()
            if k != '-new':
                show(page, 'project-send')
            if k == '-new-problem':
                tid('project-budget').first.fill('120')
                tap('project-send')
                page.get_by_text('Everything stays in YuhShi').first.wait_for()
                show(page, 'project-brief')
        if k == '-declined':
            tap('talent-project-tpr_3')
            tid('project-note').wait_for()
        if k in ('-answers', '-answers-foot', '-answers-none', '-no', '-close'):
            tap('talent-project-tpr_1')
            tid('answers-state').wait_for()
            if k == '-answers-foot':
                show(page, 'answers-close')
            if k == '-no':
                tap('answer-no-tan_1')
                tid('answer-no-yes').wait_for()
            if k == '-close':
                show(page, 'answers-close')
                tap('answers-close')
                tid('answers-close-yes').wait_for()
        if k in ('-test', '-test-try', '-test-foot', '-test-problem', '-results'):
            show(page, 'talent-test-svy_5')
            tap('talent-test-svy_5')
            tid('results-state' if k == '-results' else 'survey-title').wait_for()
            if k == '-test-try':
                show(page, 'survey-add-picture')
            if k == '-test-foot':
                show(page, 'survey-add-task')
            if k == '-test-problem':
                show(page, 'survey-save')
                tap('survey-save')
                page.get_by_text('It has to start with').first.wait_for()
                show(page, 'survey-address')
            if k == '-results':
                tid('ins-answers').nth(1).scroll_into_view_if_needed()
    page.wait_for_timeout(600)
