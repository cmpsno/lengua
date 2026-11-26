# Lengua — dialect prompt pack (from real family speech)

Built 2026-11-26 from the verified corpus in `samples/grandma-corpus.md`
and the provisional tio estimates in `samples/tio.real.jsonl`.
Status: **wired in 2026-11-26** — the §4 block is now in `SYSTEM_CONTEXT`
(`backend/src/llm/prompts.ts`); 43 tests green after the edit. Live eval
(§3, 6 cases vs Groq) still to run — the research run that wired it in
could not reach Groq (network blocked in background preparation), so run
the 6 CLI cases from the main agent before calling the loop verified.

## Rules for using this pack

- **Verified** = grandma's own messages, pasted as text by Isaiah on
  2026-11-26. Use freely as few-shot examples.
- **Provisional** = tio-001 estimates Isaiah authorized ("estimate what was
  said based on context and keep working", 2026-11-26). Usable as examples
  only where marked high/medium confidence. Re-score if he corrects a word.
- **Excluded** = never feed to the LLM as family speech: tio-002 (radio ad),
  recognizer loop artifacts ("no, no, no…", "¡suscríbete!" x25), and the
  uncertain words still needing his ear: "empichado", "majúre", "guamalde",
  "guangui", "sabrilo", "comathega", "¡Lucave!".

## 1. Verified examples — grandma (Nov 26, 2026)

Her register to him is affectionate, not formal — these examples teach the
LLM how *she* talks (translate/openers). Suggestions *back* to her stay
formal usted, per spec.

### 1a. Comforting him about Jojo

> OK ay mi niño, por eso que ya está muy viejito y seguro la depresión se
> lo llevó porque tú sabes que se separó de todos sus a su gente pero dale
> gracias a Dios porque tú tú pudiste estar con él ahí pues ya tú sabes mi
> hijo, cuídate me mucho ahí cualquier cosa tú me me escribes o me llamas
> que yo siempre estoy para ti ya tú sabes que Dios te me bendiga

Gist: Jojo was already very old, depression took him, he pulled away from
everyone — but thank God Isaiah was with him at the end; she is always
there for him.

Markers: "ay mi niño"; "por eso que"; "tú sabes" (x2); "dale gracias a
Dios" / "Dios te me bendiga" (religious framing, double clitic "te me");
"cuídate me mucho" (pleonastic "me"); repeated words ("tú tú", "me me") —
spoken disfluency, fast speech.

### 1b. Thanking him for his message, same day

> Qué estoy haciendo, gracias mi amor por este mensaje tan lindo que me
> mandaste, me alegro que todo lo que yo te digo, tú lo entienda, ve que
> conseguirte paz y así la va a seguir consiguiendo, sólo tiene que
> agarrarte de Dios y dale gracias a Dios por todo por todo ya tú sabes mi
> niño querido cuídate mucho ahí te quiero mucho

Gist: thank you for the beautiful message; glad he understands what she
tells him; he is finding peace and will keep finding it if he holds onto
God and thanks God for everything.

Markers: "gracias mi amor" / "mi niño querido"; "tú lo entienda" —
subjunctive where standard Spanish would use indicative "entiendes",
common in Dominican speech (do NOT "correct" this in her speech);
"ve que" (discourse marker, "see, …"); "agarrarte de Dios" / "dale
gracias a Dios por todo por todo" (repeated "por todo" for emphasis);
"ya tú sabes"; clipped opening, run-on flow.

## 2. Provisional examples — tío (tio-001, ~13 min, far-field)

High/medium confidence estimates only. Low-confidence guesses
("una conga en un coro", "¡Lucía, ven!", "que es tan especial") are
left out until he confirms them.

- "por eso que vamos a usar el mayor porque pegaba mucho" — "por eso
  que" again; music talk (major key, rhythm).
- "tú sabes, lo único que meten puente, la música americana meten
  puente, es el guaguancó y unos cuantos puentes" — "tú sabes"; bridges
  ("puente") in music.
- "te doy un plato de salmón con vegetales y papa, ¿verdad?" — "¿verdad?"
  tag question; food/serving talk.
- "y eso es lo que yo hace" — vernacular conjugation (yo hace, not hago);
  do NOT "correct" family speech to textbook forms when translating.

## 3. Eval cases (check the LLM against these before calling it better)

1. **Translate:** "tú lo entienda" → must render as "you understand it"
   (subjunctive as spoken), not flag it as an error.
2. **Translate:** "cuídate me mucho" → "take good care of yourself";
   the extra "me" is pleonastic, not a mistake to carry into English.
3. **Openers** after 1a (Jojo comfort): must acknowledge the loss / her
   comfort first — e.g. question back about Jojo, or sharing how he feels —
   not generic small talk.
4. **Openers** after 1b (peace / God framing): must stay in her frame
   (faith, peace) rather than pivoting to a new topic.
5. **Review (already live-verified 2026-11-26):** "Yo quiero" → "Quisiera"
   with a respectful-tone note. Must keep passing after any prompt change.
6. **Stuck:** partial "how do you say I miss him" in the Jojo context →
   top candidate should be "lo extraño" / "me hace falta", Dominican-natural,
   formal-register-safe.

## 4. Wiring (done 2026-11-26 — see status note at top)

The §4 block below is now appended to `SYSTEM_CONTEXT` in
`backend/src/llm/prompts.ts` (commit pending, local only — push needs a
fresh PAT, same as the Task 6/7 commits). 43 tests green after the edit.

Eval to run live (Groq, `LENGUA_LLM_PROVIDER=groq`, from `backend/`):
```
npm run cli -- translate --text "me alegro que todo lo que yo te digo, tú lo entienda"
npm run cli -- translate --text "cuídate me mucho ahí, te quiero mucho"
npm run cli -- openers --es "OK ay mi niño, por eso que ya está muy viejito y seguro la depresión se lo llevó porque tú sabes que se separó de todos sus a su gente pero dale gracias a Dios porque tú tú pudiste estar con él ahí" --en "Jojo was already very old, depression took him, he pulled away from everyone, but thank God you were there with him at the end"
npm run cli -- openers --es "Qué estoy haciendo, gracias mi amor por este mensaje tan lindo que me mandaste, me alegro que todo lo que yo te digo, tú lo entienda, ve que conseguirte paz y así la va a seguir consiguiendo, sólo tiene que agarrarte de Dios y dale gracias a Dios por todo por todo" --en "Thank you for the beautiful message; glad you understand what I tell you; you are finding peace and will keep finding it if you hold onto God and thank God for everything"
npm run cli -- review --text "Yo quiero decirle que estoy bien"
npm run cli -- stuck --partial "how do you say I miss him" --es "OK ay mi niño, por eso que ya está muy viejito y seguro la depresión se lo llevó"
```
Then note pass/fail per case (§3) here. Baseline before this pack: live Groq verified 2026-11-26 (all 4 functions returning real output; review corrected "Yo quiero" → "Quisiera"). Provisional STT baseline: mean WER 0.65 (tio-001 0.47, tio-002 1.26, scored against estimates, not verified truth).

The block now live in `SYSTEM_CONTEXT` (exact text, for reference):
```
- How she actually talks (real messages, Nov 26 2026): "por eso que",
  "tú sabes", "ya tú sabes", "ve que", "¿verdad?" as tag questions,
  "dale gracias a Dios" / "agarrarte de Dios", affectionate "ay mi niño" /
  "mi niño querido" / "gracias mi amor". She uses subjunctive where
  standard Spanish uses indicative ("tú lo entienda") and pleonastic
  "me" ("cuídate me mucho") — these are her speech, not errors.
- How he (tío) talks: "por eso que", "tú sabes", vernacular "yo hace".
- Do NOT "correct" family speech to textbook Spanish when translating
  or suggesting openers. Correct only the user's own turns, in review.
```

## 5. What still needs his ear / his audio

- The uncertain words (§Rules) — his correction re-scores the WER and
  may promote low-confidence fragments into §2.
- Next recording: mic close, TV/radio off (tio-001/002 were mostly room
  audio; tio-002 was a radio ad). WhatsApp voice notes (.ogg) or Voice
  Memos (.m4a) both parse — drop them in this chat and they go into the
  corpus the same way.
