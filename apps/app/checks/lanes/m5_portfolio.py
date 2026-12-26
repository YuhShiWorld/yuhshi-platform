"""Portfolios: the screen checks (session M5), read by m5.py: what the pretend server says and how each picture is reached."""
from . import m5_insights as ins

C = 'm5-pf'
HOME = '/profile/portfolio'
STATES = [(C + n, HOME, True, C + n) for n in ['', '-none', '-foot', '-things', '-error', '-age', '-new', '-new-problem', '-piece', '-piece-foot', '-piece-off', '-remove', '-seen', '-seen-foot', '-seen-one', '-seen-one-foot', '-seen-empty', '-seen-gone', '-seen-report']]
WHO = {'userId': 'usr_go1', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'}
ABOUT = 'Two sisters in Enugu keep forty hives and wanted a label their mother could read without glasses. I drew the bees with a reed pen and cut the letters by hand.\n\nThe blue is the colour of their front door.'


def shot(n, w=1200, h=900, shown=True):
    return {'id': f'pho_{n}', 'width': w, 'height': h, 'shown': shown}


def piece(n, title, part, year, pictures, thing=None, off=None, shown=True, about=''):
    return {'id': f'pfp_{n}', 'title': title, 'about': about, 'part': part, 'year': year, 'pictures': pictures, 'thing': thing, 'off': off, 'shown': shown}


VID = {'kind': 'video', 'id': 'vid_1', 'title': 'Weaving in Lagos', 'open': True}
PIECES = [
    piece(1, 'Labels for a honey maker in Enugu', 'All the drawings and the lettering', 2025, [shot(1), shot(2, 900, 1200)], about=ABOUT),
    piece(2, 'Weaving in Lagos, from the first thread to the last', '', 2024, [], VID),
    piece(3, 'A hundred market signs', 'The lettering; Yaw Mensah painted the fruit', 2023, [shot(3, shown=False)], shown=False),
    piece(4, 'Print design for small shops', '', None, [], {'kind': 'service', 'id': 'wsv_1', 'title': 'Print design', 'open': False}, shown=False),
    piece(5, 'Poster for a film night', 'Drawing', 2022, [shot(4)], off='not-theirs', shown=False),
]


def mine(audience='everyone', pieces=PIECES, **over):
    return {'ok': True, 'ageChecked': True, 'portfolio': {'line': 'I draw labels people read', 'about': 'Labels, posters and signs in Igbo and English, drawn by hand.', 'kinds': ['design'], 'audience': audience, 'onSite': audience == 'everyone', 'wordsOff': None, 'link': 'https://yuhshi.com/@amara.ngozi.ada.okafor.eze/portfolio' if audience == 'everyone' else None}, 'pieces': pieces, **over}


def seen(empty=False):
    shown = [{k: v for k, v in p.items() if k not in ('off', 'shown')} for p in PIECES if p['shown']]
    more = {**shown[0], 'id': 'pfp_9', 'title': 'Bottle labels', 'part': 'Drawing', 'thing': {'kind': 'service', 'id': 'wsv_1'}, 'pictures': [shot(5, 1000, 1000)]}
    return {'ok': True, 'portfolio': {'userId': 'usr_go1', 'by': WHO, 'mine': False, 'line': 'I draw labels people read', 'about': 'Labels, posters and signs in Igbo and English, drawn by hand.', 'kinds': ['design', 'translation'], 'pieces': [] if empty else [*shown, more]}}


def said(st, method, path):
    k = st[len(C):]
    if path == '/v1/portfolios/mine' and method == 'GET':
        if k == '-error':
            return ins.DOWN
        if k == '-age':
            return 200, {**mine('me', []), 'ageChecked': False}
        return 200, mine('me', []) if k in ('-none', '-new', '-new-problem') else mine()
    if path == '/v1/portfolios/things':
        return 200, {'ok': True, 'things': [{'kind': 'video', 'id': 'vid_2', 'title': 'How I cut a reed pen, and why I keep the crooked ones'}, {'kind': 'listing', 'id': 'lst_1', 'title': 'Hand-drawn borders, 24 files'}, {'kind': 'course', 'id': 'crs_1', 'title': 'Lettering with what you have at home'}]}
    if path == '/v1/portfolios/pieces' and method == 'POST':
        return 422, {'ok': False, 'code': 'invalid', 'field': 'year', 'message': 'Write a year from 1950 to 2026.'}
    if path.endswith('/here'):
        return 200, {'ok': True, 'here': True}
    if path.endswith('/translate'):
        return 200, {'ok': True, 'said': []}
    if path.startswith('/v1/portfolios/') and method == 'GET' and '/pictures/' not in path:
        return (404, {'ok': False, 'code': 'notFound', 'message': 'This portfolio isn’t here.'}) if k == '-seen-gone' else (200, seen(k == '-seen-empty'))
    return None


PICTURE = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice"><rect width="1200" height="900" fill="#FDE68A"/><circle cx="600" cy="430" r="250" fill="#F59E0B"/><rect x="380" y="380" width="440" height="110" rx="20" fill="#78350F"/></svg>'


def prepare(page, setup):
    k = setup[len(C):]
    page.route('**/v1/portfolios/*/pictures/*', lambda r: r.fulfill(status=200, content_type='image/svg+xml', body=PICTURE))
    page.reload()  # the first answer to the pictures was no
    tid = page.get_by_test_id
    show = ins.show
    if k == '-error':
        return tid('pf-problem').wait_for()
    if k == '-age':
        return tid('pf-age').wait_for()
    if k.startswith('-new'):
        tid('pf-none').wait_for()
        tid('pf-add').click()
        tid('piece-title').wait_for()
        if k == '-new-problem':
            tid('piece-title').locator('input, textarea').first.or_(tid('piece-title')).last.fill('Labels for a honey maker')
            tid('piece-year').locator('input').first.or_(tid('piece-year')).last.fill('1200')
            show(page, 'piece-save')
            tid('piece-save').click()
            page.get_by_text('1950').first.wait_for()
            show(page, 'piece-year')
        return
    if k == '-none':
        return tid('pf-none').wait_for()
    tid('pf-piece-pfp_1').wait_for()
    if k == '-foot':
        show(page, 'pf-link')
    elif k == '-things':
        show(page, 'pf-add-thing')
        tid('pf-add-thing').click()
        tid('pf-thing-vid_2').wait_for()
    elif k.startswith('-piece') or k == '-remove':
        n = 'pfp_5' if k == '-piece-off' else 'pfp_1'
        show(page, f'pf-edit-{n}')
        tid(f'pf-edit-{n}').click()
        tid('piece-title').wait_for()
        if k == '-piece-foot':
            show(page, 'piece-remove')
        if k == '-remove':
            show(page, 'piece-remove')
            tid('piece-remove').click()
            tid('piece-remove-yes').wait_for()
    elif k.startswith('-seen'):
        tid('pf-see-mine').click()
        if k == '-seen-gone':
            return tid('portfolio-gone').wait_for()
        if k == '-seen-empty':
            return tid('portfolio-empty').wait_for()
        tid('piece-pfp_1').wait_for()
        if k == '-seen-foot':
            show(page, 'portfolio-report')
        if k.startswith('-seen-one'):
            n = 'pfp_9' if k == '-seen-one-foot' else 'pfp_1'
            show(page, f'piece-{n}')
            tid(f'piece-{n}').click()
            tid('piece-picture-0').wait_for()
            if k == '-seen-one-foot':
                show(page, 'piece-report')
        if k == '-seen-report':
            show(page, 'portfolio-report')
            tid('portfolio-report').click()
            tid('work-report-send').wait_for()
