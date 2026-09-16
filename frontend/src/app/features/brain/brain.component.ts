import { Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { Subject, Subscription, debounceTime, distinctUntilChanged, firstValueFrom, switchMap, of } from 'rxjs';
import { BrainService } from '../../core/brain.service';
import {
  BrainBrief, BrainEventItem, DumpResult, Exchange, SELF_CATEGORIES, SelfCategory, SelfFact, VoiceInfo, BrainOverview, BrainSettings, FadingThought, FocusThought, Insight,
  InsightAction, Neighbor, Provider, SYNAPSE_COLORS, SYNAPSE_LABELS, SynapseType, THOUGHT_ICONS, THOUGHT_LABELS,
  Learned, ThoughtDetail, ThoughtType
} from '../../core/brain.models';
import { SkyScene } from './sky-scene';
import { BrainDumpComponent } from './brain-dump.component';
import { Speaker } from './speaker';
import { AvatarFace, AvatarModel } from './avatar-face';
import { SentenceStream, VoiceOutput, sayAll } from './voice-output';
import { VoiceDictation } from './voice-dictation';
import { AuthService } from '../../core/auth.service';

type View = { kind: 'brain' } | { kind: 'region'; id: number } | { kind: 'thought'; id: number };
interface Crumb { kind: 'region' | 'thought'; id: number; title: string; }
type Tab = 'mind' | 'dreams' | 'fading' | 'stream' | 'you';
interface Turn { id: number; question: string; answer: string | null; byModel: boolean; sources: FocusThought[]; }

const REFRESHING_EVENTS = new Set(['ENCODED', 'DREAMT', 'CONSOLIDATED', 'FORGOTTEN', 'LINKED']);
const EVENT_ICONS: Record<string, string> = {
  ENCODED: '🧬', ACTIVATED: '⚡', LINKED: '🔗', DREAMT: '✨', CONSOLIDATED: '🌙', FADING: '🍂', FORGOTTEN: '🕳️'
};
const ROUTE_LABELS: Record<string, string> = {
  notes: 'Notes', memories: 'Memory Store', bookmarks: 'Bookmarks', goals: 'Goals', todos: 'To-Dos', contacts: 'Contacts'
};

@Component({
  selector: 'app-brain',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, BrainDumpComponent],
  templateUrl: './brain.component.html',
  styleUrl: './brain.component.scss'
})
export class BrainComponent implements OnInit, OnDestroy {
  private brain = inject(BrainService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private zone = inject(NgZone);
  readonly user = inject(AuthService).user;

  @ViewChild('stage', { static: true }) stageRef!: ElementRef<HTMLDivElement>;
  @ViewChild('labels', { static: true }) labelsRef!: ElementRef<HTMLDivElement>;
  @ViewChild('face', { static: true }) faceRef!: ElementRef<HTMLDivElement>;

  readonly icons = THOUGHT_ICONS;
  readonly typeLabels = THOUGHT_LABELS;
  readonly synapseLabels = SYNAPSE_LABELS;
  readonly synapseColors = SYNAPSE_COLORS;
  readonly synapseTypes = Object.keys(SYNAPSE_COLORS) as SynapseType[];
  /** What the conversation has just taught the brain, shown under the answer. */
  readonly learned = signal<Learned | null>(null);
  /** While the graph is narrowed to what's being discussed: how many thoughts are showing. */
  readonly focused = signal<{ subject: string; count: number } | null>(null);
  readonly eventIcons = EVENT_ICONS;

  readonly overview = signal<BrainOverview | null>(null);
  readonly view = signal<View>({ kind: 'brain' });
  readonly trail = signal<Crumb[]>([]);
  readonly detail = signal<ThoughtDetail | null>(null);
  readonly insights = signal<Insight[]>([]);
  readonly fading = signal<FadingThought[]>([]);
  readonly events = signal<BrainEventItem[]>([]);
  readonly brief = signal<BrainBrief | null>(null);
  readonly tab = signal<Tab>('mind');
  readonly tabList: { id: Tab; label: string; icon: string }[] = [
    { id: 'mind', label: 'Mind', icon: '💭' },
    { id: 'dreams', label: 'Dreams', icon: '✨' },
    { id: 'fading', label: 'Fading', icon: '🍂' },
    { id: 'stream', label: 'Stream', icon: '📜' },
    { id: 'you', label: 'You', icon: '🙂' }
  ];
  readonly panelCollapsed = signal(readPref('brain.panelCollapsed', false));
  readonly hover = signal<{ title: string; type: ThoughtType; color: string; x: number; y: number } | null>(null);
  readonly toast = signal<string | null>(null);

  askText = '';
  readonly asking = signal(false);
  readonly conversation = signal<Turn[]>([]);
  readonly askListening = signal(false);
  readonly speaking = signal(false);
  readonly voiceReplies = signal(readPref('brain.voiceReplies', true));
  readonly micUnavailable = VoiceDictation.unavailable();
  readonly canSpeak = signal(Speaker.browserSupported);
  readonly voiceInfo = signal<VoiceInfo | null>(null);
  voiceId = readText('brain.voiceId', 'af_heart');
  voiceSpeed = +readText('brain.voiceSpeed', '1');
  /** Playback loudness, per device: laptop speakers across a room need more than 1. */
  voiceVolume = +readText('brain.voiceVolume', '1.6');
  private speaker = new Speaker((text, voice, speed) => firstValueFrom(this.brain.speak(text, voice, speed)));
  private askDictation = new VoiceDictation(
    text => this.zone.run(() => this.heard(text)),
    text => this.zone.run(() => { if (text) this.askText = text; }),
    (on, err) => this.zone.run(() => this.listeningChanged(on, err)),
    false
  );

  /** Hands-free conversation: listen → answer aloud → listen again, until the user ends it. */
  readonly talking = signal(false);
  readonly talkPhase = computed(() => !this.talking() ? null
    : this.askListening() ? 'listening' : this.speaking() ? 'speaking' : this.asking() ? 'thinking' : 'listening');
  private askSession = 0;
  private turnIds = 0;
  private streamAbort?: AbortController;

  /** The brain's face: a 3D person who lip-syncs the natural voice. */
  readonly avatars = signal<(AvatarModel & { suggestedVoice: string; custom: boolean })[]>([]);
  readonly uploadOpen = signal(false);
  readonly uploadProgress = signal<number | null>(null);
  readonly uploadError = signal<string | null>(null);
  uploadFile: File | null = null;
  uploadName = '';
  uploadBody: 'F' | 'M' = 'F';
  renameText = '';
  readonly renaming = signal(false);
  readonly avatarId = signal(readText('brain.avatar', 'ava'));
  readonly currentAvatar = computed(() => this.avatars().find(a => a.id === this.avatarId()) ?? null);
  readonly facePreview = signal(false);
  readonly faceMinimized = signal(false);
  readonly faceLoading = signal<number | null>(null);
  readonly faceVisible = computed(() => !!this.currentAvatar() && !!this.voiceInfo()?.natural
    && (this.talking() || this.conversation().length > 0 || this.facePreview()));
  private face?: AvatarFace;
  private faceEffect = effect(() => {
    const visible = this.faceVisible();
    // Loading updates signals, which effects may not do synchronously.
    setTimeout(() => visible ? this.showFace() : this.face?.pause());
  });
  private phaseEffect = effect(() => {
    const phase = this.talkPhase();
    if (!this.face?.loadedId) return;
    if (phase === 'listening') this.face.listening();
    else if (phase === 'thinking') this.face.thinking();
  });
  private heardThisTurn = false;
  private silentTurns = 0;
  private listenTimer?: ReturnType<typeof setTimeout>;

  readonly selfFacts = signal<SelfFact[]>([]);
  readonly selfCategories = Object.keys(SELF_CATEGORIES) as SelfCategory[];
  readonly selfInfo = SELF_CATEGORIES;
  readonly factGroups = computed(() => this.selfCategories
    .map(c => ({ category: c, facts: this.selfFacts().filter(f => f.category === c) }))
    .filter(g => g.facts.length));
  readonly editingFact = signal<number | null>(null);
  editFactText = '';
  newFactCategory: SelfCategory = 'IDENTITY';
  newFactText = '';

  readonly dumpOpen = signal(false);
  readonly captureOpen = signal(false);
  captureTitle = '';
  captureText = '';
  readonly capturing = signal(false);

  readonly settingsOpen = signal(false);
  readonly settings = signal<BrainSettings | null>(null);
  draftProvider: Provider = 'NONE';
  draftApiKey = '';
  draftOllamaModel = '';
  readonly savingSettings = signal(false);

  readonly dreaming = signal(false);
  readonly linkOpen = signal(false);
  linkQuery = '';
  readonly linkResults = signal<FocusThought[]>([]);
  private linkSearch$ = new Subject<string>();

  readonly stats = computed(() => this.overview()?.stats ?? null);
  readonly consciousness = computed(() => this.overview()?.consciousness ?? null);
  readonly forming = computed(() => {
    const s = this.stats();
    return !!s && (s.forming || (s.thoughts > 0 && s.sleeping && !s.lastSleepAt));
  });
  readonly empty = computed(() => {
    const s = this.stats();
    return !!s && !s.forming && s.thoughts === 0;
  });
  readonly newDreams = computed(() => this.insights().filter(i => i.status === 'NEW').length);
  readonly currentRegion = computed(() => {
    const v = this.view();
    return v.kind === 'region' ? this.overview()?.regions.find(r => r.id === v.id) ?? null : null;
  });
  readonly regionMembers = computed(() => {
    const r = this.currentRegion();
    if (!r) return [];
    return (this.overview()?.thoughts ?? []).filter(t => t.regionId === r.id).sort((a, b) => b.strength - a.strength);
  });

  private scene?: SkyScene;
  private subs = new Subscription();
  private tickTimer?: ReturnType<typeof setInterval>;
  private saveVoiceTimer?: ReturnType<typeof setTimeout>;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private ticks = 0;
  private lastEventId?: number;
  private sceneSignature = '';

  ngOnInit() {
    this.subs.add(this.route.queryParamMap.subscribe(p => {
      const t = p.get('thought'), r = p.get('region');
      this.enter(t ? { kind: 'thought', id: +t } : r ? { kind: 'region', id: +r } : { kind: 'brain' });
    }));
    this.subs.add(this.linkSearch$.pipe(
      debounceTime(220), distinctUntilChanged(),
      switchMap(q => q.trim().length < 2 ? of([]) : this.brain.search(q))
    ).subscribe(r => this.linkResults.set(r.filter(x => x.id !== this.detail()?.id))));

    this.loadOverview();
    this.loadSide();
    this.speaker.voice = this.voiceId;
    this.speaker.speed = this.voiceSpeed;
    this.speaker.volume = this.voiceVolume;
    this.loadVoicePreferences();
    this.brain.voice().subscribe({
      next: v => {
        this.voiceInfo.set(v);
        this.speaker.natural = v.natural && v.voices.length > 0;
        if (this.speaker.natural && !v.voices.some(x => x.id === this.voiceId)) this.setVoice(v.defaultVoice);
        this.canSpeak.set(this.speaker.supported);
        if (this.speaker.natural) this.reloadAvatars();
      },
      error: () => { /* browser voice stays in use */ }
    });
    this.tickTimer = setInterval(() => this.tick(), 5000);
  }

  ngOnDestroy() {
    this.subs.unsubscribe();
    clearInterval(this.tickTimer);
    clearTimeout(this.saveVoiceTimer);
    clearTimeout(this.pollTimer);
    clearTimeout(this.toastTimer);
    this.disposeScene();
    this.endConversation();
    this.cancelAnswer();
    this.speaker.dispose();
    this.face?.dispose();
  }

  // ----- Navigation -----

  goBrain() {
    this.showWholeGraph();
    this.trail.set([]);
    this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  openRegion(id: number) {
    const label = this.overview()?.regions.find(r => r.id === id)?.label ?? 'Region';
    this.trail.set([{ kind: 'region', id, title: label }]);
    this.router.navigate([], { relativeTo: this.route, queryParams: { region: id } });
  }

  flyToRegion(id: number) {
    this.openRegion(id);
  }

  openThought(id: number, title = '…') {
    const trail = this.view().kind === 'brain' ? [] : [...this.trail()];
    const existing = trail.findIndex(c => c.kind === 'thought' && c.id === id);
    if (existing >= 0) trail.splice(existing + 1);
    else trail.push({ kind: 'thought', id, title });
    this.trail.set(trail.slice(-8));
    this.router.navigate([], { relativeTo: this.route, queryParams: { thought: id } });
  }

  goCrumb(i: number) {
    const c = this.trail()[i];
    this.trail.set(this.trail().slice(0, i + 1));
    this.router.navigate([], { relativeTo: this.route, queryParams: c.kind === 'region' ? { region: c.id } : { thought: c.id } });
  }

  /** The user has dragged nodes around; checked on each refresh, not every frame. */
  readonly rearranged = signal(false);

  resetLayout() {
    this.scene?.resetLayout();
    this.rearranged.set(false);
  }

  togglePanel(collapsed = !this.panelCollapsed()) {
    this.panelCollapsed.set(collapsed);
    writePref('brain.panelCollapsed', collapsed);
  }

  openTab(t: Tab) {
    this.tab.set(t);
    this.togglePanel(false);
  }

  private enter(v: View) {
    this.view.set(v);
    // A thought or region's details live in the side panel, so bring it back.
    if (v.kind !== 'brain' && this.panelCollapsed()) this.togglePanel(false);
    this.hover.set(null);
    this.linkOpen.set(false);
    this.mountScene();
    if (v.kind === 'brain') {
      this.detail.set(null);
      this.scene?.select(null);
    } else if (v.kind === 'region') {
      this.detail.set(null);
      this.scene?.select(null);
      this.scene?.flyToRegion(v.id);
    } else {
      this.scene?.select(v.id);
      this.scene?.flyToThought(v.id);
      this.scene?.pulse([v.id]);
      this.loadThought(v.id, true);
    }
  }

  private loadThought(id: number, activate: boolean) {
    const load = () => this.brain.thought(id).subscribe({
      next: d => {
        if (this.view().kind !== 'thought' || (this.view() as { id: number }).id !== id) return;
        this.detail.set(d);
        const trail = this.trail();
        if (trail.length && trail[trail.length - 1].id === id && trail[trail.length - 1].title !== d.title) {
          this.trail.set([...trail.slice(0, -1), { kind: 'thought', id, title: d.title }]);
        } else if (!trail.length) {
          this.trail.set([{ kind: 'thought', id, title: d.title }]);
        }
      },
      error: e => this.fail(e)
    });
    // Opening a thought is thinking about it: activate first so the view shows the ripple.
    if (activate) this.brain.activate(id).subscribe({ next: load, error: load });
    else load();
  }

  // ----- Stage -----

  private mountScene() {
    const o = this.overview();
    if (!o || o.stats.thoughts === 0) return;
    if (!this.scene) {
      this.scene = this.zone.runOutsideAngular(() => new SkyScene(this.stageRef.nativeElement, this.labelsRef.nativeElement, {
        onThought: id => this.zone.run(() => this.openThought(id, o.thoughts.find(t => t.id === id)?.title)),
        onRegion: id => this.zone.run(() => this.flyToRegion(id)),
        onClearFocus: () => this.zone.run(() => this.showWholeGraph()),
        onHover: (node, x, y) => {
          const prev = this.hover();
          if (!node && !prev) return;
          const rect = this.stageRef.nativeElement.getBoundingClientRect();
          this.zone.run(() => this.hover.set(node ? {
            title: node.title, type: node.type, x: x - rect.left, y: y - rect.top,
            color: this.overview()?.regions.find(r => r.id === node.regionId)?.color ?? '#e6e9ff'
          } : null));
        }
      }));
      this.sceneSignature = '';
    }
    this.syncScene(o);
  }

  private syncScene(o: BrainOverview) {
    if (!this.scene) return;
    const signature = [o.thoughts.length, o.synapses.length, o.stats.lastSleepAt, o.regions.map(r => r.label).join('|'),
      o.thoughts.map(t => t.id).join(',')].join('#');
    if (signature !== this.sceneSignature) {
      this.sceneSignature = signature;
      this.scene.setData(o);
    } else {
      this.scene.setActivations(o.thoughts, o.consciousness.focus);
    }
    this.rearranged.set(this.scene.rearranged);
  }

  private disposeScene() {
    this.scene?.dispose();
    this.scene = undefined;
  }

  // ----- Data -----

  private loadOverview() {
    this.brain.overview().subscribe({
      next: o => {
        this.overview.set(o);
        if (!this.scene) this.mountScene();
        else this.syncScene(o);
        clearTimeout(this.pollTimer);
        if (o.stats.forming || o.stats.sleeping) {
          this.pollTimer = setTimeout(() => { this.loadOverview(); this.loadSide(); }, 2000);
        }
      },
      error: e => this.fail(e)
    });
  }

  private loadSide() {
    this.brain.insights().subscribe(i => this.insights.set(i));
    this.brain.fading().subscribe(f => this.fading.set(f));
    this.brain.brief().subscribe(b => this.brief.set(b));
    this.brain.selfFacts().subscribe(f => this.selfFacts.set(f));
    this.brain.events().subscribe(e => {
      this.events.set(e);
      this.lastEventId = e[0]?.id ?? this.lastEventId;
    });
  }

  private tick() {
    this.ticks++;
    this.brain.events(this.lastEventId).subscribe(fresh => {
      if (!fresh.length) {
        // Activation decays and spreads continuously; refresh the glow every ~30s.
        if (this.view().kind === 'brain' && this.ticks % 6 === 0) this.loadOverview();
        return;
      }
      this.lastEventId = fresh[0].id;
      this.events.set([...fresh, ...this.events()].slice(0, 80));
      if (fresh.some(e => REFRESHING_EVENTS.has(e.type))) {
        this.loadOverview();
        this.brain.insights().subscribe(i => this.insights.set(i));
        this.brain.fading().subscribe(f => this.fading.set(f));
        if (fresh.some(e => e.type === 'CONSOLIDATED')) this.brain.brief().subscribe(b => this.brief.set(b));
      } else if (this.view().kind === 'brain') {
        this.loadOverview();
      }
    });
  }

  // ----- Actions -----

  ask() {
    const q = this.askText.trim();
    if (!q || this.asking()) return;
    this.askDictation.stop();
    this.face?.unlockAudio();
    this.speaker.unlockAudio();
    this.cancelAnswer();
    const history: Exchange[] = this.conversation()
      .filter(t => t.answer).slice(-4).map(t => ({ question: t.question, answer: t.answer! }));
    const id = ++this.turnIds;
    this.conversation.set([...this.conversation(), { id, question: q, answer: null, byModel: false, sources: [] }].slice(-12));
    this.askText = '';
    this.asking.set(true);
    this.scrollConversation();

    const session = ++this.askSession;
    const abort = this.streamAbort = new AbortController();
    const out = this.voiceReplies() ? this.output() : null;
    out?.begin(() => this.zone.run(() => {
      if (session !== this.askSession) return;
      this.speaking.set(false);
      this.listenAgain();
    }));
    // Speech starts with the first complete sentence while the rest is still being written.
    const sentences = new SentenceStream(sentence => {
      if (session !== this.askSession || !out) return;
      this.speaking.set(true);
      out.push(sentence);
    });
    let text = '';
    this.brain.askStream(q, history, {
      sources: sources => {
        this.updateTurn(id, { sources });
        // Show the recall: ripple the thoughts it reached for, and fire the links between them.
        const ids = sources.map(s => s.id);
        this.scene?.pulse(ids);
        // Then narrow the graph to what this answer is about.
        const count = this.scene?.focusOn(ids) ?? 0;
        if (count) this.focused.set({ subject: sources[0]?.title ?? q, count });
      },
      delta: chunk => {
        if (session !== this.askSession) return;
        text += chunk;
        this.updateTurn(id, { answer: text });
        sentences.add(chunk);
        this.scrollConversation();
      },
      learned: l => {
        if (session !== this.askSession) return;
        // Light up what the exchange encoded or recalled, then let the new stars arrive.
        this.scene?.markLearned(l.created.map(t => t.id), l.reinforced.map(t => t.id));
        const ids = [...l.created, ...l.reinforced].map(t => t.id);
        this.scene?.pulse(ids);
        if (ids.length) {
          const focusIds = [...ids, ...(this.conversation().at(-1)?.sources ?? []).map(s => s.id)];
          const count = this.scene?.focusOn(focusIds) ?? 0;
          if (count) this.focused.set({ subject: l.created[0]?.title ?? this.focused()?.subject ?? '', count });
        }
        this.learned.set(l);
        this.loadOverview();
        this.loadSide();
      },
      done: (answer, byModel) => {
        if (session !== this.askSession) return;
        this.asking.set(false);
        this.updateTurn(id, { answer: answer || text || 'Here is what’s closest in your brain.', byModel });
        sentences.end();
        if (out) out.finish();
        else this.listenAgain();
        this.loadOverview();
      },
      error: message => {
        if (session !== this.askSession) return;
        this.asking.set(false);
        out?.stop();
        this.speaking.set(false);
        if (!text) {
          this.conversation.set(this.conversation().filter(t => t.id !== id));
          this.askText = q;
        }
        this.notify(message);
        this.listenAgain();
      }
    }, abort.signal);
  }

  private updateTurn(id: number, patch: Partial<Turn>) {
    this.conversation.set(this.conversation().map(t => t.id === id ? { ...t, ...patch } : t));
  }

  /** Stops the answer in progress: no more text, no more speech. */
  private cancelAnswer() {
    this.askSession++;
    this.streamAbort?.abort();
    this.streamAbort = undefined;
    this.asking.set(false);
    this.speaker.stop();
    this.face?.stop();
    this.speaking.set(false);
  }

  /** The face when it's showing and ready; otherwise the plain voice. */
  private output(): VoiceOutput {
    return this.faceVisible() && this.face?.loadedId === this.avatarId() ? this.face : this.speaker;
  }

  /**
   * The mic button: starts a conversation; while the brain is speaking it interrupts
   * and listens; otherwise (listening or thinking) it ends the conversation.
   */
  toggleAskMic() {
    if (this.micUnavailable === 'insecure') {
      this.notify(`Voice needs a secure page — open https://${location.hostname}:8443 instead (accept the certificate warning once).`);
      return;
    }
    this.face?.unlockAudio();
    this.speaker.unlockAudio();
    if (!this.talking()) return this.startConversation();
    if (this.speaking()) {
      this.cancelAnswer();
      this.listen();
    } else {
      this.endConversation();
    }
  }

  startConversation() {
    this.talking.set(true);
    this.silentTurns = 0;
    this.listen();
  }

  endConversation(message?: string) {
    const wasTalking = this.talking();
    this.talking.set(false);
    clearTimeout(this.listenTimer);
    this.askDictation.stop();
    if (wasTalking && message) this.notify(message);
  }

  private listen() {
    clearTimeout(this.listenTimer);
    if (!this.talking()) return;
    this.heardThisTurn = false;
    this.askText = '';
    this.askDictation.start();
  }

  /** After the brain has answered (and finished speaking), hand the turn back to the user. */
  private listenAgain() {
    if (!this.talking()) return;
    clearTimeout(this.listenTimer);
    // A short pause so the mic doesn't catch the tail of the reply.
    this.listenTimer = setTimeout(() => this.listen(), 400);
  }

  private heard(text: string) {
    if (!text) return;
    this.heardThisTurn = true;
    this.silentTurns = 0;
    if (this.talking() && isGoodbye(text)) {
      this.askDictation.stop();
      this.talking.set(false);
      if (this.voiceReplies()) this.say('Okay. Talk soon.');
      return;
    }
    this.askText = text;
    this.ask();
  }

  private listeningChanged(on: boolean, error?: string) {
    this.askListening.set(on);
    if (error) {
      this.endConversation();
      this.notify(error);
      return;
    }
    if (on || !this.talking() || this.heardThisTurn || this.asking() || this.speaking()) return;
    // The browser stopped listening without hearing anything.
    if (++this.silentTurns >= 2) this.endConversation('Conversation ended — I didn’t hear anything for a while.');
    else this.listenAgain();
  }

  /** While speaking, the button stops speech (and hands the turn back); otherwise it mutes or unmutes replies. */
  toggleVoice() {
    if (this.speaking()) {
      this.cancelAnswer();
      this.listenAgain();
      return;
    }
    const on = !this.voiceReplies();
    this.voiceReplies.set(on);
    writePref('brain.voiceReplies', on);
    this.rememberVoicePreferences();
  }

  replay(t: Turn) {
    if (!t.answer) return;
    this.endConversation();
    this.face?.unlockAudio();
    this.speaker.unlockAudio();
    this.say(t.answer);
  }

  clearConversation() {
    this.endConversation();
    this.cancelAnswer();
    this.conversation.set([]);
    this.learned.set(null);
    this.showWholeGraph();
  }

  /** Back out of a narrowed graph to the whole sky. */
  showWholeGraph() {
    this.scene?.focusOn(null);
    this.focused.set(null);
  }

  /**
   * The chosen face, voice, speed and loudness live with the account, so signing in
   * anywhere restores them. What's in this browser is only a cache for the next load.
   */
  private loadVoicePreferences() {
    this.brain.settings().subscribe({
      next: s => {
        this.settings.set(s);
        if (s.voiceId) { this.voiceId = s.voiceId; this.speaker.voice = s.voiceId; writeText('brain.voiceId', s.voiceId); }
        if (s.voiceSpeed != null) { this.voiceSpeed = s.voiceSpeed; this.speaker.speed = s.voiceSpeed; writeText('brain.voiceSpeed', String(s.voiceSpeed)); }
        if (s.voiceVolume != null) { this.voiceVolume = s.voiceVolume; this.speaker.volume = s.voiceVolume; writeText('brain.voiceVolume', String(s.voiceVolume)); }
        if (s.voiceReplies != null) { this.voiceReplies.set(s.voiceReplies); writePref('brain.voiceReplies', s.voiceReplies); }
        if (s.avatarId) { this.avatarId.set(s.avatarId); writeText('brain.avatar', s.avatarId); }
        else this.rememberVoicePreferences(); // first sign-in on a new account: keep what's here
      },
      error: () => { /* offline or not signed in: the cached settings stand */ }
    });
  }

  /** Saves how the brain speaks to the account, quietly and without blocking anything. */
  private rememberVoicePreferences() {
    clearTimeout(this.saveVoiceTimer);
    this.saveVoiceTimer = setTimeout(() => this.brain.updateSettings({
      avatarId: this.avatarId(),
      voiceId: this.voiceId,
      voiceSpeed: this.voiceSpeed,
      voiceVolume: this.voiceVolume,
      voiceReplies: this.voiceReplies()
    }).subscribe({ next: s => this.settings.set(s), error: () => { /* keep the local copy */ } }), 400);
  }

  setVoice(id: string) {
    this.voiceId = id;
    this.speaker.voice = id;
    if (this.face) this.face.voice = id;
    writeText('brain.voiceId', id);
    this.rememberVoicePreferences();
  }

  setVoiceVolume(volume: number) {
    this.voiceVolume = +volume;
    this.speaker.volume = this.voiceVolume;
    if (this.face) this.face.volume = this.voiceVolume;
    writeText('brain.voiceVolume', String(this.voiceVolume));
    this.rememberVoicePreferences();
  }

  setVoiceSpeed(speed: number) {
    this.voiceSpeed = +speed;
    this.speaker.speed = this.voiceSpeed;
    if (this.face) this.face.speed = this.voiceSpeed;
    writeText('brain.voiceSpeed', String(this.voiceSpeed));
    this.rememberVoicePreferences();
  }

  /** Choosing a face also switches to the voice that suits it (the voice can still be changed after). */
  setAvatar(id: string, remember = true) {
    this.avatarId.set(id);
    this.renaming.set(false);
    writeText('brain.avatar', id);
    if (remember) this.rememberVoicePreferences();
    const avatar = this.avatars().find(a => a.id === id);
    if (avatar && this.voiceInfo()?.voices.some(v => v.id === avatar.suggestedVoice)) this.setVoice(avatar.suggestedVoice);
  }

  private reloadAvatars(select?: string) {
    this.brain.avatars().subscribe(list => {
      this.avatars.set(list.map(a => ({ ...a, url: `/api/brain/avatars/${a.id}/model` })));
      if (select) this.setAvatar(select);
      // Falling back because the saved face isn't on this server must not overwrite the
      // account's own choice, which may still be on its way.
      else if (this.avatarId() !== 'none' && !list.some(a => a.id === this.avatarId()) && list.length) this.setAvatar(list[0].id, false);
    });
  }

  onAvatarFile(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.uploadError.set(null);
    this.uploadFile = file;
    if (file && !this.uploadName) this.uploadName = file.name.replace(/\.glb$/i, '').slice(0, 40);
  }

  uploadAvatar() {
    if (!this.uploadFile) return;
    if (!/\.glb$/i.test(this.uploadFile.name)) {
      this.uploadError.set('Choose a .glb file — a 3D avatar exported as binary glTF.');
      return;
    }
    this.uploadError.set(null);
    this.uploadProgress.set(0);
    const voice = this.uploadBody === 'M' ? 'am_michael' : 'af_heart';
    this.brain.uploadAvatar(this.uploadFile, this.uploadName.trim(), this.uploadBody, voice).subscribe({
      next: e => {
        if (e.type === HttpEventType.UploadProgress && e.total) this.uploadProgress.set(Math.round((e.loaded / e.total) * 100));
        if (e.type === HttpEventType.Response && e.body) {
          this.uploadProgress.set(null);
          this.uploadOpen.set(false);
          this.uploadFile = null;
          this.uploadName = '';
          this.notify(`Uploaded “${e.body.name}”. Tap ▶ Hear it to meet them.`);
          this.reloadAvatars(e.body.id);
        }
      },
      error: (err: HttpErrorResponse) => {
        this.uploadProgress.set(null);
        this.uploadError.set(err?.error?.message ?? 'Upload failed');
      }
    });
  }

  startRename() {
    this.renameText = this.currentAvatar()?.name ?? '';
    this.renaming.set(true);
  }

  saveRename() {
    const a = this.currentAvatar();
    if (!a?.custom || !this.renameText.trim()) return this.renaming.set(false);
    this.brain.updateAvatar(a.id, { name: this.renameText.trim() }).subscribe({
      next: () => { this.renaming.set(false); this.reloadAvatars(); },
      error: e => this.fail(e)
    });
  }

  deleteAvatar() {
    const a = this.currentAvatar();
    if (!a?.custom || !confirm(`Delete the face “${a.name}”?`)) return;
    this.brain.deleteAvatar(a.id).subscribe({
      next: () => {
        if (this.face?.loadedId === a.id) this.face.loadedId = null;
        this.notify(`Deleted “${a.name}”.`);
        this.reloadAvatars(this.avatars().find(x => !x.custom)?.id ?? 'none');
      },
      error: e => this.fail(e)
    });
  }

  previewVoice() {
    this.face?.unlockAudio();
    this.speaker.unlockAudio();
    const first = (this.user()?.displayName || '').replace(/^dr\.?\s+/i, '').split(' ')[0];
    const line = `Hi${first ? ' ' + first : ''}, I'm your second brain. I remember what matters to you, and I'm always here to talk it through.`;
    if (!this.currentAvatar() || !this.voiceInfo()?.natural) return this.say(line);
    this.settingsOpen.set(false);
    this.facePreview.set(true);
    this.showFace().then(() => this.say(line, () => this.facePreview.set(false)));
  }

  /** Speaks; {@code after} runs only if the speech finished rather than being interrupted. */
  private say(text: string, after?: () => void) {
    this.cancelAnswer();
    this.speaking.set(true);
    sayAll(this.output(), text, () => this.zone.run(() => {
      this.speaking.set(false);
      after?.();
    }));
  }

  private async showFace() {
    const avatar = this.currentAvatar();
    if (!avatar) return;
    if (!this.face) {
      this.face = this.zone.runOutsideAngular(() => new AvatarFace(this.faceRef.nativeElement,
        (text, voice, speed) => firstValueFrom(this.brain.speak(text, voice, speed))));
    }
    this.face.voice = this.voiceId;
    this.face.speed = this.voiceSpeed;
    this.face.volume = this.voiceVolume;
    this.face.resume();
    if (this.face.loadedId === avatar.id) return;
    this.faceLoading.set(0);
    try {
      await this.zone.runOutsideAngular(() => this.face!.load(avatar, pct => this.zone.run(() => this.faceLoading.set(pct))));
    } catch {
      this.notify('Couldn’t load the face — using voice only.');
    } finally {
      this.faceLoading.set(null);
    }
  }

  private scrollConversation() {
    setTimeout(() => {
      const el = document.querySelector('.conversation');
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  // ----- About you -----

  addFact() {
    const statement = this.newFactText.trim();
    if (!statement) return;
    this.brain.addSelfFact({ category: this.newFactCategory, statement }).subscribe({
      next: () => { this.newFactText = ''; this.reloadFacts(); },
      error: e => this.fail(e)
    });
  }

  startEditFact(f: SelfFact) {
    this.editingFact.set(f.id);
    this.editFactText = f.statement;
  }

  saveFact(f: SelfFact) {
    const statement = this.editFactText.trim();
    if (!statement) return;
    this.brain.updateSelfFact(f.id, { category: f.category, statement }).subscribe({
      next: () => { this.editingFact.set(null); this.reloadFacts(); },
      error: e => this.fail(e)
    });
  }

  forgetFact(f: SelfFact) {
    this.brain.forgetSelfFact(f.id).subscribe({ next: () => this.reloadFacts(), error: e => this.fail(e) });
  }

  private reloadFacts() {
    this.brain.selfFacts().subscribe(f => this.selfFacts.set(f));
  }

  capture() {
    if (!this.captureTitle.trim()) return;
    this.capturing.set(true);
    this.brain.capture(this.captureTitle.trim(), this.captureText.trim()).subscribe({
      next: d => {
        this.capturing.set(false);
        this.captureOpen.set(false);
        this.captureTitle = this.captureText = '';
        this.notify(`Captured — linked to ${d.neighbors.length} thoughts. It waits in the hippocampus until the brain sleeps.`);
        this.loadOverview();
      },
      error: e => { this.capturing.set(false); this.fail(e); }
    });
  }

  dumpSaved(r: DumpResult) {
    this.dumpOpen.set(false);
    const parts = ([[r.thoughts, 'thought', 'thoughts'], [r.todos, 'to-do', 'to-dos'], [r.notes, 'note', 'notes'],
      [r.memories, 'memory', 'memories'], [r.goals, 'goal', 'goals'], [r.facts, 'thing about you', 'things about you']] as [number, string, string][])
      .filter(([n]) => n > 0)
      .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
    this.notify(`Saved ${parts.join(', ')} — they're linking into your brain now.`);
    if (r.facts) this.reloadFacts();
    setTimeout(() => this.loadOverview(), 2500);
  }

  sleepNow() {
    this.brain.sleep().subscribe({
      next: r => {
        this.notify(r.started ? 'Sleeping… consolidating memories, pruning weak links and dreaming.' : 'Already asleep.');
        this.loadOverview();
      },
      error: e => this.fail(e)
    });
  }

  dreamFrom(d: ThoughtDetail) {
    this.dreaming.set(true);
    this.notify('Dreaming from this thought…');
    this.brain.dreamFrom(d.id).subscribe({
      next: insight => {
        this.dreaming.set(false);
        this.notify(`✨ Dreamt: ${insight.title}`);
        this.brain.insights().subscribe(i => this.insights.set(i));
        this.openThought(insight.id, insight.title);
      },
      error: e => { this.dreaming.set(false); this.fail(e); }
    });
  }

  feedback(i: Insight, action: InsightAction) {
    this.brain.feedback(i.id, action).subscribe({
      next: () => {
        const msg: Record<InsightAction, string> = {
          KEEP: 'Kept — the dream and its parents grow stronger.', DISMISS: 'Dismissed — that pairing won\'t be dreamt again.',
          TODO: 'Added to your To-Dos.', GOAL: 'Added to your Goals.', NOTE: 'Saved as a Note.'
        };
        this.notify(msg[action]);
        this.brain.insights().subscribe(x => this.insights.set(x));
        this.loadOverview();
        const v = this.view();
        if (v.kind === 'thought' && v.id === i.thoughtId) {
          if (action === 'DISMISS') this.goBrain(); else this.loadThought(v.id, false);
        }
      },
      error: e => this.fail(e)
    });
  }

  forget(d: ThoughtDetail) {
    if (!confirm(`Forget “${d.title}”? This removes it and its links from your brain.`)) return;
    this.brain.forget(d.id).subscribe({
      next: () => { this.notify('Forgotten.'); this.goBrain(); this.loadOverview(); },
      error: e => this.fail(e)
    });
  }

  onLinkQuery(q: string) {
    this.linkSearch$.next(q);
  }

  linkTo(d: ThoughtDetail, target: FocusThought) {
    this.brain.link(d.id, target.id).subscribe({
      next: () => {
        this.linkOpen.set(false);
        this.linkQuery = '';
        this.linkResults.set([]);
        this.notify(`Linked to “${target.title}”.`);
        this.loadThought(d.id, false);
      },
      error: e => this.fail(e)
    });
  }

  unlink(d: ThoughtDetail, n: Neighbor) {
    this.brain.unlink(n.synapseId).subscribe({
      next: () => this.loadThought(d.id, false),
      error: e => this.fail(e)
    });
  }

  openSettings() {
    this.settingsOpen.set(true);
    this.brain.settings().subscribe({
      next: s => {
        this.settings.set(s);
        this.draftProvider = s.provider;
        this.draftOllamaModel = s.ollamaModel;
        this.draftApiKey = '';
      },
      error: e => this.fail(e)
    });
  }

  saveSettings(clearKey = false) {
    this.savingSettings.set(true);
    this.brain.updateSettings({
      provider: this.draftProvider,
      claudeApiKey: this.draftApiKey || undefined,
      clearApiKey: clearKey || undefined,
      ollamaModel: this.draftOllamaModel || undefined
    }).subscribe({
      next: s => {
        this.savingSettings.set(false);
        this.settings.set(s);
        this.draftApiKey = '';
        if (!clearKey) this.settingsOpen.set(false);
        this.notify(clearKey ? 'Personal key removed.' : 'Brain settings saved.');
        this.loadOverview();
      },
      error: e => { this.savingSettings.set(false); this.fail(e); }
    });
  }

  // ----- Template helpers -----

  pct(v: number) { return Math.round(Math.max(0, Math.min(1, v)) * 100); }

  routeLabel(route: string | null) { return route ? ROUTE_LABELS[route] ?? route : ''; }

  tags(s: string | null) { return (s ?? '').split(',').map(t => t.trim()).filter(Boolean); }

  ago(iso: string | null): string {
    if (!iso) return 'never';
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  }

  stars(n: number) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }

  private notify(msg: string) {
    this.toast.set(msg);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), 4500);
  }

  private fail(e: unknown) {
    const err = e as HttpErrorResponse;
    this.notify(err?.error?.message ?? err?.message ?? 'Something went wrong');
  }
}

function readPref(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === 'true';
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: boolean) {
  try { localStorage.setItem(key, String(value)); } catch { /* storage unavailable */ }
}

function readText(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeText(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

/** A short closing phrase ends a hands-free conversation. */
function isGoodbye(text: string): boolean {
  const t = text.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.split(' ').length > 6) return false;
  return /\b(bye|goodbye|good bye|stop|that's all|that is all|that's it|i'm done|we're done|end (the )?conversation|see you|nothing else|no thanks|never mind)\b/.test(t);
}
