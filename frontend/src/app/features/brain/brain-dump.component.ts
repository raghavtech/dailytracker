import { Component, EventEmitter, NgZone, OnDestroy, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { BrainService } from '../../core/brain.service';
import { DumpItem, DumpKind, DumpResult, SELF_CATEGORIES, SelfCategory, SelfFactItem } from '../../core/brain.models';
import { VoiceDictation } from './voice-dictation';

interface ReviewItem extends DumpItem { keep: boolean; }
interface ReviewFact extends SelfFactItem { keep: boolean; }

const KIND_INFO: Record<DumpKind, { icon: string; label: string; where: string }> = {
  THOUGHT: { icon: '💭', label: 'Thought', where: 'Brain' },
  TODO: { icon: '✅', label: 'To-do', where: 'To-Dos' },
  NOTE: { icon: '📝', label: 'Note', where: 'Notes' },
  MEMORY: { icon: '📌', label: 'Memory', where: 'Memory Store' },
  GOAL: { icon: '🎯', label: 'Goal', where: 'Goals' }
};

/** Speak (or type) freely; the brain splits it into items you review before saving. */
@Component({
  selector: 'app-brain-dump',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './brain-dump.component.html',
  styleUrl: './brain-dump.component.scss'
})
export class BrainDumpComponent implements OnDestroy {
  @Output() closed = new EventEmitter<void>();
  @Output() saved = new EventEmitter<DumpResult>();

  private brain = inject(BrainService);
  private zone = inject(NgZone);

  readonly kinds = Object.keys(KIND_INFO) as DumpKind[];
  readonly kindInfo = KIND_INFO;
  readonly selfCategories = Object.keys(SELF_CATEGORIES) as SelfCategory[];
  readonly selfInfo = SELF_CATEGORIES;
  readonly dueOptions = [
    { value: -1, label: 'No date' }, { value: 0, label: 'Today' }, { value: 1, label: 'Tomorrow' },
    { value: 3, label: 'In 3 days' }, { value: 7, label: 'Next week' }, { value: 30, label: 'Next month' }
  ];
  readonly unavailable = VoiceDictation.unavailable();

  readonly stage = signal<'record' | 'review'>('record');
  readonly listening = signal(false);
  readonly interim = signal('');
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly byModel = signal(false);
  transcript = '';
  items: ReviewItem[] = [];
  facts: ReviewFact[] = [];

  private dictation = new VoiceDictation(
    text => this.zone.run(() => {
      if (!text) return;
      this.transcript = (this.transcript ? this.transcript.replace(/\s+$/, '') + ' ' : '') + text;
    }),
    text => this.zone.run(() => this.interim.set(text)),
    (on, err) => this.zone.run(() => {
      this.listening.set(on);
      if (err) this.error.set(err);
    })
  );

  ngOnDestroy() {
    this.dictation.stop();
  }

  toggleMic() {
    this.error.set(null);
    if (this.listening()) this.dictation.stop();
    else this.dictation.start();
  }

  organize() {
    this.dictation.stop();
    const text = (this.transcript + ' ' + this.interim()).trim();
    if (!text) return;
    this.busy.set(true);
    this.error.set(null);
    this.brain.organizeDump(text).subscribe({
      next: plan => {
        this.busy.set(false);
        this.byModel.set(plan.byModel);
        this.items = plan.items.map(i => ({ ...i, keep: true }));
        this.facts = (plan.selfFacts ?? []).map(f => ({ ...f, keep: true }));
        this.stage.set('review');
      },
      error: e => { this.busy.set(false); this.error.set(message(e)); }
    });
  }

  addItem() {
    this.items = [...this.items, { kind: 'THOUGHT', title: '', text: '', dueInDays: -1, keep: true }];
  }

  get keptCount() {
    return this.items.filter(i => i.keep && i.title.trim()).length + this.facts.filter(f => f.keep && f.statement.trim()).length;
  }

  save() {
    const items: DumpItem[] = this.items.filter(i => i.keep && i.title.trim())
      .map(({ kind, title, text, dueInDays }) => ({ kind, title: title.trim(), text: text.trim(), dueInDays: kind === 'TODO' ? +dueInDays : -1 }));
    const facts: SelfFactItem[] = this.facts.filter(f => f.keep && f.statement.trim())
      .map(({ category, statement }) => ({ category, statement: statement.trim() }));
    if (!items.length && !facts.length) return;
    this.busy.set(true);
    this.brain.commitDump(items, facts).subscribe({
      next: r => { this.busy.set(false); this.saved.emit(r); },
      error: e => { this.busy.set(false); this.error.set(message(e)); }
    });
  }

  close() {
    this.dictation.stop();
    this.closed.emit();
  }
}

function message(e: unknown): string {
  const err = e as HttpErrorResponse;
  return err?.error?.message ?? err?.message ?? 'Something went wrong';
}
