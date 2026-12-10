#!/usr/bin/env python3
"""
L21 phase 2 (owner: "Find every service provider in every country ... so I only have to request their APIs"):
builds registers/coverage.v1.json, the provider directory for all 195 countries, and widens each connector in
registers/connectors.v1.json to the countries its partner says it serves.

Every country gets, for every per-country slot, either the partners that can serve it (in the order YuhShi
would use them) or a gap with a written reason. Sources and how sure we are sit beside each partner, so the
master session can re-check them before a sales call. Run from the repo root:

    python3 scripts/generate-provider-coverage.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHECKED = "2026-12-01"

ALL = [p["code"] for p in json.loads((ROOT / "registers/places.v1.json").read_text())["places"]]
assert len(ALL) == 247, len(ALL)  # the shared CruxOmni list (owner, 2026-12-10)

# Countries global partners exclude or suspend under sanctions rules. Kept equal in content (G4); counsel confirms.
EXCLUDED = {
    "CU": "Under comprehensive US sanctions; global partners do not serve Cuba",
    "IR": "Under comprehensive US and EU sanctions; global partners do not serve Iran",
    "KP": "Under comprehensive UN, US and EU sanctions; no partner may serve North Korea",
    "SY": "US and EU sanctions were eased in 2025, but global partners have not yet reopened; recheck with each partner",
    "RU": "Global payment, identity and cloud partners suspended service under sanctions; recheck with each partner",
    "BY": "Global payment, identity and cloud partners suspended service under sanctions; recheck with each partner",
}
SERVABLE = [c for c in ALL if c not in EXCLUDED]

AFRICA = "DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW".split()
assert len(AFRICA) == 54

# Where each partner says it serves (only countries among YuhShi's 195).
STRIPE_BUSINESS = "AU AT BE BR BG CA HR CY CZ DK EE FI FR DE GR HU IN IE IT JP LV LI LT LU MY MT MX NL NZ NO PL PT RO SG SK SI ES SE CH TH AE GB US".split()
DLOCAL = "AR BO BR CL CO CR DO EC SV GT HN MX NI PA PY PE UY VE ZA NG GH KE TZ UG RW CI SN CM EG MA IN BD ID TH VN PH MY CN TR PK".split()
FLUTTERWAVE = "BF CM CI EG ET GH KE MW NG RW SN SL ZA TZ UG ZM".split()
PAYSTACK = "NG GH ZA KE CI RW".split()
XENDIT = "ID PH MY TH VN SG".split()
AFRICAS_TALKING = "KE UG TZ RW MW ZM NG CI ZA".split()
INFOBIP_USSD = "NG ZA KE MW NA".split()

SOURCES = {
    "incode": ("provider-claim", "https://www.incode.com/technology/document-verification", "4,600+ document types from 200+ countries and territories"),
    "smile-id": ("provider-claim", "https://usesmileid.com", "Document checks across Africa; national ID database checks in 10 countries"),
    "stripe": ("listed-recheck", "https://stripe.com/global", "Businesses in 46 countries and regions; sells to customers in 195+ countries; Global Payouts to 160+ countries"),
    "dlocal": ("secondary", "https://www.dlocal.com", "40 countries from a 2026 comparison list; dLocal says 40+ to 60+; confirm on the sales call"),
    "flutterwave": ("listed", "https://developer.flutterwave.com/v3.0/docs/mobile-money-1", "Bank-account payout countries in Flutterwave's own docs; licences in 34 African countries"),
    "paystack": ("listed", "https://support.paystack.com/en/articles/2130562", "Nigeria, Ghana, South Africa, Kenya, Côte d'Ivoire, Rwanda"),
    "xendit": ("listed", "https://docs.xendit.co", "Indonesia, Philippines, Malaysia, Thailand, Vietnam, Singapore; Latin America starting"),
    "razorpay": ("listed", "https://razorpay.com", "India"),
    "mpesa-daraja": ("listed", "https://developer.safaricom.co.ke", "Kenya (Safaricom Daraja API)"),
    "infobip": ("provider-claim", "https://www.infobip.com/coverage", "Text messages worldwide; USSD only in some countries"),
    "twilio": ("provider-claim", "https://www.twilio.com/en-us/sms/pricing", "Text messages worldwide"),
    "africas-talking": ("listed", "https://help.africastalking.com/en/articles/2727792-which-countries-are-africa-s-talking-products-in", "Kenya, Uganda, Tanzania, Rwanda, Malawi, Zambia, Nigeria, Côte d'Ivoire, South Africa"),
}

COVERS = {
    "incode": SERVABLE,
    "smile-id": [c for c in AFRICA if c in SERVABLE],
    "stripe": SERVABLE,
    "dlocal": DLOCAL,
    "flutterwave": FLUTTERWAVE,
    "paystack": PAYSTACK,
    "xendit": XENDIT,
    "razorpay": ["IN"],
    "mpesa-daraja": ["KE"],
    "infobip": SERVABLE,
    "twilio": SERVABLE,
    "africas-talking": AFRICAS_TALKING,
}
WORLDWIDE = {"incode", "stripe", "infobip", "twilio"}

NEW_CONNECTORS = [
    {
        "id": "paystack", "name": "Paystack", "roles": ["payments", "payouts", "local-payment-methods"], "status": "ready",
        "integration": "rest-api", "fields": [{"id": "secretKey", "label": "Secret key", "secret": True}, {"id": "publicKey", "label": "Public key", "secret": False}],
        "fieldsConfirmed": True, "webhook": True, "sandbox": True, "apply": "https://dashboard.paystack.com/#/signup", "docs": "https://paystack.com/docs/api/", "test": "paystack-balance",
    },
    {
        "id": "xendit", "name": "Xendit", "roles": ["payments", "payouts", "local-payment-methods"], "status": "ready",
        "integration": "rest-api", "fields": [{"id": "secretKey", "label": "Secret API key", "secret": True}, {"id": "webhookToken", "label": "Webhook verification token", "secret": True}],
        "fieldsConfirmed": True, "webhook": True, "sandbox": True, "apply": "https://dashboard.xendit.co/register", "docs": "https://docs.xendit.co", "test": "xendit-balance",
    },
    {
        "id": "mpesa-daraja", "name": "M-Pesa (Safaricom Daraja)", "roles": ["payments", "payouts", "local-payment-methods"], "status": "ready",
        "integration": "rest-api", "fields": [{"id": "consumerKey", "label": "Consumer key", "secret": True}, {"id": "consumerSecret", "label": "Consumer secret", "secret": True}, {"id": "shortCode", "label": "Paybill or till number", "secret": False}, {"id": "passkey", "label": "Lipa na M-Pesa passkey", "secret": True}],
        "fieldsConfirmed": True, "webhook": True, "sandbox": True, "apply": "https://developer.safaricom.co.ke", "docs": "https://developer.safaricom.co.ke/APIs", "test": "manual",
    },
    {
        "id": "twilio", "name": "Twilio", "roles": ["text-and-ussd"], "status": "ready",
        "integration": "rest-api", "fields": [{"id": "accountSid", "label": "Account SID", "secret": False}, {"id": "authToken", "label": "Auth token", "secret": True}, {"id": "messagingServiceSid", "label": "Messaging service SID", "secret": False}],
        "fieldsConfirmed": True, "webhook": True, "sandbox": True, "apply": "https://www.twilio.com/try-twilio", "docs": "https://www.twilio.com/docs/messaging", "test": "twilio-account",
    },
]

# Order YuhShi uses partners in, per slot (founding choices from partners.v1.json come first in their countries).
partners_reg = json.loads((ROOT / "registers/partners.v1.json").read_text())
founding_primary = {}
for role in partners_reg["roles"]:
    for p in role.get("partners", []):
        if p.get("primary"):
            for c in p["countries"]:
                founding_primary.setdefault(role["id"], {})[c] = p["name"]
NAME_TO_ID = {"Incode": "incode", "Smile ID": "smile-id", "dLocal": "dlocal", "Flutterwave": "flutterwave", "Razorpay Route": "razorpay", "Stripe Connect": "stripe", "Infobip": "infobip", "Africa's Talking": "africas-talking"}


def ordered(country, slot_role, candidates):
    covering = [p for p in candidates if country in COVERS[p]]
    first = NAME_TO_ID.get(founding_primary.get(slot_role, {}).get(country, ""))
    if first in covering:
        covering.remove(first)
        covering.insert(0, first)
    return covering


SLOTS = {
    "age-check": ("age-check", ["incode", "smile-id"], None),
    "seller-check": ("age-check", ["incode", "smile-id"], None),
    "identity-check": ("identity-check", ["incode", "smile-id"], None),
    "card-payments": ("payments", ["stripe"], None),
    "local-payment-methods": ("payments", ["flutterwave", "paystack", "mpesa-daraja", "dlocal", "xendit", "razorpay"], "No local-method partner found yet; buyers pay by card through Stripe. Ask dLocal and Flutterwave about this country on the next sales call."),
    "payouts": ("payments", ["flutterwave", "paystack", "mpesa-daraja", "dlocal", "xendit", "razorpay"], "No local payout partner found yet. Stripe Global Payouts says it reaches 160+ countries: confirm this country with Stripe before sellers here can be paid."),
    "text-messages": ("text-and-ussd", ["infobip", "africas-talking", "twilio"], None),
    "ussd": ("text-and-ussd", ["africas-talking", "infobip"], "No USSD partner found; basic phones here get text messages only."),
}
USSD_COVERS = {"africas-talking": AFRICAS_TALKING, "infobip": INFOBIP_USSD}

countries_out = {}
for c in ALL:
    entry = {}
    for slot, (role, cands, gap) in SLOTS.items():
        if c in EXCLUDED:
            entry[slot] = {"gap": EXCLUDED[c]}
            continue
        if slot == "ussd":
            got = [p for p in cands if c in USSD_COVERS[p]]
        else:
            got = ordered(c, role, list(cands))
        if slot == "payouts" and c in STRIPE_BUSINESS and "stripe" not in got:
            got.append("stripe")
        if slot == "local-payment-methods" and c in STRIPE_BUSINESS and "stripe" not in got:
            got.append("stripe")
        entry[slot] = {"partners": got} if got else {"gap": gap}
    countries_out[c] = entry

summary = {slot: sum(1 for c in ALL if "partners" in countries_out[c][slot]) for slot in SLOTS}

coverage = {
    "version": 1,
    "checked": CHECKED,
    "source": "L21 phase 2 (owner request 2026-12-01). Built by scripts/generate-provider-coverage.py from each partner's published coverage; 'how sure' says whether a country list came from the partner itself, from a partner's worldwide claim, or from a secondary source to confirm on the sales call.",
    "rule": "Every one of the 195 countries has, for every slot, partners in the order YuhShi uses them or a gap with a written reason. Partners are switched on per country only on the Connections page, after a passing test (L21). Founding Exchange choices (D4) come first in their countries.",
    "slots": {
        "age-check": "Age check before first contact (L4)",
        "seller-check": "Seller identity check before the first order (L18, D1)",
        "identity-check": "ID check to get back into an account (Sign-Up and Sign-In Framework, decision F)",
        "card-payments": "Buyers pay by card through YuhShi's own payment account",
        "local-payment-methods": "Local ways to pay: mobile money, bank transfer, wallets, instant payments",
        "payouts": "Paying sellers into a local bank account or wallet",
        "text-messages": "Text messages for chosen basic-phone features (L9, L14) and 6-digit sign-in codes (owner, 2026-12-03)",
        "ussd": "USSD menus for basic phones (L9)",
    },
    "companyWide": {
        "hosting, translation and AI": {"partners": ["google-cloud"], "note": "Decided (L5); serves every country Google Cloud serves"},
        "file storage": {"partners": ["cloudflare-r2"], "note": "Decided (L15)"},
        "safety support": {"partners": ["taskus"], "note": "Chosen (D4, G7); by language, not by country"},
        "insurance": {"partners": ["coalition"], "note": "Chosen (D4, G13); covers CruxOmni Group"},
        "email sending": {"partners": [], "gap": "Sending service for mail.yuhshi.com and news.yuhshi.com not chosen yet; W1 email work picks one (L14)"},
        "tax": {"partners": [], "gap": "Tax engine for digital-sales tax and seller tax reports not chosen yet; W7 picks one (G3)"},
        "video": {"partners": [], "gap": "Live video and recording partner for exchanges and sessions not chosen yet; W6 picks one"},
    },
    "excluded": EXCLUDED,
    "howSure": {pid: {"level": s[0], "source": s[1], "note": s[2]} for pid, s in SOURCES.items()},
    "summary": summary,
    "countries": countries_out,
}
(ROOT / "registers/coverage.v1.json").write_text(json.dumps(coverage, indent=1, ensure_ascii=False) + "\n")

# Widen each connector to the countries its partner serves, and add the new ready connectors.
# Sign in with Google, Microsoft and Apple (L17) are company-wide connectors added by hand; they are kept as they are.
reg_path = ROOT / "registers/connectors.v1.json"
reg = json.loads(reg_path.read_text())
ids = {c["id"] for c in reg["connectors"]}
for nc in NEW_CONNECTORS:
    if nc["id"] not in ids:
        reg["connectors"].append(nc)
for con in reg["connectors"]:
    if con["id"] in COVERS:
        con["countries"] = [c for c in ALL if c in COVERS[con["id"]]]
        con["coverage"] = "worldwide" if con["id"] in WORLDWIDE else "listed"
reg["source"] = "Owner request 2026-12-01: every outside service built in so the owner only requests keys. Chosen partners from registers/partners.v1.json (D4); decided infrastructure from L5 and L15; further ready partners and each partner's countries from registers/coverage.v1.json (L21 phase 2)."
reg_path.write_text(json.dumps(reg, indent=1, ensure_ascii=False) + "\n")
print("coverage:", summary, "excluded:", len(EXCLUDED), "connectors:", len(reg["connectors"]))
