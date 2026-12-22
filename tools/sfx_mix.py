"""Lay the SFX over the ORIGINAL camera audio, without touching the voice.

    usage: python3 tools/sfx_mix.py <slug> <video.mp4> <original camera file> <recipe.json> <out.mp4>
    needs: numpy (pip install numpy)

The original track is used as-is (same sample rate, no gain, no EQ, no loudness normalisation);
SFX (and optional music) are only ADDED on top. recipe.json:
  {"sfx": [{"file": "public/sfx/pop.wav", "at": "@word+0.1", "volume": 0.1, "why": "..."}],
   "music": {"file": "public/music/x.mp3", "offset": 0, "keys": [{"at": 0, "volume": 0.03}, {"at": "@word", "volume": 0}], "fadeOut": 1.2}}
Writes <out>.cues.txt and reports the mix peak (warns if anything would clip).
"""
import json, re, subprocess, sys, tempfile, wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
slug, video, orig, recipe_path, out = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]), Path(sys.argv[5])
words = json.load(open(ROOT / f"src/reels/{slug}/transcript.json"))["words"]
recipe = json.load(open(recipe_path))

norm = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())
REF = re.compile(r"^@([^#.+\-\s]+)(?:#(\d+))?(\.end)?([+-]\d*\.?\d+)?$")
def res(v):
    if isinstance(v, (int, float)): return float(v)
    tok, nth, end, off = REF.match(v).groups()
    w = [x for x in words if norm(x["text"]) == norm(tok)][int(nth or 1) - 1]
    return (w["end"] if end else w["start"]) + float(off or 0)

SR = int(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", str(orig)],
                        capture_output=True, text=True).stdout.strip())
def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()

voice = load(orig)
# the picture can run past the voice (end-frame hold): pad with silence so -shortest keeps every frame
vdur = float(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration", "-of", "default=nw=1:nk=1", str(video)],
                            capture_output=True, text=True).stdout.split()[0].strip(",") or 0)
mix = np.concatenate([voice, np.zeros((max(0, int(vdur * SR) - len(voice)), 2), dtype=np.float32)])
sheet = []
m = recipe.get("music")
if m:
    mus = load(ROOT / m["file"])[int(m.get("offset", 0) * SR):][: len(mix)]
    tt = np.arange(len(mus)) / SR
    keys = sorted(((res(k["at"]), k["volume"]) for k in m["keys"]), key=lambda x: x[0])
    env = np.interp(tt, [k[0] for k in keys], [k[1] for k in keys])
    env *= np.clip(tt / m.get("fadeIn", 0.6), 0, 1) * np.clip((len(mix) / SR - tt) / m.get("fadeOut", 1.0), 0, 1)
    mix[: len(mus)] += mus * env[:, None]
    sheet.append(f"music  {Path(m['file']).name}  keys {len(keys)}")
for c in sorted(recipe["sfx"], key=lambda c: res(c["at"])):
    at = res(c["at"]); s = load(ROOT / c["file"]) * c["volume"]
    i = max(0, int(at * SR)); n = min(len(s), len(mix) - i)
    if n > 0:
        mix[i:i + n] += s[:n]
        sheet.append(f"{at:6.2f}s  {Path(c['file']).name:12} vol {c['volume']:.3f}  {c.get('why', '')}")

peak = 20 * np.log10(np.abs(mix).max() + 1e-9)
vpeak = 20 * np.log10(np.abs(voice).max() + 1e-9)
with tempfile.TemporaryDirectory() as td:
    wav = Path(td) / "mix.wav"
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(mix, -1, 1) * 32767).astype(np.int16).tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(video), "-i", str(wav), "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", str(out)], check=True)  # previews / short cuts end with the picture
Path(str(out) + ".cues.txt").write_text("\n".join(sheet) + "\n")
print(f"✓ {out}  ({len(sheet)} sounds over {len(voice) / SR:.1f}s)  voice peak {vpeak:.1f} dB → mix peak {peak:.1f} dB" + ("  ⚠ CLIPS" if peak > -0.1 else ""))
