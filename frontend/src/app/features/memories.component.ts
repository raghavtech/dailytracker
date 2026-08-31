import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { MemoryItem } from '../core/models';

@Component({
  selector: 'app-memories',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Memory Store</h1><p class="muted">Things you don't want to forget. Pin the important ones.</p></header>

  <div class="card">
    <div class="field"><label>Title</label><input [(ngModel)]="draft.title" placeholder="What to remember"></div>
    <div class="field"><label>Details</label><textarea [(ngModel)]="draft.content" placeholder="The thing itself"></textarea></div>
    <div class="form-row">
      <div class="field"><label>Tags</label><input [(ngModel)]="draft.tags" placeholder="comma,separated"></div>
      <label class="checkbox-field"><input type="checkbox" [(ngModel)]="draft.pinned"> Pin</label>
      <button (click)="save()" [disabled]="!draft.title.trim()">{{ editingId ? 'Save changes' : 'Save' }}</button>
      <button *ngIf="editingId" class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
  </div>

  <div *ngIf="items.length === 0" class="empty">Nothing stored yet.</div>

  <div class="list" *ngIf="items.length">
    <div *ngFor="let m of items" class="list-item">
      <div class="list-row" (click)="toggle(m)">
        <span class="list-caret" [class.open]="isOpen(m)">▶</span>
        <span class="list-title">{{ m.pinned ? '📌 ' : '' }}{{ m.title }}</span>
        <span class="list-tags"><span *ngFor="let tag of tags(m)" class="tag">{{ tag }}</span></span>
        <span class="list-actions">
          <button class="ghost" (click)="togglePin(m); $event.stopPropagation()">{{ m.pinned ? 'Unpin' : 'Pin' }}</button>
          <button class="ghost" (click)="edit(m); $event.stopPropagation()">Edit</button>
          <button class="danger" (click)="remove(m); $event.stopPropagation()">Delete</button>
        </span>
      </div>
      <div class="list-body" *ngIf="isOpen(m)">
        <pre *ngIf="m.content; else noBody">{{ m.content }}</pre>
        <ng-template #noBody><p class="small muted mt">No details.</p></ng-template>
      </div>
    </div>
  </div>
  `,
  styles: [`.tag{margin-right:.3rem}`]
})
export class MemoriesComponent implements OnInit {
  private api = inject(ApiService);
  items: MemoryItem[] = [];
  draft: MemoryItem = this.blank();
  editingId: number | null = null;
  expanded = new Set<number>();

  ngOnInit() { this.load(); }
  blank(): MemoryItem { return { title: '', content: '', pinned: false }; }
  load() { this.api.memories.list().subscribe(d => this.items = d); }
  tags(m: MemoryItem) { return (m.tags || '').split(',').map(t => t.trim()).filter(Boolean); }
  isOpen(m: MemoryItem) { return this.expanded.has(m.id!); }
  toggle(m: MemoryItem) { this.isOpen(m) ? this.expanded.delete(m.id!) : this.expanded.add(m.id!); }
  edit(m: MemoryItem) { this.editingId = m.id!; this.draft = { ...m }; }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }
  save() {
    if (!this.draft.title.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.memories.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.memories.create(this.draft).subscribe(done);
    }
  }
  togglePin(m: MemoryItem) { this.api.memories.update(m.id!, { ...m, pinned: !m.pinned }).subscribe(() => this.load()); }
  remove(m: MemoryItem) { this.api.memories.remove(m.id!).subscribe(() => this.load()); }
}
