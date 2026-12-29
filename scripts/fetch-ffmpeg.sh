#!/usr/bin/env bash
# Fetches the LGPL FFmpeg build named in registers/exchanges.v1.json (G10: never a GPL or non-free build) into the folder
# given (default .ffmpeg), checked against its published checksum. Used by CI and by the API's container build.
# Picks the newest dated BtbN release that has it, never the rolling "latest" one: that is deleted and made again every
# day, so for a few minutes it doesn't exist and every download of it fails (seen on PR #207, 2026-12-16).
# With GH_TOKEN it asks through the GitHub CLI; on a server without one, git and plain downloads. Prints the bin folder on its last line.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
dest="${1:-$here/.ffmpeg}"
v=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['video']['ffmpeg']['version'])" "$here/registers/exchanges.v1.json")
ve=${v//./\\.}
mkdir -p "$dest" && cd "$dest"
repo=BtbN/FFmpeg-Builds
# Already here and the right version: nothing to fetch (every update of YuhShi on a server asks for it).
if current/bin/ffmpeg -hide_banner -version 2>/dev/null | head -1 | grep -q "version n$v" && ! current/bin/ffmpeg -hide_banner -buildconf | grep -qE -- '--enable-(gpl|nonfree)'; then echo "$dest/current/bin"; exit 0; fi
if [ -n "${GH_TOKEN:-}" ] && command -v gh >/dev/null; then
  releases() { gh release list -R "$repo" --limit 8 --json tagName --jq '.[].tagName'; }
  assets() { gh release view "$1" -R "$repo" --json assets --jq '.assets[].name'; }
  fetch() { gh release download "$1" -R "$repo" -p "$2" --clobber; }
else
  # Never GitHub's API here: without a token it answers 60 questions an hour for each address and then refuses (403), and a
  # rented server can share its address with others (seen on PR #402, 2026-12-29). The tags come from git, and the names from
  # the release's own list of checksums.
  releases() { git ls-remote --tags --refs "https://github.com/$repo.git" 'autobuild-*' | sed 's|.*refs/tags/||' | sort -r | sed -n '1,8p'; }
  assets() { curl -fsSL --retry 3 "https://github.com/$repo/releases/download/$1/checksums.sha256" | awk '{print $2}'; }
  fetch() { curl -fsSL --retry 3 -o "$2" "https://github.com/$repo/releases/download/$1/$2"; }
fi
tag="" file=""
for t in $(releases | grep '^autobuild-'); do
  file=$(assets "$t" | grep -E "^ffmpeg-n$ve(-[0-9]+-g[0-9a-f]+)?-linux64-lgpl-$ve\.tar\.xz$" | head -1 || true)
  if [ -n "$file" ]; then tag="$t"; break; fi
done
[ -n "$tag" ] || { echo "No LGPL FFmpeg $v build in the newest dated releases" >&2; exit 1; }
echo "FFmpeg $v from $tag: $file" >&2
fetch "$tag" "$file" && fetch "$tag" checksums.sha256
grep " $file\$" checksums.sha256 | sha256sum -c - >&2
tar -xJf "$file"
dir="${file%.tar.xz}"
rm -rf current && mv "$dir" current && rm -f "$file" checksums.sha256
current/bin/ffmpeg -hide_banner -version | head -1 | grep -q "version n$v" || { echo "FFmpeg is not version $v" >&2; exit 1; }
if current/bin/ffmpeg -hide_banner -buildconf | grep -qE -- '--enable-(gpl|nonfree)'; then echo "GPL or non-free FFmpeg build refused (G10)" >&2; exit 1; fi
echo "$dest/current/bin"
