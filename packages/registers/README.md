# @yuhshi/registers

The registers as code (Framework V1 WF-1, search visibility framework section 1). The JSON sources live in `/registers`; this package types and joins them, and its tests are the universal rules (`registers/universal.v1.json`). Every rule fails the build when broken.

| Register        | File                   | Holds                                                                                                                                            |
| --------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Names           | `names.v1.json`        | Every visible name: plain word (Initial Caps, ≤40), description, spoken form (respelling + IPA), mark, similar group; internal and retired names |
| Catalog         | `catalog.v1.json`      | Every division, service, feature and page, with its page id                                                                                      |
| Addresses       | `addresses.v1.json`    | Every page path and status (planned or live), redirects, site languages                                                                          |
| Placements      | `placements.v1.json`   | The twelve footer columns and the legal line                                                                                                     |
| Search          | `search.v1.json`       | Title, description and structured data per live page, per language                                                                               |
| Breadcrumbs     | `breadcrumbs.v1.json`  | Parent and label of every page                                                                                                                   |
| Contacts        | `contacts.v1.json`     | Every public email and where it lands (inactive until the owner creates it)                                                                      |
| Placeholders    | `placeholders.v1.json` | Waiting timings and words, skeleton shapes, the 13 empty-state kinds, never-on-screen words                                                      |
| Company         | `company.v1.json`      | The company profile used by the facts page and structured data                                                                                   |
| Universal rules | `universal.v1.json`    | The rules every service must meet                                                                                                                |

## Adding something

1. Add the name (if it has a Yuh name), the catalog item, its address (status `planned`) and its placement in the same pull request.
2. When its page goes live, set the address to `live` and add its search words in every site language (rule "seo").
3. Re-run `python3 scripts/generate-username-reserved.py` so its address word is reserved as a username.
