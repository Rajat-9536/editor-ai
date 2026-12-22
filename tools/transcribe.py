"""Step 1b: word-level times with whisper.cpp → src/reels/<slug>/transcript.json  {"words": [{"text", "start", "end"}]}
usage: python3 tools/transcribe.py <slug> [hi|en]
Hinglish: use "hi" (the English pass squashes fast Hinglish openings). Model: $WHISPER_MODEL or ~/.cache/whisper/ggml-large-v3-turbo.bin
(download once: curl -L -o ~/.cache/whisper/ggml-large-v3-turbo.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin)"""
import json, os, subprocess, sys
from pathlib import Path

KIT = Path(__file__).resolve().parents[1]
slug, lang = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "hi")
work = KIT / "work" / slug
model = os.environ.get("WHISPER_MODEL", str(Path.home() / ".cache/whisper/ggml-large-v3-turbo.bin"))
if not Path(model).exists():
    sys.exit(f"whisper model not found: {model}\n  mkdir -p ~/.cache/whisper && curl -L -o ~/.cache/whisper/ggml-large-v3-turbo.bin "
             "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin   (1.6 GB, once)  or set WHISPER_MODEL")
out = work / f"whisper_{lang}"
subprocess.run(["whisper-cli", "-m", model, "-f", str(work / "asr16k.wav"), "-l", lang, "-ml", "1", "-sow", "-ojf", "-of", str(out)],
               check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
# whisper.cpp can split one Devanagari letter across two tokens: read with errors="replace", drop empty/bracket tokens
segs = json.loads((out.with_suffix(".json")).read_bytes().decode("utf-8", "replace"))["transcription"]
words = [{"text": s["text"].strip(), "start": s["offsets"]["from"] / 1000, "end": s["offsets"]["to"] / 1000}
         for s in segs if s["text"].strip() and not s["text"].strip().startswith("[")]
dst = KIT / "src/reels" / slug / "transcript.json"
dst.parent.mkdir(parents=True, exist_ok=True)
dst.write_text(json.dumps({"words": words}, ensure_ascii=False, indent=1))
print(f"✓ {len(words)} words → {dst}")
print(" ".join(f"{w['start']:.2f}:{w['text']}" for w in words[:40]), "…")
