"""Scale a reel's SFX down so they stay under a hot (0 dBFS) camera voice.
usage: python tools/scale_sfx.py <slug> [cap]   (cap = loudest allowed SFX volume, default 0.02)
Run between build.py and render.sh. No-op if the SFX are already quiet enough."""
import json, sys
from pathlib import Path

slug = sys.argv[1]
cap = float(sys.argv[2]) if len(sys.argv) > 2 else 0.02
p = Path(__file__).resolve().parents[1] / "work" / slug / "sfx.json"
d = json.loads(p.read_text())
vols = [e["volume"] for e in d["sfx"]]
mx = max(vols) if vols else 0.0
if mx > cap:
    f = cap / mx
    for e in d["sfx"]:
        e["volume"] = round(e["volume"] * f, 5)
    p.write_text(json.dumps(d, indent=1))
    print(f"scaled {len(vols)} sfx by {f:.3f} (max {mx} -> {cap})")
else:
    print(f"sfx already under cap (max {mx} <= {cap})")
