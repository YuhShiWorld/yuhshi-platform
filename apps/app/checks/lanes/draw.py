"""Drawing and blurred areas in YuhEdit (registers/create.v1.json editor.draw). Used by m.py."""
import os
P = 'draw-'
STATES = [(P + n, '/discover', True, P + n) for n in ('photo', 'photo-shape', 'video', 'video-blur', 'saved', 'template', 'template-video')] + [(P + 'turn', '/yuhshi', True, P + 'turn')]
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PHOTO = """() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1200, 900); g.addColorStop(0, '#d7bd96'); g.addColorStop(1, '#3a312a'); x.fillStyle = g; x.fillRect(0, 0, 1200, 900);
  x.fillStyle = '#f6ede4'; x.beginPath(); x.arc(600, 420, 220, 0, 7); x.fill(); window.__saved = null; void window.yuhshiEditPhoto(c.toDataURL('image/jpeg'), 'exchange').then((r) => { window.__saved = r; }); }"""

SAVED = """async () => { const r = window.__saved; const data = typeof r === 'string' ? r : r.data ?? r.base64 ?? r.dataBase64;
  const i = new Image(); i.src = data.startsWith('data:') ? data : 'data:image/jpeg;base64,' + data; await i.decode();
  const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
  return [...x.getImageData(Math.round(i.width / 2), Math.round(i.height * 0.9), 1, 1).data]; }"""


def answer(setup, method, path, req):
    return None


def _draw(page, points):
    # At very large text the picture is on the same scrolling page as its tools.
    page.get_by_test_id('draw-layer').scroll_into_view_if_needed()
    page.evaluate("() => document.querySelector('[data-testid=draw-layer]').scrollIntoView({ block: 'center' })")
    page.wait_for_timeout(150)
    b = page.get_by_test_id('draw-layer').bounding_box()
    at = [(b['x'] + x * b['width'], b['y'] + y * b['height']) for x, y in points]
    page.mouse.move(*at[0])
    page.mouse.down()
    for p in at[1:]:
        page.mouse.move(*p, steps=6)
    page.mouse.up()


def _lines(page):
    return page.locator('[data-testid=draw-layer] path').count()


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n == 'turn':
        # A YuhShi's own drawing: white paper in YuhEdit from ＋, and only its pens and words.
        tid('composer-xch_2').scroll_into_view_if_needed()
        tid('attach-xch_2').click()
        if tid('turn-emojis-xch_2-tab-attach').count():
            tid('turn-emojis-xch_2-tab-attach').click()
        tid('turn-emojis-xch_2-attach-drawing').click()
        tid('draw-tools').wait_for(timeout=15000)
        page.wait_for_timeout(500)
        assert tid('editor-tools-filters').count() == 0
        _draw(page, [(0.2, 0.7), (0.5, 0.25), (0.8, 0.7), (0.2, 0.7)])
        page.wait_for_timeout(400)
        return
    page.wait_for_function("() => typeof window.yuhshiEditPhoto === 'function' && typeof window.yuhshiEditVideo === 'function'", timeout=20000)
    if n.startswith('photo') or n in ('saved', 'template'):
        page.evaluate(PHOTO)
        tid('editor-tools-draw').wait_for(timeout=15000)
        tid('editor-tools-draw').click()
    else:
        clip = open(os.path.join(HERE, 'fixtures', 'portrait-vp9.mp4'), 'rb').read()
        page.route('**/l20-video.mp4', lambda r, *_: r.fulfill(status=200, content_type='video/mp4', body=clip))
        page.evaluate("() => fetch('/l20-video.mp4').then((r) => r.blob()).then((b) => { void window.yuhshiEditVideo(b); })")
        tid('video-editor-tools').wait_for(timeout=20000)
        tid('video-editor-tools-' + ('blur' if n == 'video-blur' else 'templates' if n == 'template-video' else 'draw')).click()
    if n == 'template':
        tid('editor-tools-templates').click()
    if n.startswith('template'):
        tid('editor-template-word' if n == 'template' else 'video-editor-template-three').click()
        page.wait_for_timeout(500)
        if n == 'template':
            # One tap writes in a place; the other stays a place, and is not saved.
            tid('text-layer').scroll_into_view_if_needed()
            page.locator('[data-testid^="text-item-tpl:word:0"]').click()
            tid('text-layer-typing').fill('Sankofa')
            page.keyboard.press('Escape')
        page.wait_for_timeout(400)
        return
    if n == 'video-blur':
        tid('blur-add').click()
        tid('blur-bigger').click()
        page.wait_for_timeout(600)
        return
    tid('draw-tools').wait_for()
    page.wait_for_timeout(500)
    tid('draw-pen-fusion').click()
    _draw(page, [(0.15, 0.7), (0.3, 0.35), (0.45, 0.7), (0.6, 0.35), (0.8, 0.65)])
    assert _lines(page) > 5, 'the Fusion line was not drawn'
    tid('draw-pen-glow').click()
    tid('draw-colour-human').click()
    _draw(page, [(0.2, 0.2), (0.75, 0.18)])
    if n == 'photo':
        # The eraser takes a whole line, and Undo brings it back.
        before = _lines(page)
        tid('draw-pen-eraser').click()
        _draw(page, [(0.45, 0.1), (0.45, 0.3)])
        assert _lines(page) == before - 3, 'the eraser did not take the line'
        tid('editor-undo').click()
        page.wait_for_function('(n) => document.querySelectorAll("[data-testid=draw-layer] path").length === n', arg=before)
    if n == 'saved':
        # What was drawn is in the photo that is saved, in its colours and its place.
        tid('draw-pen-marker').click()
        tid('draw-pen-pen').click()
        tid('draw-colour-pulse').click()
        tid('draw-size-large').click()
        _draw(page, [(0.1, 0.9), (0.9, 0.9)])
        tid('editor-done').click()
        page.wait_for_function('() => window.__saved')
        red = page.evaluate(SAVED)
        assert red[0] > 200 and red[0] - red[2] > 60, 'the line is not in the saved photo: %s' % red
    if n == 'photo-shape':
        tid('draw-shape-arrow').click()
        tid('text-tools-chosen').wait_for()
    if n == 'video':
        # A line drawn is never also a tap on Play.
        assert tid('draw-play').get_by_test_id('icon-pause').count() == 0, 'drawing started the video'
    page.wait_for_timeout(400)


def check(page, name):
    # The whole picture shows above the tools: never cut by them.
    cut = page.evaluate("""() => { const r = (i) => document.querySelector(`[data-testid=${i}]`)?.getBoundingClientRect();
        const a = r('editor-picture'), b = r('editor-preview'), p = r('editor-panel');
        return !!a && !!b && (b.bottom > a.bottom + 1 || (!!p && innerWidth >= 390 && p.left < b.right && b.bottom > p.top + 1)); }""")
    return ['the picture is cut by the tools under it'] if cut else []
