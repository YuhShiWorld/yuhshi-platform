"""The home page's moving parts, used as people use them: python3 apps/site/checks/home.py (the site runs on 3240)."""
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('SITE', 'http://localhost:3240')
bad = []


def ok(what, yes):
    print(('ok   ' if yes else 'FAIL ') + what)
    if not yes:
        bad.append(what)


ON = "[...document.querySelectorAll('[aria-label=\"Greetings\"] li')].findIndex((l) => l.dataset.on)"
with sync_playwright() as p:
    b = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for w in (390, 1280):
        c = b.new_context(viewport={'width': w, 'height': 844})
        pg = c.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE + '/')
        pick = pg.get_by_label('See your country’s stamp')
        pick.select_option('KE')
        pg.get_by_role('img', name='An open YuhPassport').get_by_text('KEN').wait_for()
        ok(f'{w}: the chosen country’s stamp comes down', True)
        ok(f'{w}: and is chosen in the pledge too', pg.locator('select[name="country"]').input_value() == 'KE')
        pick.select_option('SM')
        pg.get_by_role('img', name='An open YuhPassport').get_by_text('SMR').wait_for()
        row = pg.get_by_role('group', name='Greetings')
        row.scroll_into_view_if_needed()
        first = pg.evaluate(ON)
        pg.wait_for_function(f'{ON} === {first + 1}', timeout=9000)
        ok(f'{w}: the greetings move on by themselves', True)
        y = pg.evaluate('scrollY')
        pg.get_by_role('button', name='Pause the greetings').click()
        at = pg.evaluate(ON)
        pg.wait_for_timeout(5000)
        ok(f'{w}: Pause holds them, and the page never jumped', pg.evaluate(ON) == at and pg.evaluate('scrollY') == y)
        pg.get_by_role('button', name='Next greeting').click()
        pg.wait_for_function(f'{ON} === {at + 1}', timeout=4000)
        row.locator('ul').focus()
        pg.keyboard.press('ArrowLeft')
        pg.wait_for_function(f'{ON} === {at}', timeout=4000)
        ok(f'{w}: buttons and arrow keys move them', True)
        pg.evaluate('scrollTo(0, document.body.scrollHeight)')
        pg.wait_for_timeout(300)
        ok(f'{w}: no sideways scrolling, no errors', pg.evaluate('document.documentElement.scrollWidth') <= w and not errs)
        c.close()
    c = b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    pg = c.new_page()
    pg.goto(BASE + '/')
    pg.get_by_role('group', name='Greetings').scroll_into_view_if_needed()
    first = pg.evaluate(ON)
    pg.wait_for_timeout(5000)
    ok('reduced motion: nothing moves and there is nothing to pause', pg.evaluate(ON) == first and pg.get_by_role('button', name='Pause the greetings').count() == 0)
    c.close()
    c = b.new_context(viewport={'width': 390, 'height': 844})
    pg = c.new_page()
    pg.goto(BASE + '/')
    pg.evaluate("document.documentElement.dir = 'rtl'")
    pg.wait_for_timeout(300)
    ok('right to left: no sideways scrolling', pg.evaluate('document.documentElement.scrollWidth') <= 390)
    c.close()
    c = b.new_context(viewport={'width': 390, 'height': 844}, java_script_enabled=False)
    pg = c.new_page()
    pg.goto(BASE + '/')
    ok('without scripts: every part stands there, and what needs one is gone', pg.get_by_text('No popularity contest').is_visible() and not pg.get_by_text('See your country’s stamp').is_visible())
    c.close()
    b.close()
sys.exit(1 if bad else 0)
