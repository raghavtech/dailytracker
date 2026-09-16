import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpEvent } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AskResponse, BrainBrief, DumpItem, DumpPlan, DumpResult, AnswerHandlers, AvatarInfo, Exchange, SelfFact, SelfFactItem, VoiceInfo, BrainEventItem, BrainLink, BrainOverview, BrainSettings, BrainSettingsUpdate,
  Consciousness, FadingThought, FocusThought, Insight, InsightAction, ThoughtDetail, ThoughtGraphData
} from './brain.models';

/** Client for the Second Brain API. */
@Injectable({ providedIn: 'root' })
export class BrainService {
  private http = inject(HttpClient);
  private base = '/api/brain';

  overview(): Observable<BrainOverview> { return this.http.get<BrainOverview>(`${this.base}/overview`); }
  consciousness(): Observable<Consciousness> { return this.http.get<Consciousness>(`${this.base}/consciousness`); }
  brief(): Observable<BrainBrief> { return this.http.get<BrainBrief>(`${this.base}/brief`); }
  regionGraph(id: number): Observable<ThoughtGraphData> { return this.http.get<ThoughtGraphData>(`${this.base}/regions/${id}/graph`); }
  thought(id: number): Observable<ThoughtDetail> { return this.http.get<ThoughtDetail>(`${this.base}/thoughts/${id}`); }
  thoughtGraph(id: number): Observable<ThoughtGraphData> { return this.http.get<ThoughtGraphData>(`${this.base}/thoughts/${id}/graph`); }
  search(q: string): Observable<FocusThought[]> { return this.http.get<FocusThought[]>(`${this.base}/thoughts/search`, { params: { q } }); }
  activate(id: number): Observable<void> { return this.http.post<void>(`${this.base}/thoughts/${id}/activate`, {}); }
  capture(title: string, text: string): Observable<ThoughtDetail> { return this.http.post<ThoughtDetail>(`${this.base}/thoughts`, { title, text }); }
  forget(id: number): Observable<void> { return this.http.delete<void>(`${this.base}/thoughts/${id}`); }
  dreamFrom(id: number): Observable<ThoughtDetail> { return this.http.post<ThoughtDetail>(`${this.base}/thoughts/${id}/dream`, {}); }
  link(a: number, b: number): Observable<BrainLink> { return this.http.post<BrainLink>(`${this.base}/synapses`, { a, b }); }
  unlink(synapseId: number): Observable<void> { return this.http.delete<void>(`${this.base}/synapses/${synapseId}`); }
  insights(): Observable<Insight[]> { return this.http.get<Insight[]>(`${this.base}/insights`); }
  feedback(id: number, action: InsightAction): Observable<Insight | null> {
    return this.http.post<Insight | null>(`${this.base}/insights/${id}/feedback`, { action });
  }
  fading(): Observable<FadingThought[]> { return this.http.get<FadingThought[]>(`${this.base}/fading`); }
  events(after?: number): Observable<BrainEventItem[]> {
    return this.http.get<BrainEventItem[]>(`${this.base}/events`, { params: after ? { after: String(after) } : {} });
  }
  sleep(): Observable<{ started: boolean }> { return this.http.post<{ started: boolean }>(`${this.base}/sleep`, {}); }
  /**
   * Streams an answer (server-sent events over a POST): closest thoughts first, then the
   * text as it's generated. Resolves when the stream ends or is aborted.
   */
  async askStream(question: string, history: Exchange[], on: AnswerHandlers, signal: AbortSignal): Promise<void> {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      const res = await fetch(`${this.base}/ask/stream`, {
        method: 'POST', credentials: 'same-origin', signal,
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ question, history, timezone })
      });
      if (!res.ok || !res.body) {
        on.error(res.status === 401 ? 'Your session expired — please log in again.' : `Couldn't reach your brain (${res.status})`);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let cut: number;
        while ((cut = buffer.search(/\r?\n\r?\n/)) >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut).replace(/^\r?\n\r?\n/, '');
          let event = 'message';
          const data: string[] = [];
          for (const line of block.split(/\r?\n/)) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(5));
          }
          if (!data.length) continue;
          const payload = JSON.parse(data.join('\n'));
          if (event === 'sources') on.sources(payload);
          else if (event === 'delta') on.delta(payload.text);
          else if (event === 'done') on.done(payload.answer, payload.byModel);
          else if (event === 'learned') on.learned?.(payload);
          else if (event === 'error') on.error(payload.message);
        }
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') on.error('Lost the connection to your brain');
    }
  }

  avatars(): Observable<AvatarInfo[]> { return this.http.get<AvatarInfo[]>(`${this.base}/avatars`); }
  /** Uploads a GLB face; emits upload progress events and finally the created avatar. */
  uploadAvatar(file: File, name: string, body: 'F' | 'M', voice: string): Observable<HttpEvent<AvatarInfo>> {
    const form = new FormData();
    form.append('file', file);
    form.append('name', name);
    form.append('body', body);
    form.append('voice', voice);
    return this.http.post<AvatarInfo>(`${this.base}/avatars`, form, { reportProgress: true, observe: 'events' });
  }
  updateAvatar(id: string, patch: { name?: string; body?: 'F' | 'M'; voice?: string }): Observable<AvatarInfo> {
    return this.http.put<AvatarInfo>(`${this.base}/avatars/${id}`, patch);
  }
  deleteAvatar(id: string): Observable<void> { return this.http.delete<void>(`${this.base}/avatars/${id}`); }

  ask(question: string, history: Exchange[]): Observable<AskResponse> {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return this.http.post<AskResponse>(`${this.base}/ask`, { question, history, timezone });
  }
  organizeDump(transcript: string): Observable<DumpPlan> { return this.http.post<DumpPlan>(`${this.base}/dump`, { transcript }); }
  commitDump(items: DumpItem[], selfFacts: SelfFactItem[]): Observable<DumpResult> {
    return this.http.post<DumpResult>(`${this.base}/dump/commit`, { items, selfFacts });
  }
  selfFacts(): Observable<SelfFact[]> { return this.http.get<SelfFact[]>(`${this.base}/self`); }
  addSelfFact(f: SelfFactItem): Observable<SelfFact> { return this.http.post<SelfFact>(`${this.base}/self`, f); }
  updateSelfFact(id: number, f: SelfFactItem): Observable<SelfFact> { return this.http.put<SelfFact>(`${this.base}/self/${id}`, f); }
  forgetSelfFact(id: number): Observable<void> { return this.http.delete<void>(`${this.base}/self/${id}`); }
  voice(): Observable<VoiceInfo> { return this.http.get<VoiceInfo>(`${this.base}/voice`); }
  /** WAV of the text in a natural on-device voice. */
  speak(text: string, voice: string, speed: number): Observable<Blob> {
    return this.http.post(`${this.base}/voice/speak`, { text, voice, speed }, { responseType: 'blob' });
  }
  settings(): Observable<BrainSettings> { return this.http.get<BrainSettings>(`${this.base}/settings`); }
  updateSettings(body: BrainSettingsUpdate): Observable<BrainSettings> { return this.http.put<BrainSettings>(`${this.base}/settings`, body); }
}
