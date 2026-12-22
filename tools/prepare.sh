#!/bin/zsh
# Step 1: prepare a talking-head recording for editing.
#   usage: zsh tools/prepare.sh <camera file> <slug> [hi|en]
# Writes public/reels/<slug>/master.mp4 (same resolution + fps, no grade; iPhone HDR → SDR with Apple's tone-mapper),
#        public/reels/<slug>/voice.wav (the camera's own audio, untouched, for preview),
#        src/reels/<slug>/transcript.json (word times) and src/reels/<slug>/face.json (face track).
set -euo pipefail
RAW="${1:A}"; SLUG="$2"; LANG_="${3:-hi}"
KIT="${0:A:h:h}"; cd "$KIT"
PY=python3; [ -x .venv/bin/python ] && PY=.venv/bin/python   # kit venv has numpy
PUB="public/reels/$SLUG"; DATA="src/reels/$SLUG"; WORK="work/$SLUG"; mkdir -p "$PUB" "$DATA" "$WORK"

# 1. master (video only)
FPS=$(ffprobe -v error -select_streams v:0 -show_entries stream=r_frame_rate -of csv=p=0 "$RAW" | awk -F/ '{printf "%d", ($1/$2)+0.5}')
TRC=$(ffprobe -v error -select_streams v:0 -show_entries stream=color_transfer -of default=nw=1:nk=1 "$RAW" | head -1 | tr -d ", \n")
if [[ ( "$TRC" == "arib-std-b67" || "$TRC" == "smpte2084" ) && "$(uname)" == "Darwin" ]]; then
  echo "▸ HDR ($TRC) → SDR with Apple's tone-mapper at $FPS fps"
  read W H < <(swift tools/hdr_to_sdr.swift "$RAW" "$FPS" --size 2>/dev/null)
  swift tools/hdr_to_sdr.swift "$RAW" "$FPS" 2>/dev/null | \
    ffmpeg -v error -y -f rawvideo -pix_fmt bgra -s ${W}x${H} -r "$FPS" -i - \
      -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset slow -crf 12 -g "$FPS" \
      -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -movflags +faststart "$PUB/master.mp4"
elif [[ "$TRC" == "arib-std-b67" || "$TRC" == "smpte2084" ]]; then
  echo "▸ HDR ($TRC) → SDR with ffmpeg zscale tone-mapping (not on a Mac)"
  ffmpeg -v error -y -i "$RAW" -an -vf "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p" \
    -c:v libx264 -preset slow -crf 12 -movflags +faststart "$PUB/master.mp4"
else
  echo "▸ SDR source: plain re-encode"
  ffmpeg -v error -y -i "$RAW" -an -c:v libx264 -preset slow -crf 12 -pix_fmt yuv420p -movflags +faststart "$PUB/master.mp4"
fi

# 2. audio: untouched copy for preview + 16 kHz mono for speech recognition
ffmpeg -v error -y -i "$RAW" -vn -c:a pcm_s16le "$PUB/voice.wav"
ffmpeg -v error -y -i "$RAW" -vn -ac 1 -ar 16000 "$WORK/asr16k.wav"

# 3. word times (whisper.cpp)
$PY tools/transcribe.py "$SLUG" "$LANG_"

# 4. face track (Apple Vision on a Mac; elsewhere a fixed centre that works for a framed selfie)
if [[ "$(uname)" == "Darwin" ]]; then
  swift tools/face_track.swift "$PUB/master.mp4" "$DATA/face.json" 0.25 2>/dev/null | tail -1
else
  $PY -c "import json; json.dump({'samples':[{'t':0,'cx':0.5,'cy':0.42}]}, open('$DATA/face.json','w'))"; echo "▸ face.json: fixed centre (no Apple Vision)"
fi
ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=width,height,nb_read_frames,r_frame_rate -of csv=p=0 "$PUB/master.mp4"
echo "✓ prepared $SLUG"
