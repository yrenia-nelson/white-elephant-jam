"""Speak each line with Kokoro-82M (Apache-2.0 weights) into a WAV. Used by render-narration.mjs.

stdin: {"model_dir": ..., "voice": ..., "speed": ..., "lang": ..., "lines": [{"text": ..., "out": ...}]}
"""
import json
import sys
import wave

import numpy as np
from kokoro_onnx import Kokoro

job = json.load(sys.stdin)
d = job["model_dir"]
k = Kokoro(f"{d}/kokoro-v1.0.int8.onnx", f"{d}/voices-v1.0.bin")
for line in job["lines"]:
    samples, rate = k.create(line["text"], voice=job["voice"], speed=job["speed"], lang=job["lang"])
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(line["out"], "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    print(line["out"], f"{len(samples) / rate:.2f}s", file=sys.stderr)
