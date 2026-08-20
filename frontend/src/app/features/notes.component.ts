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

  <div class="grid">
    <div *ngFor="let n of items" class="card">
      <div class="row-between"><strong>{{ n.title }}</strong>
        <div>
          <button class="ghost" (click)="edit(n)">Edit</button>
          <button class="danger" (click)="remove(n)">Delete</button>
        </div>
      </div>
      <p *ngIf="n.content" class="small mt" style="white-space:pre-wrap;">{{ n.content }}</p>
      <div class="mt"><span *ngFor="let tag of tags(n)" class="tag">{{ tag }}</span></div>
      <div class="small muted mt">Updated {{ n.updatedAt | date:'medium' }}</div>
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

  ngOnInit() { this.load(); }
  blank(): Note { return { title: '', content: '' }; }
  load() { this.api.notes.list().subscribe(d => this.items = d); }
  tags(n: Note) { return (n.tags || '').split(',').map(t => t.trim()).filter(Boolean); }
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
