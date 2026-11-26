# Grandma corpus — real messages

Transcripts of real messages from abuela, for the Lengua M0 accent-validation
corpus and for dialect notes. Audio files (when available) live in this
folder, gitignored. Text transcripts are kept here so the dialect patterns
survive even when only the text is shared.

Consent: she consented to her audio/messages being used for this project
(confirmed 2026-10-12).

## 2026-11-26 — WhatsApp, pasted as text (audio not yet received)

> OK ay mi niño, por eso que ya está muy viejito y seguro la depresión se lo
> llevó porque tú sabes que se separó de todos sus a su gente pero dale
> gracias a Dios porque tú tú pudiste estar con él ahí pues ya tú sabes mi
> hijo, cuídate me mucho ahí cualquier cosa tú me me escribes o me llamas que
> yo siempre estoy para ti ya tú sabes que Dios te me bendiga

Context: comforting Isaiah about Jojo (14, euthanized Nov 16, 2026 — Isaiah
held him as he passed).

English gist: "Oh my child, that's why he was already very old, and surely
depression took him, because you know he separated from all his people — but
thank God you were able to be there with him. You know, my son, take good
care of yourself there; anything at all, write me or call me, I'm always here
for you. God bless you."

Cibao / Dominican markers:
- "ay mi niño" — affectionate vocative
- "por eso que" — Dominican discourse marker
- "dale gracias a Dios" / "Dios te me bendiga" — religious framing, double
  clitic ("te me")
- "cuídate me mucho" — pleonastic "me" (ethical dative)
- "ya tú sabes" — discourse marker (x2)
- repeated words ("tú tú", "me me") — spoken disfluency, natural fast speech

## 2026-11-26 — Tío sessions (Voice Memos .m4a, ~13 + ~12 min)

Parsed with local faster-whisper small. Both recordings are mostly room audio
with media playing — thin yield, and the transcripts carry loop artifacts
(repeated "no, no, no…", "¡suscríbete!" x25). Full machine transcripts:
`samples/tio-001.transcript.txt` (218 words), `samples/tio-002.transcript.txt`
(99 words). Both gitignored.

- tio-002 is mostly a radio ad (St. Jude-style spot: "las familias nunca
  reciben una factura por tratamiento, transporte, hospedaje…") — NOT family
  speech, excluded from the dialect corpus.
- tio-001 has genuine tío speech, far-field and unclear in places. Usable
  fragments (machine transcript, unverified):
  - "por eso que vamos a usar…" — "por eso que" marker again
  - "tú sabes, lo único que meten puente, la música americana meten puente"
    — "tú sabes" marker; talking music, bridges ("puente")
  - "te doy un plato de salmón con vegetales y papa, ¿verdad?" — "¿verdad?"
    tag question
  - "y eso es lo que yo hace" — vernacular conjugation (yo hace, not hago)
  - "¿cuál es el este que utiliza vosotros?" — "vosotros" is odd for
    Dominican speech; likely a misrecognition, needs his check
  - "¡Lucave!" (x5) — unclear, possibly a name/call, needs his check
- Uncertain words needing his ear (not ground truth yet): "empichado",
  "majúre", "pagía", "guamalde", "guangui", "sabrilo", "comathega".
  No `*.real.jsonl` ground truth written until he confirms these — scoring
  the recognizer against its own output would be circular.
- Training note: no model fine-tuning is viable on this data (25 min of
  room noise, ~300 words). The adaptation loop is: clean corpus →
  human-verified ground truth → WER scoring in the harness → prompt/eval
  material for the tool. Next recording needs the mic close and TV/radio
  off, or the corpus stays thin no matter the model.

## 2026-11-26 — Estimated ground truth + first WER (provisional)

User asked to estimate from context and keep working. `samples/tio.real.jsonl`
now holds estimated transcripts (not human-verified — see confidence below).
Scored the stored local-whisper hypotheses against them with the harness's
own WER, no re-transcription: **mean WER 0.654** (tio-001: 0.470, tio-002:
1.255). Treat as a provisional baseline only.

- tio-001 WER 0.470 (20 subs, 3 dels, 55 inss / 166 words): the recognizer
  got the gist of the real speech, but 55 insertions are loop artifacts
  ("no, no, no…" x12, "un, un, un…" x9, "¡Lucave!" x5) that the estimate
  removed.
- tio-002 WER 1.255 (10 subs, 2 dels, 52 inss / 51 words): the ad words are
  mostly right, but "¡Suscríbete!" x25 alone is 52 insertions. Included as a
  broadcast-Spanish control, not family speech.

Estimates made from context (confidence in parens):
- "el mayor" (major key) for "el majíre", "pegaba mucho" for "pagía mucho"
  (high — coherent music talk)
- "después de un metro, un puente", "el puente es un preludio" for "preenjo"
  (medium — fits the bridge/meter talk)
- "te preparo eso", "algo como de sabroso" for "sabrilo", "cuando tú le
  echas sal, cuando tú lo pruebas ahí" for "le salió / lo traba" (medium —
  fits the food/serving context)
- "una conga en un coro" for "un comathega, en un cono" (low — instrument
  is a guess)
- "¡Lucía, ven!" for "¡Lucave!" (low — possibly a name being called)
- "que es tan especial" for "empichado" (low — generic adjective placeholder)
- "el guaguancó" for "guamalde / guangui" (low — second word dropped)
- "este que utilizan ustedes" for "este que utiliza vosotros" (medium —
  "vosotros" is unlikely in Dominican speech)
- tio-002 ad text reconstructed from the known St. Jude Spanish spot
  (medium — "stjude.org" for "sergio.org" is near-certain; the rest is the
  standard ad copy)

If he later corrects any estimate, re-score with the same script
(`/tmp/score_estimates.py` — rerun after editing `tio.real.jsonl`).

## 2026-11-26 — follow-up, pasted as text (audio not yet received)

> Qué estoy haciendo, gracias mi amor por este mensaje tan lindo que me
> mandaste, me alegro que todo lo que yo te digo, tú lo entienda, ve que
> conseguirte paz y así la va a seguir consiguiendo, sólo tiene que agarrarte
> de Dios y dale gracias a Dios por todo por todo ya tú sabes mi niño querido
> cuídate mucho ahí te quiero mucho

Context: same day, follow-up to the message above — thanking Isaiah for the
beautiful message he sent her, and encouraging him that holding onto God and
thanking God for everything will keep bringing him peace. Opening sounds
clipped ("Qué estoy haciendo" trails off mid-thought).

English gist: "Thank you, my love, for such a beautiful message you sent me.
I'm glad that everything I tell you, you understand it — see, you're finding
peace for yourself and you'll keep finding it, you just have to hold onto God
and thank God for everything, everything. You know, my dear child, take good
care of yourself there, I love you very much."

Cibao / Dominican markers:
- "gracias mi amor" / "mi niño querido" — affectionate vocatives
- "tú lo entienda" — subjunctive where standard would use indicative
  "entiendes", common in Dominican speech
- "ve que" — discourse marker ("see, …")
- "agarrarte de Dios" / "dale gracias a Dios por todo por todo" — religious
  framing, repeated "por todo" for emphasis
- "ya tú sabes" — discourse marker
- clipped opening and run-on flow — spoken disfluency, natural fast speech
