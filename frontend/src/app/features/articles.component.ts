import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Article } from '../core/models';

const UNCATEGORIZED = 'Uncategorized';

@Component({
  selector: 'app-articles',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Bookmarks</h1><p class="muted">Links you saved from the browser — search them, group them by topic, star the ones worth keeping.</p></header>

  <!-- Edit form: shown only while editing an existing bookmark. New links are added from the browser extension. -->
  <div class="card" *ngIf="editingId">
    <div class="form-row">
      <div class="field" style="flex: 3 1 260px;">
        <label>URL</label>
        <input [(ngModel)]="draft.url" placeholder="https://…" (blur)="autoFillTitle()" (keyup.enter)="save()">
      </div>
      <div class="field" style="flex: 2 1 200px;">
        <label>Title <span class="muted small">(optional)</span></label>
        <input [(ngModel)]="draft.title" placeholder="Auto-filled from the URL">
      </div>
      <div class="field">
        <label>Category</label>
        <input list="cat-suggestions" [(ngModel)]="draft.category" placeholder="Topic / shelf">
        <datalist id="cat-suggestions">
          <option *ngFor="let c of categoryOptions()" [value]="c"></option>
        </datalist>
      </div>
      <label class="checkbox-field"><input type="checkbox" [(ngModel)]="draft.favorite"> ★ Favorite</label>
    </div>
    <div class="form-row">
      <div class="field"><label>Source</label><input [(ngModel)]="draft.source" placeholder="Publication"></div>
      <div class="field"><label>Tags</label><input [(ngModel)]="draft.tags" placeholder="comma,separated"></div>
      <div class="field"><label>Read date</label><input type="date" [(ngModel)]="draft.readDate"></div>
      <div class="field" style="flex: 2 1 200px;"><label>Notes</label><input [(ngModel)]="draft.notes" placeholder="Why it mattered"></div>
      <button (click)="save()" [disabled]="!draft.url.trim()">Save changes</button>
      <button class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
  </div>

  <!-- favorites + search -->
  <div class="filter-bar">
    <button class="ghost" [class.active]="!favOnly" (click)="favOnly = false">All ({{ items.length }})</button>
    <button class="ghost" [class.active]="favOnly" (click)="favOnly = true">★ Favorites ({{ favCount }})</button>
    <input class="search" [(ngModel)]="search" placeholder="🔍 Search by title or URL…">
  </div>

  <!-- active tag filter indicator -->
  <div *ngIf="activeTag" class="active-tag small">
    Filtering by tag: <span class="tag">{{ activeTag }}</span>
    <button class="ghost" (click)="activeTag = null">clear ✕</button>
  </div>

  <!-- category chips -->
  <div class="chips">
    <button class="chip" [class.active]="!activeCategory" (click)="activeCategory = null">All topics</button>
    <button *ngFor="let c of categoriesInView()" class="chip" [class.active]="activeCategory === c"
            (click)="toggleCategory(c)">{{ c }} ({{ countInCategory(c) }})</button>
    <button class="chip chip-add" (click)="managingCategories = !managingCategories">
      {{ managingCategories ? 'Done' : '+ Categories' }}
    </button>
  </div>

  <!-- category manager: create categories ahead of use (they also show up in the extension's menu) -->
  <div class="card" *ngIf="managingCategories">
    <div class="form-row">
      <div class="field" style="flex: 2 1 240px;">
        <label>New category</label>
        <input [(ngModel)]="newCategory" placeholder="e.g. Distributed Training" maxlength="100"
               (keyup.enter)="addCategory()">
      </div>
      <button (click)="addCategory()" [disabled]="!newCategory.trim()">Add category</button>
    </div>
    <p *ngIf="categoryError" class="small error-text">{{ categoryError }}</p>
    <div class="small muted mt">Your categories</div>
    <div class="chips mt" *ngIf="mine.length; else noMine">
      <span *ngFor="let c of mine" class="chip chip-owned">
        {{ c }} <span class="muted">({{ totalInCategory(c) }})</span>
        <button class="chip-x" (click)="removeCategory(c)" [attr.aria-label]="'Remove ' + c" title="Remove">✕</button>
      </span>
    </div>
    <ng-template #noMine><p class="small muted">None yet — the starter topics are always available.</p></ng-template>
  </div>

  <div *ngIf="baseFiltered().length === 0" class="empty">
    {{ emptyMessage() }}
  </div>

  <!-- grouped by category -->
  <div *ngFor="let cat of shownCategories()" class="cat-group">
    <h3 class="cat-head">{{ cat }} <span class="muted small">· {{ countInCategory(cat) }}</span></h3>

    <div *ngFor="let a of itemsInCategory(cat)" class="card">
      <div class="row-between">
        <div>
          <a [href]="a.url" target="_blank" rel="noopener"><strong>{{ a.title }}</strong></a>
          <div class="small muted mt">
            <span *ngIf="a.source" class="badge info">{{ a.source }}</span>
            <span *ngIf="a.readDate"> · 📖 {{ a.readDate }}</span>
          </div>
          <p *ngIf="a.notes" class="small mt">{{ a.notes }}</p>
          <div class="mt">
            <button *ngFor="let tag of tags(a)" class="tag tag-btn" (click)="filterTag(tag)">{{ tag }}</button>
          </div>
        </div>
        <div>
          <button class="ghost" (click)="toggleFav(a)">{{ a.favorite ? '★' : '☆' }}</button>
          <button class="ghost" (click)="edit(a)">Edit</button>
          <button class="danger" (click)="remove(a)">Delete</button>
        </div>
      </div>
    </div>
  </div>
  `,
  styles: [`
    .filter-bar{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap;margin-bottom:.6rem}
    .filter-bar button.active{background:rgba(79,70,229,.12)}
    .search{flex:1 1 200px;max-width:320px;margin-left:auto}
    .active-tag{display:flex;align-items:center;gap:.4rem;margin-bottom:.5rem}
    .chips{display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:1rem}
    .chip{background:var(--surface-alt);color:var(--text);border:1px solid var(--border);
          border-radius:999px;padding:.3rem .7rem;font-size:.8rem;font-weight:600}
    .chip.active{background:var(--primary);color:#fff;border-color:var(--primary)}
    .chip-add{border-style:dashed;color:var(--primary)}
    .chip-owned{display:inline-flex;align-items:center;gap:.3rem}
    .chip-x{background:none;border:none;color:var(--text);padding:0 .1rem;font-size:.75rem;cursor:pointer;opacity:.6}
    .chip-x:hover{opacity:1;color:var(--danger)}
    .error-text{color:var(--danger)}
    .cat-group{margin-bottom:1.25rem}
    .cat-head{margin:.25rem 0 .6rem;padding-bottom:.35rem;border-bottom:2px solid var(--border);font-size:1rem}
    .tag{margin-right:.3rem}
    .tag-btn{cursor:pointer;border:none;font:inherit}
    .tag-btn:hover{background:var(--primary);color:#fff}
  `]
})
export class ArticlesComponent implements OnInit {
  private api = inject(ApiService);
  items: Article[] = [];
  favOnly = false;
  search = '';
  activeCategory: string | null = null;
  activeTag: string | null = null;
  draft: Article = this.blank();
  editingId: number | null = null;
  // Starter taxonomy plus any categories already in use, served by the backend.
  suggested: string[] = [];
  // The user's own categories (created or in use, excluding the starter set).
  mine: string[] = [];
  managingCategories = false;
  newCategory = '';
  categoryError = '';

  get favCount() { return this.items.filter(a => a.favorite).length; }

  ngOnInit() { this.load(); }
  blank(): Article { return { title: '', url: '', readDate: new Date().toISOString().slice(0, 10), favorite: false }; }
  load() {
    this.api.articles.list().subscribe(d => this.items = d);
    this.loadCategories();
  }
  loadCategories() {
    this.api.articleCategories().subscribe(c => this.suggested = c);
    this.api.myArticleCategories().subscribe(c => this.mine = c);
  }

  // ----- category management -----
  addCategory() {
    const name = this.newCategory.trim();
    if (!name) return;
    this.categoryError = '';
    this.api.addArticleCategory(name).subscribe({
      next: () => { this.newCategory = ''; this.loadCategories(); },
      error: e => this.categoryError = e?.error?.message || 'Could not add the category.'
    });
  }
  removeCategory(name: string) {
    const n = this.totalInCategory(name);
    const msg = n
      ? `Remove "${name}"? Its ${n} bookmark${n === 1 ? '' : 's'} will become Uncategorized.`
      : `Remove "${name}"?`;
    if (!confirm(msg)) return;
    this.categoryError = '';
    this.api.removeArticleCategory(name).subscribe({
      next: () => {
        if (this.activeCategory?.toLowerCase() === name.toLowerCase()) this.activeCategory = null;
        this.load();
      },
      error: e => this.categoryError = e?.error?.message || 'Could not remove the category.'
    });
  }
  /** Bookmarks under a category across everything (ignoring the current filters). */
  totalInCategory(cat: string): number {
    const c = cat.toLowerCase();
    return this.items.filter(a => (a.category || '').trim().toLowerCase() === c).length;
  }

  // ----- filtering pipeline -----
  private label(a: Article) { return (a.category || '').trim() || UNCATEGORIZED; }

  baseFiltered(): Article[] {
    const q = this.search.trim().toLowerCase();
    return this.items.filter(a => {
      if (this.favOnly && !a.favorite) return false;
      if (this.activeTag && !this.tags(a).includes(this.activeTag)) return false;
      if (q) {
        // Match the search string against the title or URL substring only.
        const hay = [a.title, a.url].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /** Distinct categories present in the current view, ordered: suggested first, then alpha, Uncategorized last. */
  categoriesInView(): string[] {
    const present = new Set(this.baseFiltered().map(a => this.label(a)));
    const cats = [...present];
    return cats.sort((x, y) => {
      if (x === UNCATEGORIZED) return 1;
      if (y === UNCATEGORIZED) return -1;
      const ix = this.suggested.indexOf(x), iy = this.suggested.indexOf(y);
      if (ix !== -1 || iy !== -1) return (ix === -1 ? 99 : ix) - (iy === -1 ? 99 : iy);
      return x.localeCompare(y);
    });
  }

  shownCategories(): string[] {
    const all = this.categoriesInView();
    return this.activeCategory ? all.filter(c => c === this.activeCategory) : all;
  }

  itemsInCategory(cat: string): Article[] {
    return this.baseFiltered().filter(a => this.label(a) === cat);
  }
  countInCategory(cat: string): number { return this.itemsInCategory(cat).length; }

  /** Category suggestions for the datalist: the starter set, created ones, and any already in use. */
  categoryOptions(): string[] {
    const used = this.items.map(a => (a.category || '').trim()).filter(Boolean);
    return [...new Set([...this.suggested, ...used])];
  }

  toggleCategory(c: string) { this.activeCategory = this.activeCategory === c ? null : c; }
  filterTag(tag: string) { this.activeTag = this.activeTag === tag ? null : tag; }

  emptyMessage(): string {
    if (this.favOnly) return 'No favorites yet — star a link to keep it here.';
    if (this.activeTag || this.search.trim()) return 'No bookmarks match this filter.';
    return 'No links saved yet — save one from the browser extension.';
  }

  tags(a: Article) { return (a.tags || '').split(',').map(t => t.trim()).filter(Boolean); }
  edit(a: Article) { this.editingId = a.id!; this.draft = { ...a }; window.scrollTo({ top: 0, behavior: 'smooth' }); }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }

  /** Derives a readable title from the URL's host when the title is left blank. */
  autoFillTitle() {
    if (!this.draft.title?.trim() && this.draft.url?.trim()) {
      this.draft.title = this.deriveTitle(this.draft.url);
    }
  }
  private deriveTitle(url: string): string {
    try {
      const normalized = url.trim().includes('://') ? url.trim() : 'https://' + url.trim();
      return new URL(normalized).hostname.replace(/^www\./, '');
    } catch {
      return url.trim();
    }
  }

  save() {
    if (!this.draft.url?.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.articles.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.articles.create(this.draft).subscribe(done);
    }
  }
  toggleFav(a: Article) { this.api.articles.update(a.id!, { ...a, favorite: !a.favorite }).subscribe(() => this.load()); }
  remove(a: Article) { this.api.articles.remove(a.id!).subscribe(() => this.load()); }
}
