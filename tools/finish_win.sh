#!/bin/bash
# One-shot build + render on Windows, after I send you work/<slug>/build.py.
#   run from PowerShell:  bash tools/finish_win.sh <slug> <raw.mp4>
# Output: out/<slug>_final.mp4
set -e
cd "$(dirname "$0")/.."
export PATH="/c/Python312:$PWD/tools/winshim:$PATH"   # /c/Python312 first = the python that has numpy (sfx_mix/repair/render)
export CHROME="C:/Program Files/Google/Chrome/Application/chrome.exe"

SLUG="$1"; RAW="$2"
if [ -z "$SLUG" ] || [ -z "$RAW" ]; then
  echo "usage: bash tools/finish_win.sh <slug> <raw.mp4>"; exit 1
fi
if [ ! -f "work/$SLUG/build.py" ]; then
  echo "ERROR: missing work/$SLUG/build.py  (I send you this file)"; exit 1
fi
if [ ! -f "$RAW" ]; then
  echo "ERROR: file not found: $RAW"; exit 1
fi

echo "> build plan..."
python "work/$SLUG/build.py"
echo "> scale sfx (keep them under a hot 0 dBFS voice)..."
python tools/scale_sfx.py "$SLUG"
echo "> register..."
python tools/register.py
echo "> typecheck..."
npx tsc -p .
echo "> render (this is the slow step)..."
bash tools/render.sh "$SLUG" "$RAW"

echo ""
echo "DONE -> out/${SLUG}_final.mp4"
