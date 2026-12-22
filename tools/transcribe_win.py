"""Windows transcribe: word-level times with faster-whisper -> src/reels/<slug>/transcript.json
Drop-in replacement for tools/transcribe.py (whisper.cpp) on Windows.
usage: python tools/transcribe_win.py <slug> [hi|en]
Model: large-v3 (downloaded once to the HF cache). Hinglish: use "hi"."""
import json, sys, wave
from pathlib import Path
import numpy as np
from faster_whisper import WhisperModel

KIT = Path(__file__).resolve().parents[1]
slug = sys.argv[1]
lang = sys.argv[2] if len(sys.argv) > 2 else "hi"
audio = KIT / "work" / slug / "asr16k.wav"

# decode the 16 kHz mono wav ourselves (avoids faster-whisper's PyAV path, which is version-broken here)
with wave.open(str(audio), "rb") as w:
    assert w.getframerate() == 16000 and w.getnchannels() == 1 and w.getsampwidth() == 2
    pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
samples = (pcm.astype(np.float32) / 32768.0)

model = WhisperModel("large-v3", device="cpu", compute_type="int8")
segments, info = model.transcribe(samples, language=lang, word_timestamps=True,
                                  vad_filter=True, beam_size=5)
words = []
for seg in segments:
    if not seg.words:
        continue
    for w in seg.words:
        t = w.word.strip()
        if not t or t.startswith("["):
            continue
        words.append({"text": t, "start": round(w.start, 3), "end": round(w.end, 3)})

dst = KIT / "src/reels" / slug / "transcript.json"
dst.parent.mkdir(parents=True, exist_ok=True)
dst.write_text(json.dumps({"words": words}, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"OK {len(words)} words -> {dst}")
print(" ".join(f"{w['start']:.2f}:{w['text']}" for w in words))
