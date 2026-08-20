import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Quote } from '../core/models';

@Component({
  selector: 'app-quotes',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Inspirational Quotes</h1><p class="muted">Words worth keeping close.</p></header>

  <div class="card">
    <div class="field"><label>Quote</label><textarea [(ngModel)]="draft.text" placeholder="“…”"></textarea></div>
    <div class="form-row">
      <div class="field"><label>Author</label><input [(ngModel)]="draft.author" placeholder="Who said it"></div>
      <div class="field"><label>Source</label><input [(ngModel)]="draft.source" placeholder="Book, talk…"></div>
      <label class="checkbox-field"><input type="checkbox" [(ngModel)]="draft.favorite"> Favorite</label>
      <button (click)="save()" [disabled]="!draft.text.trim()">{{ editingId ? 'Save changes' : 'Add' }}</button>
      <button *ngIf="editingId" class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
  </div>

  <div class="filter-bar">
    <button class="ghost" [class.active]="!favOnly" (click)="setFav(false)">All</button>
    <button class="ghost" [class.active]="favOnly" (click)="setFav(true)">★ Favorites</button>
  </div>

  <div *ngIf="items.length === 0" class="empty">No quotes yet.</div>

  <div class="grid">
    <div *ngFor="let q of items" class="card quote-card">
      <blockquote>“{{ q.text }}”</blockquote>
      <div class="small muted mt">— {{ q.author || 'Unknown' }}<span *ngIf="q.source">, {{ q.source }}</span></div>
      <div class="row-between mt">
        <button class="ghost" (click)="toggleFav(q)">{{ q.favorite ? '★ Favorite' : '☆ Favorite' }}</button>
        <span>
          <button class="ghost" (click)="edit(q)">Edit</button>
          <button class="danger" (click)="remove(q)">Delete</button>
        </span>
      </div>
    </div>
  </div>
  `,
  styles: [`
    .filter-bar{display:flex;gap:.4rem;margin-bottom:.75rem}.filter-bar button.active{background:rgba(79,70,229,.12)}
    .quote-card blockquote{margin:0;font-size:1.05rem;line-height:1.5;border-left:3px solid var(--primary);padding-left:.75rem}
  `]
})
export class QuotesComponent implements OnInit {
  private api = inject(ApiService);
  items: Quote[] = [];
  favOnly = false;
  draft: Quote = this.blank();
  editingId: number | null = null;

  ngOnInit() { this.load(); }
  blank(): Quote { return { text: '', author: '', favorite: false }; }
  load() { this.api.quotes.list(this.favOnly ? { favorites: true } : undefined).subscribe(d => this.items = d); }
  setFav(v: boolean) { this.favOnly = v; this.load(); }
  edit(q: Quote) { this.editingId = q.id!; this.draft = { ...q }; }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }
  save() {
    if (!this.draft.text.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.quotes.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.quotes.create(this.draft).subscribe(done);
    }
  }
  toggleFav(q: Quote) { this.api.quotes.update(q.id!, { ...q, favorite: !q.favorite }).subscribe(() => this.load()); }
  remove(q: Quote) { this.api.quotes.remove(q.id!).subscribe(() => this.load()); }
}
