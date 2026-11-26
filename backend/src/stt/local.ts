import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import * as path from "node:path";
import { SttMode, SttProvider } from "./types";

/**
 * Local STT adapter (Task 6): real speech recognition behind the same
 * SttProvider interface the mock uses. A persistent faster-whisper daemon
 * (local_daemon.py) loads the model once; this adapter buffers mic audio,
 * endpoints utterances on silence, and transcribes each one.
 *
 * Design notes:
 * - Turn-based, like the rest of lengua: no interim events (whisper is not
 *   a streaming recognizer). A final + end-of-speech fire per utterance.
 * - The daemon is shared across adapter instances (one model load per
 *   server process). Adapters are cheap: they only own their audio buffer.
 * - Audio is never written to disk. The daemon transcribes in-memory.
 */

export interface LocalSttOptions {
  /** Silence after speech that ends an utterance (ms). */
  silenceMs?: number;
  /** RMS (0..1) above this counts as speech. */
  speechThreshold?: number;
  /** Shorter buffers are discarded, not transcribed. */
  minUtteranceMs?: number;
  /** Force-finalize turns longer than this. */
  maxUtteranceMs?: number;
  /** Test seam: bypass the daemon with a stub transcriber. */
  transcribe?: (pcm: Int16Array, language: string | null) => Promise<Transcription>;
}

export interface Transcription {
  text: string;
  confidence?: number;
}

export const LOCAL_STT_DEFAULTS = {
  silenceMs: 1200,
  speechThreshold: 0.02,
  minUtteranceMs: 400,
  maxUtteranceMs: 30000,
  sampleRate: 16000,
};

/** RMS amplitude of a 16-bit PCM chunk, 0..1. */
export function rms16(samples: Int16Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/**
 * Buffers PCM chunks and emits whole utterances on silence (or max length).
 * `nowMs` is injected so tests can drive time deterministically.
 */
export class UtteranceBuffer {
  private chunks: Int16Array[] = [];
  private totalSamples = 0;
  private speechSeen = false;
  private lastSpeechAtMs = 0;

  constructor(
    private opts: Required<Omit<LocalSttOptions, "transcribe">>,
    private onUtterance: (pcm: Int16Array) => void,
  ) {}

  get bufferedMs(): number {
    return (this.totalSamples / LOCAL_STT_DEFAULTS.sampleRate) * 1000;
  }

  push(chunk: Int16Array, nowMs: number): void {
    if (chunk.length === 0) return;
    this.chunks.push(chunk);
    this.totalSamples += chunk.length;
    if (rms16(chunk) >= this.opts.speechThreshold) {
      this.speechSeen = true;
      this.lastSpeechAtMs = nowMs;
    }
    if (this.speechSeen && nowMs - this.lastSpeechAtMs >= this.opts.silenceMs) {
      this.finalize();
    } else if (this.bufferedMs >= this.opts.maxUtteranceMs) {
      this.finalize();
    }
  }

  /** Emit the buffered utterance if it is long enough, then reset. */
  finalize(): void {
    const pcm = this.drain();
    if (pcm && this.bufferedMsBeforeDrain(pcm) >= this.opts.minUtteranceMs) {
      this.onUtterance(pcm);
    }
  }

  private bufferedMsBeforeDrain(pcm: Int16Array): number {
    return (pcm.length / LOCAL_STT_DEFAULTS.sampleRate) * 1000;
  }

  /** Discard the buffer without emitting. */
  reset(): void {
    this.chunks = [];
    this.totalSamples = 0;
    this.speechSeen = false;
    this.lastSpeechAtMs = 0;
  }

  private drain(): Int16Array | null {
    if (this.totalSamples === 0) return null;
    const out = new Int16Array(this.totalSamples);
    let off = 0;
    for (const c of this.chunks) {
      out.set(c, off);
      off += c.length;
    }
    this.reset();
    return out;
  }
}

/* ---------------- daemon client (shared singleton) ---------------- */

interface DaemonResponse {
  id?: string;
  ready?: boolean;
  model?: string;
  text?: string;
  confidence?: number;
  error?: string;
}

function repoRoot(): string {
  // Works from src/stt (tsx) and dist/stt (built): both are 3 levels below root.
  return path.resolve(__dirname, "..", "..", "..");
}

function daemonPython(): string {
  return (
    process.env.LENGUA_STT_PYTHON ??
    path.join(repoRoot(), "tools", "stt-compare", ".venv", "bin", "python")
  );
}

function daemonScript(): string {
  return path.join(repoRoot(), "backend", "src", "stt", "local_daemon.py");
}

class WhisperDaemon {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((e: Error) => void) | null = null;
  private nextId = 0;
  private pending = new Map<
    string,
    { resolve: (t: Transcription) => void; reject: (e: Error) => void }
  >();
  private spawnError: Error | null = null;
  private buf = "";

  transcribe(pcm: Int16Array, language: string | null): Promise<Transcription> {
    this.ensureStarted();
    if (this.spawnError) return Promise.reject(this.spawnError);
    return this.ready!.then(
      () =>
        new Promise<Transcription>((resolve, reject) => {
          const id = `u${++this.nextId}`;
          this.pending.set(id, { resolve, reject });
          const pcmB64 = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString("base64");
          this.proc!.stdin.write(
            JSON.stringify({ id, pcm_b64: pcmB64, language }) + "\n",
          );
        }),
    );
  }

  private ensureStarted(): void {
    if (this.proc || this.spawnError) return;
    this.ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    // The model is cached, so the daemon needs no network — but the
    // runtime's NO_PROXY breaks huggingface_hub's HTTP client if present.
    const env: Record<string, string | undefined> = { ...process.env, HF_HUB_OFFLINE: "1" };
    delete env.NO_PROXY;
    delete env.no_proxy;
    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn(daemonPython(), [daemonScript()], { env, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      this.spawnError = new Error(
        `local STT daemon failed to spawn (${daemonPython()}): ${(e as Error).message}. ` +
          `Set LENGUA_STT_PYTHON or create the venv (see tools/stt-compare/README.md).`,
      );
      this.readyReject!(this.spawnError);
      return;
    }
    this.proc = proc;
    proc.on("error", (e) => {
      this.spawnError = new Error(
        `local STT daemon failed to start (${daemonPython()}): ${e.message}. ` +
          `Set LENGUA_STT_PYTHON or create the venv (see tools/stt-compare/README.md).`,
      );
      this.readyReject?.(this.spawnError);
      this.failPending(this.spawnError);
    });
    proc.on("exit", (code) => {
      const err = new Error(`local STT daemon exited (code ${code})`);
      this.proc = null;
      this.failPending(err);
      // Next transcribe() re-spawns; surface the failure meanwhile.
      this.readyReject?.(err);
    });
    proc.stdout.on("data", (d: Buffer) => this.onStdout(d));
    proc.stderr.on("data", (d: Buffer) => {
      // Daemon warnings go to the server log, not the client.
      // eslint-disable-next-line no-console
      console.error(`[local-stt] ${d.toString().trim()}`);
    });
  }

  private onStdout(d: Buffer): void {
    this.buf += d.toString();
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (!line) continue;
      let msg: DaemonResponse;
      try {
        msg = JSON.parse(line) as DaemonResponse;
      } catch {
        continue;
      }
      if (msg.ready) {
        this.readyResolve?.();
        continue;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error));
        else resolve({ text: msg.text ?? "", confidence: msg.confidence });
      }
    }
  }

  private failPending(err: Error): void {
    for (const { reject } of this.pending.values()) reject(err);
    this.pending.clear();
  }
}

let sharedDaemon: WhisperDaemon | null = null;

function getSharedDaemon(): WhisperDaemon {
  if (!sharedDaemon) sharedDaemon = new WhisperDaemon();
  return sharedDaemon;
}

/* ---------------- adapter ---------------- */

export class LocalSttAdapter implements SttProvider {
  readonly kind = "local";
  private opts: Required<Omit<LocalSttOptions, "transcribe">>;
  private transcribeFn: (pcm: Int16Array, language: string | null) => Promise<Transcription>;
  private buffer: UtteranceBuffer;
  private language: string | null = "es";
  private generation = 0;
  private interimCbs: Array<(t: string) => void> = [];
  private finalCbs: Array<(t: string, m?: { confidence?: number }) => void> = [];
  private eosCbs: Array<() => void> = [];
  private errorCbs: Array<(e: Error) => void> = [];

  constructor(opts: LocalSttOptions = {}) {
    this.opts = { ...LOCAL_STT_DEFAULTS, ...opts };
    this.transcribeFn =
      opts.transcribe ?? ((pcm, language) => getSharedDaemon().transcribe(pcm, language));
    this.buffer = new UtteranceBuffer(this.opts, (pcm) => void this.handleUtterance(pcm));
  }

  start(opts: { mode: SttMode; languageHint: string }): void {
    // Grandma mode is Spanish-only; Me mode code-switches, so let the
    // recognizer auto-detect (same mapping as the M0 harness).
    this.language = opts.mode === "grandma" ? "es" : null;
    this.generation++;
    this.buffer.reset();
  }

  sendAudio(chunk: ArrayBuffer): void {
    this.buffer.push(new Int16Array(chunk), Date.now());
  }

  onInterim(cb: (text: string) => void): void {
    this.interimCbs.push(cb);
  }
  onFinal(cb: (text: string, meta?: { confidence?: number }) => void): void {
    this.finalCbs.push(cb);
  }
  onEndOfSpeech(cb: () => void): void {
    this.eosCbs.push(cb);
  }
  onError(cb: (e: Error) => void): void {
    this.errorCbs.push(cb);
  }

  stop(): void {
    this.generation++;
    this.buffer.reset();
  }

  private async handleUtterance(pcm: Int16Array): Promise<void> {
    const gen = this.generation;
    try {
      const { text, confidence } = await this.transcribeFn(pcm, this.language);
      if (gen !== this.generation) return; // superseded by stop()/start()
      if (text.trim()) {
        this.finalCbs.forEach((cb) => cb(text, { confidence }));
      }
      this.eosCbs.forEach((cb) => cb());
    } catch (e) {
      if (gen !== this.generation) return;
      const err = e as Error;
      // eslint-disable-next-line no-console
      console.error(`[local-stt] transcription failed: ${err.message}`);
      this.errorCbs.forEach((cb) => cb(err));
      // Still end the turn so the UI doesn't hang on a dead utterance.
      this.eosCbs.forEach((cb) => cb());
    }
  }
}
