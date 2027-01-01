"""Offline built-in ambience sanity check. Decodes solely to RAM, never to a device.
Requires Python 3, numpy and ffmpeg. Run after scripts/audit-windows.cjs has
verified the shipped Opus files match the source manifest. These broad defect
thresholds do not measure perceived loudness or validate artistic quality.
"""
from pathlib import Path
import json
import subprocess
import numpy as np

RATE = 48000
ROOT = Path(__file__).resolve().parents[1] / "builtin-ambience"


def measure(file):
    raw = subprocess.check_output([
        "ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-i", str(file),
        "-ar", str(RATE), "-ac", "2", "-f", "f32le", "-"
    ])
    frames = np.frombuffer(raw, dtype="<f4").reshape(-1, 2)
    if len(frames) < RATE or not np.isfinite(frames).all():
        raise ValueError("invalid PCM")
    left, right = np.mean(frames.astype(float)**2, axis=0)
    if min(left, right) <= 0:
        raise ValueError("silent channel")
    delta = 10 * np.log10(right / left)
    power = np.zeros(RATE // 2 + 1)
    window = np.hanning(RATE)[:, None]
    for start in range(0, len(frames) - RATE + 1, RATE):
        spectrum = np.fft.rfft(frames[start:start + RATE] * window, axis=0)
        power += np.sum(np.abs(spectrum)**2, axis=1)
    if not power.sum():
        raise ValueError("silent clip")
    peak = power[5000:20001].argmax() + 5000
    return delta, peak, power[peak - 1:peak + 2].sum() / power.sum()


if __name__ == "__main__":
    bad = []
    for item in json.loads((ROOT / "manifest.json").read_text(encoding="utf8")):
        name = item["file"]
        delta, peak, ratio = measure(ROOT / name)
        print(f"{name:20} R-L {delta:+6.2f} dB   HF peak {peak:5} Hz   narrow share {ratio:.4%}")
        if abs(delta) > 12 or ratio >= .25:
            bad.append(name)
    if bad:
        raise SystemExit("Review before audition or release: " + ", ".join(bad))
