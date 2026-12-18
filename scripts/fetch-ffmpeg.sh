#!/usr/bin/env bash
# Fetches the LGPL FFmpeg build named in registers/exchanges.v1.json (G10: never a GPL or non-free build) into the folder
# given (default .ffmpeg), checked against its published checksum. Used by CI and by the API's container build.
# Picks the newest dated BtbN release that has it, never the rolling "latest" one: that is deleted and made again every
# day, so for a few minutes it doesn't exist and every download of it fails (seen on PR #207, 2026-12-16).
# Needs GH_TOKEN for the GitHub CLI. Prints the bin folder on its last line.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
dest="${1:-$here/.ffmpeg}"
v=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['video']['ffmpeg']['version'])" "$here/registers/exchanges.v1.json")
ve=${v//./\\.}
mkdir -p "$dest" && cd "$dest"
tag="" file=""
for t in $(gh release list -R BtbN/FFmpeg-Builds --limit 8 --json tagName --jq '.[].tagName' | grep '^autobuild-'); do
  file=$(gh release view "$t" -R BtbN/FFmpeg-Builds --json assets --jq '.assets[].name' | grep -E "^ffmpeg-n$ve(-[0-9]+-g[0-9a-f]+)?-linux64-lgpl-$ve\.tar\.xz$" | head -1 || true)
  if [ -n "$file" ]; then tag="$t"; break; fi
done
[ -n "$tag" ] || { echo "No LGPL FFmpeg $v build in the newest dated releases" >&2; exit 1; }
echo "FFmpeg $v from $tag: $file" >&2
gh release download "$tag" -R BtbN/FFmpeg-Builds -p "$file" -p checksums.sha256 --clobber
grep " $file\$" checksums.sha256 | sha256sum -c - >&2
tar -xJf "$file"
dir="${file%.tar.xz}"
rm -rf current && mv "$dir" current && rm -f "$file" checksums.sha256
current/bin/ffmpeg -hide_banner -version | head -1 | grep -q "version n$v" || { echo "FFmpeg is not version $v" >&2; exit 1; }
if current/bin/ffmpeg -hide_banner -buildconf | grep -qE -- '--enable-(gpl|nonfree)'; then echo "GPL or non-free FFmpeg build refused (G10)" >&2; exit 1; fi
echo "$dest/current/bin"
