"""Certificates (session M5; registers/certificates.v1.json), read by m5.py."""
HERE = '/profile/certificates'
DOWN = (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'})
NAMES = ['m5-cert', 'm5-cert-empty', 'm5-cert-closed', 'm5-cert-error', 'm5-cert-make', 'm5-cert-make-language', 'm5-cert-name', 'm5-cert-pay', 'm5-cert-one', 'm5-cert-foot', 'm5-cert-off', 'm5-cert-fix', 'm5-cert-saved']
STATES = [(n, HERE, True, n) for n in NAMES]
AT = '2026-12-20T10:00:00.000Z'
TWI = {'kind': 'course', 'item': 'crs_1', 'title': 'Everyday Twi: greetings, the market, and asking an elder for the way', 'teacherName': 'Kofi Boateng', 'language': None, 'hours': None, 'lessons': 14, 'seconds': 13320, 'finishedAt': AT}
FES = {'kind': 'course', 'item': 'crs_2', 'title': 'كيف نخبز الخبز في فاس', 'teacherName': 'سارة العلمي', 'language': None, 'hours': None, 'lessons': 3, 'seconds': 1080, 'finishedAt': AT}
SWAHILI = {'kind': 'language', 'item': 'sw:5', 'title': None, 'teacherName': None, 'language': 'sw', 'hours': 5, 'lessons': 21, 'seconds': 18000, 'finishedAt': AT}


def have(st):
    return {**TWI, 'id': 'crt_1', 'name': 'Amara Ngozi Adaeze Okafor-Eze', 'madeAt': AT, 'shown': st != 'm5-cert-off', 'link': 'https://yuhshi.com/certificate/k7fq2m9xabcd', 'canFix': True}


def answer(st, method, path, req):
    if path == '/v1/certificates' and method == 'GET':
        if st == 'm5-cert-error':
            return DOWN
        empty = st == 'm5-cert-empty'
        return 200, {'ok': True, 'open': st != 'm5-cert-closed', 'currency': 'USD', 'prices': {'course': 999, 'language': 499}, 'name': 'Amara Mensah', 'certificates': [] if empty else [have(st)], 'ready': [] if empty else [FES, SWAHILI],
                     'learning': [] if empty else [{'language': 'sw', 'seconds': 19400, 'next': 20}, {'language': 'pt', 'seconds': 2400, 'next': 5}]}
    if path == '/v1/certificates':
        if st == 'm5-cert-name':
            return 400, {'ok': False, 'code': 'invalid', 'message': 'This name can\u2019t stand on a certificate.', 'field': 'name'}
        return 200, {'ok': True, 'id': 'crt_2'}
    if path.startswith('/v1/certificates/'):
        return 200, {'ok': True}
    if path == '/v1/pay/price' and st == 'm5-cert-pay':
        return 200, {'ok': True, 'owned': False, 'kind': 'certificate', 'id': 'crt_2', 'title': 'YuhAddon Certificate', 'option': FES['title'], 'amountMinor': 999, 'currency': 'USD', 'open': True, 'test': True, 'missing': []}
    return None


def prepare(page, st):
    if st in ('m5-cert-make', 'm5-cert-name', 'm5-cert-pay'):
        page.get_by_test_id('cert-ready-crs_2').click()
        page.get_by_test_id('cert-paper').wait_for()
    if st == 'm5-cert-make-language':
        page.get_by_test_id('cert-ready-sw:5').click()
        page.get_by_test_id('cert-paper').wait_for()
    if st in ('m5-cert-name', 'm5-cert-pay'):
        page.get_by_test_id('cert-go').click()
        page.get_by_test_id('pay-option' if st == 'm5-cert-pay' else 'cert-name-error').wait_for()
    if st in ('m5-cert-one', 'm5-cert-foot', 'm5-cert-off', 'm5-cert-fix', 'm5-cert-saved'):
        page.get_by_test_id('cert-have-crt_1').click()
        page.get_by_test_id('cert-paper').wait_for()
    if st == 'm5-cert-foot':
        page.get_by_test_id('cert-fix').scroll_into_view_if_needed()
    if st == 'm5-cert-off':
        page.get_by_test_id('cert-shown').scroll_into_view_if_needed()
    if st == 'm5-cert-fix':
        page.get_by_test_id('cert-fix').click()
        page.get_by_test_id('cert-fix-save').scroll_into_view_if_needed()
    if st == 'm5-cert-saved':
        with page.expect_download() as d:
            page.get_by_test_id('cert-save').click()
        lang = page.locator('html').get_attribute('lang')
        d.value.save_as(f'/tmp/yuhshi-certificate-{lang}.pdf')
        page.get_by_test_id('cert-said').wait_for()
