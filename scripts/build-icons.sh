#!/usr/bin/env bash
# Rasterizes assets/icons/svg/*.svg → PNG (128px) + WebP (128px), plus PWA app icons.
# Requires ImageMagick:  apt install imagemagick   (macOS: brew install imagemagick)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p assets/icons/png assets/icons/webp public/icons

for svg in assets/icons/svg/*.svg; do
  name="$(basename "$svg" .svg)"
  convert -background none -density 288 "$svg" -resize 128x128 "assets/icons/png/${name}.png" 2>/dev/null || true
  convert -background none -density 288 "$svg" -resize 128x128 "assets/icons/webp/${name}.webp" 2>/dev/null || true
done

# PWA / home-screen icons from the logo
if [ -f assets/icons/svg/onegram-logo.svg ]; then
  convert -background none -density 384 assets/icons/svg/onegram-logo.svg -resize 192x192 public/icons/onegram-192.png 2>/dev/null || true
  convert -background none -density 576 assets/icons/svg/onegram-logo.svg -resize 512x512 public/icons/onegram-512.png 2>/dev/null || true
  convert -background none -density 360 assets/icons/svg/onegram-logo.svg -resize 180x180 public/icons/apple-touch-icon.png 2>/dev/null || true
  convert -background none -density 384 assets/icons/svg/onegram-logo.svg -resize 192x192 public/icons/onegram-192.webp 2>/dev/null || true
  cp public/icons/onegram-192.png assets/icons/png/onegram-logo-192.png 2>/dev/null || true
fi
echo "Icon pack built: assets/icons/{svg,png,webp} + public/icons/"
ls public/icons/ 2>/dev/null || true
