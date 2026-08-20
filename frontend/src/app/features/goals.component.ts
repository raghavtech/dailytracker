import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Goal, GoalStatus } from '../core/models';

@Component({
  selector: 'app-goals',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Goals</h1><p class="muted">What you're working toward, with progress and target dates.</p></header>

  <div class="card">
    <div class="form-row">
      <div class="field" style="flex: 2 1 220px;">
        <label>Goal</label>
        <input [(ngModel)]="draft.title" placeholder="e.g. Run a half marathon">
      </div>
      <div class="field"><label>Category</label><input [(ngModel)]="draft.category" placeholder="Health, Career…"></div>
      <div class="field"><label>Target date</label><input type="date" [(ngModel)]="draft.targetDate"></div>
      <button (click)="save()" [disabled]="!draft.title.trim()">{{ editingId ? 'Save changes' : 'Add' }}</button>
      <button *ngIf="editingId" class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
    <div class="field"><label>Description</label><textarea [(ngModel)]="draft.description" placeholder="What success looks like"></textarea></div>
  </div>

  <div *ngIf="items.length === 0" class="empty">No goals set yet.</div>

  <div *ngFor="let g of items" class="card">
    <div class="row-between">
      <div style="flex:1;">
        <strong>{{ g.title }}</strong>
        <div class="small muted mt">
          <span *ngIf="g.category" class="badge info">{{ g.category }}</span>
          <span class="badge" [ngClass]="statusClass(g.status)">{{ g.status }}</span>
          <span *ngIf="g.targetDate"> · 🎯 {{ g.targetDate }}</span>
        </div>
        <p *ngIf="g.description" class="small mt">{{ g.description }}</p>
        <div class="mt" style="max-width:360px;">
          <div class="progress"><span [style.width.%]="g.progress"></span></div>
          <div class="progress-controls small mt">
            <input type="range" min="0" max="100" step="5" [(ngModel)]="g.progress" (change)="updateProgress(g)">
            <span class="muted">{{ g.progress }}%</span>
          </div>
        </div>
      </div>
      <div>
        <select [ngModel]="g.status" (ngModelChange)="setStatus(g, $event)">
          <option value="ACTIVE">Active</option>
          <option value="ACHIEVED">Achieved</option>
          <option value="PAUSED">Paused</option>
          <option value="DROPPED">Dropped</option>
        </select>
        <button class="ghost mt" (click)="edit(g)">Edit</button>
        <button class="danger mt" (click)="remove(g)">Delete</button>
      </div>
    </div>
  </div>
  `,
  styles: [`.progress-controls{display:flex;align-items:center;gap:.5rem}.progress-controls input{width:220px}`]
})
export class GoalsComponent implements OnInit {
  private api = inject(ApiService);
  items: Goal[] = [];
  draft: Goal = this.blank();
  editingId: number | null = null;

  ngOnInit() { this.load(); }
  blank(): Goal { return { title: '', progress: 0, status: 'ACTIVE' }; }
  load() { this.api.goals.list().subscribe(d => this.items = d); }
  statusClass(s: GoalStatus) { return s === 'ACHIEVED' ? 'success' : s === 'ACTIVE' ? 'info' : 'muted'; }
  edit(g: Goal) { this.editingId = g.id!; this.draft = { ...g }; }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }
  save() {
    if (!this.draft.title.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.goals.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.goals.create(this.draft).subscribe(done);
    }
  }
  updateProgress(g: Goal) { this.api.goals.update(g.id!, g).subscribe(); }
  setStatus(g: Goal, status: GoalStatus) { this.api.goals.update(g.id!, { ...g, status }).subscribe(() => this.load()); }
  remove(g: Goal) { this.api.goals.remove(g.id!).subscribe(() => this.load()); }
}
