import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Activity } from '../core/models';

@Component({
  selector: 'app-activities',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Daily Activities</h1><p class="muted">Log what you did each day.</p></header>

  <div class="card">
    <div class="form-row">
      <div class="field" style="flex: 2 1 200px;">
        <label>Activity</label>
        <input [(ngModel)]="draft.title" placeholder="e.g. Morning run" (keyup.enter)="save()">
      </div>
      <div class="field">
        <label>Category</label>
        <input [(ngModel)]="draft.category" placeholder="Health, Work…">
      </div>
      <div class="field">
        <label>Date</label>
        <input type="date" [(ngModel)]="draft.activityDate">
      </div>
      <div class="field" style="flex: 0 1 120px;">
        <label>Minutes</label>
        <input type="number" [(ngModel)]="draft.durationMinutes" min="0">
      </div>
      <button (click)="save()" [disabled]="!draft.title.trim()">{{ editingId ? 'Save changes' : 'Add' }}</button>
      <button *ngIf="editingId" class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
    <div class="field">
      <label>Notes</label>
      <textarea [(ngModel)]="draft.description" placeholder="Optional details"></textarea>
    </div>
  </div>

  <div *ngIf="items.length === 0" class="empty">No activities logged yet.</div>

  <div *ngFor="let a of items" class="card">
    <div class="row-between">
      <div>
        <strong>{{ a.title }}</strong>
        <div class="small muted mt">
          <span *ngIf="a.category" class="badge info">{{ a.category }}</span>
          <span *ngIf="a.activityDate"> · 📆 {{ a.activityDate }}</span>
          <span *ngIf="a.durationMinutes"> · ⏱ {{ a.durationMinutes }} min</span>
        </div>
        <p *ngIf="a.description" class="small mt">{{ a.description }}</p>
      </div>
      <div>
        <button class="ghost" (click)="edit(a)">Edit</button>
        <button class="danger" (click)="remove(a)">Delete</button>
      </div>
    </div>
  </div>
  `
})
export class ActivitiesComponent implements OnInit {
  private api = inject(ApiService);
  items: Activity[] = [];
  draft: Activity = this.blank();
  editingId: number | null = null;

  ngOnInit() { this.load(); }
  blank(): Activity { return { title: '', activityDate: new Date().toISOString().slice(0, 10) }; }
  load() { this.api.activities.list().subscribe(d => this.items = d); }
  edit(a: Activity) { this.editingId = a.id!; this.draft = { ...a }; }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }
  save() {
    if (!this.draft.title.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.activities.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.activities.create(this.draft).subscribe(done);
    }
  }
  remove(a: Activity) { this.api.activities.remove(a.id!).subscribe(() => this.load()); }
}
