"""On-device neural speech for the Second Brain (Kokoro, Apache-2.0).

Line protocol, one JSON object per line:
  stdin : {"text": "...", "voice": "af_heart", "speed": 1.0, "out": "/tmp/x.wav"}
  stdout: {"ok": true} or {"ok": false, "error": "..."}
The first stdout line is {"ready": true, "voices": [...]}.
"""
import json
import os
import sys

import numpy as np

# Keep the protocol stream clean: libraries that print go to stderr instead.
protocol = os.fdopen(os.dup(sys.stdout.fileno()), "w", buffering=1)
sys.stdout = sys.stderr

import soundfile as sf  # noqa: E402
from kokoro_onnx import Kokoro  # noqa: E402


def send(obj):
    protocol.write(json.dumps(obj) + "\n")
    protocol.flush()


def level(samples, target=0.82, ceiling=0.97):
    """Brings the clip up to a consistent speaking level.

    Kokoro leaves roughly 6 dB of headroom, which is quiet on laptop speakers and across
    a room. Scale each clip so its loudest moment sits near the ceiling, but never boost
    by more than 3x (so a near-silent clip stays quiet rather than turning into noise),
    then clip anything that still pokes through.
    """
    peak = float(np.max(np.abs(samples))) if len(samples) else 0.0
    if peak <= 1e-4:
        return samples
    gain = min(target / peak, 3.0)
    return np.clip(samples * gain, -ceiling, ceiling)


def main():
    model, voices = sys.argv[1], sys.argv[2]
    kokoro = Kokoro(model, voices)
    send({"ready": True, "voices": sorted(kokoro.get_voices())})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            voice = req.get("voice") or "af_heart"
            lang = "en-gb" if voice.startswith("b") else "en-us"
            samples, rate = kokoro.create(req["text"], voice=voice, speed=float(req.get("speed", 1.0)), lang=lang)
            sf.write(req["out"], level(samples), rate, format="WAV", subtype="PCM_16")
            send({"ok": True})
        except Exception as e:  # report and keep serving
            send({"ok": False, "error": str(e)})


if __name__ == "__main__":
    main()
