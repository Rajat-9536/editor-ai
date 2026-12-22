#!/bin/bash
# Final render: sequential chunks (never in parallel), join, SFX mix over the camera audio, repair dropped frames.
#   usage: bash tools/render.sh <slug> <camera file>
# Output: out/<slug>_final.mp4 (source resolution + fps, BT.709 tags). Set CHROME=/path/to/chrome off macOS.
set -e
SLUG=$1; CAM=$2
cd "$(dirname "$0")/.."
PY=python3; [ -x .venv/bin/python ] && PY=.venv/bin/python   # kit venv has numpy
ID="SQ-${SLUG//_/-}"
CH="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
FPS=$($PY -c "import json;print(json.load(open('src/reels/$SLUG/editPlan.json'))['meta']['fps'])")
DUR=$($PY -c "import json;print(json.load(open('src/reels/$SLUG/editPlan.json'))['meta']['durationSec'])")
LAST=$($PY -c "print(round($DUR*$FPS)-1)")
W=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 public/reels/$SLUG/master.mp4)
SCALE=$($PY -c "print(repr($W/1080))")       # 1440-wide camera → 1.3333333333333333 (must be float-exact)
mkdir -p out work/$SLUG
$PY tools/register.py
: > out/.${SLUG}_parts.txt
for ((a=0; a<=LAST; a+=1800)); do
  b=$(( a+1799 < LAST ? a+1799 : LAST ))
  for try in 1 2; do
    npx remotion render $ID out/.${SLUG}_$a.mp4 --frames=$a-$b --muted --scale=$SCALE --jpeg-quality=100 --browser-executable="$CH" \
      --gl=angle --codec=h264 --crf=10 --pixel-format=yuv420p --concurrency=3 --timeout=60000 > work/$SLUG/render_$a.log 2>&1 && break
    [ $try = 2 ] && { echo "render failed at $a (see work/$SLUG/render_$a.log)"; exit 1; }
  done
  echo "file '.${SLUG}_$a.mp4'" >> out/.${SLUG}_parts.txt; echo "rendered frames $a-$b"
done
ffmpeg -v error -y -f concat -safe 0 -i out/.${SLUG}_parts.txt -c copy out/.${SLUG}_raw.mp4
$PY tools/sfx_mix.py $SLUG out/.${SLUG}_raw.mp4 "$CAM" work/$SLUG/sfx.json out/.${SLUG}_sfx.mp4
npx remotion bundle --out-dir=work/$SLUG/bundle > work/$SLUG/bundle.log 2>&1
$PY tools/repair_frames.py $ID work/$SLUG/bundle out/.${SLUG}_raw.mp4 out/.${SLUG}_sfx.mp4 out/${SLUG}_final.mp4 ""
rm -rf work/$SLUG/bundle out/.${SLUG}_[0-9]*.mp4                 # bundles copy all of public/ (GBs): always clean up
echo "✓ out/${SLUG}_final.mp4"
