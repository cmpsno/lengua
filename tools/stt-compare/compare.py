#!/usr/bin/env python3
"""M0 accent-validation harness for Lengua (see lengua-spec.md §3, M0).

Drops real grandma/Spanglish audio into samples/, runs candidate STT
providers over it, and compares word error rate (WER) against human
ground-truth transcripts. Output: report.md with a per-mode pick.

Usage:
    python3 tools/stt-compare/compare.py [--providers local,groq,stub]
                                         [--samples-dir samples]
                                         [--out tools/stt-compare/report.md]

Ground truth lives in samples/*.real.jsonl (gitignored; never committed):
    {"file": "grandma-001.ogg", "transcript": "ay mi'jo, ¿cómo tú 'tá?"}

Providers:
    local  faster-whisper on this machine (free, no key; downloads the
           model on first run). The baseline that always works.
    groq   Groq Whisper API (whisper-large-v3-turbo, free tier). Needs
           GROQ_API_KEY in the environment.
    stub   Returns a canned hypothesis; plumbing check only.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
import urllib.request
from pathlib import Path

AUDIO_EXTS = {".ogg", ".mp3", ".m4a", ".wav", ".flac", ".opus", ".webm"}
REPO_ROOT = Path(__file__).resolve().parents[2]


# ---------------------------------------------------------------- normalization

def normalize(text: str) -> str:
    """Lowercase, strip accents/punctuation, collapse whitespace.

    Apostrophes are deleted (not turned into spaces): in Cibao
    transcription they mark elision inside a word ("mi'jo" == "mijo"),
    not a word boundary.
    """
    text = unicodedata.normalize("NFD", text.lower())
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    text = text.replace("'", "").replace("’", "")
    text = re.sub(r"[^a-z0-9ñ ]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


# ---------------------------------------------------------------- WER

def _levenshtein(ref: list[str], hyp: list[str]) -> tuple[int, int, int]:
    """Return (substitutions, deletions, insertions)."""
    n, m = len(ref), len(hyp)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        dp[i][0] = i
    for j in range(m + 1):
        dp[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            dp[i][j] = min(
                dp[i - 1][j] + 1,        # deletion
                dp[i][j - 1] + 1,        # insertion
                dp[i - 1][j - 1] + cost,  # substitution / match
            )
    # backtrack for op counts
    i, j = n, m
    subs = dels = inss = 0
    while i > 0 or j > 0:
        if i > 0 and j > 0 and ref[i - 1] == hyp[j - 1]:
            i, j = i - 1, j - 1
        elif i > 0 and j > 0 and dp[i][j] == dp[i - 1][j - 1] + 1:
            subs += 1
            i, j = i - 1, j - 1
        elif i > 0 and dp[i][j] == dp[i - 1][j] + 1:
            dels += 1
            i -= 1
        else:
            inss += 1
            j -= 1
    return subs, dels, inss


def wer(reference: str, hypothesis: str) -> dict:
    r = normalize(reference).split()
    h = normalize(hypothesis).split()
    if not r:
        return {"wer": None, "subs": 0, "dels": 0, "inss": 0, "n": 0}
    subs, dels, inss = _levenshtein(r, h)
    return {
        "wer": (subs + dels + inss) / len(r),
        "subs": subs, "dels": dels, "inss": inss, "n": len(r),
    }


# ---------------------------------------------------------------- audio

def to_wav(src: Path, dst: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src),
         "-ar", "16000", "-ac", "1", str(dst)],
        check=True,
    )


def discover_audio(samples_dir: Path) -> list[Path]:
    return sorted(
        p for p in samples_dir.iterdir()
        if p.is_file() and p.suffix.lower() in AUDIO_EXTS
    )


def load_ground_truth(samples_dir: Path) -> dict[str, str]:
    """Read every samples/*.real.jsonl -> {filename: transcript}."""
    truth: dict[str, str] = {}
    for jf in sorted(samples_dir.glob("*.real.jsonl")):
        for line in jf.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            truth[row["file"]] = row["transcript"]
    return truth


# ---------------------------------------------------------------- providers

class Provider:
    name = "base"

    def transcribe(self, wav_path: Path, language: str | None) -> str:
        raise NotImplementedError


class StubProvider(Provider):
    """Plumbing check: returns a fixed hypothesis."""
    name = "stub"
    hypothesis = "ay mijo como tu ta"

    def transcribe(self, wav_path: Path, language: str | None) -> str:
        return self.hypothesis


class LocalWhisperProvider(Provider):
    """faster-whisper on this machine. Free, no key, CPU-friendly."""
    name = "local"
    model_size = os.environ.get("LENGUA_WHISPER_MODEL", "small")

    def __init__(self) -> None:
        try:
            from faster_whisper import WhisperModel
        except ImportError as e:
            raise SystemExit(
                "faster-whisper not installed: pip install -r "
                "tools/stt-compare/requirements.txt"
            ) from e
        self.model = WhisperModel(self.model_size, device="cpu",
                                  compute_type="int8")

    def transcribe(self, wav_path: Path, language: str | None) -> str:
        segments, _ = self.model.transcribe(
            _load_wav_array(wav_path), language=language or "es")
        return " ".join(s.text.strip() for s in segments).strip()


def _load_wav_array(wav_path: Path):
    """Decode a 16 kHz mono wav (ffmpeg output) with the stdlib wave module.

    faster-whisper's own decode path goes through PyAV, whose `av.open`
    dropped the `metadata_errors` kwarg in av 19 while older av has no
    wheel for this box — so bypass it entirely. Input is already 16 kHz
    mono s16le by the time it gets here (see to_wav()).
    """
    import wave

    import numpy as np

    with wave.open(str(wav_path), "rb") as wf:
        if wf.getframerate() != 16000 or wf.getnchannels() != 1:
            raise ValueError(
                f"{wav_path}: expected 16 kHz mono wav, got "
                f"{wf.getframerate()} Hz / {wf.getnchannels()} ch")
        frames = wf.readframes(wf.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


class GroqProvider(Provider):
    """Groq Whisper API (whisper-large-v3-turbo). Needs GROQ_API_KEY."""
    name = "groq"
    endpoint = "https://api.groq.com/openai/v1/audio/transcriptions"

    def __init__(self) -> None:
        self.key = os.environ.get("GROQ_API_KEY")
        if not self.key:
            raise SystemExit("GROQ_API_KEY not set in the environment")

    def transcribe(self, wav_path: Path, language: str | None) -> str:
        boundary = "----lengua-form-boundary"
        fields = {
            "model": "whisper-large-v3-turbo",
            "response_format": "json",
        }
        if language:
            fields["language"] = language
        body = b""
        for k, v in fields.items():
            body += (f"--{boundary}\r\n"
                     f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
                     f"{v}\r\n").encode()
        data = wav_path.read_bytes()
        body += (f"--{boundary}\r\n"
                 'Content-Disposition: form-data; name="file"; '
                 f'filename="{wav_path.name}"\r\n'
                 "Content-Type: audio/wav\r\n\r\n").encode()
        body += data + f"\r\n--{boundary}--\r\n".encode()
        req = urllib.request.Request(
            self.endpoint, data=body,
            headers={"Authorization": f"Bearer {self.key}",
                     "Content-Type": f"multipart/form-data; boundary={boundary}"},
        )
        with urllib.request.urlopen(req, timeout=120) as resp:
            return json.loads(resp.read().decode())["text"]


PROVIDERS: dict[str, type[Provider]] = {
    "stub": StubProvider,
    "local": LocalWhisperProvider,
    "groq": GroqProvider,
}


def language_for(path: Path) -> str | None:
    """Grandma mode = es; Me mode (Spanglish code-switch) = auto."""
    return None if path.name.startswith("me-") else "es"


# ---------------------------------------------------------------- report

def run(samples_dir: Path, provider_names: list[str]) -> dict:
    audios = discover_audio(samples_dir)
    truth = load_ground_truth(samples_dir)
    if not audios:
        raise SystemExit(f"no audio found in {samples_dir}")
    results: dict = {"providers": {}, "files": [a.name for a in audios]}
    with tempfile.TemporaryDirectory(prefix="lengua-stt-") as tmp:
        for pname in provider_names:
            if pname not in PROVIDERS:
                raise SystemExit(f"unknown provider {pname!r} "
                                 f"(choose from {sorted(PROVIDERS)})")
            provider = PROVIDERS[pname]()
            per_file, tot_err, tot_n = [], 0, 0
            for audio in audios:
                wav = Path(tmp) / f"{audio.stem}.wav"
                to_wav(audio, wav)
                hyp = provider.transcribe(wav, language_for(audio))
                ref = truth.get(audio.name)
                entry = {"file": audio.name, "hypothesis": hyp}
                if ref is None:
                    entry["wer"] = None
                    entry["note"] = "no ground truth in *.real.jsonl"
                else:
                    w = wer(ref, hyp)
                    entry.update({"reference": ref, **w})
                    if w["wer"] is not None:
                        tot_err += w["subs"] + w["dels"] + w["inss"]
                        tot_n += w["n"]
                per_file.append(entry)
            results["providers"][pname] = {
                "files": per_file,
                "mean_wer": (tot_err / tot_n) if tot_n else None,
                "scored_files": sum(1 for e in per_file if e["wer"] is not None),
            }
    return results


def write_report(results: dict, out: Path) -> None:
    lines = ["# M0 STT comparison", ""]
    lines.append(f"Files evaluated: {len(results['files'])}")
    lines.append("")
    lines.append("| provider | scored files | mean WER |")
    lines.append("|---|---|---|")
    ranked = sorted(
        results["providers"].items(),
        key=lambda kv: (kv[1]["mean_wer"] is None, kv[1]["mean_wer"] or 0),
    )
    for name, p in ranked:
        mean = f"{p['mean_wer']:.3f}" if p["mean_wer"] is not None else "n/a"
        lines.append(f"| {name} | {p['scored_files']} | {mean} |")
    lines.append("")
    pick = next((n for n, p in ranked if p["mean_wer"] is not None), None)
    if pick:
        lines.append(f"**Pick:** `{pick}` (lowest mean WER).")
    else:
        lines.append("**Pick:** none — no provider had ground truth to score "
                     "against. Add transcripts to `samples/*.real.jsonl`.")
    lines.append("")
    lines.append("## Per-file detail")
    lines.append("")
    for name, p in results["providers"].items():
        lines.append(f"### {name}")
        lines.append("")
        for e in p["files"]:
            wer_s = f"{e['wer']:.3f}" if e["wer"] is not None else "n/a"
            lines.append(f"- `{e['file']}` — WER {wer_s}")
            lines.append(f"  - hyp: {e['hypothesis']}")
            if e.get("reference"):
                lines.append(f"  - ref: {e['reference']}")
        lines.append("")
    out.write_text("\n".join(lines), encoding="utf-8")
    (out.parent / "report.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Lengua M0 STT comparison harness")
    ap.add_argument("--providers", default="local",
                    help="comma-separated: local,groq,stub (default: local)")
    ap.add_argument("--samples-dir", default=str(REPO_ROOT / "samples"))
    ap.add_argument("--out",
                    default=str(REPO_ROOT / "tools/stt-compare/report.md"))
    args = ap.parse_args(argv)
    results = run(Path(args.samples_dir),
                  [p.strip() for p in args.providers.split(",") if p.strip()])
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    write_report(results, out)
    for name, p in results["providers"].items():
        mean = f"{p['mean_wer']:.3f}" if p["mean_wer"] is not None else "n/a"
        print(f"{name}: mean WER {mean} over {p['scored_files']} scored files")
    print(f"report -> {out}")


if __name__ == "__main__":
    main()
