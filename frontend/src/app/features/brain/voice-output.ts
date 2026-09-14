/** Something that can say an answer that arrives a sentence at a time: a voice, or a face with a voice. */
export interface VoiceOutput {
  /** Starts a new utterance (cancelling any current one); {@code onDone} fires once everything pushed has been said. */
  begin(onDone: () => void): void;
  /** Adds the next sentence. Synthesis starts right away so playback flows without gaps. */
  push(sentence: string): void;
  /** No more sentences are coming. */
  finish(): void;
  /** Stops immediately; the pending {@code onDone} never fires. */
  stop(): void;
}

export type AudioFetcher = (text: string, voice: string, speed: number) => Promise<Blob>;

/** Says a complete text through an output. */
export function sayAll(out: VoiceOutput, text: string, onDone: () => void) {
  out.begin(onDone);
  splitSentences(text).forEach(s => out.push(s));
  out.finish();
}

/** Sentence-sized chunks; very short fragments ride along with a neighbour so prosody stays natural. */
export function splitSentences(text: string): string[] {
  const parts = text.replace(/\s+/g, ' ').trim().match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? [text];
  const out: string[] = [];
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    if (out.length && (p.split(' ').length < 4 || out[out.length - 1].split(' ').length < 4)) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out;
}

/**
 * Cuts streamed text into sentences as soon as each one is complete, so speech can
 * start on the first sentence while the rest of the answer is still being written.
 */
export class SentenceStream {
  private buffer = '';

  constructor(private emit: (sentence: string) => void) {}

  add(chunk: string) {
    this.buffer += chunk;
    for (;;) {
      const m = this.buffer.match(/^(.*?[.!?]+["')\]]*)\s+(?=\S)/s);
      if (!m || m[1].trim().split(/\s+/).length < 4) {
        // Keep short openers ("Sure.") with the next sentence; emit if the buffer grows long anyway.
        if (m && this.buffer.length > 240) { this.flushTo(m[0].length); continue; }
        return;
      }
      this.flushTo(m[0].length);
    }
  }

  end() {
    const rest = this.buffer.trim();
    this.buffer = '';
    if (rest) this.emit(rest);
  }

  private flushTo(n: number) {
    const sentence = this.buffer.slice(0, n).trim();
    this.buffer = this.buffer.slice(n);
    if (sentence) this.emit(sentence);
  }
}

/**
 * Approximate word timings (ms) for lip-sync: the spoken span of the audio (silence
 * trimmed) is shared out by word length, with pauses after punctuation.
 */
export function wordTimings(text: string, audio: AudioBuffer): { words: string[]; wtimes: number[]; wdurations: number[] } {
  const data = audio.getChannelData(0);
  const rate = audio.sampleRate;
  const win = Math.max(1, Math.floor(rate * 0.01));
  const loud = (i: number) => {
    let sum = 0;
    for (let j = i; j < Math.min(data.length, i + win); j++) sum += Math.abs(data[j]);
    return sum / win > 0.015;
  };
  let start = 0, end = data.length - win;
  while (start < end && !loud(start)) start += win;
  while (end > start && !loud(end)) end -= win;
  const startMs = (start / rate) * 1000, endMs = ((end + win) / rate) * 1000;

  const words = text.split(/\s+/).filter(Boolean);
  const weight = words.map(w => Math.max(1, w.replace(/[^\p{L}\p{N}]/gu, '').length));
  const pause = words.map(w => /[.!?;:]["')\]]*$/.test(w) ? 5 : /,["')\]]*$/.test(w) ? 2.5 : 0.6);
  const total = weight.reduce((a, b) => a + b, 0) + pause.slice(0, -1).reduce((a, b) => a + b, 0);
  const unit = Math.max(1, endMs - startMs) / Math.max(1, total);
  const wtimes: number[] = [], wdurations: number[] = [];
  let t = startMs;
  words.forEach((_, i) => {
    wtimes.push(t);
    wdurations.push(weight[i] * unit);
    t += (weight[i] + pause[i]) * unit;
  });
  return { words, wtimes, wdurations };
}
