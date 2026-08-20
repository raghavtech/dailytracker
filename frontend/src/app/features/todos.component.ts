import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Todo, TodoStatus } from '../core/models';

@Component({
  selector: 'app-todos',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header class="page-head">
    <h1>To-Dos</h1>
    <p class="muted">Short and long-term tasks with target dates.</p>
  </header>

  <div class="card">
    <div class="form-row">
      <div class="field" style="flex: 2 1 220px;">
        <label>Task</label>
        <input [(ngModel)]="draft.title" placeholder="What needs doing?" (keyup.enter)="save()">
      </div>
      <div class="field">
        <label>Horizon</label>
        <select [(ngModel)]="draft.horizon">
          <option value="SHORT_TERM">Short-term</option>
          <option value="LONG_TERM">Long-term</option>
        </select>
      </div>
      <div class="field">
        <label>Priority</label>
        <select [(ngModel)]="draft.priority">
          <option value="LOW">Low</option>
          <option value="MEDIUM">Medium</option>
          <option value="HIGH">High</option>
        </select>
      </div>
      <div class="field">
        <label>Target date</label>
        <input type="date" [(ngModel)]="draft.targetDate">
      </div>
      <button (click)="save()" [disabled]="!draft.title.trim()">{{ editingId ? 'Save changes' : 'Add' }}</button>
      <button *ngIf="editingId" class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
  </div>

  <div class="filter-bar">
    <button class="ghost" [class.active]="filter==='ALL'" (click)="setFilter('ALL')">All</button>
    <button class="ghost" [class.active]="filter==='SHORT_TERM'" (click)="setFilter('SHORT_TERM')">Short-term</button>
    <button class="ghost" [class.active]="filter==='LONG_TERM'" (click)="setFilter('LONG_TERM')">Long-term</button>
  </div>

  <div *ngIf="items.length === 0" class="empty">No tasks yet — add your first one above.</div>

  <div *ngFor="let t of items" class="card">
    <div class="row-between">
      <div>
        <label class="done-toggle">
          <input type="checkbox" [checked]="t.status === 'DONE'" (change)="toggleDone(t)">
          <span [class.done]="t.status === 'DONE'">{{ t.title }}</span>
        </label>
        <div class="small muted mt">
          <span class="badge" [ngClass]="t.priority.toLowerCase()">{{ t.priority }}</span>
          <span class="badge info">{{ t.horizon === 'SHORT_TERM' ? 'Short-term' : 'Long-term' }}</span>
          <span class="badge" [ngClass]="statusClass(t.status)">{{ t.status.replace('_', ' ') }}</span>
          <span *ngIf="t.targetDate"> · 🎯 {{ t.targetDate }}</span>
        </div>
      </div>
      <div>
        <button class="ghost" (click)="cycleStatus(t)">Advance</button>
        <button class="ghost" (click)="edit(t)">Edit</button>
        <button class="danger" (click)="remove(t)">Delete</button>
      </div>
    </div>
  </div>
  `,
  styles: [`
    .page-head { margin-bottom: 1rem; }
    .filter-bar { display: flex; gap: 0.4rem; margin-bottom: 0.75rem; }
    .filter-bar button.active { background: rgba(79,70,229,0.12); }
    .done-toggle { display: flex; align-items: center; gap: 0.5rem; font-weight: 600; cursor: pointer; }
    .done-toggle input { width: auto; }
    .done { text-decoration: line-through; color: var(--text-muted); }
  `]
})
export class TodosComponent implements OnInit {
  private api = inject(ApiService);
  items: Todo[] = [];
  filter: 'ALL' | 'SHORT_TERM' | 'LONG_TERM' = 'ALL';
  draft: Todo = this.blank();
  editingId: number | null = null;

  ngOnInit() { this.load(); }

  blank(): Todo {
    return { title: '', horizon: 'SHORT_TERM', status: 'TODO', priority: 'MEDIUM' };
  }

  load() {
    const params = this.filter === 'ALL' ? undefined : { horizon: this.filter };
    this.api.todos.list(params).subscribe(data => this.items = data);
  }

  setFilter(f: 'ALL' | 'SHORT_TERM' | 'LONG_TERM') { this.filter = f; this.load(); }

  edit(t: Todo) { this.editingId = t.id!; this.draft = { ...t }; }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }

  save() {
    if (!this.draft.title.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.todos.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.todos.create(this.draft).subscribe(done);
    }
  }

  toggleDone(t: Todo) {
    const updated = { ...t, status: (t.status === 'DONE' ? 'TODO' : 'DONE') as TodoStatus };
    this.api.todos.update(t.id!, updated).subscribe(() => this.load());
  }

  cycleStatus(t: Todo) {
    const order: TodoStatus[] = ['TODO', 'IN_PROGRESS', 'DONE'];
    const next = order[(order.indexOf(t.status) + 1) % order.length];
    this.api.todos.update(t.id!, { ...t, status: next }).subscribe(() => this.load());
  }

  statusClass(s: TodoStatus) {
    return s === 'DONE' ? 'success' : s === 'IN_PROGRESS' ? 'medium' : 'muted';
  }

  remove(t: Todo) {
    this.api.todos.remove(t.id!).subscribe(() => this.load());
  }
}
