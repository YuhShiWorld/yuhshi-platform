# @yuhshi/gifts

The approved Giving art and sounds (Master Blueprint L25; Giving: YuhShi Gifting Framework).

- `assets/art/`: 19 gifts × light and dark × gift moment, still and Lite = 114 SVGs, made by `scripts/giving/gifts.py`. CI reruns the script and fails if any picture differs; `assets/manifest-art.sha256` holds the approved checksums.
- `assets/sounds/`: the sonic stamp and the six collection sounds in AAC (`.m4a`) and Opus (`.ogg`), made by `scripts/giving/sounds.py` (needs numpy and ffmpeg).
- `giftArtFor(id, { theme, place, lite, reducedMotion })`: lists and galleries show the still, the moment plays only on tap and never with reduced motion, Lite always gets the Lite still.
- `giftSound(id)` and `soundPaths(name)`: both formats of a sound.

Gift names, values, packs and file names come from `registers/gifts.v1.json` through `@yuhshi/registers/gifts`. Changing gifts, art or sounds needs the owner's approval. A gift moment only moves and scales the gift and never fades it; no SVG may use lighting filters.
