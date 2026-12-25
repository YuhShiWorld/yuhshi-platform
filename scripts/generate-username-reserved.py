#!/usr/bin/env python3
"""Generates packages/contracts/src/usernames.v1.reserved.json (YuhShi Username and Handle Framework, section 2).

Country names come from CLDR (babel) in English and in each country's official languages, plus
ISO 3166 alpha-2 and alpha-3 codes (pycountry). Only names that become a-z/0-9 words are kept:
usernames use no other alphabet, so names in other scripts can never collide.

Run from the repo root: python3 scripts/generate-username-reserved.py
Requires: pip install babel pycountry
"""
import json
import re
import unicodedata
from pathlib import Path

import pycountry
from babel import Locale
from babel.core import get_global

ROOT = Path(__file__).resolve().parent.parent
GEO = (ROOT / "packages/geo/src/countries.ts").read_text()
CODES = [p["code"] for p in json.loads((ROOT / "registers/places.v1.json").read_text())["places"]]
assert len(CODES) == 248, len(CODES)  # the shared CruxOmni list (owner, 2026-12-10)

# Words that may not appear anywhere in a username (impersonation of the company and its products).
BRAND_WORDS = ["yuhshi", "cruxomni", "lynkomni"]

# Every Yuh name in the names register (L1), plus the internal names (never shown, always reserved).
_names = json.loads((ROOT / "registers/names.v1.json").read_text())
YUH_NAMES = [n["name"] for n in _names["names"] if n["kind"] in ("division", "service", "plan", "signature")] + [n["name"] for n in _names["internal"]]
PLANS = ["solo", "home", "org", "addon", "lite", "pass", "fam", "life", "free", "plus", "pro", "max", "team", "business", "enterprise",
         "yuhshisolo", "yuhshihome", "yuhshiorg", "yuhshiaddon", "yuhshilite"]
RETIRED = ["yuhshiboost", "yuhshioffice", "plusfamily", "yuhshiads"] + [n["name"] for n in _names["retired"]]
CORE = ["yuh", "world", "discover", "phrasebook", "profile", "passport", "exchange", "exchanges", "stamps",
        "passportfriends", "welcomecircle", "missions", "yuhshiday",
        # Singular and plural forms people would type for a Yuh name (YuhSaga, YuhTurns; YuhHome, YuhWorld).
        "yuhsaga", "yuhturns", "yuhevents", "yuhworlds", "yuhhomes"]
LYNK = ["lynk", "lynkchat", "lynkomnilite"]
STAFF = ["admin", "administrator", "support", "security", "help", "official", "staff", "billing", "legal",
         "privacy", "safety", "api", "pay", "explore", "moderator", "moderators", "verified", "team", "root",
         "system", "owner", "ceo", "founder", "trustandsafety", "abuse", "postmaster", "hostmaster",
         "webmaster", "noreply", "null", "undefined", "anonymous", "everyone", "here"]
# Address words used by the platform (registers/addresses.v1.json is checked against this list in CI).
ADDRESS_WORDS = ["about", "careers", "press", "brand", "contact", "status", "terms", "cookies", "guidelines",
                 "transparency", "compliance", "licenses", "accessibility", "pricing", "plans", "facts",
                 "new", "edit", "settings", "search", "signin", "signup", "login", "logout", "register",
                 "account", "app", "apps", "download", "www", "mail", "email", "blog", "news", "developers",
                 "partners", "countries", "country", "phrases", "learn", "market", "work", "studio", "events",
                 "business", "ads", "campaigns", "tools", "insights", "wallet", "files", "faq", "dev",
                 "letter", "newsletter", "pledge", "sitemap", "robots", "favicon", "static", "assets", "cdn",
                 "exchanges", "passport", "passportfriends", "welcomecircle", "missions", "world", "discover",
                 "phrasebook", "yuhshiday", "portfolios", "licensing", "projects", "opportunities", "pay",
                 "courses", "tutoring", "languages", "certificates", "talent", "explore", "exhibitions",
                 "assistant", "translate", "lite", "safety", "agechecks", "report", "api", "help", "privacy",
                 "legal", "security"]

# Every first address word in the address register and every contact mailbox name is reserved too.
_addr = json.loads((ROOT / "registers/addresses.v1.json").read_text())
ADDRESS_WORDS += [p["path"].split("/")[1].replace("-", "") for p in _addr["pages"] if p["path"] != "/"]
# A word that moved still leads people to YuhShi's own page, so nobody can take it.
ADDRESS_WORDS += [r["from"].split("/")[1].replace("-", "") for r in _addr["redirects"]]
_contacts = json.loads((ROOT / "registers/contacts.v1.json").read_text())
ADDRESS_WORDS += [c["address"].split("@")[0].split("+")[0].replace("-", "")
                  for c in _contacts["contacts"] if c["kind"] in ("mailbox", "sending")]

# Giving (L25): every gift name, plus the words of the Giving feature, so no account can pose as a gift or the Gift Shop.
_gifts = json.loads((ROOT / "registers/gifts.v1.json").read_text())
GIFT_WORDS = [g["id"] for g in _gifts["gifts"]] + ["gift", "gifts", "giving", "giftshop", "giftcircle", "giftcircles"]

# Video (L28): the format words and their single items (glints, glint, yarns, yarn, lessons, lesson), read from the
# video register, so no account can pose as a YuhShi video format.
_video = json.loads((ROOT / "registers/video.v1.json").read_text())
VIDEO_WORDS = [f["id"] for f in _video["formats"]] + [f["item"].split(" ", 1)[1].lower() for f in _video["formats"]]

# Web-address endings that are refused at the end of a username.
GENERIC_ENDINGS = ["com", "net", "org", "app", "io", "co", "ai", "dev", "info", "biz", "xyz", "me", "tv", "cc",
                   "online", "site", "shop", "store", "link", "live", "page", "web", "pro", "edu", "gov"]


def word(text: str) -> str:
    """Lower-case a-z/0-9 form, or '' if the text uses another script."""
    t = unicodedata.normalize("NFKD", text)
    t = "".join(c for c in t if not unicodedata.combining(c))
    letters = [c for c in t if c.isalpha()]
    if any(not ("a" <= c.lower() <= "z") for c in letters):
        return ""
    return re.sub(r"[^a-z0-9]", "", t.lower())


territory_languages = get_global("territory_languages")
country_words: set[str] = set()
for code in CODES:
    c = pycountry.countries.get(alpha_2=code)
    # Kosovo has no ISO alpha-3 code; XKX is the one the EU, the IMF and the World Bank use.
    country_words.update({code.lower(), c.alpha_3.lower() if c else {'XK': 'xkx'}[code]})
    for n in ({c.name, getattr(c, "common_name", c.name), getattr(c, "official_name", c.name)} if c else set()):
        country_words.add(word(n))
    names = {Locale("en").territories.get(code, "")}
    for lang, info in territory_languages.get(code, {}).items():
        if info.get("official_status") in ("official", "de_facto_official", "official_regional"):
            try:
                names.add(Locale.parse(lang).territories.get(code, ""))
            except Exception:
                pass
    for n in names:
        country_words.add(word(n))
country_words.discard("")

endings = sorted(set(GENERIC_ENDINGS) | {c.lower() for c in CODES} | {"uk", "eu"})
reserved = sorted(
    ({word(n) for n in YUH_NAMES} | set(PLANS) | {word(n) for n in RETIRED} | set(CORE) | set(LYNK) | set(STAFF)
     | set(ADDRESS_WORDS) | set(BRAND_WORDS) | set(GIFT_WORDS) | set(VIDEO_WORDS)) - {""}
)

out = {
    "version": 1,
    "note": "Generated by scripts/generate-username-reserved.py. Do not edit by hand.",
    "brandWords": BRAND_WORDS,
    "reserved": reserved,
    "addressWords": sorted(set(ADDRESS_WORDS)),
    "giftWords": sorted(set(GIFT_WORDS)),
    "videoWords": sorted(set(VIDEO_WORDS)),
    "countryWords": sorted(country_words),
    "endings": endings,
}
dest = ROOT / "packages/contracts/src/usernames.v1.reserved.json"
dest.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
print(f"{len(reserved)} reserved, {len(country_words)} country words, {len(endings)} endings -> {dest}")
