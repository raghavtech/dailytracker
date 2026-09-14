import { AudioFetcher, VoiceOutput } from './voice-output';

/** Robotic legacy voices macOS ships alongside the good ones. */
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|junior|organ|ralph|superstar|trinoids|whisper|wobble|zarvox|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley/i;

/**
 * Speaks with the server's natural neural voice, sentence by sentence — each sentence
 * is synthesized as soon as it arrives and played in order. Falls back to the best
 * voice the browser has (premium/enhanced/natural voices first).
 */
export class Speaker implements VoiceOutput {
  natural = false;
  voice = 'af_heart';
  speed = 1;

  private session = 0;
  private clips: Promise<Blob>[] = [];
  private sentences: string[] = [];
  private next = 0;
  private playing = false;
  private finished = false;
  private onDone: () => void = () => {};
  private audio?: HTMLAudioElement;
  private urls: string[] = [];
  private browserVoice?: SpeechSynthesisVoice;
  private pendingUtterances = 0;
  private watch?: ReturnType<typeof setInterval>;

  constructor(private fetchAudio: AudioFetcher) {
    if (Speaker.browserSupported) {
      this.pickBrowserVoice();
      speechSynthesis.addEventListener('voiceschanged', this.pickBrowserVoice);
    }
  }

  static get browserSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  get supported(): boolean {
    return this.natural || Speaker.browserSupported;
  }

  begin(onDone: () => void) {
    this.stop();
    this.onDone = onDone;
    this.clips = [];
    this.sentences = [];
    this.next = 0;
    this.finished = false;
  }

  push(sentence: string) {
    if (!sentence.trim()) return;
    this.sentences.push(sentence);
    if (this.natural) {
      this.clips.push(this.fetchAudio(sentence, this.voice, this.speed));
      if (!this.playing) this.playNext(this.session);
    } else {
      this.speakBrowser(this.session, sentence);
    }
  }

  finish() {
    this.finished = true;
    this.maybeDone(this.session);
  }

  stop() {
    this.session++;
    this.playing = false;
    this.pendingUtterances = 0;
    this.audio?.pause();
    this.audio = undefined;
    clearInterval(this.watch);
    if (Speaker.browserSupported) speechSynthesis.cancel();
    this.urls.forEach(u => URL.revokeObjectURL(u));
    this.urls = [];
  }

  dispose() {
    this.stop();
    if (Speaker.browserSupported) speechSynthesis.removeEventListener('voiceschanged', this.pickBrowserVoice);
  }

  private async playNext(session: number) {
    if (session !== this.session) return;
    if (this.next >= this.clips.length) {
      this.playing = false;
      return this.maybeDone(session);
    }
    this.playing = true;
    const i = this.next++;
    try {
      const blob = await this.clips[i];
      if (session !== this.session) return;
      const url = URL.createObjectURL(blob);
      this.urls.push(url);
      const audio = new Audio(url);
      this.audio = audio;
      audio.onended = () => this.playNext(session);
      audio.onerror = () => this.playNext(session);
      await audio.play();
    } catch {
      // Natural voice unavailable (or playback blocked): say this sentence with the browser voice.
      if (session !== this.session) return;
      this.playing = false;
      this.speakBrowser(session, this.sentences[i], () => this.playNext(session));
    }
  }

  private maybeDone(session: number) {
    if (session !== this.session || !this.finished || this.playing || this.pendingUtterances > 0) return;
    if (this.natural && this.next < this.clips.length) return;
    this.session++;
    this.onDone();
  }

  private speakBrowser(session: number, text: string, after?: () => void) {
    if (!Speaker.browserSupported) return after ? after() : this.maybeDone(session);
    const u = new SpeechSynthesisUtterance(text);
    if (this.browserVoice) u.voice = this.browserVoice;
    u.rate = this.speed;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      this.pendingUtterances--;
      if (session !== this.session) return;
      if (after) after(); else this.maybeDone(session);
    };
    u.onend = end;
    u.onerror = end;
    this.pendingUtterances++;
    speechSynthesis.speak(u);
    // Some browsers skip 'end' events; poll as a fallback.
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (session !== this.session) return clearInterval(this.watch);
      if (!speechSynthesis.speaking && !speechSynthesis.pending) {
        clearInterval(this.watch);
        end();
      }
    }, 700);
  }

  private pickBrowserVoice = () => {
    const lang = (navigator.language || 'en-US').slice(0, 2).toLowerCase();
    const score = (v: SpeechSynthesisVoice) =>
      (/premium/i.test(v.name) ? 50 : 0) + (/enhanced/i.test(v.name) ? 40 : 0) + (/natural|neural/i.test(v.name) ? 40 : 0)
      + (/google/i.test(v.name) ? 15 : 0) + (/ava|zoe|evan|nathan|joelle|noelle|allison|susan/i.test(v.name) ? 5 : 0);
    this.browserVoice = speechSynthesis.getVoices()
      .filter(v => v.lang.toLowerCase().startsWith(lang) && !NOVELTY.test(v.name))
      .sort((a, b) => score(b) - score(a))[0];
  };
}
