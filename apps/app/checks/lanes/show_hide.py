"""Show and hide (rule "show-hide"): hidden at first, shown by the eye, on every kind of private detail. Used by m.py."""
P = 'show-hide-'
STATES = [(P + n, path, 'full' if n.startswith('contacts') else True, P + n) for n, path in (
    ('wallet', '/profile/wallet'), ('name', '/profile/names'), ('name-shown', '/profile/names'),
    ('contacts', '/settings/security'), ('contacts-shown', '/settings/security'), ('codes-shown', '/settings/security'), ('codes-copied', '/settings/security'))]
SECRETS = ('Serwaa', 'ama.serwaa.mensah@university-of-kumasi.example', '+233201234578', 'KQ7MP')


def answer(setup, method, path, req):
    if path == '/v1/me/security/contacts':
        return 200, {'ok': True, 'email': 'ama.serwaa.mensah@university-of-kumasi.example', 'phone': '+233201234578'}
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n == 'wallet':
        tid('wallet-eye').click()
    if n.startswith('name'):
        tid('real-name').wait_for()
        if n == 'name-shown':
            tid('real-name-eye').click()
    if n.startswith('contacts'):
        tid('contact-email-eye').scroll_into_view_if_needed()
        if n == 'contacts-shown':
            tid('contact-email-eye').click()
            tid('contact-phone-eye').click()
            page.get_by_text('+233201234578').wait_for()
    if n in ('codes-shown', 'codes-copied'):
        tid('codes-new').click()
        tid('codes-hidden-eye' if n == 'codes-shown' else 'codes-copy').click()
        if n == 'codes-copied':
            tid('codes-copy-said').wait_for()
        tid('codes-hidden').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    out = []
    n = name[len(P):]
    if n in ('name', 'contacts', 'codes-copied'):
        page_holds = page.evaluate("() => document.body.innerText + [...document.querySelectorAll('input,textarea')].map((e) => e.value).join(' ')")
        out += [f'{s} is on the page before its eye was tapped' for s in SECRETS if s in page_holds]
    if n == 'wallet' and page.get_by_test_id('wallet-spending').inner_text() != '••••••':
        out.append('the balance shows after the eye hid it')
    if page.evaluate("() => getComputedStyle(document.body).webkitTapHighlightColor") not in ('rgba(0, 0, 0, 0)', 'transparent', None, ''):
        out.append('the browser draws its own square on a tap')
    return out
