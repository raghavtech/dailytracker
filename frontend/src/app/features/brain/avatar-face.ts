import { TalkingHead } from '@met4citizen/talkinghead/modules/talkinghead.mjs';
import { LipsyncEn } from '@met4citizen/talkinghead/modules/lipsync-en.mjs';
import { AudioFetcher, VoiceOutput, wordTimings } from './voice-output';

export interface AvatarModel { id: string; name: string; body: 'F' | 'M'; mood: string; rig: string; url: string; }

/** Skeleton tweaks per avatar creator, from the TalkingHead project's sample configuration. */
const RIG: Record<string, Record<string, unknown>> = {
  avaturn: {
    retarget: {
      Hips: { y: 0.03 }, Spine: { y: 0.02 }, Spine1: { y: 0.02, z: 0.01 }, Spine2: { y: 0.02, z: 0.01 },
      Neck: { z: 0.02, y: 0.01 }, Head: { z: 0.02 }, LeftShoulder: { rx: -0.5 }, RightShoulder: { rx: -0.5 },
      scaleToHipsLevel: 1.0
    },
    baseline: { headRotateX: -0.05, eyeBlinkLeft: 0.15, eyeBlinkRight: 0.15 }
  },
  avatarsdk: {
    retarget: {
      Neck: { z: -0.01, rx: -0.15 }, Neck1: { z: -0.01, rx: -0.15 }, Neck2: { z: -0.01, rx: -0.15 },
      LeftShoulder: { rz: -0.3 }, RightShoulder: { rz: 0.3 }, scaleToEyesLevel: 1.0, origin: { y: -0.1 }
    },
    baseline: { headRotateX: -0.04, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 }
  }
};

/**
 * The brain's face: a 3D person (TalkingHead) who lip-syncs to the natural voice,
 * blinks, breathes, keeps eye contact while you talk and glances away while thinking.
 */
export class AvatarFace implements VoiceOutput {
  voice = 'af_heart';
  speed = 1;

  /** Speech gain, shared with the plain voice so both sound equally loud. */
  set volume(v: number) {
    this.gain = v;
    // TalkingHead mixes speech itself; tell it how loud to be.
    try { this.head.setMixerGain(v); } catch { /* not ready yet */ }
  }
  get volume() { return this.gain; }
  private gain = 1;
  loadedId: string | null = null;

  private head: TalkingHead;
  private session = 0;
  private chain: Promise<void> = Promise.resolve();
  private onDone: () => void = () => {};

  constructor(host: HTMLElement, private fetchAudio: AudioFetcher) {
    this.head = new TalkingHead(host, {
      lipsyncModules: [],
      lipsyncLang: 'en',
      // Head-and-shoulders framing for the portrait card.
      cameraView: 'upper',
      cameraDistance: -0.8,
      cameraY: -0.1,
      cameraRotateEnable: false,
      cameraZoomEnable: false,
      cameraPanEnable: false,
      modelFPS: 30,
      avatarIdleEyeContact: 0.35,
      avatarSpeakingEyeContact: 0.7,
      lightAmbientIntensity: 2.2,
      lightDirectIntensity: 25
    });
    // Imported statically: the library's own dynamic import can't resolve inside the app bundle.
    this.head.lipsync['en'] = new LipsyncEn();
  }

  async load(model: AvatarModel, onProgress?: (percent: number) => void) {
    if (this.loadedId === model.id) return;
    await this.head.showAvatar({
      url: model.url, body: model.body, avatarMood: model.mood, lipsyncLang: 'en', ...(RIG[model.rig] ?? {})
    }, e => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); });
    this.loadedId = model.id;
  }

  /** Must be called from a user gesture at least once, or browsers keep audio muted. */
  unlockAudio() {
    this.head.audioCtx?.resume().catch(() => undefined);
    try { this.head.setMixerGain(this.gain); } catch { /* not ready yet */ }
  }

  begin(onDone: () => void) {
    this.stop();
    this.onDone = onDone;
    this.chain = Promise.resolve();
  }

  push(sentence: string) {
    if (!sentence.trim()) return;
    const session = this.session;
    const clip = this.fetchAudio(sentence, this.voice, this.speed);
    this.chain = this.chain.then(async () => {
      const blob = await clip;
      const audio = await this.head.audioCtx.decodeAudioData(await blob.arrayBuffer());
      if (session !== this.session) return;
      this.head.speakAudio({ audio, ...wordTimings(sentence, audio) }, { lipsyncLang: 'en' });
    }).catch(() => undefined);
  }

  finish() {
    const session = this.session;
    this.chain = this.chain.then(() => {
      if (session !== this.session) return;
      this.head.speakMarker(() => {
        if (session !== this.session) return;
        this.session++;
        this.onDone();
      });
    });
  }

  stop() {
    this.session++;
    this.head.stopSpeaking();
  }

  listening() {
    this.head.lookAtCamera(1500);
  }

  thinking() {
    const r = (this.head as unknown as { nodeAvatar: HTMLElement }).nodeAvatar.getBoundingClientRect();
    this.head.lookAt(r.left + r.width * 0.9, r.top - r.height * 0.1, 1200);
  }

  pause() { this.head.stop(); }
  resume() { this.head.start(); }

  dispose() {
    this.stop();
    this.head.dispose();
  }
}
