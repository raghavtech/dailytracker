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
  /**
   * Playback gain. A plain audio element tops out at 1, which is quiet on laptop
   * speakers, so anything above 1 routes the sound through Web Audio instead.
   */
  volume = 1;

  private session = 0;
  private clips: Promise<Blob>[] = [];
  private sentences: string[] = [];
  private next = 0;
  private playing = false;
  private finished = false;
  private onDone: () => void = () => {};
  private audio?: HTMLAudioElement;
  private ctx?: AudioContext;
  private gain?: GainNode;
  /** An element may only be connected to Web Audio once. */
  private wired = new WeakSet<HTMLAudioElement>();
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
    this.ctx?.close().catch(() => undefined);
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
      this.amplify(audio);
      await audio.play();
    } catch {
      // Natural voice unavailable (or playback blocked): say this sentence with the browser voice.
      if (session !== this.session) return;
      this.playing = false;
      this.speakBrowser(session, this.sentences[i], () => this.playNext(session));
    }
  }

  /**
   * Sends the clip through a gain stage when it needs to be louder than the element
   * allows, with a limiter so the peaks don't crackle. If the audio context isn't
   * running yet (no user gesture), the element plays on its own instead.
   */
  private amplify(audio: HTMLAudioElement) {
    if (this.volume <= 1.01) {
      audio.volume = Math.max(0, Math.min(1, this.volume));
      return;
    }
    try {
      const ctx = this.audioContext();
      if (!ctx || ctx.state !== 'running' || this.wired.has(audio)) return;
      this.wired.add(audio);
      ctx.createMediaElementSource(audio).connect(this.gain!);
      this.gain!.gain.value = this.volume;
    } catch {
      // No Web Audio: the element's own volume is the best we can do.
      audio.volume = 1;
    }
  }

  private audioContext(): AudioContext | undefined {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return undefined;
      this.ctx = new Ctor();
      this.gain = this.ctx.createGain();
      // Catches the peaks that boosting would otherwise clip.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      this.gain.connect(limiter).connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Browsers start audio suspended until a gesture; call this from a click or tap. */
  unlockAudio() {
    this.audioContext()?.resume().catch(() => undefined);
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
    u.volume = Math.max(0, Math.min(1, this.volume));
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
