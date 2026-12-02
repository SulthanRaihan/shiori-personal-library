#!/bin/sh
# PNG hasil Blender → public/clay/*.webp (transparan). hero tetap besar, dekorasi diperkecil.
set -e
SRC="$1"
OUT="$(dirname "$0")/../../public/clay"
mkdir -p "$OUT"
for f in "$SRC"/*.png; do
  n=$(basename "$f" .png)
  size=400
  [ "$n" = hero ] && size=640
  cwebp -quiet -q 86 -alpha_q 90 -resize "$size" 0 "$f" -o "$OUT/$n.webp"
done
ls -l "$OUT"
