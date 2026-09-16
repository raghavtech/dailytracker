/** Shapes returned by /api/brain — mirrors backend BrainDtos. */

export type ThoughtType = 'NOTE' | 'MEMORY' | 'ARTICLE' | 'GOAL' | 'TODO' | 'CONTACT' | 'RAW' | 'INSIGHT';
export type SynapseType = 'SEMANTIC' | 'HEBBIAN' | 'ENTITY' | 'DERIVED' | 'EXPLICIT';
export type Provider = 'NONE' | 'CLAUDE' | 'OLLAMA';
export type InsightStatus = 'NEW' | 'KEPT' | 'DISMISSED' | 'ACTED';
export type InsightAction = 'KEEP' | 'DISMISS' | 'TODO' | 'GOAL' | 'NOTE';

export interface BrainStats {
  thoughts: number; synapses: number; regions: number; hippocampus: number; newDreams: number;
  lastSleepAt: string | null; sleeping: boolean; forming: boolean; formingDone: number; formingTotal: number;
  generationEnabled: boolean; providerLabel: string;
}

export interface BrainRegion { id: number; label: string; keywords: string; color: string; size: number; x: number; y: number; z: number; }

export interface BrainNode {
  id: number; type: ThoughtType; title: string; regionId: number | null;
  x: number; y: number; z: number; strength: number; activation: number; fading: boolean;
}

export interface BrainLink { id: number; a: number; b: number; w: number; t: SynapseType; }

export interface FocusThought { id: number; title: string; type: ThoughtType; activation: number; regionId: number | null; }

export interface Consciousness { theme: string | null; themeByModel: boolean; focus: FocusThought[]; }

export interface BrainOverview {
  stats: BrainStats; regions: BrainRegion[]; thoughts: BrainNode[]; synapses: BrainLink[]; consciousness: Consciousness;
}

export interface GraphNode {
  id: number; type: ThoughtType; title: string; regionId: number | null; color: string;
  strength: number; activation: number; hop: number; bridge: boolean;
}

export interface ThoughtGraphData { title: string; color: string; nodes: GraphNode[]; links: BrainLink[]; }

export interface Neighbor {
  synapseId: number; id: number; title: string; type: ThoughtType; color: string;
  weight: number; synapseType: SynapseType; reason: string;
}

export interface Insight {
  id: number; thoughtId: number; title: string; idea: string; status: InsightStatus; whyNonObvious: string;
  firstStep: string; score: number; novelty: number; generatedBy: string; actedAs: string | null;
  parents: FocusThought[]; createdAt: string;
}

export interface ThoughtDetail {
  id: number; type: ThoughtType; title: string; text: string | null; tags: string | null; route: string | null;
  sourceId: number | null; regionId: number | null; regionLabel: string; color: string; strength: number;
  stability: number; retrievability: number; recallCount: number; lastRecalledAt: string | null; createdAt: string;
  activation: number; neighbors: Neighbor[]; insight: Insight | null;
}

export interface FadingThought {
  id: number; title: string; type: ThoughtType; color: string; strength: number; retrievability: number; daysSinceRecall: number;
}

export interface BrainEventItem { id: number; type: string; thoughtId: number | null; message: string; at: string; }

export interface BrainBrief {
  headline: string | null; body: string | null; writtenAt: string | null; consciousness: Consciousness;
  dreams: Insight[]; fading: FadingThought[];
}

export interface BrainSettings {
  provider: Provider; hasPersonalKey: boolean; serverKeyAvailable: boolean; claudeModel: string;
  ollamaModel: string; ollamaModels: string[]; ollamaReachable: boolean;
  /** How the brain speaks, kept with the account so it follows the user between devices. */
  avatarId: string | null; voiceId: string | null; voiceSpeed: number | null;
  voiceVolume: number | null; voiceReplies: boolean | null;
}

export interface BrainSettingsUpdate {
  provider?: Provider; claudeApiKey?: string; clearApiKey?: boolean; ollamaModel?: string;
  avatarId?: string; voiceId?: string; voiceSpeed?: number; voiceVolume?: number; voiceReplies?: boolean;
}

export type DumpKind = 'THOUGHT' | 'TODO' | 'NOTE' | 'MEMORY' | 'GOAL';
export interface DumpItem { kind: DumpKind; title: string; text: string; dueInDays: number; }
export type SelfCategory = 'IDENTITY' | 'PLACE' | 'WORK' | 'FAMILY' | 'HEALTH' | 'PREFERENCE' | 'ROUTINE' | 'VALUES' | 'OTHER';
export interface SelfFactItem { category: SelfCategory; statement: string; }
export interface SelfFact extends SelfFactItem { id: number; source: 'LEARNED' | 'MANUAL'; updatedAt: string; }
export interface DumpPlan { items: DumpItem[]; selfFacts: SelfFactItem[]; byModel: boolean; }
export interface DumpResult { thoughts: number; todos: number; notes: number; memories: number; goals: number; facts: number; }
export interface AvatarInfo { id: string; name: string; body: 'F' | 'M'; suggestedVoice: string; mood: string; rig: string; custom: boolean; }
export interface AnswerHandlers {
  sources(sources: FocusThought[]): void;
  delta(text: string): void;
  done(answer: string, byModel: boolean): void;
  /** What the exchange added to the brain, once the answer is finished. */
  learned?(learned: Learned): void;
  error(message: string): void;
}

/** New thoughts the conversation encoded, and existing ones it brought back. */
export interface Learned { created: FocusThought[]; reinforced: FocusThought[]; facts: number; }
export interface VoiceInfo { natural: boolean; voices: { id: string; label: string }[]; defaultVoice: string; }
export interface Exchange { question: string; answer: string; }

export const SELF_CATEGORIES: Record<SelfCategory, { icon: string; label: string }> = {
  IDENTITY: { icon: '🪪', label: 'Identity' }, PLACE: { icon: '🏡', label: 'Place' }, WORK: { icon: '💼', label: 'Work' },
  FAMILY: { icon: '👪', label: 'Family & people' }, HEALTH: { icon: '🩺', label: 'Health' },
  PREFERENCE: { icon: '❤️', label: 'Likes & habits' }, ROUTINE: { icon: '⏰', label: 'Routine' },
  VALUES: { icon: '🧭', label: 'Values' }, OTHER: { icon: '•', label: 'Other' }
};

export interface AskResponse { answer: string | null; byModel: boolean; sources: FocusThought[]; }

export const THOUGHT_ICONS: Record<ThoughtType, string> = {
  NOTE: '📝', MEMORY: '📌', ARTICLE: '🔖', GOAL: '🎯', TODO: '✅', CONTACT: '👤', RAW: '💭', INSIGHT: '✨'
};

export const THOUGHT_LABELS: Record<ThoughtType, string> = {
  NOTE: 'Note', MEMORY: 'Memory', ARTICLE: 'Bookmark', GOAL: 'Goal', TODO: 'To-do', CONTACT: 'Person', RAW: 'Thought', INSIGHT: 'Dream'
};

export const SYNAPSE_COLORS: Record<SynapseType, string> = {
  SEMANTIC: '#7c9cff', ENTITY: '#5ee6c8', HEBBIAN: '#ffb86b', DERIVED: '#e57cf0', EXPLICIT: '#ffffff'
};

export const SYNAPSE_LABELS: Record<SynapseType, string> = {
  SEMANTIC: 'Similar meaning', ENTITY: 'Shared tag / person', HEBBIAN: 'Thought about together',
  DERIVED: 'Dreamt from', EXPLICIT: 'Linked by you'
};
