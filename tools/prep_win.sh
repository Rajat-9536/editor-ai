#!/bin/bash
# One-shot prepare + transcribe on Windows (no zsh needed).
#   run from PowerShell:  bash tools/prep_win.sh <slug> <raw.mp4> [hi|en]
# Makes public/reels/<slug>/master.mp4 + voice.wav, work/<slug>/asr16k.wav,
#       src/reels/<slug>/face.json and src/reels/<slug>/transcript.json
set -e
cd "$(dirname "$0")/.."
export PATH="/c/Python312:$PWD/tools/winshim:$PATH"   # /c/Python312 first = the python that has faster_whisper + numpy
export CHROME="C:/Program Files/Google/Chrome/Application/chrome.exe"

SLUG="$1"; RAW="$2"; LANG_="${3:-hi}"
if [ -z "$SLUG" ] || [ -z "$RAW" ]; then
  echo "usage: bash tools/prep_win.sh <slug> <raw.mp4> [hi|en]"; exit 1
fi
if [ ! -f "$RAW" ]; then
  echo "ERROR: file not found: $RAW"; exit 1
fi

mkdir -p "public/reels/$SLUG" "src/reels/$SLUG" "work/$SLUG"

# 1. master (video only). HDR phone footage -> SDR; plain SDR -> straight re-encode.
TRC=$(ffprobe -v error -select_streams v:0 -show_entries stream=color_transfer -of default=nw=1:nk=1 "$RAW" | head -1 | tr -d ', \n\r')
if [ "$TRC" = "arib-std-b67" ] || [ "$TRC" = "smpte2084" ]; then
  echo "> HDR ($TRC) -> SDR (zscale tone-map)..."
  ffmpeg -v error -y -i "$RAW" -an -vf "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p" \
    -c:v libx264 -preset slow -crf 12 -movflags +faststart "public/reels/$SLUG/master.mp4"
else
  echo "> SDR master..."
  ffmpeg -v error -y -i "$RAW" -an -c:v libx264 -preset slow -crf 12 -pix_fmt yuv420p -movflags +faststart "public/reels/$SLUG/master.mp4"
fi

# 2. audio: untouched copy + 16k mono for speech recognition
echo "> audio..."
ffmpeg -v error -y -i "$RAW" -vn -c:a pcm_s16le "public/reels/$SLUG/voice.wav"
ffmpeg -v error -y -i "$RAW" -vn -ac 1 -ar 16000 "work/$SLUG/asr16k.wav"

# 3. fixed-centre face track (no Apple Vision on Windows)
python -c "import json; json.dump({'samples':[{'t':0,'cx':0.5,'cy':0.42}]}, open('src/reels/$SLUG/face.json','w'))"

# 4. word times (faster-whisper; the first run downloads the large-v3 model once)
echo "> transcribe ($LANG_)..."
python tools/transcribe_win.py "$SLUG" "$LANG_"

echo ""
echo "DONE. Send me this file:  src/reels/$SLUG/transcript.json"
