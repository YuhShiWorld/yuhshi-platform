"""Screen checks of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm5-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""
import json
import os
import re

from . import m2
from . import m3
from . import m4
from . import m5_campaign as camp
from . import m5_insights as ins
from . import m5_adsfb as fb
from . import m5_extras as extra
from . import m5_bring as br
from . import m5_circles as together
from . import m5_cert as cert
from . import m5_talent as talent
from . import m5_opportunity as opp
from . import m5_portfolio as pf
from . import m5_tutoring as tut
from . import m5_outside as out

PAY = 'm5-pay-'
HERE = os.path.dirname(os.path.abspath(__file__))
ADS = '/profile/business/ads'
EVENT = '/world/events/event?id=yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2'
# The checkout (registers/billing.v1.json): one state for each thing it can say.
STATES = [
    # YuhDev (registers/yuhdev.v1.json).
    ('m5-dev', '/developers', True, 'm5-dev'),
    ('m5-dev-pro', '/developers', True, 'm5-dev-pro'),
    ('m5-dev-start', '/developers', True, 'm5-dev-start'),
    ('m5-dev-start-many', '/developers', True, 'm5-dev-start-many'),
    ('m5-dev-age', '/developers', True, 'm5-dev-age'),
    ('m5-dev-first', '/developers', True, 'm5-dev-first'),
    ('m5-dev-off', '/developers', True, 'm5-dev-off'),
    ('m5-dev-admin', '/developers', True, 'm5-dev-admin'),
    ('m5-dev-key', '/developers', True, 'm5-dev-key'),
    ('m5-dev-key-shown', '/developers', True, 'm5-dev-key-shown'),
    ('m5-dev-end', '/developers', True, 'm5-dev-end'),
    ('m5-dev-money', '/developers', True, 'm5-dev-money'),
    ('m5-dev-money-other', '/developers', True, 'm5-dev-money-other'),
    ('m5-dev-close', '/developers', True, 'm5-dev-close'),
    ('m5-dev-offline', '/developers', True, 'm5-dev-offline'),
    # YuhPartners (registers/yuhpartners.v1.json).
    ('m5-partner', '/partners', True, 'm5-partner'),
    ('m5-partner-ways', '/partners', True, 'm5-partner-ways'),
    ('m5-partner-waiting', '/partners', True, 'm5-partner-waiting'),
    ('m5-partner-no', '/partners', True, 'm5-partner-no'),
    ('m5-partner-paused', '/partners', True, 'm5-partner-paused'),
    ('m5-partner-age', '/partners', True, 'm5-partner-age'),
    ('m5-partner-ask', '/partners', True, 'm5-partner-ask'),
    ('m5-partner-ask-business', '/partners', True, 'm5-partner-ask-business'),
    ('m5-partner-ask-no', '/partners', True, 'm5-partner-ask-no'),
    ('m5-partner-leave', '/partners', True, 'm5-partner-leave'),
    ('m5-partner-offline', '/partners', True, 'm5-partner-offline'),
    ('m5-partner-share', '/partners', True, 'm5-partner-share'),
    ('m5-through-plans', '/profile/plans', True, 'm5-through-plans'),
    ('m5-through-team', '/profile/business/team', True, 'm5-through-team'),
    # Shops (registers/shops.v1.json).
    ('m5-shop', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop'),
    ('m5-shop-foot', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop-foot'),
    ('m5-shop-plain', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop-plain'),
    ('m5-shop-report', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop-report'),
    ('m5-shop-partly', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop-partly'),
    ('m5-shop-empty', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop-empty'),
    ('m5-shop-mine', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop-mine'),
    ('m5-shop-gone', '/market/shop?id=usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', True, 'm5-shop-gone'),
    ('m5-shop-edit-new', '/market/selling/shop', True, 'm5-shop-edit-new'),
    ('m5-shop-edit', '/market/selling/shop', True, 'm5-shop-edit'),
    ('m5-shop-edit-no', '/market/selling/shop', True, 'm5-shop-edit-no'),
    # Switched off by staff where the person is (registers/switches.v1.json).
    ('m5-closed-gifts', '/profile/gifts', True, 'm5-closed-gifts'),
    ('m5-closed-events', '/world/events', True, 'm5-closed-events'),
    # Going live with a seat in a business: the minutes are the team's.
    ('m5-live-team', '/discover', True, 'm5-live-team'),
    # The choice about emails for a business (registers/emails.v1.json).
    ('m5-emails-choice', '/settings/emails', True, 'm5-emails-choice'),
    ('m5-wallet-extras', '/profile/wallet', True, 'm5-wallet-extras'),
    ('m5-pay-price', '/profile/wallet', True, 'm5-pay-price'),
    ('m5-pay-credit', '/profile/wallet', True, 'm5-pay-credit'),
    ('m5-pay-founders', '/profile/wallet', True, 'm5-pay-founders'),
    ('m5-pay-closed', '/profile/wallet', True, 'm5-pay-closed'),
    ('m5-pay-missing', '/profile/wallet', True, 'm5-pay-missing'),
    ('m5-pay-refused', '/profile/wallet', True, 'm5-pay-refused'),
    ('m5-pay-waiting', '/profile/wallet?order=ord_1', True, 'm5-pay-waiting'),
    ('m5-pay-test', '/profile/wallet?order=ord_1', True, 'm5-pay-test'),
    ('m5-pay-paid', '/profile/wallet?order=ord_1', True, 'm5-pay-paid'),
    ('m5-pay-failed', '/profile/wallet?order=ord_1', True, 'm5-pay-failed'),
    ('m5-pay-person', '/profile/wallet?order=ord_1', True, 'm5-pay-person'),
    # In the buyer's own money, with its long amounts: the same screens, each price at 16,250 rupiah a dollar.
    ('m5-pay-founders-local', '/profile/wallet', True, 'm5-pay-founders-local'),
    ('m5-pay-paid-local', '/profile/wallet?order=ord_1', True, 'm5-pay-paid-local'),
    ('m5-plans-free-local', '/profile/plans', True, 'm5-plans-free-local'),
    ('m5-cart-local', '/profile/cart', True, 'm5-cart-local'),
    ('m5-cart-pay-local', '/profile/cart', True, 'm5-cart-pay-local'),
    ('m5-receipts-one-local', '/profile/receipts', True, 'm5-receipts-one-local'),
    # Kept ways to pay, and what renews by itself.
    ('m5-pay-renew', '/profile/plans', True, 'm5-pay-renew'),
    ('m5-pay-ways', '/profile/plans', True, 'm5-pay-ways'),
    ('m5-pay-ways-local', '/profile/plans', True, 'm5-pay-ways-local'),
    ('m5-paying', '/profile/paying', True, 'm5-paying'),
    ('m5-paying-local', '/profile/paying', True, 'm5-paying-local'),
    ('m5-paying-start', '/profile/paying', True, 'm5-paying-start'),
    ('m5-paying-remove', '/profile/paying', True, 'm5-paying-remove'),
    ('m5-paying-stopped', '/profile/paying', True, 'm5-paying-stopped'),
    ('m5-paying-empty', '/profile/paying', True, 'm5-paying-empty'),
    ('m5-paying-error', '/profile/paying', True, 'm5-paying-error'),
    # Getting paid.
    ('m5-payouts-new', '/profile/getting-paid', True, 'm5-payouts-new'),
    ('m5-payouts-needs', '/profile/getting-paid', True, 'm5-payouts-needs'),
    ('m5-payouts-no', '/profile/getting-paid', True, 'm5-payouts-no'),
    ('m5-payouts-form', '/profile/getting-paid', True, 'm5-payouts-form'),
    ('m5-payouts-wait', '/profile/getting-paid', True, 'm5-payouts-wait'),
    ('m5-payouts-ready', '/profile/getting-paid', True, 'm5-payouts-ready'),
    ('m5-payouts-send', '/profile/getting-paid', True, 'm5-payouts-send'),
    ('m5-payouts-problem', '/profile/getting-paid', True, 'm5-payouts-problem'),
    ('m5-payouts-closed', '/profile/getting-paid', True, 'm5-payouts-closed'),
    ('m5-payouts-bank', '/profile/getting-paid', True, 'm5-payouts-bank'),
    ('m5-payouts-error', '/profile/getting-paid', True, 'm5-payouts-error'),
    # YuhGifts, the Gift Shop.
    ('m5-gifts', '/profile/gifts', True, 'm5-gifts'),
    ('m5-gifts-foot', '/profile/gifts', True, 'm5-gifts-foot'),
    ('m5-gifts-one', '/profile/gifts', True, 'm5-gifts-one'),
    ('m5-gifts-think', '/profile/gifts', True, 'm5-gifts-think'),
    ('m5-gifts-back', '/profile/gifts', True, 'm5-gifts-back'),
    ('m5-gifts-break', '/profile/gifts', True, 'm5-gifts-break'),
    ('m5-gifts-closed', '/profile/gifts', True, 'm5-gifts-closed'),
    ('m5-gifts-closed-one', '/profile/gifts', True, 'm5-gifts-closed-one'),
    ('m5-gifts-error', '/profile/gifts', True, 'm5-gifts-error'),
    # YuhBusiness, and its team and plan.
    ('m5-biz', '/profile/business', True, 'm5-biz'),
    ('m5-biz-start', '/profile/business', True, 'm5-biz-start'),
    ('m5-biz-invite', '/profile/business', True, 'm5-biz-invite'),
    ('m5-biz-quiet', '/profile/business', True, 'm5-biz-quiet'),
    ('m5-biz-member', '/profile/business', True, 'm5-biz-member'),
    ('m5-biz-form', '/profile/business', True, 'm5-biz-form'),
    ('m5-biz-choose', '/profile/business', True, 'm5-biz-choose'),
    ('m5-biz-error', '/profile/business', True, 'm5-biz-error'),
    ('m5-team', '/profile/business/team', True, 'm5-team'),
    ('m5-team-noplan', '/profile/business/team', True, 'm5-team-noplan'),
    ('m5-team-yearly', '/profile/business/team', True, 'm5-team-yearly'),
    ('m5-team-seats', '/profile/business/team', True, 'm5-team-seats'),
    ('m5-team-ask', '/profile/business/team', True, 'm5-team-ask'),
    ('m5-team-person', '/profile/business/team', True, 'm5-team-person'),
    ('m5-team-hand', '/profile/business/team', True, 'm5-team-hand'),
    ('m5-team-close', '/profile/business/team', True, 'm5-team-close'),
    ('m5-team-member', '/profile/business/team', True, 'm5-team-member'),
    # YuhAds: the home, making an ad step by step, and what its checks say.
    ('m5-ads', ADS, True, 'm5-ads'),
    ('m5-ads-new', ADS, True, 'm5-ads-new'),
    ('m5-ads-none', ADS, True, 'm5-ads-none'),
    ('m5-ads-error', ADS, True, 'm5-ads-error'),
    ('m5-ads-money', ADS, True, 'm5-ads-money'),
    ('m5-ads-money-back', ADS, True, 'm5-ads-money-back'),
    ('m5-ads-filter', ADS, True, 'm5-ads-filter'),
    ('m5-ad-where', ADS, True, 'm5-ad-where'),
    ('m5-ad-format', ADS, True, 'm5-ad-format'),
    ('m5-ad-content', ADS, True, 'm5-ad-content'),
    ('m5-ad-content-foot', ADS, True, 'm5-ad-content-foot'),
    ('m5-ad-audience', ADS, True, 'm5-ad-audience'),
    ('m5-ad-budget', ADS, True, 'm5-ad-budget'),
    ('m5-ad-checks', ADS, True, 'm5-ad-checks'),
    ('m5-ad-running', ADS, True, 'm5-ad-running'),
    ('m5-ad-delete', ADS, True, 'm5-ad-delete'),
    ('m5-ad-glint', ADS, True, 'm5-ad-glint'),
    ('m5-ad-glint-foot', ADS, True, 'm5-ad-glint-foot'),
    ('m5-ad-mission', ADS, True, 'm5-ad-mission'),
    ('m5-ad-mission-budget', ADS, True, 'm5-ad-mission-budget'),
    # Plans, and YuhPass Fam.
    ('m5-plans-free', '/profile/plans', True, 'm5-plans-free'),
    ('m5-plans-yearly', '/profile/plans', True, 'm5-plans-yearly'),
    ('m5-plans-invited', '/profile/plans', True, 'm5-plans-invited'),
    ('m5-plans-fam', '/profile/plans', True, 'm5-plans-fam'),
    ('m5-plans-ask', '/profile/plans', True, 'm5-plans-ask'),
    ('m5-plans-out', '/profile/plans', True, 'm5-plans-out'),
    ('m5-plans-member', '/profile/plans', True, 'm5-plans-member'),
    ('m5-plans-life', '/profile/plans', True, 'm5-plans-life'),
    ('m5-plans-error', '/profile/plans', True, 'm5-plans-error'),
    # YuhCart, and paying for several things at once.
    ('m5-cart', '/profile/cart', True, 'm5-cart'),
    ('m5-cart-changed', '/profile/cart', True, 'm5-cart-changed'),
    ('m5-cart-empty', '/profile/cart', True, 'm5-cart-empty'),
    ('m5-cart-failed', '/profile/cart', True, 'm5-cart-failed'),
    ('m5-cart-offline', '/profile/cart', True, 'm5-cart-offline'),
    ('m5-cart-pay', '/profile/cart', True, 'm5-cart-pay'),
    ('m5-cart-age', '/profile/cart', True, 'm5-cart-age'),
    ('m5-cart-done', '/profile/wallet?order=pay_1', True, 'm5-cart-done'),
    ('m5-cart-one', '/profile/cart', True, 'm5-cart-one'),
    ('m5-cart-twenty', '/profile/cart', True, 'm5-cart-twenty'),
    ('m5-cart-reasons', '/profile/cart', True, 'm5-cart-reasons'),
    ('m5-cart-all', '/profile/cart', True, 'm5-cart-all'),
    ('m5-cart-apart', '/profile/cart', True, 'm5-cart-apart'),
    ('m5-cart-small', '/profile/cart', True, 'm5-cart-small'),
    ('m5-cart-paused', '/profile/cart', True, 'm5-cart-paused'),
    ('m5-cart-paying', '/profile/wallet?order=pay_1', True, 'm5-cart-paying'),
    ('m5-cart-released', '/profile/wallet?order=pay_1', True, 'm5-cart-released'),
    ('m5-receipts', '/profile/receipts', True, 'm5-receipts'),
    ('m5-receipts-one', '/profile/receipts', True, 'm5-receipts-one'),
    ('m5-receipts-one-shared', '/profile/receipts', True, 'm5-receipts-one-shared'),
    ('m5-receipts-empty', '/profile/receipts', True, 'm5-receipts-empty'),
    ('m5-receipts-one-bank', '/profile/receipts', True, 'm5-receipts-one-bank'),
    # Tickets for YuhEvents, YuhAddon Event Extras and recordings.
    ('m5-tickets-room', EVENT, True, 'm5-tickets-room'),
    ('m5-tickets-order', EVENT, True, 'm5-tickets-order'),
    ('m5-tickets-list', '/world/events', True, 'm5-tickets-list'),
    ('m5-tickets-recordings', '/world/events', True, 'm5-tickets-recordings'),
    ('m5-tickets-form', '/world/events', True, 'm5-tickets-form'),
    ('m5-tickets-buy', EVENT, True, 'm5-tickets-buy'),
    ('m5-tickets-buy-late', EVENT, True, 'm5-tickets-buy-late'),
    ('m5-tickets-full', EVENT, True, 'm5-tickets-full'),
    ('m5-tickets-mine', EVENT, True, 'm5-tickets-mine'),
    ('m5-tickets-give-up', EVENT, True, 'm5-tickets-give-up'),
    ('m5-tickets-mine-late', EVENT, True, 'm5-tickets-mine-late'),
    ('m5-tickets-give-up-late', EVENT, True, 'm5-tickets-give-up-late'),
    ('m5-tickets-money-back', EVENT, True, 'm5-tickets-money-back'),
    ('m5-tickets-given-up', EVENT, True, 'm5-tickets-given-up'),
    ('m5-tickets-host', EVENT, True, 'm5-tickets-host'),
    ('m5-tickets-extras', EVENT, True, 'm5-tickets-extras'),
    ('m5-tickets-recording', EVENT, True, 'm5-tickets-recording'),
    ('m5-tickets-recording-shared', EVENT, True, 'm5-tickets-recording-shared'),
    ('m5-tickets-recording-checking', EVENT, True, 'm5-tickets-recording-checking'),
    ('m5-tickets-recording-failed', EVENT, True, 'm5-tickets-recording-failed'),
    ('m5-tickets-buy-local', EVENT, True, 'm5-tickets-buy-local'),
]



def shows(screen):
    """Whether another session's screen has its ad place yet (claude/patches/m5-ad-places.patch); looked at once it has."""
    text = open(os.path.join(HERE, '..', '..', 'src', screen), encoding='utf-8').read()
    return '<AdSlot' in text or '<AdGlint' in text


# An ad in each place. YuhLearn's list comes from M4's own answers, so its setup is named like theirs.
STATES += [(n, p, True, s) for n, p, s, f in (
    ('m5-slot-events', '/world/events', 'm5-slot-events', 'screens/Events.tsx'),
    ('m5-slot-why', '/world/events', 'm5-slot-why', 'screens/Events.tsx'),
    ('m5-slot-report', '/world/events', 'm5-slot-report', 'screens/Events.tsx'),
    ('m5-slot-market', '/market', 'm5-slot-market', 'screens/MarketHome.tsx'),
    ('m5-slot-market-search', '/market', 'm5-slot-market-search', 'screens/MarketHome.tsx'),
    ('m5-slot-country', '/world/countries', 'm5-slot-country', 'screens/WorldSections.tsx'),
    ('m5-slot-country-video', '/world/countries', 'm5-slot-country-video', 'screens/WorldSections.tsx'),
    ('m5-slot-missions', '/discover/missions', 'm5-slot-missions', 'screens/DiscoverMore.tsx'),
    ('m5-slot-sets', '/discover', 'm5-slot-sets', 'screens/Discover.tsx'),
    ('m5-slot-sets-lent', '/discover', 'm5-slot-sets-lent', 'screens/Discover.tsx'),
    ('m5-slot-learn', '/home/lessons', 'm4-learn-ads', 'screens/Learn.tsx'),
    ('m5-slot-search', '/settings', 'm5-slot-search', 'components/SearchResults.tsx'),
    ('m5-slot-hop', '/now', 'm5-slot-hop', 'screens/Now.tsx'),
    # More places (owner, 2026-12-24): the end of a set, YuhStore, YuhShi's own card, Ask the business.
    ('m5-slot-end', '/discover', 'm5-slot-end', 'screens/Discover.tsx'),
    ('m5-slot-store', '/market', 'm5-slot-store', 'components/StoreList.tsx'),
    ('m5-slot-house', '/world/events', 'm5-slot-house', 'components/AdSlot.tsx'),
    ('m5-slot-ask', '/world/events', 'm5-slot-ask', 'components/AdSlot.tsx'),
) if shows(f)]

# YuhCampaign keeps its own answers and pictures beside this file.
STATES += camp.STATES + ins.STATES + fb.STATES + extra.STATES + br.STATES + together.STATES + cert.STATES + talent.STATES + opp.STATES + pf.STATES + tut.STATES + out.STATES

CART = [
    {'kind': 'listing', 'id': 'lst_1', 'qty': 1, 'state': 'in', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Kente and kitenge cloth patterns, 48 seamless designs', 'option': 'Personal licence', 'picture': None, 'seller': {'username': 'kofi.b', 'displayName': 'Kofi Boateng'}, 'unitMinor': 1999, 'amountMinor': 1999, 'maxQty': 1},
    {'kind': 'ticket', 'id': 'evt_1', 'qty': 2, 'state': 'in', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Drum night, live from Kigali', 'option': None, 'picture': None, 'seller': {'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze'}, 'unitMinor': 500, 'amountMinor': 1000, 'maxQty': 4, 'when': '2026-12-27T18:00:00.000Z'},
    {'kind': 'course', 'id': 'crs_1', 'qty': 1, 'state': 'in', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Kinyarwanda, step 1', 'problem': {'why': 'owned', 'message': 'You already have this.'}},
    {'kind': 'listing', 'id': 'lst_2', 'qty': 1, 'state': 'later', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Rain on a tin roof, 20 field recordings', 'option': 'Commercial licence', 'picture': None, 'seller': {'username': 'lena.k', 'displayName': 'Lena Kowalska'}, 'unitMinor': 1250, 'amountMinor': 1250, 'maxQty': 1},
]


WHY = ['owned', 'yours', 'blocked', 'renews', 'tooMany', 'notYet', 'gone', 'soldOut', 'country', 'cancelled']


def cart_items(st):
    if st == 'm5-cart-one':
        return CART[:1]
    if st == 'm5-cart-twenty':
        return [{**CART[i % 2], 'id': f'x{i}'} for i in range(20)]
    if st == 'm5-cart-reasons':
        # A changed price and a changed time, then every reason something can't be bought.
        return [{**CART[0], 'wasMinor': 1499}, {**CART[1], 'wasWhen': '2026-12-26T18:00:00.000Z'}] + [{'kind': 'listing', 'id': w, 'qty': 1, 'state': 'in', 'at': CART[0]['at'], 'title': 'Harmattan colour set', 'problem': {'why': w, 'message': w}} for w in WHY]
    if st == 'm5-cart-small':
        return [{**CART[0], 'unitMinor': 20, 'amountMinor': 20}]
    return CART


RECEIPT = [
    {'orderId': 'ord_01JD3Z8K7Q2M4N5P6R7S8TORD1', 'kind': 'listing', 'id': 'lst_1', 'qty': 1, 'title': CART[0]['title'], 'option': 'Personal licence', 'taxMinor': 150, 'amountMinor': 1999, 'currency': 'USD', 'status': 'paid', 'next': None, 'test': True, 'seller': CART[0]['seller']},
    {'orderId': 'ord_01JD3Z8K7Q2M4N5P6R7S8TORD2', 'kind': 'ticket', 'id': 'evt_1', 'qty': 2, 'title': CART[1]['title'], 'option': None, 'taxMinor': 0, 'amountMinor': 1000, 'currency': 'USD', 'status': 'refunded', 'note': 'The host cancelled this event.', 'why': 'cancelled', 'next': None, 'test': True, 'seller': CART[1]['seller']},
    {'orderId': 'ord_01JD3Z8K7Q2M4N5P6R7S8TORD3', 'kind': 'listing', 'id': 'lst_2', 'qty': 1, 'title': CART[3]['title'], 'option': 'Commercial licence', 'taxMinor': 0, 'amountMinor': 1250, 'currency': 'USD', 'status': 'released', 'note': 'The last licence has just been sold.', 'why': 'soldOut', 'next': None, 'test': True, 'seller': CART[3]['seller']},
]


def cart(st, items=None):
    items = cart_items(st) if items is None else items
    return {'ok': True, 'items': items, 'totalMinor': sum(i.get('amountMinor', 0) for i in items if i['state'] == 'in'), 'currency': 'USD', 'open': True, 'test': st != 'm5-cart-age', 'missing': ['age'] if st == 'm5-cart-age' else [], 'refused': [], 'together': st != 'm5-cart-apart', 'small': st == 'm5-cart-small'}

KOFI = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
ADAEZE = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'}
LENA = {'userId': 'usr_go3', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL'}


def plans(st):
    prices = {'plus:monthly': 999, 'plus:yearly': 7999, 'pro:monthly': 2499, 'pro:yearly': 19999, 'max:monthly': 3499, 'max:yearly': 27999, 'fam:monthly': 4999, 'fam:yearly': 39999, 'life': 49900}
    fam = st in ('m5-plans-fam', 'm5-plans-ask', 'm5-plans-out')
    items = []
    for i, c in prices.items():
        tier, _, period = i.partition(':')
        x = {'id': i, 'tier': tier, 'period': period or 'once', 'fullMinor': c, 'amountMinor': c, 'extend': fam and tier == 'fam', 'founders': i == 'life'}
        if (fam or st == 'm5-plans-member') and tier in ('plus', 'pro', 'max'):
            x.pop('amountMinor')
            x['note'] = 'Your plan already includes everything in YuhPass %s. You can move to it when your plan ends.' % tier.title()
        items.append(x)
    return {'ok': True, 'plan': 'fam' if fam or st == 'm5-plans-member' else 'life' if st == 'm5-plans-life' else 'free',
            'endsAt': '2027-01-17T10:00:00.000Z' if fam else None, 'familyOf': ADAEZE if st == 'm5-plans-member' else None,
            'family': {'seats': 5, 'people': [{**KOFI, 'state': 'in'}, {**ADAEZE, 'state': 'invited'}]} if fam else None,
            'invites': [ADAEZE] if st == 'm5-plans-invited' else [], 'currency': 'USD', 'items': items,
            'pubHours': {'plus': 10, 'pro': 30, 'max': 40, 'fam': 40, 'life': 10}, 'open': True, 'test': True}



WAYS = [{'id': 'pwy_1', 'brand': 'Mastercard', 'last4': '4242', 'expires': '2030-04', 'over': False}, {'id': 'pwy_2', 'brand': 'Visa', 'last4': '1881', 'expires': '2028-11', 'over': False}]


def paying(st):
    if st == 'm5-paying-empty':
        return {'ok': True, 'ways': [], 'renewals': []}
    one = {'kind': 'plan', 'id': 'pro:monthly', 'title': 'YuhPass Pro', 'period': 'monthly', 'endsAt': '2027-01-17T10:00:00.000Z', 'on': st != 'm5-paying-stopped', 'wayId': 'pwy_1', 'problem': None, 'amountMinor': 2499, 'currency': 'USD', 'chargeAt': '2027-01-14T10:00:00.000Z', 'going': False}
    off = {**one, 'kind': 'app', 'id': 'app_1', 'title': 'Kinyarwanda every day, flash cards with sound', 'on': False, 'wayId': None, 'amountMinor': 399}
    return {'ok': True, 'ways': WAYS + [{'id': 'pwy_3', 'brand': None, 'last4': None, 'expires': '2026-10', 'over': True}],
            'renewals': [one, off, {**off, 'id': 'lst_7', 'kind': 'listing', 'title': 'Afrobeats loops, a new pack every month', 'problem': 'declined'}, {**off, 'id': 'lst_8', 'kind': 'listing', 'title': 'Harmattan colour sets', 'problem': 'gone', 'amountMinor': None}, {**one, 'id': 'lst_9', 'kind': 'listing', 'title': 'Drum breaks', 'going': True}]}


def payouts(st):
    has = {'place': 'Bank of Kigali', 'kind': 'bank', 'last4': '4567', 'ready': True, 'problem': False, 'from': None}
    sent = lambda i, status, minor, **k: {'id': i, 'status': status, 'why': None, 'sendMinor': minor, 'sendCurrency': 'RWF', 'usdMinor': 9000, 'feeMinor': 0, 'place': 'Bank of Kigali', 'last4': '4567', 'at': '2026-12-20T10:00:00.000Z', **k}
    d = {'ok': True, 'test': True, 'open': True, 'setUp': 'form', 'needs': [], 'realName': 'Amara Ngozi Adaeze Okafor-Eze', 'identity': 'passed', 'identityHere': True, 'payee': has,
         'ready': {'usdMinor': 24850, 'salesMinor': 12350, 'giftsMinor': 10000, 'pointsMinor': 2500, 'localMinor': 347900, 'currency': 'RWF'}, 'minimumMinor': 1000, 'held': None, 'going': False,
         'quote': {'free': False, 'freeFromMinor': 5000, 'look': True, 'feeMinor': 86, 'sendMinor': 346696, 'sendCurrency': 'RWF'},
         'payouts': [sent('pyo_1', 'failed', 126000, why='details'), sent('pyo_2', 'sent', 98000, at='2026-12-02T10:00:00.000Z')]}
    none = {'usdMinor': 0, 'salesMinor': 0, 'pointsMinor': 0, 'localMinor': 0, 'currency': 'RWF'}
    if st == 'm5-payouts-new':
        d.update(identity='none', payee=None, quote=None, ready=none, payouts=[])
    if st == 'm5-payouts-needs':
        d.update(identity='none', payee=None, quote=None, payouts=[], needs=['age', 'name', 'email', 'phone'], realName=None)
    if st == 'm5-payouts-no':
        d.update(identity='no-match', payee=None, quote=None, payouts=[])
    if st == 'm5-payouts-form':
        d.update(payee=None, quote=None, payouts=[])
    if st == 'm5-payouts-wait':
        d.update(quote=None, going=True, ready=none, payouts=[sent('pyo_3', 'looking', 346696), *d['payouts']])
    if st == 'm5-payouts-problem':
        d.update(quote=None, payee={**has, 'problem': True})
    if st == 'm5-payouts-bank':
        d.update(bankLooksMinor=4500)
    if st == 'm5-payouts-closed':
        d.update(quote=None, payee=None, open=False, setUp=None, identity='none', payouts=[])
    return {k: v for k, v in d.items() if v is not None or k in ('payee', 'held', 'setUp', 'realName')}


GIFT_CENTS = {'wingspark': 10, 'wishbridge': 20, 'orbitwink': 50, 'dawnorbit': 99, 'stargleam': 20, 'heartglow': 50, 'wingmedal': 99, 'gemspire': 199, 'kinlean': 50, 'wingwreath': 99, 'heartripple': 199, 'kinstellation': 499, 'fusorbit': 99, 'spectrawing': 199, 'orbiswave': 499, 'wingbloom': 999, 'wingstep': 199, 'ringburst': 499, 'orbitlift': 999, 'everhorizon': 1999, 'worldlet': 4999, 'wingalaxy': 9999}


def gifts(st):
    d = {'ok': True, 'test': True, 'stop': None, 'roomMinor': 10000, 'prices': {k: {'eachCents': c, 'pack': max(1, -(-500 // c))} for k, c in GIFT_CENTS.items()},
         'mine': [{'gift': 'wingspark', 'left': 49, 'refundable': 49, 'until': '2027-01-06T10:00:00.000Z'}, {'gift': 'everhorizon', 'left': 1, 'refundable': 0, 'until': None}],
         'thinkFirst': st == 'm5-gifts-think', 'waits': [{'id': 'worldlet:1', 'readyAt': '2026-12-25T10:00:00.000Z', 'ready': False}] if st == 'm5-gifts-think' else [],
         'coming': [{'id': 'gvn_1', 'gift': 'kinstellation', 'from': 'amara.ngozi.ada.okafor.eze', 'readyAt': '2027-01-04T10:00:00.000Z', 'points': 4241}, {'id': 'gvn_2', 'gift': 'gemspire', 'from': 'kofi.b', 'checked': True}, {'id': 'gvn_3', 'gift': 'worldlet', 'from': 'lena.k', 'readyAt': '2027-02-20T10:00:00.000Z', 'cashMinor': 4499}]}
    if st.startswith('m5-gifts-closed'):
        d.update(stop='country-closed', roomMinor=0, mine=[], coming=[])
    return d


PEOPLE = [{'userId': 'usr_own', 'username': 'amara.ngozi', 'displayName': 'Amara Ngozi Okafor', 'country': 'NG', 'role': 'owner', 'state': 'in'},
          {'userId': 'usr_kofi', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH', 'role': 'admin', 'state': 'in'},
          {'userId': 'usr_lena', 'username': 'lena.katharina.von.hohenberg', 'displayName': None, 'country': 'DE', 'role': 'member', 'state': 'in'},
          {'userId': 'usr_mei', 'username': 'mei.l', 'displayName': 'Mei Lin', 'country': 'TW', 'role': 'member', 'state': 'invited'}]


def org(st):
    member = st.endswith('-member')
    bare = st in ('m5-team-noplan', 'm5-biz-quiet')
    need = lambda kind, i, title, who, work=False: {'kind': kind, 'id': i, 'work': work, 'title': title, 'buyer': {k: who[k] for k in ('userId', 'username', 'displayName', 'country')}, 'at': '2026-12-22T10:00:00.000Z'}
    plan = None if bare else {'tier': 'team', 'period': 'monthly', 'seats': 5, **({} if member else {'endsAt': '2027-01-20T10:00:00.000Z', 'laterSeats': None, 'laterFrom': None})}
    return {'ok': True, 'id': 'org_1', 'name': 'Okafor and Daughters Textile Studio', 'kind': 'company', 'country': 'NG', 'about': 'Handwoven cloth and patterns from Lagos.', 'role': 'member' if member else 'owner',
            'people': [p for p in PEOPLE if p['state'] == 'in'] if member else PEOPLE[:1] if bare else PEOPLE, 'plan': plan, 'used': 1 if bare else 4, 'seatsNext': 1 if st == 'm5-biz-quiet' else 2 if bare else 5,
            **({} if member else {'selling': {'listings': 0, 'toSend': 0, 'needs': [], 'more': 0} if bare else {'listings': 12, 'toSend': 3, 'more': 4, 'needs': [
                need('problem', 'ord_1', 'Adire pattern pack, 40 seamless tiles', PEOPLE[2]), need('send', 'ord_2', 'Logo for a family bakery', PEOPLE[3], True), need('ask', 'job_1', 'Translate a menu from Yoruba to German', PEOPLE[1], True)]}})}


def ad(i, name, **more):
    return {'id': f'adv_{i}', 'orgId': 'org_1', 'name': name, 'format': 'window', 'thing': {'kind': 'link', 'id': None, 'title': None, 'live': True}, 'link': 'https://okafordaughters.example/workshops', 'headline': 'Weave your own adire scarf', 'words': 'A two-hour online workshop with our weavers in Lagos. Cloth and dye are sent to you before it starts.', 'lang': 'en',
            'subject': 'clothes', 'searchWords': [], 'countries': ['GH', 'NG', 'DE'], 'languages': ['en', 'de'], 'topics': [], 'payBy': 'views', 'bidCents': 800, 'dailyCents': 1000, 'startsOn': '2026-12-20', 'endsOn': None, 'state': 'running', 'paused': False,
            'checks': [{'id': c, 'state': 'ok'} for c in CHECKS], 'reason': None, 'note': None, 'mine': True, 'picture': 'pho_ad1', 'pictureRefused': False, 'missing': [], 'video': None, 'tag': None, 'reward': '', 'results': {'done': 0, 'views': 18420, 'clicks': 312, 'reached': 7904, 'spentCents': 3684, 'todayCents': 412}, **more}


CHECKS = ['words', 'label', 'sizes', 'scams', 'landing', 'claims', 'countries', 'audience']
NOTHING = {'done': 0, 'views': 0, 'clicks': 0, 'reached': None, 'spentCents': 0, 'todayCents': 0}


def the_ad(st):
    """The ad each state opens."""
    if st == 'm5-ad-checks':
        said = {'scams': {'state': 'fix', 'why': 'contact'}, 'claims': {'state': 'fix', 'why': 'claim', 'said': 'guaranteed'}}
        return ad('1', 'Workshop, country window', state='fix', results=NOTHING, checks=[{'id': c, 'state': 'ok', **said.get(c, {})} for c in CHECKS])
    if st in ('m5-ad-running', 'm5-ad-delete'):
        return ad('1', 'Workshop, country window')
    if st.startswith('m5-ad-glint'):
        return ad('1', 'Workshop, YuhGlint', format='glint', state='draft', results=NOTHING, checks=[], picture=None, video={'id': 'vid_V1', 'title': 'Weaving adire by hand', 'seconds': 18, 'live': True})
    if st.startswith('m5-ad-mission'):
        return ad('1', 'Cloth mission', format='mission', state='draft', results=NOTHING, checks=[], thing=None, link=None, payBy='done', bidCents=15, dailyCents=5000, headline='Show the cloth you grew up with', words='Film the cloth of your home and say what it means to your family.', tag='Cloth of my home', reward='A mention from our weavers in Lagos')
    # The search ad shows every field there is.
    return ad('1', 'Adire workshop, search', format='search', state='draft', results=NOTHING, checks=[], searchWords=['adire', 'textile workshop', 'scarf'], words='A two-hour online workshop with our weavers in Lagos.')


def ads_home(st):
    if st == 'm5-ads-new':
        return {'ok': True, 'orgId': 'org_1', 'name': org(st)['name'], 'totals': {'spentCents': 0, 'reached': None, 'clicks': 0, 'costPerResultCents': None}, 'money': {'leftCents': 0, 'backCents': 0}, 'leastDaily': 500, 'test': True, 'ads': []}
    first = the_ad(st) if st.startswith('m5-ad-') else ad('1', 'Workshop, country window')
    return {'ok': True, 'orgId': 'org_1', 'name': org(st)['name'], 'totals': {'spentCents': 6210, 'reached': 12480, 'clicks': 541, 'costPerResultCents': 11}, 'money': {'leftCents': 2350, 'backCents': 2350}, 'leastDaily': 500, 'test': True, 'ads': [
        first, ad('2', 'Kente and kitenge cloth patterns, 48 seamless designs', format='listing', results={**NOTHING, 'views': 9120, 'clicks': 229}, dailyCents=2500, endsOn='2026-12-31'), ad('3', 'New Year market, search', state='team', results=NOTHING, startsOn='2026-12-28', endsOn='2027-01-03'), ad('4', 'Harmattan sale', state='ended', results={**NOTHING, 'views': 4210, 'clicks': 61}, startsOn='2026-12-01', endsOn='2026-12-10')]}


def one_ad(st, body):
    """The one ad a place is given."""
    place = body.get('place')
    show = {'show': 'ash_1', 'id': 'adv_1', 'by': org(st)['name'], 'lang': 'en', 'why': {'country': True, 'language': True, 'topic': None, 'search': False}}
    if place == 'market' and not body.get('query'):
        return {**show, 'format': 'listing', 'thing': {'kind': 'listing', 'id': 'lst_5'}, 'host': None}
    if place == 'events':
        return {**show, 'format': 'event', 'thing': {'kind': 'event', 'id': 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2'}, 'host': None}
    if place == 'learn':
        return {**show, 'format': 'lesson', 'thing': {'kind': 'course', 'id': 'crs_1'}, 'host': None}
    words = {'headline': 'Weave your own adire scarf', 'thing': {'kind': 'link', 'id': None}, 'host': 'okafordaughters.example'}
    clip = {'id': 'vid_V1', 'seconds': 18, 'aspect': 0.563, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': {'bytes': 980000, 'height': 360}}}
    if place == 'sets':
        return {**show, **words, **({'creator': 'amara.ngozi.ada.okafor.eze', 'paidLabel': org(st)['name']} if st == 'm5-slot-sets-lent' else {}), 'format': 'glint', 'video': clip, 'words': 'A two-hour online workshop with our weavers in Lagos. Cloth and dye are sent to you before it starts.'}
    if place == 'store':
        return {**show, 'format': 'app', 'thing': {'kind': 'app', 'id': 'app_m1', 'title': 'Phrase Match: learn with a friend'}, 'host': None}
    if place == 'end':
        return {**show, **words, 'format': 'window', 'words': 'A two-hour online workshop with our weavers in Lagos. Cloth and dye are sent to you before it starts.'}
    if place == 'missions':
        return {**show, 'format': 'mission', 'thing': {'kind': None, 'id': None}, 'host': None, 'headline': 'Show the cloth you grew up with', 'words': 'Film the cloth of your home and say what it means to your family.', 'tag': 'Cloth of my home', 'reward': 'A mention from our weavers in Lagos'}
    if place == 'country':
        return {**show, **words, **({'video': {**clip, 'aspect': 1.778}} if st == 'm5-slot-country-video' else {}), 'format': 'window', 'words': 'A two-hour online workshop with our weavers in Lagos. Cloth and dye are sent to you before it starts.'}
    return {**show, **words, 'format': 'break' if place == 'hop' else 'search', 'words': 'A two-hour online workshop with our weavers in Lagos.'}


def org_plans(st):
    seats = org(st)['seatsNext']
    items = []
    for tier, month, year in (('team', 2500, 24000), ('business', 3900, 37400)):
        for period, each in (('monthly', month), ('yearly', year)):
            items.append({'id': f'org_1|{tier}|{period}', 'tier': tier, 'period': period, 'seatMinor': each, 'min': 2 if tier == 'team' else 1, 'max': 20 if tier == 'team' else 1000, 'amountMinor': each * seats, 'fullMinor': each * seats})
    return {'ok': True, 'items': items, 'currency': 'USD', 'open': True, 'test': True}


LOCAL = '-local'


def local(x):
    """An answer with every amount in rupiah, and what it is in dollars beside a total."""
    if isinstance(x, list):
        return [local(i) for i in x]
    if not isinstance(x, dict):
        return x
    out = {k: v * 16250 if k.endswith('Minor') and v is not None else local(v) for k, v in x.items()}
    if 'currency' in x:
        out['currency'] = 'IDR'
        if 'rate' in x:
            out['rate'] = 16250
        total = x.get('totalMinor', x.get('amountMinor'))
        if total and ('open' in x):
            out['usdMinor'] = total
    return out


def answer(api, method, path, req):
    st = getattr(api, 'setup', None) or ''
    if st.startswith('m5-tal'):
        r = talent.said(st, method, path)
        if r:
            return r
    if st.startswith('m5-out'):
        r = out.said(st, method, path)
        if r:
            return r
    if st.startswith('m5-tut'):
        r = tut.said(st, method, path)
        if r:
            return r
    if st.startswith('m5-pf'):
        r = pf.said(st, method, path)
        if r:
            return r
    if st.startswith('m5-opp'):
        r = opp.said(st, method, path)
        if r:
            return r
    if st.startswith('m5-cert'):
        r = cert.answer(st, method, path, req)
        if r:
            return r
    if st.startswith(('m5-gc', 'm5-ga')):
        r = together.answer(st, method, path, req)
        if r:
            return r
    if st in extra.KEPTS or st in extra.PASSES:
        r = extra.answer(st, method, path, req)
        if r:
            return r
    if st[len(br.C):] in br.ON and st.startswith(br.C):
        return br.elsewhere(api, st, method, path, req)
    if st.startswith(br.C):
        r = br.said(st, method, path)
        return r if r else said('m5-tickets-host', method, path)
    if st.startswith(fb.C):
        r = fb.said(st, method, path)
        return r if r else said('m5-tickets-list', method, path)
    if path == '/v1/ads/one':
        body = json.loads(req.post_data or '{}')
        if st == 'm5-slot-house':
            return 200, {'ok': True, 'ad': None, 'house': 'pass'}
        # One ad in any few minutes of use: each state asks only for its own place's ad.
        mine = {'m5-slot-sets': 'sets', 'm5-slot-sets-lent': 'sets', 'm5-slot-end': 'end', 'm5-slot-store': 'store'}.get(st)
        if mine and body.get('place') != mine:
            return 200, {'ok': True, 'ad': None}
        # Search: the list before it had no ad, so this is the first of the visit.
        if st == 'm5-slot-market-search' and not body.get('query'):
            return 200, {'ok': True, 'ad': None}
        return 200, {'ok': True, 'ad': one_ad(st, body) if st.startswith('m5-slot') or st == 'm4-learn-ads' else None}
    if path == '/v1/ads/shows/ash_1/ask':
        return 200, {'ok': True, 'id': 'aak_1'}
    if st.endswith(LOCAL):
        r = said(st[: -len(LOCAL)], method, path)
        return r and (r[0], local(r[1]))
    return said(st, method, path)


SHOP_WORDS = {'name': 'Okafor and Daughters Textile Studio', 'line': 'Handwoven cloth and patterns from Lagos, made one at a time', 'about': 'I draw every pattern by hand and weave the first piece myself before it goes on sale. My mother taught me, and her mother taught her. Ask me about colours for a wedding, a naming day or a new shop, and I will show you what goes well together. New patterns come at the start of each month.'}


def shop(st, method, path):
    who, bare = path.split('?')[0], st in ('m5-shop-empty', 'm5-shop-mine')
    own = m3.LONG
    if who == '/v1/shops/mine':
        s = {'words': SHOP_WORDS, 'state': 'declined' if st == 'm5-shop-edit-no' else 'listed', 'reason': 'not-theirs' if st == 'm5-shop-edit-no' else None, 'shown': True, 'onSite': True, 'link': 'https://yuhshi.com/shop/okafor-and-daughters-textile-studio-k7fq2m9x'}
        return 200, {'ok': True, 'ageChecked': True, 'shop': None if st == 'm5-shop-edit-new' else s}
    if who.endswith('/translate') and st == 'm5-shop':
        return 200, {'ok': True, 'said': [{'id': 'k7fq2m9x', 'kind': 'market-listings', 'from': 'fr', 'texts': {'line': SHOP_WORDS['line'], 'about': SHOP_WORDS['about']}, 'improved': False}]}
    if who.startswith('/v1/shops/'):
        if st == 'm5-shop-gone':
            return 404, {'ok': False, 'code': 'notFound', 'message': 'This shop isn’t here.'}
        named = {'name': None, 'line': None, 'about': None} if st in ('m5-shop-plain', 'm5-shop-mine') else SHOP_WORDS
        return 200, {'ok': True, 'shop': {'userId': own['userId'], 'wordsId': 'k7fq2m9x', **named, 'by': own, 'mine': st == 'm5-shop-mine', 'link': None if bare else 'https://yuhshi.com/shop/okafor-k7fq2m9x'}}
    if st == 'm5-shop-partly' and who in ('/v1/work', '/v1/events'):
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now.'}
    if who == '/v1/market':
        return 200, {'ok': True, 'items': [] if bare else [{**c, 'seller': own} for c in m3.CARDS], 'more': False, 'elsewhere': None}
    if who == '/v1/store':
        return 200, {'ok': True, 'picks': [], 'items': [] if bare else [{**a, 'dev': {'id': own['userId'], 'name': 'Okafor Textiles', 'verified': True}} for a in m3.APPS[:3]], 'more': False}
    if who == '/v1/work':
        return 200, {'ok': True, 'items': [] if bare else [{**s, 'person': own} for s in m3.SERVICES[:3]], 'more': True, 'yours': False, 'offers': False}
    if who == '/v1/learn/courses':
        return 200, {'ok': True, 'courses': [] if bare else [{**m4.course(True), 'teacher': own}]}
    if who == '/v1/tutoring/offers':
        return 200, {'ok': True, 'offers': [] if bare else [tut.offer(freeNow=False, tutor=own)]}
    if who == '/v1/explore/experiences':
        return 200, {'ok': True, 'experiences': [] if bare else [m4.experience(host=own, priceCents=1200)]}
    if who == '/v1/events':
        return 200, {'ok': True, 'events': [] if bare else [{'id': f'yev_{i}', 'title': t, 'about': None, 'topic': 'music', 'place': 'NG', 'language': 'en', 'startsAt': f'2027-01-1{i}T18:00:00.000Z', 'minutes': 60, 'audience': 'public', 'spaceId': None, 'host': own, 'youAreHost': False, 'youAreGoing': False, 'full': False, 'live': i == 1, 'canOpen': False, 'cancelled': False, 'ended': False, 'removed': False, 'counts': None} for i, t in ((1, 'The story behind adire, told while the cloth dries'), (2, 'Weaving together'))]}
    return None


def developers(st):
    key = lambda n, name, test, last, used: {'id': f'dvk_{n}', 'name': name, 'test': test, 'last4': last, 'usedOn': used, 'madeAt': '2026-12-20T08:00:00.000Z'}
    a = {'id': 'dev_1', 'name': None, 'role': 'owner', 'what': 'A map of cultural events for my town.', 'tier': 'free', 'proUntil': None, 'used': {'calls': 64210, 'chars': 418300}, 'included': {'calls': 100000, 'chars': 500000}, 'left': {'calls': 0, 'chars': 0}, 'days': [],
         'keys': [key(1, 'The events page of my website', False, 'x7Qa', '2026-12-24'), key(2, 'Trying things out', True, 'k2_Z', None)], 'off': None, 'prices': {'callsStepMilli': 50000, 'charsStepMilli': 11000, 'proCents': 14900}, 'money': {'leftCents': 0, 'backCents': 0}}
    if st == 'm5-dev-pro':
        a = {**a, 'tier': 'pro', 'proUntil': '2027-01-20T10:00:00.000Z', 'used': {'calls': 1402877, 'chars': 507300}, 'included': {'calls': 2000000, 'chars': 500000}, 'left': {'calls': 0, 'chars': 2700}, 'money': {'leftCents': 1978, 'backCents': 1978}}
    if st == 'm5-dev-first':
        a = {**a, 'keys': [], 'used': {'calls': 0, 'chars': 0}}
    if st == 'm5-dev-off':
        a = {**a, 'off': {'reason': 'resale', 'note': 'Your site sells our lists of events. Please take that page down.'}, 'money': {'leftCents': 1978, 'backCents': 1978}}
    if st == 'm5-dev-money':
        a = {**a, 'money': {'leftCents': 1978, 'backCents': 1978}}
    if st == 'm5-dev-admin':
        a = {**a, 'name': 'Okafor and Daughters Textile Studio', 'role': 'admin', 'money': None}
    none = st in ('m5-dev-start', 'm5-dev-start-many', 'm5-dev-age')
    many = [{'id': 'org_1', 'name': 'Okafor and Daughters Textile Studio'}, {'id': 'org_2', 'name': 'Accra Sounds'}] if st in ('m5-dev-start-many', 'm5-dev-pro') else []
    return {'ok': True, 'ageChecked': st != 'm5-dev-age', 'accounts': [] if none else [a], 'businesses': many, 'own': not none and st != 'm5-dev-admin'}


def partners(st):
    place = lambda programme, state, **more: {'id': f'ptr_{programme}', 'programme': programme, 'state': state, 'reason': None, 'note': None, 'words': 'I teach English online to about 40 adults and write a blog for them.', 'business': None, 'percent': {'affiliate': 25, 'reseller': 20, 'integration': 0}[programme], 'link': None, 'paying': None, **more}
    link = 'https://yuhshi.com/partner/k7fq2m9x'
    places = {
        'm5-partner': [place('affiliate', 'in', link=link, paying=37), place('reseller', 'in', link='https://yuhshi.com/partner/r4tw8hzn', business='Okafor and Daughters Textile Studio')],
        'm5-partner-leave': [place('affiliate', 'in', link=link)], 'm5-partner-share': [place('affiliate', 'in', link=link, paying=5)],
        'm5-partner-waiting': [place('affiliate', 'waiting')],
        'm5-partner-no': [place('affiliate', 'declined', reason='unclear', note='Tell us which site it is, and we will look again.'), place('integration', 'in', note='Thank you. Esi from YuhShi will write to you in YuhSupport about the first tour.')],
        'm5-partner-paused': [place('affiliate', 'paused', reason='misleading', note='Your page says YuhPass is free. Please change it.'), place('reseller', 'ended', reason='spam')],
    }.get(st, [])
    months = [{'month': '2026-12', 'usdMinor': 18430}, {'month': '2026-11', 'usdMinor': 9215}] if st == 'm5-partner' else []
    businesses = [{'id': 'org_1', 'name': 'Okafor and Daughters Textile Studio'}, {'id': 'org_2', 'name': 'Accra Sounds'}] if st == 'm5-partner-ask-business' else []
    return {'ok': True, 'ageChecked': st != 'm5-partner-age', 'places': places, 'months': months, 'businesses': businesses}


def said(st, method, path):
    if not st.startswith('m5-'):
        return None
    if path.startswith('/v1/developers'):
        if st == 'm5-dev-offline':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now.'}
        d = developers(st)
        return 200, {'ok': True, 'key': 'yk_test_' + 'Xh2kPq9vRt4mWz7cLb5nYd8sFg3jKa6eUo1iTx0wQrE', 'account': d['accounts'][0]} if path.endswith('/keys') else d
    if path.startswith('/v1/partners/through'):
        x = {'m5-through-plans': {'name': 'Amara Ngozi Adaeze Okafor-Eze', 'programme': 'affiliate', 'percent': 25, 'until': '2027-03-01T10:00:00.000Z', 'paid': False}, 'm5-through-team': {'name': 'Kwame and Partners Communications Agency', 'programme': 'reseller', 'percent': 20, 'until': None, 'paid': True}}.get(st)
        return 200, {'ok': True, 'through': x}
    if path == '/v1/partners':
        if st == 'm5-partner-offline':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now.'}
        if method == 'POST':
            return 400, {'ok': False, 'code': 'invalid', 'field': 'words', 'message': 'Tell us a little more, so a person can answer you.'}
        return 200, partners(st)
    if st.startswith('m5-shop'):
        r = shop(st, method, path)
        if r:
            return r
    if st.startswith(ins.C):
        r = ins.said(st, method, path)
        if r is not None:
            return r
    if st.startswith(camp.C):
        r = camp.said(st, method, path)
        if r:
            return r
    if st == 'm5-live-team' and path == '/v1/pub/me':
        return 200, {'plan': 'ok', 'ageChecked': True, 'minutesLeft': 5, 'shared': True, 'team': True, 'live': None, 'roomsOpen': True}
    if st == 'm5-emails-choice' and path == '/v1/me/emails':
        return 200, {'ok': True, 'email': 'adwoa.boateng@example.com', 'stopped': False, 'word': 'mango river', 'summaries': 'daily', 'pausedUntil': None, 'choices': {'keep-ups': True, 'bookings': True, 'learning': True, 'creators': False, 'business': True, 'yuhshi-day': True}}
    if st == 'm5-emails-choice' and path.split('?')[0] == '/v1/me/emails/sent':
        return 200, {'ok': True, 'more': False, 'items': [{'id': 'evt_e1', 'area': 'business', 'subject': 'News about your ad “Kente cloth patterns, 48 seamless designs”', 'lang': 'en', 'at': '2026-12-23T09:00:00.000Z'}]}
    if st == 'm5-slot-hop' and path in ('/v1/now', '/v1/now/queue'):
        other = {'userId': 'usr_now1', 'username': 'joao.silva', 'displayName': 'João Pedro da Silva Albuquerque', 'country': 'BR', 'languages': ['pt']}
        call = {'id': 'cal_1', 'startedAt': '2026-12-09T18:00:00.000Z', 'other': other, 'youReady': False, 'theyReady': False, 'ended': None, 'makesOffer': True}
        if path == '/v1/now/queue':
            return 200, {'ok': True, 'state': 'matched', 'call': call}
        return 200, {'ok': True, 'open': True, 'preview': True, 'ageChecked': True, 'plus': False, 'gender': None, 'genderMatching': {'open': False, 'womenOnlyFree': False}, 'callsLeftToday': 14, 'quality': {'wifi': 360, 'mobile': 360}, 'ads': True, 'call': None}
    if st in ('m5-slot-events', 'm5-slot-why', 'm5-slot-report'):
        st = 'm5-tickets-list'
    if path.startswith('/v1/ads'):
        if st == 'm5-ads-error':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        if path == '/v1/ads/videos':
            return 200, {'ok': True, 'videos': [{'id': 'vid_V1', 'title': 'Weaving adire by hand', 'seconds': 18}, {'id': 'vid_V2', 'title': 'Our dye pots at dawn', 'seconds': 27}]}
        if path == '/v1/ads/things':
            return 200, {'ok': True, 'things': [{'kind': 'listing', 'id': 'lst_1', 'title': 'Kente and kitenge cloth patterns, 48 seamless designs'}, {'kind': 'event', 'id': 'yev_1', 'title': 'Drum night, live from Kigali'}]}
        if path.split('?')[0].endswith('/results'):
            return 200, fb.RESULTS
        if path == '/v1/ads/notes':
            return 200, {'ok': True, 'notes': []}
        return 200, ads_home(st) if path == '/v1/ads' and method == 'GET' else {'ok': True, 'ad': the_ad(st)}
    if st.startswith('m5-closed'):
        if path == '/v1/closed':
            return 200, {'ok': True, 'closed': ['yuhgifts', 'yuhevents']}
        st = 'm5-gifts' if st == 'm5-closed-gifts' else 'm5-tickets-list'
    if st.startswith('m5-tickets-'):
        r = tickets(st, method, path)
        if r:
            return r
    if path.startswith('/v1/me/cart'):
        if st == 'm5-cart-failed':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        if st == 'm5-cart-empty':
            return 200, cart(st, [])
        # A change made on the phone stays 'saved here' in the pictures: the server doesn't answer it.
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}) if method == 'POST' else (200, cart(st))
    if path == '/v1/pay/price' and method == 'POST':
        return 200, cart(st, [i for i in cart_items(st) if i['state'] == 'in'])
    if path == '/v1/pay/orders' and method == 'POST' and st == 'm5-cart-paused':
        return 429, {'ok': False, 'code': 'rateLimited', 'field': 'paused', 'message': 'Several payments didn’t go through, so paying is paused for an hour. Try again later, or ask for help.'}
    if path == '/v1/orgs' or path.startswith('/v1/orgs/'):
        if st == 'm5-biz-error':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        if path == '/v1/orgs':
            one = {'id': 'org_1', 'name': org(st)['name'], 'role': org(st)['role'], 'asked': False, 'owner': PEOPLE[0]}
            asked = {'id': 'org_2', 'name': 'Boateng Film Company', 'role': 'member', 'asked': True, 'owner': PEOPLE[1]}
            return 200, {'ok': True, 'orgs': [] if st in ('m5-biz-start', 'm5-biz-form', 'm5-ads-none') else [asked] if st == 'm5-biz-invite' else [one, {**asked, 'asked': False}] if st == 'm5-biz-choose' else [one]}
        return 200, org_plans(st) if path.endswith('/plans') else org(st)
    if path == '/v1/me/paying':
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}) if st == 'm5-paying-error' else (200, paying(st))
    if path in ('/v1/gifts/shop', '/v1/gifts/waits', '/v1/gifts/refunds'):
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}) if st == 'm5-gifts-error' else (200, gifts(st))
    if path == '/v1/me/giving' and st.startswith('m5-gifts'):
        return 200, {'ok': True, 'receiving': True, 'monthlyLimitMinor': 5000, 'pendingLimit': {'minor': 10000, 'from': '2026-12-25T10:00:00.000Z'}, 'coolingOff': st == 'm5-gifts-think', 'pausedUntil': None, 'giftChoice': 'points', 'defaultMonthlyLimitMinor': None}
    if path == '/v1/me/getting-paid':
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}) if st == 'm5-payouts-error' else (200, payouts(st))
    if path.startswith('/v1/me/getting-paid/places'):
        return 200, {'ok': True, 'branches': [{'id': 'KGL1', 'name': 'Nyarugenge'}, {'id': 'KGL2', 'name': 'Kimironko'}, {'id': 'KGL3', 'name': 'Remera'}, {'id': 'HYE1', 'name': 'Huye'}, {'id': 'MUS1', 'name': 'Musanze'}],
                     'places': [{'id': 'MTN', 'name': 'MTN MoMo', 'kind': 'mobile', 'branches': False}, {'id': 'BK|1', 'name': 'Bank of Kigali', 'kind': 'bank', 'branches': True}, *[{'id': f'B{n}', 'name': x, 'kind': 'bank', 'branches': False} for n, x in enumerate(['Access Bank Rwanda', 'BPR Bank Rwanda', 'Cogebanque', 'Ecobank Rwanda', 'Equity Bank Rwanda', 'Guaranty Trust Bank Rwanda', 'I and M Bank Rwanda', 'NCBA Bank Rwanda', 'Unguka Bank', 'Urwego Bank'])]]}
    if path == '/v1/me/paying/renewals':
        return 200, paying('m5-paying-stopped')
    if path.startswith('/v1/me/receipts/') and path.endswith('/link'):
        return 200, {'ok': True, 'shared': {'link': 'https://pay.yuhshi.com/r/k7fq2m9xabcdefgh', 'until': '2027-01-22T10:05:00.000Z'}}
    if path == '/v1/me/receipts' and st == 'm5-receipts-one-bank':
        # One thing in the payment is being looked at, another was given back by the bank.
        return 200, {'ok': True, 'receipts': [{'id': 'pay_1', 'at': '2026-12-23T10:05:00.000Z', 'currency': 'USD', 'test': False, 'amountMinor': 2999, 'backMinor': 1000, 'items': [{**RECEIPT[0], 'bankLooks': True}, {**RECEIPT[1], 'status': 'refunded', 'why': 'bank', 'note': 'Your bank gave you this money back.'}]}]}
    if path == '/v1/me/receipts':
        return 200, {'ok': True, 'receipts': [] if st == 'm5-receipts-empty' else [
            {'id': 'pay_1', 'at': '2026-12-23T10:05:00.000Z', 'currency': 'USD', 'test': True, 'amountMinor': 2999, 'backMinor': 1000, 'items': RECEIPT},
            {'id': 'ord_9', 'at': '2026-12-17T10:05:00.000Z', 'currency': 'USD', 'test': True, 'amountMinor': 4999, 'backMinor': 0, 'items': [{**RECEIPT[0], 'orderId': 'ord_9', 'kind': 'plan', 'title': 'YuhPass Fam', 'option': None, 'seller': None, 'amountMinor': 4999, 'taxMinor': 0}]}]}
    if path == '/v1/pay/orders/pay_1':
        if st == 'm5-cart-paying':
            return 200, {'ok': True, 'orderId': 'pay_1', 'title': None, 'amountMinor': 2999, 'currency': 'USD', 'status': 'waiting', 'next': 'https://checkout.example/1', 'test': False, 'asked': True, 'paidAt': None, 'items': [{**i, 'status': 'waiting', 'note': None} for i in RECEIPT[:2]]}
        if st == 'm5-cart-released':
            return 200, {'ok': True, 'orderId': 'pay_1', 'title': None, 'amountMinor': 0, 'currency': 'USD', 'status': 'released', 'next': None, 'test': False, 'asked': True, 'paidAt': None, 'items': [RECEIPT[2]]}
        one = {'currency': 'USD', 'next': None, 'test': False, 'status': 'paid'}
        return 200, {'ok': True, 'orderId': 'pay_1', 'title': None, 'amountMinor': 1999, 'currency': 'USD', 'status': 'paid', 'next': None, 'test': False, 'asked': True, 'paidAt': '2026-12-23T10:05:00.000Z', 'items': [
            {**one, 'orderId': 'ord_1', 'kind': 'listing', 'id': 'lst_1', 'qty': 1, 'title': CART[0]['title'], 'amountMinor': 1999},
            {**one, 'orderId': 'ord_2', 'kind': 'ticket', 'id': 'evt_1', 'qty': 2, 'title': CART[1]['title'], 'amountMinor': 1000, 'status': 'released', 'note': 'The last ticket has just been sold.', 'why': 'soldOut'}]}
    if path == '/v1/me/points':
        return 200, {'ok': True, 'plan': 'plus', 'giftChoice': 'points', 'cashOut': {'minimumPoints': None, 'pointsPer10Usd': None, 'open': False, 'thisMonth': None}, 'canEarn': True, 'spending': 5250, 'cashable': 0, 'pointsPerUsd': 1000, 'week': {'days': 2, 'needed': 3, 'earned': False}, 'schedule': [{'id': 'daily-visit', 'points': 10, 'per': 'day'}], 'history': [{'id': 'pts_1', 'amount': 500, 'source': 'bonus', 'rule': 'plan-bonus-plus', 'at': '2026-12-16T09:00:00.000Z', 'cashable': False}]}
    if path == '/v1/pay/plans':
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}) if st == 'm5-plans-error' else (200, plans(st))
    if path == '/v1/me/orders':
        return 200, {'ok': True, 'items': [{'orderId': 'ord_9', 'kind': 'plan', 'id': 'fam:monthly', 'title': 'YuhPass Fam', 'amountMinor': 4999, 'currency': 'USD', 'status': 'paid', 'next': None, 'test': True, 'at': '2026-12-17T10:00:00.000Z', 'paidAt': '2026-12-17T10:02:00.000Z'}] if st == 'm5-plans-fam' else []}
    if path == '/v1/go/people':
        return 200, {'ok': True, 'people': [KOFI, ADAEZE, LENA]}
    if path == '/v1/pay/price':
        p = {'ok': True, 'owned': False, 'kind': 'hours', 'id': 'liveHours', 'title': 'YuhAddon YuhPub Hours', 'amountMinor': 899, 'currency': 'USD', 'open': True, 'test': True, 'missing': []}
        if st == 'm5-pay-credit':
            p.update(title='YuhPass Max', amountMinor=0, period='monthly', fullMinor=3499, creditMinor=3499, extraDays=146)
        if st in ('m5-pay-renew', 'm5-pay-ways'):
            p.update(title='YuhPass Pro', amountMinor=2499, period='monthly', renews='monthly', eachMinor=2499, dollarsOnly=True, canKeep=True, ways=WAYS if st == 'm5-pay-ways' else [])
        if st == 'm5-pay-founders':
            p.update(title='YuhPass Life', amountMinor=49900, period='once', founders=True, test=False)
        if st == 'm5-pay-closed':
            p.update(open=False, test=False)
        if st == 'm5-pay-missing':
            p.update(missing=['email', 'phone'], test=False)
        return 200, p
    if path == '/v1/pay/orders' and method == 'POST':
        return 409, {'ok': False, 'code': 'conflict', 'field': 'price', 'message': 'The price has changed. Look at the new price, then decide.'}
    if path == '/v1/pay/orders/ord_1':
        o = {'ok': True, 'orderId': 'ord_1', 'kind': 'plan', 'id': 'pro:yearly', 'title': 'YuhPass Pro', 'amountMinor': 19999, 'currency': 'USD', 'status': 'waiting', 'next': 'https://checkout.example/1', 'test': False, 'asked': True}
        if st == 'm5-pay-test':
            o.update(next='https://pay.test/1', test=True)
        o['status'] = {'m5-pay-paid': 'paid', 'm5-pay-failed': 'failed', 'm5-pay-person': 'needs-attention'}.get(st, 'waiting')
        return 200, o
    return None


def tickets(setup, method, path):
    """YuhEvents with tickets: what each state's event says."""
    import datetime
    now = datetime.datetime.now(datetime.timezone.utc)
    at = lambda hours: (now + datetime.timedelta(hours=hours)).strftime('%Y-%m-%dT%H:00:00.000Z')
    st = setup[len('m5-tickets-'):]
    late = st in ('buy-late', 'mine-late', 'give-up-late')
    host = st in ('host', 'extras', 'recording', 'recording-checking', 'recording-failed', 'recordings')
    amara = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}
    me = {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}
    e = {'id': 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'title': 'Jollof rice cook-along for families, its many cousins and the friendly arguments', 'about': 'Cook along from your own kitchen. The list of what to buy is below.', 'topic': 'food', 'place': 'NG', 'language': 'en',
         'startsAt': at(9 if late else 72), 'minutes': 90, 'audience': 'public', 'spaceId': None, 'host': me if host else amara, 'youAreHost': host, 'youAreGoing': False, 'full': st == 'full', 'live': False, 'canOpen': False, 'cancelled': False, 'ended': False, 'removed': False,
         'counts': {'going': 86, 'attended': 0, 'capacity': 1000 if st == 'extras' else 100} if host else None, 'cover': False, 'picture': False, 'priceCents': 1250, 'ticket': None, 'sales': {'tickets': 86, 'yoursMinor': 96750} if host else None, 'record': st in ('buy', 'extras'), 'extras': (st != 'host') if host else None, 'recording': None}
    ticket = {'orderId': 'ord_t1', 'backUntil': at(-15 if late else 48), 'moneyBack': st == 'money-back'}
    if st in ('mine', 'give-up', 'mine-late', 'give-up-late', 'room', 'order'):
        e.update(youAreGoing=True, ticket=ticket)
    if st == 'given-up':
        e.update(ticket={**ticket, 'backUntil': at(-15)}, startsAt=at(9))
    if st == 'money-back':
        e.update(cancelled=True, ticket=ticket)
    if st.startswith('recording'):
        status = {'recording-checking': 'checking', 'recording-failed': 'failed'}.get(st, 'ready')
        e.update(ended=True, startsAt=at(-30), recording={'status': status, 'seconds': 5460, 'until': at(24 * 28), 'shared': False, 'sound': []} if host else {'status': 'ready', 'seconds': 5460})
        if host:
            e['counts']['attended'] = 71
    if st == 'room':
        e.update(live=True, record=True, startsAt=at(0))
        kofi = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH', 'isHost': False, 'isYou': False}
        room = {'eventId': e['id'], 'title': e['title'], 'live': True, 'youAreHost': False, 'youInRoom': True, 'youOnStage': False, 'yourHand': False, 'youInvited': True, 'stage': [{**amara, 'isHost': True, 'isYou': False}, kofi], 'hands': [], 'inRoom': None, 'recording': True}
        if path.endswith('/pass'):
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhEvents are not open yet.'}
        if path.startswith('/v1/events/') and (path.endswith('/room') or path.endswith('/enter')):
            return 200, {'ok': True, 'room': room, 'event': e}
    if path.startswith('/v1/market/orders/'):
        return 200, {'ok': True, 'order': {'id': 'ord_t1', 'number': 'YS-7K2M9QXA', 'kind': 'ticket', 'listingId': e['id'], 'role': 'buyer', 'title': e['title'], 'way': 'ticket', 'terms': None, 'amount': 1250, 'currency': 'USD', 'step': 'delivered', 'money': 'held', 'problem': None, 'steps': [{'step': 'placed', 'at': at(-60)}, {'step': 'paid', 'at': at(-60)}, {'step': 'delivered', 'at': at(-1)}], 'at': at(-60), 'reviewUntil': at(47), 'other': {'username': amara['username'], 'displayName': amara['displayName'], 'country': 'BR'}}}
    if path == '/v1/events' and method == 'GET':
        free = {**e, 'id': 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y3', 'title': 'Kente weaving night', 'priceCents': None, 'ticket': None, 'topic': 'workshop'}
        mine = {**e, 'id': 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y4', 'title': 'Twi for beginners', 'youAreGoing': True, 'ticket': ticket, 'topic': 'language'}
        return 200, {'ok': True, 'events': [e] if st == 'recordings' else [e, free, mine]}
    if path == '/v1/events/' + e['id'] and method == 'GET':
        return 200, {'ok': True, 'event': e}
    if path == '/v1/pay/rate':
        return 200, {'ok': True, 'currency': 'USD', 'rate': 1}
    if path == '/v1/pay/price':
        return 200, {'ok': True, 'owned': False, 'kind': 'event-extras', 'id': e['id'], 'title': 'YuhAddon Event Extras', 'amountMinor': 999, 'currency': 'USD', 'ways': [], 'canKeep': False, 'open': True, 'test': False, 'missing': []}
    return None


def ad_pictures(page):
    data = {k: open(os.path.join(HERE, '..', 'fixtures', f'ad-{k}.jpg'), 'rb').read() for k in ('wide', 'square')}
    page.route('**/v1/ads/*/picture?*', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=data['wide' if 'w=720' in r.request.url else 'square']))
    page.route('**/v1/events/*/cover?*', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=data['wide']))


def ads(page, setup):
    ad_pictures(page)
    tid = page.get_by_test_id
    if setup == 'm5-ads-none':
        tid('ads-none').wait_for()
    elif setup == 'm5-ads-error':
        tid('ads-problem').wait_for()
    else:
        tid('ads-create').wait_for()
    if setup.startswith('m5-ads-money'):
        tid('ads-billing').click()
        tid('ads-left').wait_for()
        if setup == 'm5-ads-money-back':
            tid('ads-back').scroll_into_view_if_needed()
            tid('ads-back').click()
            tid('ads-back-yes').wait_for()
    if setup == 'm5-ads-filter':
        tid('ads-filter').click()
        tid('ads-filter-choice').wait_for()
    if setup in ('m5-ad-where', 'm5-ad-format'):
        tid('ads-create').click()
        tid('ad-place-menu').click()
        if setup == 'm5-ad-format':
            tid('ad-place').get_by_role('radio').nth(1).click()
            tid('ad-next').click()
            page.wait_for_timeout(500)
            if tid('ad-format-menu').count():
                tid('ad-format-menu').click()
    elif setup.startswith('m5-ad-'):
        tid('ad-row-adv_1').click()
        tid('ad-more-options-menu' if the_ad(setup)['state'] == 'draft' else 'ad-state').wait_for()
        for step in {'m5-ad-audience': ['ad-next'], 'm5-ad-budget': ['ad-next', 'ad-next'], 'm5-ad-mission-budget': ['ad-next', 'ad-next']}.get(setup, []):
            tid(step).click()
            page.wait_for_timeout(300)
        if setup == 'm5-ad-glint-foot':
            tid('ad-glint-preview').scroll_into_view_if_needed()
        if setup == 'm5-ad-content-foot':
            tid('ad-preview').scroll_into_view_if_needed()
        if setup == 'm5-ad-delete':
            tid('ad-delete').click()
            tid('ad-delete-yes').wait_for()
    page.wait_for_timeout(700)


def slot(page, setup):
    ad_pictures(page)
    # Asked for again, so the first picture isn't one the page asked for before it was ready.
    if setup not in ('m5-slot-sets', 'm5-slot-sets-lent', 'm5-slot-hop'):
        page.reload()
        page.wait_for_timeout(500)
    tid = page.get_by_test_id
    if setup in ('m5-slot-market-search',):
        tid('market-query').fill('scarf')
    if setup == 'm5-slot-end':
        tid('video-end-set').first.wait_for()
        page.wait_for_timeout(600)
        tid('video-end-set').first.click()
        tid('video-end').wait_for()
        tid('ad-end').wait_for(timeout=8000)
        tid('ad-end').scroll_into_view_if_needed()
        page.wait_for_timeout(700)
        return
    if setup == 'm5-slot-store':
        tid('market-tab-apps').click()
        tid('ad-store').first.wait_for(timeout=8000)
        page.wait_for_timeout(700)
        return
    if setup == 'm5-slot-house':
        tid('ad-house-events').wait_for(timeout=8000)
        page.wait_for_timeout(500)
        return
    if setup.startswith('m5-slot-sets'):
        tid('video-end-set').first.wait_for()
        page.wait_for_timeout(600)
        tid('video-end-set').first.click()
        tid('video-end').wait_for()
        tid('video-again').first.click()
        tid('ad-glint').wait_for(timeout=8000)
        page.wait_for_timeout(900)
        return
    if setup.startswith('m5-slot-country'):
        tid('countries-query').fill('Ghana')
        page.get_by_text(re.compile('^(Ghana|غانا)$')).last.click()
    if setup == 'm5-slot-search':
        page.keyboard.press('Control+k')
        page.wait_for_timeout(300)
        tid('jump-query').fill('cul')
    if setup == 'm5-slot-hop':
        # One match first: an ad only ever comes between two.
        tid('now-start').click()
        tid('now-confirm-start').click()
        tid('now-tools').wait_for()
        tid('now-next').click()
        tid('now-confirm-start').click()
    where = {'why': 'events', 'report': 'events', 'market-search': 'market', 'country-video': 'country'}.get(setup[len('m5-slot-'):], setup[len('m5-slot-'):])
    tid(f'ad-{where}').first.wait_for(timeout=8000)
    if setup == 'm5-slot-ask':
        tid('ad-events').wait_for(timeout=8000)
        tid('ad-ask').click()
        tid('ad-ask-words').fill('Do you send the cloth to Ghana before the workshop?')
        page.wait_for_timeout(400)
    if setup in ('m5-slot-why', 'm5-slot-report'):
        tid('ad-mark').first.click()
        tid('ad-why').wait_for()
        if setup == 'm5-slot-report':
            tid('ad-report').click()
    page.wait_for_timeout(700)


def shop_page(page, setup):
    # M3's own answers come first for these addresses: this page's are given here, and it is opened again.
    if not setup.startswith('m5-shop-edit'):
        for part in ('market', 'store', 'work'):
            page.route(re.compile(rf'/v1/{part}\?'), lambda r, q: r.fulfill(status=(a := shop(setup, q.method, re.sub(r'^https?://[^/]+', '', q.url)))[0], json=a[1], headers={'access-control-allow-origin': '*'}))
        page.reload()
    page.route('**/v1/market/**/pictures/**', lambda r: r.fulfill(status=200, content_type='image/png', body=m3.picture()))
    if setup.startswith('m5-shop-edit'):
        page.get_by_test_id('shop-edit-name').wait_for()
        if setup == 'm5-shop-edit-new':
            page.get_by_test_id('shop-edit-name').fill('Okafor and Daughters')
        return
    if setup == 'm5-shop-gone':
        return page.get_by_test_id('shop-gone').wait_for()
    page.get_by_test_id('shop-empty' if setup in ('m5-shop-empty', 'm5-shop-mine') else 'shop-market').wait_for()
    if setup == 'm5-shop-foot':
        page.get_by_test_id('shop-report').scroll_into_view_if_needed()
    if setup == 'm5-shop-partly':
        page.get_by_test_id('shop-partly').scroll_into_view_if_needed()
    if setup == 'm5-shop-report':
        page.get_by_test_id('shop-report').click()
        page.get_by_test_id('work-report-send').wait_for()
    page.wait_for_timeout(400)


OTHER = ['Another amount', 'مبلغ آخر']


def dev_page(page, setup):
    at = {'m5-dev-age': 'dev-age', 'm5-dev-offline': 'dev-problem', 'm5-dev-start': 'dev-open', 'm5-dev-start-many': 'dev-who', 'm5-dev-off': 'dev-off'}.get(setup, 'dev-make')
    page.get_by_test_id(at).first.wait_for()
    if setup.startswith('m5-dev-key'):
        page.get_by_test_id('dev-make').click()
        page.get_by_test_id('dev-key-name').fill('My website')
        page.keyboard.press('Tab')
        page.wait_for_timeout(500)
        if setup == 'm5-dev-key-shown':
            page.get_by_test_id('dev-key-make').click()
            page.get_by_test_id('dev-key-shown').wait_for()
    if setup == 'm5-dev-end':
        page.get_by_test_id('dev-key-dvk_1').scroll_into_view_if_needed()
        page.get_by_test_id('dev-key-dvk_1').click()
        page.get_by_test_id('dev-end-sure').wait_for()
    if setup.startswith('m5-dev-money'):
        page.get_by_test_id('dev-add').scroll_into_view_if_needed()
        page.get_by_test_id('dev-add').click()
        page.get_by_test_id('dev-money-add').wait_for()
        if setup == 'm5-dev-money-other':
            page.get_by_test_id('dev-amount-menu').click()
            page.wait_for_timeout(600)
            page.get_by_text(OTHER[1] if page.evaluate("document.documentElement.dir") == 'rtl' else OTHER[0]).last.click()
            page.get_by_test_id('dev-amount-other').fill('2')
    if setup == 'm5-dev-close':
        page.get_by_test_id('dev-close').scroll_into_view_if_needed()
        page.get_by_test_id('dev-close').click()
        page.get_by_test_id('dev-closing-sure').wait_for()
    page.wait_for_timeout(500)


def partner_page(page, setup):
    if setup.startswith('m5-through'):
        page.get_by_test_id('came-through').wait_for()
        page.get_by_test_id('came-through').scroll_into_view_if_needed()
        return page.wait_for_timeout(300)
    page.get_by_test_id({'m5-partner-age': 'partners-age', 'm5-partner-offline': 'partners-problem', 'm5-partner': 'partners-share', 'm5-partner-share': 'partners-share', 'm5-partner-leave': 'partners-share', 'm5-partner-waiting': 'partners-state-affiliate', 'm5-partner-no': 'partners-note', 'm5-partner-paused': 'partners-note'}.get(setup, 'partners-affiliate')).first.wait_for()
    if setup.startswith('m5-partner-ask'):
        page.get_by_test_id('partners-ask-affiliate' if setup == 'm5-partner-ask-no' else 'partners-ask-reseller').click()
        if setup == 'm5-partner-ask-no':
            page.get_by_test_id('partners-words').fill('My blog')
            # The keyboard's room is given back before the box is ticked.
            page.keyboard.press('Tab')
            page.wait_for_timeout(500)
            page.get_by_test_id('partners-rules').click()
            page.get_by_test_id('partners-send').click()
            page.get_by_text('Tell us a little more').wait_for()
        else:
            page.get_by_test_id('partners-words' if setup == 'm5-partner-ask-business' else 'partners-to-business').wait_for()
    if setup == 'm5-partner-leave':
        page.get_by_test_id('partners-leave-affiliate').click()
        page.get_by_test_id('partners-leave-sure').wait_for()
    if setup == 'm5-partner-share':
        page.evaluate("() => { delete Navigator.prototype.share; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true }); }")
        page.get_by_test_id('partners-share').click()
        page.get_by_test_id('partners-copied').wait_for()
    page.wait_for_timeout(500)


def prepare(page, setup):
    if setup.startswith('m5-dev'):
        return dev_page(page, setup)
    if setup.startswith(('m5-partner', 'm5-through')):
        return partner_page(page, setup)
    if setup == 'm4-learn-ads':
        setup = 'm5-slot-learn'
    if setup.startswith('m5-tal'):
        return talent.prepare(page, setup)
    if setup.startswith('m5-out'):
        return out.prepare(page, setup)
    if setup.startswith('m5-tut'):
        return tut.prepare(page, setup)
    if setup.startswith('m5-pf'):
        return pf.prepare(page, setup)
    if setup.startswith('m5-opp'):
        return opp.prepare(page, setup)
    if setup.startswith('m5-cert'):
        return cert.prepare(page, setup)
    if setup.startswith(('m5-gc', 'm5-ga')):
        return together.prepare(page, setup)
    if setup in extra.KEPTS or setup in extra.PASSES:
        return extra.prepare(page, setup)
    if setup.startswith(ins.C):
        return ins.prepare(page, setup)
    if setup.startswith(br.C):
        return br.prepare(page, setup)
    if setup.startswith(fb.C):
        ad_pictures(page)
        page.route('**/v1/ads/*/cards/*/picture*', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=open(os.path.join(HERE, '..', 'fixtures', 'ad-square.jpg'), 'rb').read()))
        return fb.prepare(page, setup)
    if setup.startswith(camp.C):
        return camp.prepare(page, setup)
    if setup.startswith('m5-ad'):
        return ads(page, setup)
    if setup.startswith('m5-slot'):
        return slot(page, setup)
    if setup.startswith('m5-shop'):
        return shop_page(page, setup)
    if setup == 'm5-live-team':
        return m2.prepare(page, 'm2-live-fam')
    if setup == 'm5-emails-choice':
        page.get_by_test_id('emails-choice-business').wait_for()
        page.get_by_test_id('emails-choice-business').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        return
    if setup.startswith('m5-closed'):
        page.get_by_test_id('closed-here').wait_for()
        page.wait_for_timeout(600)
        return
    if setup.endswith(LOCAL):
        setup = setup[: -len(LOCAL)]
    if setup == 'm5-wallet-extras':
        page.get_by_test_id('wallet-hours').scroll_into_view_if_needed()
        return
    if setup.startswith('m5-receipts'):
        page.get_by_test_id('receipts-empty' if setup == 'm5-receipts-empty' else 'receipt-pay_1').wait_for()
        if setup in ('m5-receipts-one', 'm5-receipts-one-bank', 'm5-receipts-one-shared'):
            page.get_by_test_id('receipt-pay_1').click()
            page.get_by_test_id('receipt-paid').wait_for()
            if setup == 'm5-receipts-one-shared':
                page.get_by_test_id('receipt-share').click()
                page.get_by_test_id('receipt-stop').wait_for()
                page.get_by_test_id('receipt-stop').scroll_into_view_if_needed()
                page.wait_for_timeout(300)
        page.wait_for_timeout(400)
        return
    if setup.startswith('m5-cart') and setup not in ('m5-cart-done', 'm5-cart-paying', 'm5-cart-released'):
        page.get_by_test_id({'m5-cart-empty': 'cart-empty', 'm5-cart-failed': 'cart-problem'}.get(setup, 'cart-summary')).wait_for()
        if setup == 'm5-cart-changed':
            page.get_by_test_id('cart-item-ticket-evt_1-more').click()
            page.get_by_test_id('cart-item-listing-lst_1-remove').click()
            page.get_by_test_id('cart-last').wait_for()
        if setup == 'm5-cart-offline':
            page.context.set_offline(True)
            page.get_by_test_id('cart-offline').wait_for()
        if setup == 'm5-cart-all':
            page.get_by_test_id('cart-all').click()
            page.get_by_test_id('cart-all-sure').scroll_into_view_if_needed()
        if setup in ('m5-cart-pay', 'm5-cart-age', 'm5-cart-paused'):
            page.get_by_test_id('cart-pay').click()
            page.get_by_test_id('pay-items').wait_for()
        if setup == 'm5-cart-paused':
            page.get_by_test_id('pay-go').click()
            page.get_by_test_id('pay-problem').wait_for()
        page.wait_for_timeout(400)
        return
    if setup.startswith('m5-tickets'):
        st = setup[len('m5-tickets-'):]
        if st == 'form':
            page.get_by_test_id('events-host').click()
            page.get_by_test_id('host-price').scroll_into_view_if_needed()
            page.get_by_test_id('host-price').fill('12.50')
        elif st in ('list', 'recordings'):
            page.get_by_test_id('event-yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2').wait_for()
            if st == 'recordings':
                page.get_by_test_id('events-view').get_by_text(re.compile('Recordings|التسجيلات')).first.click()
        else:
            page.get_by_test_id('event-title').wait_for()
            if st.startswith('give-up'):
                page.get_by_test_id('ticket-give-up').click()
                page.get_by_test_id('ticket-give-up-yes').wait_for()
            if st == 'room':
                page.get_by_test_id('event-join').click()
                page.get_by_test_id('event-invited').wait_for(timeout=8000)
            if st == 'order':
                # YuhMarket's own checks answer every order; this one is a ticket.
                import json
                origin = page.evaluate('location.origin')
                body = json.dumps(tickets(setup, 'GET', '/v1/market/orders/ord_t1')[1])
                page.route('**/v1/market/orders/ord_t1', lambda r: r.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true'}, body=body))
                page.get_by_test_id('ticket-order').click()
                page.get_by_test_id('market-order-line').wait_for()
                # The event's page stays behind the order, not drawn; the top bar is measured on the one people see.
                page.evaluate("() => document.querySelectorAll('[data-testid=\"sync-pill\"], [data-testid=\"quick-hide\"]').forEach((e) => e.getBoundingClientRect().height || e.removeAttribute('data-testid'))")
            seen = {'host': 'event-extras', 'extras': 'event-record', 'recording': 'recording-delete'}.get(st)
            if seen:
                page.get_by_test_id(seen).scroll_into_view_if_needed()
        page.wait_for_timeout(600)
        return
    if setup.startswith('m5-biz'):
        page.get_by_test_id({'m5-biz-error': 'biz-problem', 'm5-biz-start': 'biz-start', 'm5-biz-form': 'biz-start', 'm5-biz-invite': 'biz-join'}.get(setup, 'biz-team')).wait_for()
        if setup == 'm5-biz-form':
            page.get_by_test_id('biz-make').click()
            page.get_by_test_id('biz-f-name').wait_for()
        if setup == 'm5-biz-choose':
            page.get_by_test_id('biz-open').click()
            page.get_by_test_id('biz-edit').wait_for()
        page.wait_for_timeout(700)
        return
    if setup.startswith('m5-team'):
        page.get_by_test_id('team-now').wait_for()
        if setup == 'm5-team-yearly':
            page.get_by_test_id('team-plan-business').scroll_into_view_if_needed()
        tap = {'m5-team-seats': ['team-change-seats'], 'm5-team-ask': ['team-ask'], 'm5-team-person': ['team-person-usr_kofi'], 'm5-team-hand': ['team-person-usr_kofi', 'team-hand'], 'm5-team-close': ['team-close']}.get(setup, [])
        for t in tap:
            page.get_by_test_id(t).last.scroll_into_view_if_needed()
            page.get_by_test_id(t).last.click()
            page.wait_for_timeout(500)
        if setup == 'm5-team-seats':
            page.get_by_test_id('team-seats-n').last.fill('7')
        page.wait_for_timeout(700)
        return
    if setup.startswith('m5-gifts'):
        page.get_by_test_id('gift-shop-problem' if setup == 'm5-gifts-error' else 'gift-wingspark').wait_for()
        one = {'m5-gifts-one': 'gift-orbitwink', 'm5-gifts-think': 'gift-wingmedal', 'm5-gifts-closed-one': 'gift-gemspire', 'm5-gifts-back': 'gift-mine-wingspark', 'm5-gifts-break': 'gift-break', 'm5-gifts-foot': None}.get(setup)
        if one:
            page.get_by_test_id(one).scroll_into_view_if_needed()
            page.get_by_test_id(one).click()
        if setup == 'm5-gifts-foot':
            page.get_by_test_id('gift-break').scroll_into_view_if_needed()
        page.wait_for_timeout(700)
        return
    if setup.startswith('m5-payouts'):
        page.get_by_test_id('payouts-problem' if setup == 'm5-payouts-error' else 'payouts-ready').wait_for()
        if setup == 'm5-payouts-send':
            page.get_by_test_id('payouts-send').click()
            page.get_by_test_id('payouts-send-yes').wait_for()
        if setup == 'm5-payouts-form':
            page.get_by_test_id('payouts-where').click()
            page.get_by_test_id('payouts-place-menu').wait_for()
            page.get_by_test_id('payouts-place-menu').click()
            # The list opens with its search in the keyboard's room; it settles before a choice is made.
            page.wait_for_timeout(600)
            page.get_by_text('Bank of Kigali').first.click()
            page.get_by_test_id('payouts-place-menu').get_by_text('Bank of Kigali').wait_for()
            page.get_by_test_id('payouts-branch-menu').wait_for()
        page.wait_for_timeout(500)
        return
    if setup.startswith('m5-paying'):
        page.get_by_test_id({'m5-paying-empty': 'paying-none', 'm5-paying-error': 'paying-problem'}.get(setup, 'paying-plan-pro:monthly')).wait_for()
        if setup == 'm5-paying-start':
            page.get_by_test_id('paying-start-app_1').click()
            page.get_by_test_id('paying-start-yes').wait_for()
        if setup == 'm5-paying-remove':
            page.get_by_test_id('paying-way-pwy_1').click()
            page.get_by_test_id('paying-remove-stops').wait_for()
        if setup == 'm5-paying-stopped':
            page.get_by_test_id('paying-start-pro:monthly').click()
            page.get_by_test_id('paying-start-no').click()
        page.wait_for_timeout(500)
        return
    if setup in ('m5-pay-renew', 'm5-pay-ways'):
        page.get_by_test_id('plan-pro:monthly').get_by_role('button').click()
        page.get_by_test_id('pay-renew').wait_for()
        if setup == 'm5-pay-renew':
            page.get_by_test_id('pay-renew').click()
        page.wait_for_timeout(400)
        return
    if setup.startswith('m5-plans'):
        page.get_by_test_id('plans-problem' if setup == 'm5-plans-error' else 'plans-now').wait_for()
        if setup == 'm5-plans-yearly':
            page.get_by_test_id('plans-period-yearly').click()
        if setup == 'm5-plans-ask':
            page.get_by_test_id('plans-ask').click()
            page.get_by_test_id('plans-ask-usr_go3').wait_for()
        if setup == 'm5-plans-out':
            page.get_by_test_id('plans-member-usr_go2').click()
            page.get_by_test_id('plans-sure').wait_for()
        page.wait_for_timeout(400)
        return
    if '?' in dict((s[0], s[1]) for s in STATES)[setup]:
        page.get_by_test_id('checkout').wait_for()
    else:
        page.get_by_test_id('wallet-hours').click()
        page.get_by_test_id('pay-price').wait_for()
    page.wait_for_timeout(400)
    if setup == 'm5-pay-refused':
        page.get_by_test_id('pay-go').click()
        page.get_by_test_id('pay-problem').wait_for()
        page.wait_for_timeout(200)


# The button that says what happens next is always whole on the screen, however large the text.
FOOT = """() => {
  const b = [...document.querySelectorAll('[data-testid=checkout] [role=button]')].filter((x) => /^pay-(?!renew|keep|ways)/.test(x.dataset.testid || ''));
  if (!b.length) return ['the checkout has no button'];
  const r = b[b.length - 1].getBoundingClientRect();
  return r.top < 0 || r.bottom > innerHeight + 1 ? ['the checkout button is not whole on the screen'] : [];
}"""


def check(page, name):
    if name.startswith('m5-slot-sets'):
        # The words of a full-screen ad never run up over its mark or Skip (seen by eye at 360 px and 200% text, 2026-12-29).
        return page.evaluate("""() => {
          const box = (id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
          const words = box('ad-glint-words');
          return ['ad-mark', 'ad-glint-skip'].filter((id) => { const b = box(id); return !words || !b || words.top < b.bottom; }).map((id) => `The ad's words lie over ${id}`);
        }""")
    if name.startswith('m5-camp-label'):
        return page.evaluate(camp.LABEL)
    return page.evaluate(FOOT) if name.startswith(PAY) else []
