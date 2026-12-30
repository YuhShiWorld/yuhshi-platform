"""A picture of a whole page. WebKit takes none taller than 32,767 pixels; a longer page is pictured from its top as far as it goes."""

TALLEST = 32000


def whole(page, path):
    size = page.evaluate("() => ({ w: innerWidth, h: document.documentElement.scrollHeight, z: devicePixelRatio })")
    if size['h'] * size['z'] <= TALLEST:
        page.screenshot(path=path, full_page=True)
    else:
        page.screenshot(path=path, full_page=True, clip={'x': 0, 'y': 0, 'width': size['w'], 'height': TALLEST // size['z']})
