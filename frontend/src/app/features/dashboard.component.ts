import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Picture, StoredFile } from '../core/models';

interface Stat { label: string; value: string | number; icon: string; link: string; }

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
  <header class="dash-header">
    <a class="dash-avatar" routerLink="/profile" *ngIf="user() as u">
      <img *ngIf="u.avatarUrl" [src]="u.avatarUrl" alt="Your photo">
      <span *ngIf="!u.avatarUrl">{{ u.displayName.charAt(0).toUpperCase() }}</span>
    </a>
    <div>
      <h1>{{ greeting() }}<span *ngIf="user() as u">, {{ u.displayName }}</span></h1>
      <p class="muted">Your pictures, videos and files at a glance.</p>
    </div>
  </header>

  <div class="stats">
    <a *ngFor="let s of stats" class="card stat" [routerLink]="s.link">
      <span class="stat-icon">{{ s.icon }}</span>
      <span class="stat-value">{{ s.value }}</span>
      <span class="stat-label muted small">{{ s.label }}</span>
    </a>
  </div>

  <div class="dash-grid">
    <div class="card wide">
      <h3>🖼️ Recent pictures</h3>
      <div *ngIf="pictures.length === 0" class="muted small">No pictures yet.</div>
      <div class="thumbs">
        <a *ngFor="let p of pictures" routerLink="/pictures" class="thumb">
          <img [src]="api.pictureRawUrl(p.id!)" [alt]="p.caption || p.originalName" loading="lazy">
        </a>
      </div>
      <a routerLink="/pictures" class="small">View all →</a>
    </div>

    <div class="card">
      <h3>📁 Recent files</h3>
      <div *ngIf="files.length === 0" class="muted small">No files yet.</div>
      <div *ngFor="let f of files" class="line">
        <a [href]="api.fileDownloadUrl(f.id!)" class="name">{{ f.originalName }}</a>
        <span class="muted small">{{ humanSize(f.size) }}</span>
      </div>
      <a routerLink="/files" class="small">View all →</a>
    </div>

    <div class="card" *ngIf="albums.length">
      <h3>📚 Albums</h3>
      <div *ngFor="let a of albums" class="line">
        <span class="name">{{ a.name }}</span>
        <span class="muted small">{{ a.count }} {{ a.kind }}</span>
      </div>
    </div>
  </div>
  `,
  styles: [`
    .dash-header{display:flex;align-items:center;gap:1rem}
    .dash-avatar{width:56px;height:56px;flex-shrink:0;border-radius:50%;background:var(--primary);color:#fff;
      display:flex;align-items:center;justify-content:center;font-size:1.5rem;font-weight:700;overflow:hidden;text-decoration:none}
    .dash-avatar img{width:100%;height:100%;object-fit:cover}
    .stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:.75rem;margin-bottom:1.25rem}
    .stat{display:flex;flex-direction:column;gap:.15rem;text-decoration:none;color:inherit;transition:transform .1s ease}
    .stat:hover{transform:translateY(-2px);text-decoration:none}
    .stat-icon{font-size:1.4rem}.stat-value{font-size:1.6rem;font-weight:700}
    .dash-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:.85rem}
    .wide{grid-column:1/-1}
    .thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:.5rem;margin-bottom:.6rem}
    .thumb{aspect-ratio:1;border-radius:var(--radius);overflow:hidden;background:var(--surface-alt)}
    .thumb img{width:100%;height:100%;object-fit:cover;display:block}
    .line{display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:.35rem 0;border-bottom:1px solid var(--border)}
    .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    h3{margin-bottom:.6rem}
  `]
})
export class DashboardComponent implements OnInit {
  readonly api = inject(ApiService);
  private auth = inject(AuthService);
  readonly user = this.auth.user;
  stats: Stat[] = [];
  pictures: Picture[] = [];
  files: StoredFile[] = [];
  albums: { name: string; count: number; kind: string }[] = [];

  greeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }

  humanSize(bytes?: number) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0, n = bytes;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
  }

  ngOnInit() {
    forkJoin({
      pictures: this.api.pictureOverview(),
      videos: this.api.videoOverview(),
      files: this.api.listFiles(),
      recent: this.api.picturesPage('all', 0, 12)
    }).subscribe(r => {
      this.pictures = r.recent.content;
      this.files = [...r.files]
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
        .slice(0, 6);
      this.albums = [
        ...r.pictures.folders.map(f => ({ name: f.name, count: f.count, kind: 'pictures' })),
        ...r.videos.folders.map(f => ({ name: f.name, count: f.count, kind: 'videos' }))
      ].sort((a, b) => b.count - a.count).slice(0, 6);
      const fileBytes = r.files.reduce((sum, f) => sum + (f.size ?? 0), 0);
      this.stats = [
        { label: 'Pictures', value: r.pictures.total, icon: '🖼️', link: '/pictures' },
        { label: 'Picture albums', value: r.pictures.folders.length, icon: '📚', link: '/pictures' },
        { label: 'Videos', value: r.videos.total, icon: '🎬', link: '/videos' },
        { label: 'Video folders', value: r.videos.folders.length, icon: '🗂️', link: '/videos' },
        { label: 'Files', value: r.files.length, icon: '📁', link: '/files' },
        { label: 'Files size', value: this.humanSize(fileBytes), icon: '💾', link: '/files' }
      ];
    });
  }
}
