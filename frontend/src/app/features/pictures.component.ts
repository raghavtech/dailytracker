import { Component, OnInit, OnDestroy, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, timer, switchMap, takeWhile, Subscription } from 'rxjs';
import { ApiService } from '../core/api.service';
import { UploadService } from '../core/upload.service';
import { Job, Picture, PictureOverview } from '../core/models';

type FolderKey = 'all' | 'none' | number;
const PAGE_SIZE = 10;

@Component({
  selector: 'app-pictures',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Pictures</h1><p class="muted">Images you want to keep — organized into folders.</p></header>

  <!-- non-blocking background progress (upload / delete) -->
  <div class="busy-banner" *ngIf="busyActive">
    <span class="small">{{ busyLabel }} {{ busyDone }} of {{ busyTotal }}…
      <span class="muted">(keeps running in the background)</span>
    </span>
    <div class="progress"><span [style.width.%]="busyPct()"></span></div>
  </div>

  <!-- upload -->
  <div class="card">
    <div class="form-row">
      <div class="field" style="flex:2 1 240px;">
        <label>Image files <span class="muted small">(select multiple)</span></label>
        <input type="file" accept="image/*" multiple (change)="pick($event)">
      </div>
      <div class="field"><label>Tags</label><input [(ngModel)]="tags" placeholder="comma,separated"></div>
      <button (click)="upload()" [disabled]="files.length === 0 || uploadSvc.active()">
        {{ uploadSvc.active() ? 'Uploading…' : (files.length > 1 ? 'Upload ' + files.length + ' photos' : 'Upload') }}
      </button>
    </div>
    <div class="small muted">New photos go to <strong>{{ uploadTargetName() }}</strong>.</div>
  </div>

  <!-- bulk folder upload -->
  <div class="card">
    <strong>📂 Bulk folder upload</strong>
    <div class="small muted">Pick a folder — every image inside it and all its subfolders uploads to <strong>{{ uploadTargetName() }}</strong> (in parallel for speed).</div>
    <div class="form-row" style="margin-top:.5rem">
      <div class="field" style="flex:2 1 240px;">
        <label>Choose a folder</label>
        <input type="file" webkitdirectory multiple (change)="pickFolder($event)">
      </div>
      <button (click)="bulkUpload()" [disabled]="bulkFiles.length === 0 || uploadSvc.active()">
        {{ uploadSvc.active() ? 'Uploading…' : (bulkFiles.length ? 'Upload ' + bulkFiles.length + ' images' : 'Upload folder') }}
      </button>
    </div>
    <div class="small muted" *ngIf="bulkScanned > 0">
      Found <strong>{{ bulkFiles.length }}</strong> image{{ bulkFiles.length === 1 ? '' : 's' }} across {{ bulkScanned }} file{{ bulkScanned === 1 ? '' : 's' }} in the folder.
    </div>
  </div>

  <!-- FOLDER-FIRST LANDING -->
  <ng-container *ngIf="view === 'folders'">
    <div class="bar">
      <div class="folder-new" *ngIf="!folderSelect">
        <input [(ngModel)]="newFolderName" placeholder="New folder name" (keyup.enter)="createFolder()">
        <button class="secondary" (click)="createFolder()" [disabled]="!newFolderName.trim()">+ Create folder</button>
      </div>
      <button *ngIf="!folderSelect && (overview?.unfiled || 0) > 0" class="secondary"
              (click)="autoOrganize()" [disabled]="busyActive"
              title="File unfiled photos into albums based on the folders they were uploaded from">
        ✨ Auto-organize {{ overview?.unfiled }} unfiled
      </button>
      <span class="spacer"></span>
      <ng-container *ngIf="(overview?.folders?.length || 0) > 0">
        <button *ngIf="!folderSelect" class="secondary" (click)="folderSelect = true">Edit</button>
        <ng-container *ngIf="folderSelect">
          <span class="muted small">{{ selectedFolderIds.size }} selected</span>
          <button class="danger" (click)="deleteSelectedFolders()" [disabled]="selectedFolderIds.size === 0">Delete</button>
          <button class="ghost" (click)="exitFolderSelect()">Cancel</button>
        </ng-container>
      </ng-container>
    </div>

    <div class="folder-grid" *ngIf="overview as o">
      <ng-container *ngIf="!folderSelect">
        <button class="folder-tile" (click)="openFolder('all', 'All photos')">
          <span class="folder-ico">🗂️</span><span class="folder-name">All photos</span>
          <span class="muted small">{{ o.total }} photo{{ o.total === 1 ? '' : 's' }}</span>
        </button>
        <button class="folder-tile" (click)="openFolder('none', 'Unfiled')">
          <span class="folder-ico">📄</span><span class="folder-name">Unfiled</span>
          <span class="muted small">{{ o.unfiled }} photo{{ o.unfiled === 1 ? '' : 's' }}</span>
        </button>
      </ng-container>
      <button *ngFor="let f of o.folders" class="folder-tile"
              [class.selected]="folderSelect && selectedFolderIds.has(f.id)"
              (click)="folderSelect ? toggleFolder(f.id) : openFolder(f.id, f.name)">
        <span class="check" *ngIf="folderSelect">{{ selectedFolderIds.has(f.id) ? '✓' : '' }}</span>
        <span class="folder-ico">📁</span><span class="folder-name">{{ f.name }}</span>
        <span class="muted small">{{ f.count }} photo{{ f.count === 1 ? '' : 's' }}</span>
      </button>
    </div>
    <div *ngIf="overview && overview.total === 0" class="empty">No pictures yet — upload some above.</div>
  </ng-container>

  <!-- INSIDE A FOLDER -->
  <ng-container *ngIf="view === 'grid'">
    <div class="bar">
      <button class="ghost" (click)="back()">‹ Folders</button>
      <strong>{{ selectedName }}</strong>
      <span class="muted small" *ngIf="totalElements > 0">showing {{ pageStart() }}–{{ pageEnd() }} of {{ totalElements }}</span>
      <span class="spacer"></span>

      <button *ngIf="!selectMode && items.length" class="secondary" (click)="selectMode = true">Edit</button>
      <ng-container *ngIf="selectMode">
        <span class="muted small">{{ selectedIds.size }} selected</span>
        <button class="ghost" (click)="selectAll()">{{ allSelected() ? 'Clear' : 'Select all' }}</button>
        <select [(ngModel)]="moveTarget">
          <option [ngValue]="'keep'">Move to…</option>
          <option [ngValue]="null">Unfiled</option>
          <option *ngFor="let f of overview?.folders || []" [ngValue]="f.id">{{ f.name }}</option>
        </select>
        <button class="secondary" (click)="moveSelected()" [disabled]="selectedIds.size === 0 || moveTarget === 'keep'">Move</button>
        <button class="danger" (click)="deleteSelected()" [disabled]="selectedIds.size === 0">Delete</button>
        <button class="ghost" (click)="exitSelect()">Cancel</button>
      </ng-container>
    </div>

    <div *ngIf="items.length === 0" class="empty">No pictures here yet.</div>

    <div class="grid pic-grid">
      <div *ngFor="let p of items; let i = index" class="pic-card"
           [class.selected]="selectMode && selectedIds.has(p.id!)"
           (click)="selectMode ? toggle(p.id!) : open(i)">
        <span class="check" *ngIf="selectMode">{{ selectedIds.has(p.id!) ? '✓' : '' }}</span>
        <img [src]="api.pictureRawUrl(p.id!)" [alt]="p.caption || p.originalName"
             [title]="p.caption || p.originalName" loading="lazy">
      </div>
    </div>

    <!-- paging -->
    <div class="pager" *ngIf="totalPages > 1">
      <button class="secondary" (click)="go(page - 1)" [disabled]="page === 0">‹ Prev</button>
      <span class="muted small">Page {{ page + 1 }} of {{ totalPages }}</span>
      <button class="secondary" (click)="go(page + 1)" [disabled]="page >= totalPages - 1">Next ›</button>
    </div>
  </ng-container>

  <!-- Full-size viewer with prev/next + inline caption edit -->
  <div class="lightbox" *ngIf="viewing() as v" (click)="closeView()">
    <button class="lightbox-close" (click)="closeView()" aria-label="Close">✕</button>
    <button class="nav prev" *ngIf="items.length > 1" (click)="prev($event)" aria-label="Previous">‹</button>
    <img [src]="api.pictureRawUrl(v.id!)" [alt]="v.caption || v.originalName" (click)="$event.stopPropagation()">
    <button class="nav next" *ngIf="items.length > 1" (click)="next($event)" aria-label="Next">›</button>
    <div class="lightbox-caption" (click)="$event.stopPropagation()">
      <ng-container *ngIf="!editingDetails">
        <span *ngIf="v.caption || v.originalName">{{ v.caption || v.originalName }}</span>
        <span class="counter"> · {{ viewingIndex! + 1 }} / {{ items.length }} on this page</span>
        <button class="ghost light" (click)="startDetails(v)">✎ Edit</button>
      </ng-container>
      <div *ngIf="editingDetails" class="details-edit">
        <input [(ngModel)]="editDraft.caption" placeholder="Caption">
        <input [(ngModel)]="editDraft.tags" placeholder="tags,comma">
        <button (click)="saveDetails(v)">Save</button>
        <button class="ghost light" (click)="editingDetails = false">Cancel</button>
      </div>
    </div>
  </div>
  `,
  styles: [`
    .bar{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin-bottom:1rem}
    .spacer{flex:1}
    .folder-new{display:flex;gap:.3rem}
    .folder-new input{width:200px;max-width:60vw}
    .folder-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:.75rem}
    .folder-tile{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:.2rem;
      background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
      padding:1rem;cursor:pointer;text-align:left;color:inherit}
    .folder-tile:hover{border-color:var(--primary)}
    .folder-tile.selected{outline:3px solid var(--primary);border-color:var(--primary)}
    .folder-ico{font-size:1.6rem}
    .folder-name{font-weight:700}
    .pic-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:.6rem}
    .pic-card{position:relative;cursor:pointer;border-radius:8px;overflow:hidden;border:3px solid transparent}
    .pic-card.selected{border-color:var(--primary)}
    .pic-card img{width:100%;display:block;aspect-ratio:1/1;object-fit:cover;background:var(--surface-alt);transition:opacity .12s ease}
    .pic-card:hover img{opacity:.9}
    .check{position:absolute;top:.4rem;left:.4rem;z-index:2;width:22px;height:22px;border-radius:50%;
      background:rgba(255,255,255,.9);border:1px solid var(--primary);color:var(--primary);
      display:flex;align-items:center;justify-content:center;font-size:.8rem;font-weight:800}
    .pic-card.selected .check{background:var(--primary);color:#fff}
    .pager{display:flex;align-items:center;justify-content:center;gap:1rem;margin-top:1.25rem}
    .busy-banner{position:sticky;top:0;z-index:50;background:var(--surface);border:1px solid var(--primary);
      border-radius:var(--radius);padding:.6rem .8rem;margin-bottom:1rem;display:flex;flex-direction:column;gap:.4rem}
    .lightbox{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.85);
      display:flex;align-items:center;justify-content:center;padding:2rem;cursor:zoom-out}
    .lightbox img{max-width:82vw;max-height:82vh;object-fit:contain;border-radius:8px;box-shadow:0 8px 40px rgba(0,0,0,.5);cursor:default}
    .lightbox-caption{position:fixed;bottom:1.1rem;left:0;right:0;color:#fff;text-align:center;font-size:.95rem;
      display:flex;gap:.5rem;align-items:center;justify-content:center;flex-wrap:wrap;padding:0 1rem}
    .counter{opacity:.75}
    .ghost.light{color:#fff;border:1px solid rgba(255,255,255,.4);background:transparent}
    .details-edit{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap}
    .details-edit input{width:180px}
    .lightbox-close{position:fixed;top:1rem;right:1.25rem;width:40px;height:40px;border-radius:50%;
      border:none;background:rgba(255,255,255,.15);color:#fff;font-size:1.1rem;cursor:pointer}
    .lightbox-close:hover{background:rgba(255,255,255,.3)}
    .nav{position:fixed;top:50%;transform:translateY(-50%);width:52px;height:52px;border-radius:50%;
      border:none;background:rgba(255,255,255,.15);color:#fff;font-size:2rem;line-height:1;cursor:pointer}
    .nav:hover{background:rgba(255,255,255,.3)}
    .nav.prev{left:1rem}.nav.next{right:1rem}
  `]
})
export class PicturesComponent implements OnInit, OnDestroy {
  api = inject(ApiService);
  uploadSvc = inject(UploadService);
  private jobSub?: Subscription;
  private uploadDoneSub?: Subscription;

  view: 'folders' | 'grid' = 'folders';
  overview: PictureOverview | null = null;

  selected: FolderKey = 'all';
  selectedName = '';
  items: Picture[] = [];
  page = 0;
  totalPages = 0;
  totalElements = 0;
  readonly size = PAGE_SIZE;

  // multi-select (pictures)
  selectMode = false;
  selectedIds = new Set<number>();
  moveTarget: number | null | 'keep' = 'keep';

  // background progress (upload / delete), non-blocking
  busyActive = false;
  busyLabel = '';
  busyDone = 0;
  busyTotal = 0;

  // multi-select (folders)
  folderSelect = false;
  selectedFolderIds = new Set<number>();

  // upload / create
  files: File[] = [];
  tags = '';
  newFolderName = '';

  // bulk folder upload
  bulkFiles: File[] = [];
  bulkScanned = 0;

  // lightbox + inline details edit
  viewingIndex: number | null = null;
  editingDetails = false;
  editDraft: Picture = {};

  ngOnInit() {
    this.loadOverview();
    this.resumeRunningJobs();
    // When a background upload finishes, refresh counts and the current view.
    this.uploadDoneSub = this.uploadSvc.completed.subscribe(() => {
      this.loadOverview();
      if (this.view === 'grid') this.go(0);
    });
  }
  ngOnDestroy() { this.jobSub?.unsubscribe(); this.uploadDoneSub?.unsubscribe(); }

  loadOverview() { this.api.pictureOverview().subscribe(o => this.overview = o); }

  /** If a background delete is still running (e.g. we navigated away and came back), show and poll it. */
  private resumeRunningJobs() {
    this.api.listJobs().subscribe(js => {
      const running = js.find(j => j.state === 'RUNNING' && (j.type === 'DELETE' || j.type === 'ORGANIZE'));
      if (running) {
        this.busyStart(running.type === 'ORGANIZE' ? 'Organizing' : 'Deleting', running.total);
        this.busyDone = running.done;
        this.pollJob(running.id);
      }
    });
  }

  private pollJob(id: string) {
    this.jobSub?.unsubscribe();
    this.jobSub = timer(0, 1000).pipe(
      switchMap(() => this.api.getJob(id)),
      takeWhile((j: Job) => j.state === 'RUNNING', true)
    ).subscribe({
      next: (j) => {
        this.busyLabel = j.type === 'ORGANIZE' ? 'Organizing' : (j.type === 'UPLOAD' ? 'Uploading' : 'Deleting');
        this.busyTotal = j.total;
        this.busyDone = j.done;
        if (j.state !== 'RUNNING') {
          this.busyEnd();
          if (this.view === 'grid') this.reloadCurrent();
          this.loadOverview();
        }
      },
      error: () => this.busyEnd()
    });
  }

  // ----- navigation -----
  openFolder(folder: FolderKey, name: string) {
    this.selected = folder; this.selectedName = name; this.view = 'grid';
    this.exitSelect();
    this.go(0);
  }
  back() { this.view = 'folders'; this.exitSelect(); this.loadOverview(); }

  go(page: number) {
    this.api.picturesPage(this.selected, page, this.size).subscribe(pg => {
      if (pg.content.length === 0 && page > 0) { this.go(page - 1); return; }
      this.items = pg.content; this.page = pg.page;
      this.totalPages = pg.totalPages; this.totalElements = pg.totalElements;
    });
  }
  reloadCurrent() { this.go(this.page); }
  pageStart(): number { return this.totalElements === 0 ? 0 : this.page * this.size + 1; }
  pageEnd(): number { return Math.min((this.page + 1) * this.size, this.totalElements); }

  // ----- picture multi-select -----
  toggle(id: number) {
    if (this.selectedIds.has(id)) this.selectedIds.delete(id); else this.selectedIds.add(id);
  }
  allSelected(): boolean { return this.items.length > 0 && this.items.every(p => this.selectedIds.has(p.id!)); }
  selectAll() {
    if (this.allSelected()) this.selectedIds.clear();
    else this.items.forEach(p => this.selectedIds.add(p.id!));
  }
  exitSelect() { this.selectMode = false; this.selectedIds.clear(); this.moveTarget = 'keep'; }

  moveSelected() {
    if (this.selectedIds.size === 0 || this.moveTarget === 'keep') return;
    this.api.movePictures([...this.selectedIds], this.moveTarget).subscribe(() => {
      this.exitSelect(); this.reloadCurrent(); this.loadOverview();
    });
  }
  deleteSelected() {
    const ids = [...this.selectedIds];
    const n = ids.length;
    if (n === 0 || !confirm(`Delete ${n} photo${n === 1 ? '' : 's'}? This cannot be undone.`)) return;

    // Runs server-side: continues even if you navigate away or close the tab.
    this.busyStart('Deleting', n);
    this.exitSelect();
    this.api.bulkDeletePicturesAsync(ids).subscribe({
      next: (job) => this.pollJob(job.id),
      error: () => this.busyEnd()
    });
  }

  private busyStart(label: string, total: number) {
    this.busyActive = true; this.busyLabel = label; this.busyTotal = total; this.busyDone = 0;
  }
  private busyEnd() { this.busyActive = false; }
  busyPct(): number { return this.busyTotal === 0 ? 0 : Math.round((this.busyDone / this.busyTotal) * 100); }

  // ----- folder multi-select -----
  toggleFolder(id: number) {
    if (this.selectedFolderIds.has(id)) this.selectedFolderIds.delete(id); else this.selectedFolderIds.add(id);
  }
  exitFolderSelect() { this.folderSelect = false; this.selectedFolderIds.clear(); }
  deleteSelectedFolders() {
    const ids = [...this.selectedFolderIds];
    if (ids.length === 0) return;
    if (!confirm(`Delete ${ids.length} folder${ids.length === 1 ? '' : 's'}? Photos inside move to Unfiled.`)) return;
    forkJoin(ids.map(id => this.api.deletePictureFolder(id))).subscribe(() => {
      this.exitFolderSelect(); this.loadOverview();
    });
  }

  // ----- auto-organize -----
  autoOrganize() {
    const n = this.overview?.unfiled || 0;
    if (n === 0 || this.busyActive) return;
    if (!confirm(`Auto-organize ${n} unfiled photo${n === 1 ? '' : 's'} into albums based on the folders they were uploaded from?`)) return;
    this.busyStart('Organizing', n);
    this.api.organizePictures().subscribe({
      next: (job) => this.pollJob(job.id),
      error: () => this.busyEnd()
    });
  }

  // ----- create folder -----
  createFolder() {
    const name = this.newFolderName.trim();
    if (!name) return;
    this.api.createPictureFolder(name).subscribe(() => { this.newFolderName = ''; this.loadOverview(); });
  }

  // ----- upload -----
  uploadTargetName(): string {
    if (this.view === 'grid' && typeof this.selected === 'number') return this.selectedName;
    return 'Unfiled';
  }
  pick(e: Event) { this.files = Array.from((e.target as HTMLInputElement).files || []).filter(f => this.isImage(f)); }
  upload() {
    if (this.files.length === 0 || this.uploadSvc.active()) return;
    const folderId = this.view === 'grid' && typeof this.selected === 'number' ? this.selected : null;
    // Hand off to the root-level service so it keeps running across navigation.
    this.uploadSvc.start(this.files, folderId, this.tags);
    this.files = [];
    this.tags = '';
  }

  // ----- bulk folder upload (recursive, parallel) -----
  pickFolder(e: Event) {
    const all = Array.from((e.target as HTMLInputElement).files || []);
    this.bulkScanned = all.length;
    this.bulkFiles = all.filter(f => this.isImage(f));
  }
  bulkUpload() {
    if (this.bulkFiles.length === 0 || this.uploadSvc.active()) return;
    const folderId = this.view === 'grid' && typeof this.selected === 'number' ? this.selected : null;
    // Concurrency 4 = up to ~20 images in flight; the server handles them on parallel threads.
    this.uploadSvc.start(this.bulkFiles, folderId, this.tags, 4);
    this.bulkFiles = [];
    this.bulkScanned = 0;
  }
  private isImage(f: File): boolean {
    return (!!f.type && f.type.startsWith('image/')) ||
      /\.(jpe?g|png|gif|webp|bmp|heic|heif|tiff?)$/i.test(f.name);
  }

  // ----- lightbox + details edit -----
  split(v?: string) { return (v || '').split(',').map(t => t.trim()).filter(Boolean); }
  viewing(): Picture | null { return this.viewingIndex == null ? null : this.items[this.viewingIndex] ?? null; }
  open(i: number) { this.viewingIndex = i; this.editingDetails = false; }
  closeView() { this.viewingIndex = null; this.editingDetails = false; }
  startDetails(p: Picture) { this.editingDetails = true; this.editDraft = { caption: p.caption, tags: p.tags }; }
  saveDetails(p: Picture) {
    this.api.updatePicture(p.id!, { ...p, caption: this.editDraft.caption, tags: this.editDraft.tags })
      .subscribe(updated => {
        p.caption = updated.caption; p.tags = updated.tags;
        this.editingDetails = false;
      });
  }
  next(e?: Event) {
    e?.stopPropagation();
    if (this.viewingIndex == null || this.items.length === 0) return;
    this.viewingIndex = (this.viewingIndex + 1) % this.items.length;
    this.editingDetails = false;
  }
  prev(e?: Event) {
    e?.stopPropagation();
    if (this.viewingIndex == null || this.items.length === 0) return;
    this.viewingIndex = (this.viewingIndex - 1 + this.items.length) % this.items.length;
    this.editingDetails = false;
  }

  @HostListener('document:keydown.escape') onEscape() { this.closeView(); }
  @HostListener('document:keydown.arrowright') onRight() { if (this.viewingIndex != null && !this.editingDetails) this.next(); }
  @HostListener('document:keydown.arrowleft') onLeft() { if (this.viewingIndex != null && !this.editingDetails) this.prev(); }
}
