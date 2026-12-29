"""Exhibitions (registers/exhibitions.v1.json). Used by m.py."""
P = 'exb-'
HOME = '/world/explore/exhibitions'
STATES = [(P + n, HOME + path, True, P + n) for n, path in (('list', ''), ('none', ''), ('failed', ''), ('one', '/one?id=exb_1'), ('one-foot', '/one?id=exb_1'), ('gone', '/one?id=exb_1'), ('mine', '/yours'), ('mine-none', '/yours'), ('edit', '/details?id=exb_1'), ('edit-foot', '/details?id=exb_1'), ('needs', '/details'), ('add', '/details?id=exb_1'))] + [(P + 'door', '/world/explore', True, P + 'door')]
AMARA = {'userId': 'usr_go1', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'}
YAW = {'userId': 'usr_go2', 'username': 'yaw.mensah', 'displayName': 'Yaw Mensah', 'country': 'GH'}
ABOUT = 'Three makers on the paths their grandmothers walked, drawn, carved and woven. Each work was made close to the well it shows, and each maker was asked what they heard on the way.'


def work(n, title, by, w=1200, h=900, label='', part='All the carving', about=''):
    return {'id': f'pfp_{n}', 'title': title, 'about': about, 'part': part, 'year': 2025, 'label': label, 'pictures': [{'id': f'pho_{n}', 'width': w, 'height': h}], 'by': by}


WORKS = [work(1, 'Clay path in the first rain', AMARA, label='Look at the left edge: the line is a rope, not a snake.'), work(2, 'Carved gourd with the names of nine wells', YAW, 900, 1200, 'The names run from the driest well to the deepest.', about='I cut it over two dry seasons.'), work(3, 'Rope and shadow', AMARA, 1000, 1000, part='')]
CARDS = {'open': [{'id': 'exb_1', 'title': 'The way to the well', 'opens': '2026-12-01', 'closes': '2099-03-04', 'by': AMARA, 'cover': {'piece': 'pfp_1', 'picture': 'pho_1'}}, {'id': 'exb_2', 'title': 'Forty market signs, and the hands that painted them', 'opens': '2026-11-20', 'closes': None, 'by': YAW, 'cover': {'piece': 'pfp_2', 'picture': 'pho_2'}}],
         'coming': [{'id': 'exb_3', 'title': 'Bread at six', 'opens': '2099-01-10', 'closes': None, 'by': YAW, 'cover': None}]}
ASKED = [{'id': 'exb_9', 'piece': 'pfp_7', 'work': 'Labels for a honey maker in Enugu', 'label': 'Read it from an arm away.', 'title': 'Things people read every morning', 'about': 'Labels, tins and tickets.', 'opens': '2099-02-01', 'closes': None, 'onSite': True, 'answer': 'waiting', 'by': YAW}, {'id': 'exb_8', 'piece': 'pfp_7', 'work': 'Labels for a honey maker in Enugu', 'label': '', 'title': 'Bees', 'about': '', 'opens': '2026-12-01', 'closes': None, 'onSite': False, 'answer': 'yes', 'by': YAW}]


def mine(n):
    my = [{'id': k['id'], 'label': k['label'], 'answer': a, 'title': k['title'], 'gone': False, 'picture': None if a == 'no' else k['pictures'][0]['id'], 'mine': k['by'] is AMARA, 'by': k['by']} for k, a in zip(WORKS, ('yes', 'waiting', 'yes'))]
    show = {'id': 'exb_1', 'title': 'The way to the well', 'about': ABOUT, 'opens': '2099-01-10', 'closes': '2099-03-04', 'onSite': True, 'state': 'returned', 'reason': 'unclear', 'note': 'Say which country the wells are in.', 'at': '2026-12-29T08:00:00.000Z', 'now': 'open', 'link': 'https://yuhshi.com/exhibitions/exb_1', 'works': my}
    return {'ok': True, 'ageChecked': True, 'today': '2026-12-29', 'shows': [] if n in ('mine-none', 'needs') else [show, {**show, 'id': 'exb_4', 'title': '', 'state': 'draft', 'reason': None, 'now': None, 'link': None, 'works': []}], 'asked': [] if n == 'mine-none' else ASKED}


def answer(setup, method, path, req):
    n = setup[len(P):]
    if path == '/v1/explore/experiences':
        return 200, {'ok': True, 'experiences': []}
    if not path.startswith('/v1/exhibitions') or '/pictures/' in path:
        return None
    if n == 'failed':
        return 500, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
    if path.endswith('/translate'):
        return 200, {'ok': True, 'said': []}
    if path.endswith('/mine'):
        return 200, mine(n)
    if path.endswith('/works'):
        return 200, {'ok': True, 'works': [{'id': f'pfp_{i}', 'title': t, 'part': '', 'picture': f'pho_{i}'} for i, t in ((11, 'Poster for a film night'), (12, 'A hundred market signs, painted before the rains came'))], 'people': [YAW]}
    if path == '/v1/exhibitions':
        return 200, {'ok': True, **({'open': [], 'coming': []} if n == 'none' else CARDS)}
    if n == 'gone':
        return 404, {'ok': False, 'code': 'notFound', 'message': 'This exhibition isn’t here.'}
    return 200, {'ok': True, 'exhibition': {'id': 'exb_1', 'title': 'The way to the well', 'about': ABOUT, 'opens': '2026-12-01', 'closes': '2099-03-04', 'mine': False, 'by': AMARA, 'works': WORKS}}


PICTURE = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice"><rect width="1200" height="900" fill="#0F766E"/><circle cx="420" cy="520" r="250" fill="#F59E0B"/><path d="M0 700 Q600 380 1200 700 V900 H0 Z" fill="#78350F"/></svg>'


def prepare(page, setup):
    n = setup[len(P):]
    page.route('**/v1/exhibitions/*/pictures/*', lambda r: r.fulfill(status=200, content_type='image/svg+xml', body=PICTURE))
    page.reload()  # the first answer to the pictures was no
    tid = page.get_by_test_id
    tid({'list': 'exhibition-exb_1', 'none': 'exhibitions-none', 'failed': 'exhibitions-problem', 'one': 'exhibition-title', 'one-foot': 'exhibition-title', 'gone': 'exhibition-gone', 'mine': 'exm-show-exb_1', 'mine-none': 'exm-none', 'door': 'open-exhibitions'}.get(n, 'exe-title')).wait_for()
    if n == 'one-foot':
        tid('exhibition-report').scroll_into_view_if_needed()
    if n == 'edit-foot':
        tid('exe-remove').scroll_into_view_if_needed()
    if n == 'needs':
        tid('exe-send').click()
        tid('exe-send-needs').wait_for()
        tid('exe-send-needs').scroll_into_view_if_needed()
    if n == 'add':
        tid('exe-add').click()
        tid('exe-thing-pfp_12').wait_for()
    page.wait_for_timeout(300)


def check(page, name):
    return []
