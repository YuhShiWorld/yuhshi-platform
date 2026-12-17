#!/usr/bin/env bash
# Copies the generated UI icon index, the country flags and the YuhViews minerals from a local clone of YuhshiWorld/yuhshi-icons
# into packages/icons and records the source commit. Usage: scripts/sync-icons.sh ../yuhshi-icons
set -euo pipefail
SRC="${1:?path to a yuhshi-icons clone}"
cp "$SRC/ui/src/index.ts" packages/icons/src/index.ts
# Country flags (owner, 2026-12-11): every flag in one flag file (all.ts), loaded once and kept, so flags show at once.
rm -rf packages/icons/src/flags
mkdir -p packages/icons/src/flags
cp "$SRC"/flags/src/*.ts packages/icons/src/flags/
cp "$SRC/flags/source/LICENSE" packages/icons/src/flags/LICENSE
# YuhViews minerals (owner, 2026-12-11): Stone to Diamond, full colour, small enough to ship with every screen.
rm -rf packages/icons/src/minerals
mkdir -p packages/icons/src/minerals
cp "$SRC/minerals/src/index.ts" packages/icons/src/minerals/index.ts
# Glossy, colourful stickers (owner, 2026-12-17): every sticker's art in one file, loaded once when stickers first show.
rm -rf packages/icons/src/stickers
mkdir -p packages/icons/src/stickers
cp "$SRC"/stickers/src/*.ts packages/icons/src/stickers/
SHA=$(git -C "$SRC" rev-parse HEAD)
node -e "const f='packages/icons/package.json';const p=require('./'+f);p.yuhshiIconsCommit='$SHA';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
echo "Synced icons from $SHA"
