declare module '@met4citizen/talkinghead/modules/talkinghead.mjs' {
  // The library ships untyped ES modules; only the members this app uses are declared.
  export class TalkingHead {
    constructor(node: HTMLElement, opt?: Record<string, unknown>);
    audioCtx: AudioContext;
    lipsync: Record<string, unknown>;
    showAvatar(avatar: Record<string, unknown>, onprogress?: (e: ProgressEvent) => void): Promise<void>;
    setMixerGain(speech: number, background?: number, fadeSecs?: number): void;
    speakAudio(r: { audio?: AudioBuffer; words: string[]; wtimes: number[]; wdurations: number[] }, opt?: Record<string, unknown>): void;
    speakMarker(onmarker: () => void): void;
    stopSpeaking(): void;
    setMood(mood: string): void;
    lookAtCamera(ms: number): void;
    lookAt(x: number | null, y: number | null, ms: number): void;
    playGesture(name: string, dur?: number, mirror?: boolean, ms?: number): void;
    start(): void;
    stop(): void;
    dispose(): void;
  }
}

declare module '@met4citizen/talkinghead/modules/lipsync-en.mjs' {
  export class LipsyncEn {}
}
