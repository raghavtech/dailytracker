/** Minimal typing for the Web Speech API (not in TypeScript's DOM lib). */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export type DictationUnavailable = 'unsupported' | 'insecure';

/**
 * Live speech-to-text using the browser's speech recognition. Keeps listening
 * through pauses (browsers end a session after a few seconds of silence) until
 * {@link stop} is called.
 */
export class VoiceDictation {
  private recognition?: SpeechRecognitionLike;
  private wanted = false;

  constructor(
    private onFinal: (text: string) => void,
    private onInterim: (text: string) => void,
    private onState: (listening: boolean, error?: string) => void,
    /** false = stop after one utterance (asking a question); true = keep listening (dictation). */
    private continuous = true
  ) {}

  get listening() { return this.wanted; }

  static unavailable(): DictationUnavailable | null {
    if (!window.isSecureContext) return 'insecure';
    const w = window as unknown as Record<string, unknown>;
    return w['SpeechRecognition'] || w['webkitSpeechRecognition'] ? null : 'unsupported';
  }

  start() {
    if (VoiceDictation.unavailable()) return;
    const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
    const Ctor = w['SpeechRecognition'] || w['webkitSpeechRecognition'];
    const r = new Ctor();
    r.lang = navigator.language || 'en-US';
    r.continuous = this.continuous;
    r.interimResults = true;
    r.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result.isFinal) this.onFinal(result[0].transcript.trim());
        else interim += result[0].transcript;
      }
      this.onInterim(interim.trim());
    };
    r.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.wanted = false;
      const message = e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Microphone access was blocked — allow it in the browser’s site settings.'
        : e.error === 'network' ? 'Speech recognition needs an internet connection in this browser.'
        : `Speech recognition stopped (${e.error}).`;
      this.onState(false, message);
    };
    r.onend = () => {
      this.onInterim('');
      if (this.wanted && this.continuous) {
        try { r.start(); return; } catch { /* fall through to stopped */ }
      }
      this.onState(false);
    };
    this.recognition = r;
    this.wanted = true;
    r.start();
    this.onState(true);
  }

  stop() {
    this.wanted = false;
    this.recognition?.stop();
  }
}
