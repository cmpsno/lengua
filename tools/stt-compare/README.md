# M0 STT comparison harness

Runs the accent-validation milestone from the spec (§3, M0): real grandma
audio in, candidate STT providers compared, comparison note out.

## Setup (one time)

```bash
python3 -m venv tools/stt-compare/.venv
tools/stt-compare/.venv/bin/pip install -r tools/stt-compare/requirements.txt
```

The `local` provider downloads its whisper model on first run (~500 MB for
`small`); override with `LENGUA_WHISPER_MODEL=base` (smaller/faster) or
`medium` (slower/better).

Optional providers need their own free-tier keys:

- `groq` — `GROQ_API_KEY` (free tier, whisper-large-v3-turbo)
- more providers later: add a class in `compare.py` and register it in `PROVIDERS`

## Run

1. Drop grandma's voice messages (WhatsApp downloads, `.ogg` is fine) into
   `samples/` — named e.g. `grandma-001.ogg`. Audio is gitignored, never
   committed. Record only with her consent.
2. Put the human transcripts in `samples/grandma.real.jsonl`
   (also gitignored — see `grandma.real.jsonl.example` for the format).
3. Run:
   ```bash
   python3 tools/stt-compare/compare.py --providers local,groq
   ```
4. Read `tools/stt-compare/report.md` — mean WER per provider plus a pick.

No ground truth yet? The harness still runs and prints hypotheses, it just
can't score — useful for a first look before transcribing.

## Naming convention

- `grandma-*.ogg` → transcribed with `language="es"` (Grandma mode)
- `me-*.ogg` → auto-detect (Me mode is Spanglish code-switching)

## Notes

- WER normalizes case, accents, and punctuation before scoring, so
  `¿Cómo tú 'tá?` vs `como tu ta` is not penalized for orthography.
- The `stub` provider exists only to test the plumbing.
