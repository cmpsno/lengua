#!/usr/bin/env python3
"""Persistent faster-whisper daemon for the lengua backend (Task 6).

The Node LocalSttAdapter spawns this once per server process; the model
loads once and every turn is transcribed on demand. JSON lines on stdin,
JSON lines on stdout:

  request:  {"id": "u1", "pcm_b64": "<base64 s16le mono 16kHz>", "language": "es" | null}
  response: {"id": "u1", "text": "...", "language": "es", "confidence": 0.87}
  error:    {"id": "u1", "error": "..."}

On startup, after the model loads, it prints {"ready": true, "model": "small"}.

Audio arrives as a raw PCM array (never a file path), so faster-whisper never
touches PyAV here — and nothing is stored: each request is transcribed
in-memory and forgotten.

Run it via the Node adapter, which sets HF_HUB_OFFLINE=1 and unsets
NO_PROXY/no_proxy (the runtime's NO_PROXY contains IPv6 literals that break
huggingface_hub's HTTP client when it checks for the model).
"""

from __future__ import annotations

import base64
import json
import math
import os
import sys

import numpy as np
from faster_whisper import WhisperModel


def main() -> None:
    model_size = os.environ.get("LENGUA_WHISPER_MODEL", "small")
    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    print(json.dumps({"ready": True, "model": model_size}), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            pcm = np.frombuffer(
                base64.b64decode(req["pcm_b64"]), dtype=np.int16
            ).astype(np.float32) / 32768.0
            language = req.get("language") or None
            segments, info = model.transcribe(
                pcm,
                language=language,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 300},
            )
            seg_list = list(segments)
            text = " ".join(s.text.strip() for s in seg_list).strip()
            if seg_list:
                mean_logprob = sum(s.avg_logprob for s in seg_list) / len(seg_list)
                confidence = max(0.0, min(1.0, math.exp(mean_logprob)))
            else:
                confidence = 0.0
            print(json.dumps({
                "id": req_id,
                "text": text,
                "language": info.language,
                "duration": info.duration,
                "confidence": confidence,
            }), flush=True)
        except Exception as exc:  # noqa: BLE001 - report anything, keep serving
            print(json.dumps({"id": req_id, "error": str(exc)}), flush=True)


if __name__ == "__main__":
    main()
