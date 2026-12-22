"""Makes the 17 short sound effects the plans use (public/sfx/*.wav, 48 kHz stereo) with plain synthesis, no downloads.
usage: python3 tools/make_sfx.py            (needs numpy)
They are quiet by design: the mixer plays them at 0.03–0.15 volume under the voice. If you have the original Earshot set
(github.com/Leonxlnx/earshot, MIT), drop those files into public/sfx/ with the same names instead."""
import wave
from pathlib import Path

import numpy as np

SR = 48000
OUT = Path(__file__).resolve().parents[1] / "public" / "sfx"
rng = np.random.default_rng(7)


def t(d):
    return np.arange(int(d * SR)) / SR


def env(d, a=0.005, r=None, curve=3.0):
    """attack a seconds, then an exponential-ish release to the end"""
    x = t(d); r = r or d - a
    e = np.minimum(1, x / max(a, 1e-4)) * np.clip(1 - (x - a) / r, 0, 1) ** curve
    return e


def lowpass(x, cutoff):
    """one-pole low-pass; cutoff may be an array (sweeps)"""
    c = np.broadcast_to(np.asarray(cutoff, float), x.shape)
    k = 1 - np.exp(-2 * np.pi * c / SR)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)):
        acc += k[i] * (x[i] - acc); y[i] = acc
    return y


def highpass(x, cutoff):
    return x - lowpass(x, cutoff)


def noise(d):
    return rng.uniform(-1, 1, len(t(d)))


def whoosh(d, f0, f1, peak=0.55):
    x = t(d); sweep = f0 * (f1 / f0) ** (x / d)
    shape = np.sin(np.pi * np.clip(x / d, 0, 1)) ** 1.6
    y = highpass(lowpass(noise(d), sweep), 120) * shape
    return y / (np.abs(y).max() + 1e-9) * peak


def blip(f0, f1, d, peak=0.8):
    x = t(d); f = f0 * (f1 / f0) ** (x / d)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(d, 0.002, curve=4) * peak


def click(d=0.03, f=3200, peak=0.8):
    y = highpass(noise(d), f) * env(d, 0.0005, curve=6) + 0.3 * blip(1800, 1200, d)
    return y / (np.abs(y).max() + 1e-9) * peak


def glitch(d, bursts):
    y = np.zeros(len(t(d)))
    for _ in range(bursts):
        n = int(rng.uniform(0.012, 0.04) * SR); i = int(rng.uniform(0, max(1, len(y) - n)))
        step = int(rng.integers(6, 30)); seg = np.repeat(rng.uniform(-1, 1, n // step + 1), step)[:n]
        y[i:i + n] += seg * rng.uniform(0.4, 1.0) + 0.3 * np.sign(np.sin(2 * np.pi * rng.uniform(200, 900) * np.arange(n) / SR))
    return y / (np.abs(y).max() + 1e-9) * 0.7


def slam(d=0.45):
    x = t(d)
    body = np.sin(2 * np.pi * np.cumsum(90 * (45 / 90) ** (x / d)) / SR) * env(d, 0.002, curve=2.5)
    hit = lowpass(noise(d), 2500) * env(d, 0.001, 0.08, curve=4)
    y = body + 0.7 * hit
    return y / (np.abs(y).max() + 1e-9) * 0.9


def rise(d=1.4):
    x = t(d); f = 300 * (5000 / 300) ** (x / d)
    y = highpass(lowpass(noise(d), f), 200) * (x / d) ** 2.2
    y += 0.25 * np.sin(2 * np.pi * np.cumsum(120 * (480 / 120) ** (x / d)) / SR) * (x / d) ** 2
    y[-int(0.02 * SR):] *= np.linspace(1, 0, int(0.02 * SR))
    return y / (np.abs(y).max() + 1e-9) * 0.7


def marker(d):
    x = t(d)
    y = lowpass(highpass(noise(d), 1800), 6000) * (0.6 + 0.4 * np.sin(2 * np.pi * 38 * x) ** 2) * env(d, 0.01, curve=1.2)
    return y / (np.abs(y).max() + 1e-9) * 0.5


SOUNDS = {
    "whoosh_fast": whoosh(0.35, 400, 6000), "whoosh_soft": whoosh(0.55, 250, 3000, 0.45), "whoosh_deep": whoosh(0.7, 120, 1500),
    "swipe": whoosh(0.22, 1200, 7000, 0.5), "pop": blip(900, 260, 0.09), "tick": click(0.012, 5000, 0.6), "click": click(),
    "key_1": click(0.025, 2600, 0.7), "key_2": click(0.022, 3400, 0.65), "key_3": click(0.028, 2200, 0.7),
    "glitch_short": glitch(0.25, 5), "glitch_burst": glitch(0.5, 10), "slam": slam(), "rise": rise(),
    "marker": marker(0.45), "marker_short": marker(0.22), "pen": marker(0.6) * 0.8,
}

OUT.mkdir(parents=True, exist_ok=True)
for name, y in SOUNDS.items():
    st = np.stack([y, y], 1)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(st, -1, 1) * 32767).astype(np.int16).tobytes())
    print(f"{name:13} {len(y) / SR:.2f}s  peak {np.abs(y).max():.2f}")
print("✓", len(SOUNDS), "sounds →", OUT)
