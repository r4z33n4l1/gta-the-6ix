#!/bin/sh
# side-by-side before | after sheets from two beautify-shots.mjs runs, and one
# contact sheet of all six views. needs imagemagick.
#
#   sh scene/dhaka/beautify-sheet.sh artifacts/dhaka/beautify
set -eu
dir="${1:-artifacts/dhaka/beautify}"
sheets=""
for name in gulshan-2 banani-11 gulshan-avenue hatirjheel-golden kawran-bazar night-street; do
  b="$dir/before-$name.png" a="$dir/after-$name.png"
  [ -f "$b" ] && [ -f "$a" ] || continue
  magick \( "$b" -resize 960x -gravity north -background '#111' -splice 0x34 -font "${SHEET_FONT:-/System/Library/Fonts/Supplemental/Arial.ttf}" -fill white -pointsize 22 -annotate +0+6 "before · $name" \) \
    \( "$a" -resize 960x -gravity north -background '#111' -splice 0x34 -font "${SHEET_FONT:-/System/Library/Fonts/Supplemental/Arial.ttf}" -fill white -pointsize 22 -annotate +0+6 "after · $name" \) \
    +append "$dir/sheet-$name.jpg"
  sheets="$sheets $dir/sheet-$name.jpg"
done
# shellcheck disable=SC2086
[ -n "$sheets" ] && magick $sheets -append -quality 86 "$dir/sheet-all.jpg"
echo "$dir/sheet-all.jpg"
