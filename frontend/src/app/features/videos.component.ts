import { Component, OnInit, OnDestroy, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, timer, switchMap, takeWhile, Subscription } from 'rxjs';
import { ApiService } from '../core/api.service';
import { VideoUploadService } from '../core/video-upload.service';
import { Job, Video, VideoOverview } from '../core/models';

type FolderKey = 'all' | 'none' | number;
const PAGE_SIZE = 10;

@Component({
  selector: 'app-videos',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Videos</h1><p class="muted">Home videos and clips — organized into folders.</p></header>

  <!-- background progress (delete / organize) -->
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
        <label>Video files <span class="muted small">(select multiple)</span></label>
        <input type="file" accept="video/*" multiple (change)="pick($event)">
      </div>
      <div class="field"><label>Tags</label><input [(ngModel)]="tags" placeholder="comma,separated"></div>
      <button (click)="upload()" [disabled]="files.length === 0 || videoUploadSvc.active()">
        {{ videoUploadSvc.active() ? 'Uploading…' : (files.length > 1 ? 'Upload ' + files.length + ' videos' : 'Upload') }}
      </button>
    </div>
    <div class="small muted">New videos go to <strong>{{ uploadTargetName() }}</strong>.</div>
  </div>

  <!-- bulk folder upload -->
  <div class="card">
    <strong>📂 Bulk folder upload</strong>
    <div class="small muted">Pick a folder — every video inside it and all its subfolders uploads to <strong>{{ uploadTargetName() }}</strong> (in parallel).</div>
    <div class="form-row" style="margin-top:.5rem">
      <div class="field" style="flex:2 1 240px;">
        <label>Choose a folder</label>
        <input type="file" webkitdirectory multiple (change)="pickFolder($event)">
      </div>
      <button (click)="bulkUpload()" [disabled]="bulkFiles.length === 0 || videoUploadSvc.active()">
        {{ videoUploadSvc.active() ? 'Uploading…' : (bulkFiles.length ? 'Upload ' + bulkFiles.length + ' videos' : 'Upload folder') }}
      </button>
    </div>
    <div class="small muted" *ngIf="bulkScanned > 0">
      Found <strong>{{ bulkFiles.length }}</strong> video{{ bulkFiles.length === 1 ? '' : 's' }} across {{ bulkScanned }} file{{ bulkScanned === 1 ? '' : 's' }} in the folder.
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
              title="File unfiled videos into albums based on the folders they were uploaded from">
        ✨ Auto-organize {{ overview?.unfiled }} unfiled
      </button>
      <button *ngIf="!folderSelect && (overview?.needsTranscode || 0) > 0" class="secondary"
              (click)="convert()" [disabled]="busyActive"
              title="Convert AVI/FLV/other videos to browser-playable MP4 (one-time, runs in background)">
        ▶ Make {{ overview?.needsTranscode }} videos playable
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
        <button class="folder-tile" (click)="openFolder('all', 'All videos')">
          <span class="folder-ico">🗂️</span><span class="folder-name">All videos</span>
          <span class="muted small">{{ o.total }} video{{ o.total === 1 ? '' : 's' }}</span>
        </button>
        <button class="folder-tile" (click)="openFolder('none', 'Unfiled')">
          <span class="folder-ico">🎬</span><span class="folder-name">Unfiled</span>
          <span class="muted small">{{ o.unfiled }} video{{ o.unfiled === 1 ? '' : 's' }}</span>
        </button>
      </ng-container>
      <button *ngFor="let f of o.folders" class="folder-tile"
              [class.selected]="folderSelect && selectedFolderIds.has(f.id)"
              (click)="folderSelect ? toggleFolder(f.id) : openFolder(f.id, f.name)">
        <span class="check" *ngIf="folderSelect">{{ selectedFolderIds.has(f.id) ? '✓' : '' }}</span>
        <span class="folder-ico">📁</span><span class="folder-name">{{ f.name }}</span>
        <span class="muted small">{{ f.count }} video{{ f.count === 1 ? '' : 's' }}</span>
      </button>
    </div>
    <div *ngIf="overview && overview.total === 0" class="empty">No videos yet — upload some above.</div>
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

    <div *ngIf="items.length === 0" class="empty">No videos here yet.</div>

    <div class="grid vid-grid">
      <div *ngFor="let v of items; let i = index" class="vid-card"
           [class.selected]="selectMode && selectedIds.has(v.id!)"
           (click)="selectMode ? toggle(v.id!) : open(i)">
        <span class="check" *ngIf="selectMode">{{ selectedIds.has(v.id!) ? '✓' : '' }}</span>
        <div class="thumb">
          <video [src]="api.videoStreamUrl(v.id!)" preload="metadata" muted playsinline></video>
          <span class="play" *ngIf="!selectMode">▶</span>
        </div>
        <div class="small vid-name">{{ v.caption || v.originalName }}</div>
      </div>
    </div>

    <div class="pager" *ngIf="totalPages > 1">
      <button class="secondary" (click)="go(page - 1)" [disabled]="page === 0">‹ Prev</button>
      <span class="muted small">Page {{ page + 1 }} of {{ totalPages }}</span>
      <button class="secondary" (click)="go(page + 1)" [disabled]="page >= totalPages - 1">Next ›</button>
    </div>
  </ng-container>

  <!-- Player -->
  <div class="lightbox" *ngIf="viewing() as v" (click)="closeView()">
    <button class="lightbox-close" (click)="closeView()" aria-label="Close">✕</button>
    <button class="nav prev" *ngIf="totalElements > 1" (click)="prev($event)" aria-label="Previous">‹</button>
    <video [src]="api.videoStreamUrl(v.id!)" controls autoplay (click)="$event.stopPropagation()"></video>
    <button class="nav next" *ngIf="totalElements > 1" (click)="next($event)" aria-label="Next">›</button>
    <div class="lightbox-caption" (click)="$event.stopPropagation()">
      <span *ngIf="v.caption || v.originalName">{{ v.caption || v.originalName }}</span>
      <span class="counter"> · {{ viewingPosition() }} / {{ totalElements }}</span>
    </div>
  </div>
  `,
  styles: [`
    .busy-banner{position:sticky;top:0;z-index:50;background:var(--surface);border:1px solid var(--primary);
      border-radius:var(--radius);padding:.6rem .8rem;margin-bottom:1rem;display:flex;flex-direction:column;gap:.4rem}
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
    .folder-ico{font-size:1.6rem}.folder-name{font-weight:700}
    .vid-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:.6rem}
    .vid-card{position:relative;cursor:pointer;border-radius:8px;border:3px solid transparent}
    .vid-card.selected{border-color:var(--primary)}
    .thumb{position:relative;border-radius:6px;overflow:hidden;background:#000}
    .thumb video{width:100%;display:block;aspect-ratio:16/9;object-fit:cover;background:#000}
    .thumb .play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
      font-size:2rem;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6);pointer-events:none}
    .vid-name{margin-top:.35rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .check{position:absolute;top:.4rem;left:.4rem;z-index:2;width:22px;height:22px;border-radius:50%;
      background:rgba(255,255,255,.9);border:1px solid var(--primary);color:var(--primary);
      display:flex;align-items:center;justify-content:center;font-size:.8rem;font-weight:800}
    .vid-card.selected .check{background:var(--primary);color:#fff}
    .pager{display:flex;align-items:center;justify-content:center;gap:1rem;margin-top:1.25rem}
    .lightbox{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.9);
      display:flex;align-items:center;justify-content:center;padding:2rem;cursor:zoom-out}
    .lightbox video{max-width:88vw;max-height:84vh;border-radius:8px;box-shadow:0 8px 40px rgba(0,0,0,.5);background:#000;cursor:default}
    .lightbox-caption{position:fixed;bottom:1.1rem;left:0;right:0;color:#fff;text-align:center;font-size:.95rem;padding:0 1rem}
    .counter{opacity:.75}
    .lightbox-close{position:fixed;top:1rem;right:1.25rem;width:40px;height:40px;border-radius:50%;
      border:none;background:rgba(255,255,255,.15);color:#fff;font-size:1.1rem;cursor:pointer;z-index:2}
    .lightbox-close:hover{background:rgba(255,255,255,.3)}
    .nav{position:fixed;top:50%;transform:translateY(-50%);width:52px;height:52px;border-radius:50%;
      border:none;background:rgba(255,255,255,.15);color:#fff;font-size:2rem;line-height:1;cursor:pointer;z-index:2}
    .nav:hover{background:rgba(255,255,255,.3)}
    .nav.prev{left:1rem}.nav.next{right:1rem}
  `]
})
export class VideosComponent implements OnInit, OnDestroy {
  api = inject(ApiService);
  videoUploadSvc = inject(VideoUploadService);
  private jobSub?: Subscription;
  private uploadDoneSub?: Subscription;

  view: 'folders' | 'grid' = 'folders';
  overview: VideoOverview | null = null;

  selected: FolderKey = 'all';
  selectedName = '';
  items: Video[] = [];
  page = 0;
  totalPages = 0;
  totalElements = 0;
  readonly size = PAGE_SIZE;

  selectMode = false;
  selectedIds = new Set<number>();
  moveTarget: number | null | 'keep' = 'keep';

  busyActive = false;
  busyLabel = '';
  busyDone = 0;
  busyTotal = 0;

  files: File[] = [];
  tags = '';
  newFolderName = '';
  bulkFiles: File[] = [];
  bulkScanned = 0;

  folderSelect = false;
  selectedFolderIds = new Set<number>();

  viewingIndex: number | null = null;

  ngOnInit() {
    this.loadOverview();
    this.resumeRunningJobs();
    this.uploadDoneSub = this.videoUploadSvc.completed.subscribe(() => {
      if (this.view === 'grid') this.go(0);
      // Auto-convert freshly uploaded incompatible videos so they're playable.
      this.api.videoOverview().subscribe(o => {
        this.overview = o;
        if (!this.busyActive && (o.needsTranscode || 0) > 0) this.startConvert();
      });
    });
  }
  ngOnDestroy() { this.jobSub?.unsubscribe(); this.uploadDoneSub?.unsubscribe(); }

  loadOverview() { this.api.videoOverview().subscribe(o => this.overview = o); }

  private resumeRunningJobs() {
    this.api.listJobs().subscribe(js => {
      const running = js.find(j => j.state === 'RUNNING'
        && (j.type === 'DELETE' || j.type === 'ORGANIZE' || j.type === 'TRANSCODE'));
      if (running) {
        this.busyStart(this.jobLabel(running.type), running.total);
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
        this.busyLabel = this.jobLabel(j.type);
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

  private jobLabel(type: string): string {
    if (type === 'ORGANIZE') return 'Organizing';
    if (type === 'UPLOAD') return 'Uploading';
    if (type === 'TRANSCODE') return 'Converting';
    return 'Deleting';
  }

  // ----- navigation -----
  openFolder(folder: FolderKey, name: string) {
    this.selected = folder; this.selectedName = name; this.view = 'grid';
    this.exitSelect();
    this.go(0);
  }
  back() { this.view = 'folders'; this.exitSelect(); this.loadOverview(); }

  go(page: number, then?: () => void) {
    this.api.videosPage(this.selected, page, this.size).subscribe(pg => {
      if (pg.content.length === 0 && page > 0) { this.go(page - 1, then); return; }
      this.items = pg.content; this.page = pg.page;
      this.totalPages = pg.totalPages; this.totalElements = pg.totalElements;
      then?.();
    });
  }
  reloadCurrent() { this.go(this.page); }
  pageStart(): number { return this.totalElements === 0 ? 0 : this.page * this.size + 1; }
  pageEnd(): number { return Math.min((this.page + 1) * this.size, this.totalElements); }

  // ----- multi-select -----
  toggle(id: number) { this.selectedIds.has(id) ? this.selectedIds.delete(id) : this.selectedIds.add(id); }
  allSelected(): boolean { return this.items.length > 0 && this.items.every(v => this.selectedIds.has(v.id!)); }
  selectAll() { this.allSelected() ? this.selectedIds.clear() : this.items.forEach(v => this.selectedIds.add(v.id!)); }
  exitSelect() { this.selectMode = false; this.selectedIds.clear(); this.moveTarget = 'keep'; }

  moveSelected() {
    if (this.selectedIds.size === 0 || this.moveTarget === 'keep') return;
    this.api.moveVideos([...this.selectedIds], this.moveTarget).subscribe(() => {
      this.exitSelect(); this.reloadCurrent(); this.loadOverview();
    });
  }
  deleteSelected() {
    const ids = [...this.selectedIds];
    const n = ids.length;
    if (n === 0 || !confirm(`Delete ${n} video${n === 1 ? '' : 's'}? This cannot be undone.`)) return;
    this.busyStart('Deleting', n);
    this.exitSelect();
    this.api.bulkDeleteVideosAsync(ids).subscribe({
      next: (job) => this.pollJob(job.id),
      error: () => this.busyEnd()
    });
  }

  private busyStart(label: string, total: number) {
    this.busyActive = true; this.busyLabel = label; this.busyTotal = total; this.busyDone = 0;
  }
  private busyEnd() { this.busyActive = false; }
  busyPct(): number { return this.busyTotal === 0 ? 0 : Math.round((this.busyDone / this.busyTotal) * 100); }

  // ----- folders -----
  toggleFolder(id: number) { this.selectedFolderIds.has(id) ? this.selectedFolderIds.delete(id) : this.selectedFolderIds.add(id); }
  exitFolderSelect() { this.folderSelect = false; this.selectedFolderIds.clear(); }
  deleteSelectedFolders() {
    const ids = [...this.selectedFolderIds];
    if (ids.length === 0) return;
    if (!confirm(`Delete ${ids.length} folder${ids.length === 1 ? '' : 's'}? Videos inside move to Unfiled.`)) return;
    forkJoin(ids.map(id => this.api.deleteVideoFolder(id))).subscribe(() => {
      this.exitFolderSelect(); this.loadOverview();
    });
  }

  autoOrganize() {
    const n = this.overview?.unfiled || 0;
    if (n === 0 || this.busyActive) return;
    if (!confirm(`Auto-organize ${n} unfiled video${n === 1 ? '' : 's'} into albums based on the folders they were uploaded from?`)) return;
    this.busyStart('Organizing', n);
    this.api.organizeVideos().subscribe({
      next: (job) => this.pollJob(job.id),
      error: () => this.busyEnd()
    });
  }

  convert() {
    const n = this.overview?.needsTranscode || 0;
    if (n === 0 || this.busyActive) return;
    if (!confirm(`Convert ${n} video${n === 1 ? '' : 's'} to browser-playable MP4? This is one-time and runs in the background.`)) return;
    this.startConvert();
  }
  private startConvert() {
    this.busyStart('Converting', this.overview?.needsTranscode || 0);
    this.api.transcodeVideos().subscribe({
      next: (job) => this.pollJob(job.id),
      error: () => this.busyEnd()
    });
  }

  createFolder() {
    const name = this.newFolderName.trim();
    if (!name) return;
    this.api.createVideoFolder(name).subscribe(() => { this.newFolderName = ''; this.loadOverview(); });
  }

  // ----- upload -----
  uploadTargetName(): string {
    if (this.view === 'grid' && typeof this.selected === 'number') return this.selectedName;
    return 'Unfiled';
  }
  pick(e: Event) { this.files = Array.from((e.target as HTMLInputElement).files || []).filter(f => this.isVideo(f)); }
  upload() {
    if (this.files.length === 0 || this.videoUploadSvc.active()) return;
    const folderId = this.view === 'grid' && typeof this.selected === 'number' ? this.selected : null;
    this.videoUploadSvc.start(this.files, folderId, this.tags);
    this.files = [];
    this.tags = '';
  }
  pickFolder(e: Event) {
    const all = Array.from((e.target as HTMLInputElement).files || []);
    this.bulkScanned = all.length;
    this.bulkFiles = all.filter(f => this.isVideo(f));
  }
  bulkUpload() {
    if (this.bulkFiles.length === 0 || this.videoUploadSvc.active()) return;
    const folderId = this.view === 'grid' && typeof this.selected === 'number' ? this.selected : null;
    this.videoUploadSvc.start(this.bulkFiles, folderId, this.tags, 3);
    this.bulkFiles = [];
    this.bulkScanned = 0;
  }
  private isVideo(f: File): boolean {
    return (!!f.type && f.type.startsWith('video/')) ||
      /\.(mp4|mov|m4v|avi|mkv|webm|wmv|flv|3gp|mpe?g|mts)$/i.test(f.name);
  }

  // ----- player -----
  viewing(): Video | null { return this.viewingIndex == null ? null : this.items[this.viewingIndex] ?? null; }
  open(i: number) { this.viewingIndex = i; }
  closeView() { this.viewingIndex = null; }
  /** Position of the open video across all pages (1-based). */
  viewingPosition(): number { return this.page * this.size + (this.viewingIndex ?? 0) + 1; }

  /** Step through every video in the current view, loading the next/previous page at the edges. */
  next(e?: Event) { e?.stopPropagation(); this.step(1); }
  prev(e?: Event) { e?.stopPropagation(); this.step(-1); }

  private stepping = false;
  private step(dir: 1 | -1) {
    if (this.viewingIndex == null || this.items.length === 0 || this.stepping) return;
    const target = this.viewingIndex + dir;
    if (target >= 0 && target < this.items.length) { this.viewingIndex = target; return; }
    if (this.totalPages <= 1) {                 // a single page: just wrap around it
      this.viewingIndex = (target + this.items.length) % this.items.length;
      return;
    }
    const page = (this.page + dir + this.totalPages) % this.totalPages;
    this.stepping = true;
    this.go(page, () => {
      this.stepping = false;
      if (this.viewingIndex == null) return;     // closed while loading
      this.viewingIndex = dir === 1 ? 0 : this.items.length - 1;
    });
  }

  @HostListener('document:keydown.escape') onEscape() { this.closeView(); }
  @HostListener('document:keydown.arrowright') onRight() { if (this.viewingIndex != null) this.next(); }
  @HostListener('document:keydown.arrowleft') onLeft() { if (this.viewingIndex != null) this.prev(); }
}
