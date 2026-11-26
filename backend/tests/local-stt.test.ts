import { describe, expect, it } from "vitest";
import { LocalSttAdapter, rms16, UtteranceBuffer } from "../src/stt/local";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 10 ms of PCM at 16 kHz at a constant amplitude (0..1). */
function tone(amplitude: number, ms = 10): Int16Array {
  const n = Math.round((16 * ms) / 1);
  const out = new Int16Array(n);
  out.fill(Math.round(amplitude * 32767));
  return out;
}

describe("rms16", () => {
  it("silence is 0, full-scale constant is ~1", () => {
    expect(rms16(new Int16Array(160))).toBe(0);
    expect(rms16(tone(1))).toBeCloseTo(1, 1);
    expect(rms16(tone(0.5))).toBeCloseTo(0.5, 1);
  });
});

describe("UtteranceBuffer", () => {
  const opts = {
    silenceMs: 100,
    speechThreshold: 0.02,
    minUtteranceMs: 0,
    maxUtteranceMs: 30000,
    sampleRate: 16000,
  };

  it("finalizes after silence follows speech", () => {
    const seen: Int16Array[] = [];
    const b = new UtteranceBuffer(opts, (pcm) => seen.push(pcm));
    let t = 0;
    b.push(tone(0.5, 100), t); // 100 ms of speech
    for (let i = 0; i < 12; i++) {
      t += 10;
      b.push(tone(0, 10), t); // silence
    }
    expect(seen).toHaveLength(1);
    expect(seen[0].length).toBeGreaterThanOrEqual(1600); // speech + trailing silence
  });

  it("discards buffers shorter than minUtteranceMs", () => {
    const seen: Int16Array[] = [];
    const b = new UtteranceBuffer({ ...opts, minUtteranceMs: 500 }, (pcm) => seen.push(pcm));
    let t = 0;
    b.push(tone(0.5, 100), t);
    for (let i = 0; i < 12; i++) {
      t += 10;
      b.push(tone(0, 10), t);
    }
    expect(seen).toHaveLength(0);
  });

  it("force-finalizes at maxUtteranceMs even while speaking", () => {
    const seen: Int16Array[] = [];
    const b = new UtteranceBuffer({ ...opts, maxUtteranceMs: 200 }, (pcm) => seen.push(pcm));
    let t = 0;
    for (let i = 0; i < 25; i++) {
      t += 10;
      b.push(tone(0.5, 10), t);
    }
    expect(seen).toHaveLength(1);
    expect(seen[0].length).toBe(3200); // 200 ms @ 16 kHz
  });

  it("pure silence never finalizes", () => {
    const seen: Int16Array[] = [];
    const b = new UtteranceBuffer(opts, (pcm) => seen.push(pcm));
    let t = 0;
    for (let i = 0; i < 50; i++) {
      t += 10;
      b.push(tone(0, 10), t);
    }
    expect(seen).toHaveLength(0);
  });
});

describe("LocalSttAdapter (stub transcriber)", () => {
  /** Speech then a continuing silence stream, as the mic worklet sends. */
  async function speak(a: LocalSttAdapter, silenceRounds = 8) {
    a.sendAudio(tone(0.5, 100).buffer as ArrayBuffer);
    for (let i = 0; i < silenceRounds; i++) {
      await sleep(25);
      a.sendAudio(tone(0, 10).buffer as ArrayBuffer);
    }
  }

  it("emits final + end-of-speech per utterance", async () => {
    const a = new LocalSttAdapter({
      silenceMs: 50,
      minUtteranceMs: 0,
      transcribe: async () => ({ text: "hola abuela", confidence: 0.9 }),
    });
    const seen: string[] = [];
    a.onFinal((t, m) => seen.push(`final:${t}:${m?.confidence}`));
    a.onEndOfSpeech(() => seen.push("end"));
    a.start({ mode: "grandma", languageHint: "es-DO" });
    await speak(a);
    await sleep(200);
    expect(seen).toEqual(["final:hola abuela:0.9", "end"]);
    a.stop();
  });

  it("empty transcript still ends the turn", async () => {
    const a = new LocalSttAdapter({
      silenceMs: 50,
      minUtteranceMs: 0,
      transcribe: async () => ({ text: "   " }),
    });
    const seen: string[] = [];
    a.onFinal(() => seen.push("final"));
    a.onEndOfSpeech(() => seen.push("end"));
    a.start({ mode: "me", languageHint: "es-DO,en-US" });
    await speak(a);
    await sleep(200);
    expect(seen).toEqual(["end"]);
    a.stop();
  });

  it("transcribe failure reports onError and still ends the turn", async () => {
    const a = new LocalSttAdapter({
      silenceMs: 50,
      minUtteranceMs: 0,
      transcribe: async () => {
        throw new Error("daemon down");
      },
    });
    const seen: string[] = [];
    a.onError((e) => seen.push(`error:${e.message}`));
    a.onEndOfSpeech(() => seen.push("end"));
    a.start({ mode: "grandma", languageHint: "es-DO" });
    await speak(a);
    await sleep(200);
    expect(seen).toEqual(["error:daemon down", "end"]);
    a.stop();
  });

  it("stop() supersedes an in-flight transcription", async () => {
    let calls = 0;
    const a = new LocalSttAdapter({
      silenceMs: 50,
      minUtteranceMs: 0,
      transcribe: async () => {
        calls++;
        await sleep(300);
        return { text: "late" };
      },
    });
    const seen: string[] = [];
    a.onFinal((t) => seen.push(`final:${t}`));
    a.onEndOfSpeech(() => seen.push("end"));
    a.start({ mode: "grandma", languageHint: "es-DO" });
    const speaking = speak(a, 12);
    // Wait until the utterance finalized and transcription started, then stop.
    for (let i = 0; i < 100 && calls === 0; i++) await sleep(10);
    expect(calls).toBe(1);
    a.stop();
    await speaking;
    await sleep(400);
    expect(seen).toEqual([]);
  });
});
