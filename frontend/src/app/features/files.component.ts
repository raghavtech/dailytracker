import { Component, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { concat, of } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import { ApiService } from '../core/api.service';
import { StoredFile } from '../core/models';

@Component({
  selector: 'app-files',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Important Files</h1><p class="muted">Documents you want to keep safe and handy.</p></header>

  <div class="card">
    <div class="form-row">
      <div class="field"><label>Files</label><input #fileInput type="file" multiple (change)="pick($event)"></div>
      <div class="field" style="flex:2 1 200px;"><label>Description</label><input [(ngModel)]="description" placeholder="What is it?"></div>
      <div class="field"><label>Tags</label><input [(ngModel)]="tags" placeholder="comma,separated"></div>
      <button (click)="upload()" [disabled]="!files.length || uploading">
        {{ uploading ? 'Uploading ' + (uploadedCount + 1) + '/' + files.length + '…' : 'Upload' + (files.length > 1 ? ' ' + files.length + ' files' : '') }}
      </button>
    </div>
    <div *ngIf="files.length" class="small muted">
      Selected: <span *ngFor="let f of files; let last = last">{{ f.name }}<span *ngIf="!last">, </span></span>
      <button class="ghost" (click)="clearSelection()" [disabled]="uploading">Clear</button>
    </div>
    <div *ngIf="failed.length" class="small" style="color:var(--danger);">
      Failed to upload: {{ failed.join(', ') }}
    </div>
  </div>

  <div *ngIf="items.length === 0" class="empty">No files uploaded yet.</div>

  <div *ngFor="let f of items" class="card">
    <div class="row-between">
      <div style="flex:1;">
        <strong>📄 {{ f.originalName }}</strong>
        <div class="small muted mt">
          {{ humanSize(f.size) }}<span *ngIf="f.contentType"> · {{ f.contentType }}</span>
          <span *ngIf="f.createdAt"> · {{ f.createdAt | date:'mediumDate' }}</span>
        </div>

        <ng-container *ngIf="editingId !== f.id; else editFile">
          <p *ngIf="f.description" class="small mt">{{ f.description }}</p>
          <div class="mt"><span *ngFor="let tag of split(f.tags)" class="tag">{{ tag }}</span></div>
        </ng-container>

        <ng-template #editFile>
          <div class="field mt"><label>Description</label><input [(ngModel)]="editDraft.description"></div>
          <div class="field"><label>Tags</label><input [(ngModel)]="editDraft.tags" placeholder="comma,separated"></div>
          <div class="mt">
            <button (click)="saveEdit(f)">Save</button>
            <button class="secondary" (click)="cancelEdit()">Cancel</button>
          </div>
        </ng-template>
      </div>
      <div>
        <a class="download-btn" [href]="api.fileDownloadUrl(f.id!)">Download</a>
        <button class="ghost" (click)="edit(f)">Edit</button>
        <button class="danger" (click)="remove(f)">Delete</button>
      </div>
    </div>
  </div>
  `,
  styles: [`
    .tag{margin-right:.3rem}
    .download-btn{display:inline-block;font-weight:600;padding:.4rem .8rem;border-radius:8px;background:var(--surface-alt);color:var(--text);margin-right:.4rem}
    .download-btn:hover{background:var(--border);text-decoration:none}
  `]
})
export class FilesComponent implements OnInit {
  api = inject(ApiService);
  @ViewChild('fileInput') fileInput?: ElementRef<HTMLInputElement>;
  items: StoredFile[] = [];
  files: File[] = [];
  description = '';
  tags = '';
  uploading = false;
  uploadedCount = 0;
  failed: string[] = [];
  editingId: number | null = null;
  editDraft: StoredFile = {};

  ngOnInit() { this.load(); }
  load() { this.api.listFiles().subscribe(d => this.items = d); }
  split(v?: string) { return (v || '').split(',').map(t => t.trim()).filter(Boolean); }
  edit(f: StoredFile) { this.editingId = f.id!; this.editDraft = { ...f }; }
  cancelEdit() { this.editingId = null; this.editDraft = {}; }
  saveEdit(f: StoredFile) {
    this.api.updateFile(f.id!, { ...f, description: this.editDraft.description, tags: this.editDraft.tags })
      .subscribe(() => { this.cancelEdit(); this.load(); });
  }
  pick(e: Event) {
    this.files = Array.from((e.target as HTMLInputElement).files || []);
    this.failed = [];
  }
  clearSelection() {
    this.files = [];
    this.failed = [];
    if (this.fileInput) this.fileInput.nativeElement.value = '';
  }
  humanSize(bytes?: number) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0, n = bytes;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
  }
  upload() {
    if (!this.files.length) return;
    this.uploading = true;
    this.uploadedCount = 0;
    this.failed = [];
    const failures: string[] = [];
    // concat subscribes lazily, so files go up one at a time
    const uploads = this.files.map(f =>
      this.api.uploadFile(f, this.description, this.tags).pipe(
        tap(() => this.uploadedCount++),
        catchError(() => { failures.push(f.name); return of(null); })
      )
    );
    concat(...uploads).subscribe({
      complete: () => {
        this.uploading = false;
        this.description = '';
        this.tags = '';
        this.clearSelection();
        this.failed = failures;
        this.load();
      }
    });
  }
  remove(f: StoredFile) { this.api.deleteFile(f.id!).subscribe(() => this.load()); }
}
