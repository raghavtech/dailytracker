import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Note } from '../core/models';

@Component({
  selector: 'app-notes',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Notes</h1><p class="muted">Free-form notes for anything.</p></header>

  <div class="card">
    <div class="field"><label>Title</label><input [(ngModel)]="draft.title" placeholder="Note title"></div>
    <div class="field"><label>Content</label><textarea [(ngModel)]="draft.content" placeholder="Write it down…" style="min-height:100px;"></textarea></div>
    <div class="form-row">
      <div class="field"><label>Tags</label><input [(ngModel)]="draft.tags" placeholder="comma,separated"></div>
      <button (click)="save()" [disabled]="!draft.title.trim()">{{ editingId ? 'Save changes' : 'Save note' }}</button>
      <button *ngIf="editingId" class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
  </div>

  <div *ngIf="items.length === 0" class="empty">No notes yet.</div>

  <div class="list" *ngIf="items.length">
    <div *ngFor="let n of items" class="list-item">
      <div class="list-row" (click)="toggle(n)">
        <span class="list-caret" [class.open]="isOpen(n)">▶</span>
        <span class="list-title">{{ n.title }}</span>
        <span class="list-tags"><span *ngFor="let tag of tags(n)" class="tag">{{ tag }}</span></span>
        <span class="list-meta">{{ n.updatedAt | date:'mediumDate' }}</span>
        <span class="list-actions">
          <button class="ghost" (click)="edit(n); $event.stopPropagation()">Edit</button>
          <button class="danger" (click)="remove(n); $event.stopPropagation()">Delete</button>
        </span>
      </div>
      <div class="list-body" *ngIf="isOpen(n)">
        <pre *ngIf="n.content; else noBody">{{ n.content }}</pre>
        <ng-template #noBody><p class="small muted mt">No content.</p></ng-template>
      </div>
    </div>
  </div>
  `,
  styles: [`.tag{margin-right:.3rem}`]
})
export class NotesComponent implements OnInit {
  private api = inject(ApiService);
  items: Note[] = [];
  draft: Note = this.blank();
  editingId: number | null = null;
  expanded = new Set<number>();

  ngOnInit() { this.load(); }
  blank(): Note { return { title: '', content: '' }; }
  load() { this.api.notes.list().subscribe(d => this.items = d); }
  tags(n: Note) { return (n.tags || '').split(',').map(t => t.trim()).filter(Boolean); }
  isOpen(n: Note) { return this.expanded.has(n.id!); }
  toggle(n: Note) { this.isOpen(n) ? this.expanded.delete(n.id!) : this.expanded.add(n.id!); }
  edit(n: Note) { this.editingId = n.id!; this.draft = { ...n }; }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }
  save() {
    if (!this.draft.title.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.notes.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.notes.create(this.draft).subscribe(done);
    }
  }
  remove(n: Note) { this.api.notes.remove(n.id!).subscribe(() => this.load()); }
}
