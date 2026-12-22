#!/bin/zsh
# Capture real pages as clean stills + phrase rectangles (for yellow highlights).
#   usage: zsh tools/capture.sh <slug> work/<slug>/pages/*.json
# Each spec: {"name", "url", "viewport": {"width": 900, "height": 1000, "deviceScaleFactor": 2}, "dark": false,
#             "freeze": true, "hideIframes": true, "waitUntil": "domcontentloaded", "hide": ["#cookie-banner"],
#             "steps": [{"hold": 2, "phrases": ["exact text to highlight"]}]}
# Writes public/reels/<slug>/screens/<name>.mp4 + <name>_timeline.json (phrase rects) and stills/<name>.png (1800x2000).
SLUG="$1"; shift
cd "${0:A:h:h}"; mkdir -p public/reels/$SLUG/{screens,stills}
for f in "$@"; do
  n=$(basename $f .json)
  node tools/page_record.mjs $f public/reels/$SLUG/screens > work/$SLUG/capture_$n.log 2>&1 || { echo "FAIL $n (see work/$SLUG/capture_$n.log)"; continue; }
  ffmpeg -v error -y -sseof -0.2 -i public/reels/$SLUG/screens/$n.mp4 -frames:v 1 public/reels/$SLUG/stills/$n.png && echo "ok $n"
done
