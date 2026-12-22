"""Local video preparation + local Whisper transcription (no cloud AI / no Claude required).
Usage:
  .venv\\Scripts\\python.exe tools\\local_prep.py <raw_video> <slug> [hi|en|auto]
Outputs:
  - public/reels/<slug>/master.mp4
  - public/reels/<slug>/voice.wav
  - src/reels/<slug>/face.json
  - src/reels/<slug>/transcript.json
  - work/<slug>/ai_prompt.txt  (copy-paste into ANY AI model to get your edit plan)
"""
import json
import subprocess
import sys
import wave
from pathlib import Path
import numpy as np
from faster_whisper import WhisperModel

KIT = Path(__file__).resolve().parents[1]


def run(cmd):
    subprocess.run(cmd, check=True)


def probe(raw: Path):
    fps_raw = subprocess.check_output(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", str(raw)],
        text=True,
    ).strip()
    num, den = fps_raw.split("/")
    fps = round(float(num) / float(den))
    trc = subprocess.check_output(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_transfer", "-of", "default=nw=1:nk=1", str(raw)],
        text=True,
    ).strip().splitlines()[0].strip(", \n\r") if raw.exists() else ""
    return fps, trc


def main():
    if len(sys.argv) < 3:
        sys.exit("Usage: python tools/local_prep.py <raw_video> <slug> [hi|en|auto]")

    raw = Path(sys.argv[1]).resolve()
    slug = sys.argv[2]
    lang = sys.argv[3] if len(sys.argv) > 3 else "hi"

    if not raw.exists():
        sys.exit(f"ERROR: Video not found: {raw}")

    pub = KIT / "public" / "reels" / slug
    data = KIT / "src" / "reels" / slug
    work = KIT / "work" / slug
    for d in [pub, pub / "stills", pub / "stock", pub / "demo", pub / "thumbs", pub / "logos", data, work]:
        d.mkdir(parents=True, exist_ok=True)

    fps, trc = probe(raw)
    print(f"> Preparing '{slug}' ({fps} fps, transfer={trc or 'sdr'})...")

    master = pub / "master.mp4"
    if trc in ("arib-std-b67", "smpte2084"):
        print("> HDR -> SDR tone-mapping...")
        run([
            "ffmpeg", "-v", "error", "-y", "-i", str(raw), "-an",
            "-vf", "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p",
            "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-movflags", "+faststart", str(master),
        ])
    else:
        print("> Encoding SDR master...")
        run([
            "ffmpeg", "-v", "error", "-y", "-i", str(raw), "-an",
            "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(master),
        ])

    # Probe exact master frame count & duration
    nb_frames = int(subprocess.check_output(
        ["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", str(master)],
        text=True,
    ).strip())
    dur = round(nb_frames / fps, 4)

    print("> Extracting audio...")
    run(["ffmpeg", "-v", "error", "-y", "-i", str(raw), "-vn", "-c:a", "pcm_s16le", str(pub / "voice.wav")])
    asr_wav = work / "asr16k.wav"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(raw), "-vn", "-ac", "1", "-ar", "16000", str(asr_wav)])

    # Default face track (centered)
    (data / "face.json").write_text(json.dumps({"samples": [{"t": 0, "cx": 0.5, "cy": 0.42}]}), encoding="utf-8")

    # Local Whisper transcription
    print(f"> Transcribing locally with faster-whisper (lang={lang})...")
    with wave.open(str(asr_wav), "rb") as w:
        assert w.getframerate() == 16000 and w.getnchannels() == 1 and w.getsampwidth() == 2
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    samples = pcm.astype(np.float32) / 32768.0

    model = WhisperModel("large-v3", device="cpu", compute_type="int8")
    kw_args = {"word_timestamps": True, "vad_filter": True, "beam_size": 5}
    if lang != "auto":
        kw_args["language"] = lang
    segments, _ = model.transcribe(samples, **kw_args)

    words = []
    for seg in segments:
        if not seg.words:
            continue
        for w in seg.words:
            t = w.word.strip()
            if not t or t.startswith("["):
                continue
            words.append({"text": t, "start": round(w.start, 3), "end": round(w.end, 3)})

    transcript_path = data / "transcript.json"
    transcript_path.write_text(json.dumps({"words": words, "durationSec": dur, "fps": fps}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"OK {len(words)} words -> {transcript_path}")

    # Generate ready-to-use prompt for ANY AI model
    assets = [str(p.relative_to(KIT / "public")).replace("\\", "/") for p in pub.rglob("*") if p.is_file() and p.name not in ("master.mp4", "voice.wav")]
    transcript_lines = " ".join(f"[{w['start']:.2f}-{w['end']:.2f}] {w['text']}" for w in words)

    prompt = f"""You are a professional 9:16 short-form video editor.
Create a fast-cut 9:16 edit plan JSON for this video based on the word-level transcript below.

VIDEO INFO:
- slug: "{slug}"
- aspect: "9:16" (1080x1920 full vertical)
- fps: {fps}
- durationSec: {dur}
- raw_video: "{raw}"
- available_assets_in_public: {json.dumps(assets, indent=2)}

TRANSCRIPT (word timestamps in seconds):
{transcript_lines}

RULES:
1. Cover the full timeline continuously from 0.0 to {dur} with NO gaps and NO overlaps (shot[i].end == shot[i+1].start).
2. Fast-cut pacing: aim for a cut every ~1.2s to 2.0s (no shot shorter than 0.7s).
3. Use "face" shots (~25-35% of video, alternating "wide" and "punch" zoom) and visual shots ("image", "broll", "page", "youtube", "checklist", "roadmap", "counter", "dm") for the rest.
4. For "image" shots, specify the exact image path or filename (e.g. "reels/{slug}/stills/my_image.png" or a descriptive filename you want the user to place in public/reels/{slug}/stills/).
5. Add text overlays ("keyword", "caption", "centerWord") with exact timestamps matching the spoken words:
   - "caption": readable lower-third caption pill with optional "highlight" word.
   - "keyword": stylish serif/sans/mono phrase.
   - "centerWord": 3-5 high-impact single words per reel on face shots (e.g. "STOP", "SECRET", "FREE").
6. Add "glitch": true on 4-5 high-energy cuts into visual shots.

OUTPUT ONLY VALID JSON matching this exact schema (save as work/{slug}/ai_edit_plan.json):
{{
  "slug": "{slug}",
  "title": "Short descriptive title",
  "aspect": "9:16",
  "fps": {fps},
  "durationSec": {dur},
  "shots": [
    {{
      "id": "S01",
      "start": 0.0,
      "end": 1.6,
      "type": "face",
      "kind": "wide",
      "overlays": [
        {{ "type": "caption", "text": "Your spoken hook here", "highlight": "hook", "inAt": 0.1 }}
      ]
    }},
    {{
      "id": "S02",
      "start": 1.6,
      "end": 3.2,
      "type": "image",
      "src": "reels/{slug}/stills/example.png",
      "mode": "full",
      "zoomTo": 1.08,
      "caption": "Visual proof",
      "glitch": true,
      "overlays": [
        {{ "type": "caption", "text": "Second spoken line", "inAt": 1.65 }}
      ]
    }},
    {{
      "id": "S03",
      "start": 3.2,
      "end": 4.8,
      "type": "face",
      "kind": "punch",
      "overlays": [
        {{ "type": "centerWord", "text": "SECRET", "inAt": 3.5 }}
      ]
    }}
  ]
}}
"""
    prompt_path = work / "ai_prompt.txt"
    prompt_path.write_text(prompt, encoding="utf-8")
    print(f"OK AI prompt ready -> {prompt_path}")
    print("\nNext steps:")
    print(f"  1. Copy {prompt_path} and paste it into ANY AI model (ChatGPT, Gemini, Claude, etc.)")
    print(f"  2. Save the AI's JSON output to work/{slug}/ai_edit_plan.json")
    print(f"  3. Run: python tools/apply_plan.py {slug} \"{raw}\"")


if __name__ == "__main__":
    main()
