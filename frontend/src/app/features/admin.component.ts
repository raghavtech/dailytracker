import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { AdminUser, PurgeScope, Role } from '../core/models';

/** The purge buttons, so the template can loop instead of repeating markup. */
interface PurgeAction { scope: PurgeScope; label: string; confirm: (u: AdminUser) => string; }

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header>
    <h1>Admin</h1>
    <p class="muted">Manage family accounts: reset passwords, grant admin access, and reclaim disk space.</p>
  </header>

  <div class="card summary" *ngIf="users().length">
    <div><span class="stat">{{ users().length }}</span><span class="muted small">accounts</span></div>
    <div><span class="stat">{{ adminCount() }}</span><span class="muted small">administrators</span></div>
    <div><span class="stat">{{ formatBytes(grandTotal()) }}</span><span class="muted small">total on disk</span></div>
  </div>

  <div *ngIf="loading()" class="empty">Loading accounts…</div>
  <div *ngIf="!loading() && loadError()" class="card"><span class="err">{{ loadError() }}</span></div>

  <div class="card user-card" *ngFor="let u of users()">
    <div class="user-head">
      <span class="avatar">
        <img *ngIf="u.avatarUrl" [src]="u.avatarUrl" alt="">
        <span *ngIf="!u.avatarUrl">{{ u.displayName.charAt(0).toUpperCase() }}</span>
      </span>
      <div class="who">
        <div class="name">
          {{ u.displayName }}
          <span class="badge info" *ngIf="u.role === 'ADMIN'">Admin</span>
          <span class="badge muted" *ngIf="u.self">You</span>
        </div>
        <div class="muted small">{{ u.username }}<span *ngIf="u.createdAt"> · joined {{ u.createdAt | date:'mediumDate' }}</span></div>
      </div>
      <div class="usage-total">
        <div class="stat">{{ formatBytes(u.usage.totalBytes) }}</div>
        <div class="muted small">disk used</div>
      </div>
    </div>

    <!-- disk breakdown -->
    <div class="usage">
      <div class="bar" [title]="formatBytes(u.usage.totalBytes) + ' total'">
        <span class="seg files" [style.width.%]="share(u, 'files')"></span>
        <span class="seg pictures" [style.width.%]="share(u, 'pictures')"></span>
        <span class="seg videos" [style.width.%]="share(u, 'videos')"></span>
      </div>
      <div class="legend small">
        <span><i class="dot files"></i>Files {{ formatBytes(u.usage.filesBytes) }} ({{ u.usage.filesCount }})</span>
        <span><i class="dot pictures"></i>Photos {{ formatBytes(u.usage.picturesBytes) }} ({{ u.usage.picturesCount }})</span>
        <span><i class="dot videos"></i>Videos {{ formatBytes(u.usage.videosBytes) }} ({{ u.usage.videosCount }})</span>
      </div>
    </div>

    <!-- actions -->
    <div class="actions">
      <button class="secondary" (click)="togglePassword(u.id)">
        {{ passwordFor() === u.id ? 'Cancel' : 'Set password' }}
      </button>

      <button *ngIf="u.role !== 'ADMIN'" class="secondary" (click)="setRole(u, 'ADMIN')" [disabled]="busy() === u.id">
        Grant admin
      </button>
      <button *ngIf="u.role === 'ADMIN' && !u.self" class="secondary" (click)="setRole(u, 'USER')" [disabled]="busy() === u.id">
        Revoke admin
      </button>

      <span class="spacer"></span>

      <button *ngFor="let action of purgeActions" class="danger"
              (click)="purge(u, action)" [disabled]="busy() === u.id || !hasData(u, action.scope)">
        {{ action.label }}
      </button>
    </div>

    <!-- password reset form, shown inline for the selected user -->
    <div class="pw-form" *ngIf="passwordFor() === u.id">
      <div class="field">
        <label>New password for {{ u.username }}</label>
        <input type="password" [(ngModel)]="newPassword" autocomplete="new-password"
               placeholder="New password" (keyup.enter)="savePassword(u)">
      </div>
      <button (click)="savePassword(u)" [disabled]="!newPassword.trim() || busy() === u.id">
        {{ busy() === u.id ? 'Saving…' : 'Update password' }}
      </button>
    </div>

    <div *ngIf="messageFor() === u.id && message()" class="small" [class.err]="messageErr()" [class.ok]="!messageErr()">
      {{ message() }}
    </div>
  </div>

  <div *ngIf="!loading() && !users().length && !loadError()" class="empty">No accounts yet.</div>
  `,
  styles: [`
    .summary { display: flex; gap: 2.5rem; }
    .summary > div { display: flex; flex-direction: column; }
    .stat { font-size: 1.25rem; font-weight: 700; }
    .user-head { display: flex; align-items: center; gap: .8rem; }
    .avatar {
      width: 44px; height: 44px; flex-shrink: 0; border-radius: 50%;
      background: var(--primary); color: #fff; overflow: hidden;
      display: flex; align-items: center; justify-content: center; font-weight: 700;
    }
    .avatar img { width: 100%; height: 100%; object-fit: cover; }
    .who { flex: 1 1 auto; min-width: 0; }
    .name { font-weight: 700; display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; }
    .usage-total { text-align: right; flex-shrink: 0; }
    .usage { margin-top: .7rem; }
    .bar { display: flex; height: 8px; border-radius: 999px; overflow: hidden; background: var(--surface-alt); }
    .seg { display: block; height: 100%; }
    .seg.files, .dot.files { background: #4f46e5; }
    .seg.pictures, .dot.pictures { background: #0ea5e9; }
    .seg.videos, .dot.videos { background: #d97706; }
    .legend { display: flex; flex-wrap: wrap; gap: .9rem; margin-top: .4rem; color: var(--text-muted); }
    .legend span { display: flex; align-items: center; gap: .35rem; }
    .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; margin-top: .8rem; }
    .spacer { flex: 1 1 auto; }
    .pw-form { display: flex; gap: .6rem; align-items: flex-end; margin-top: .8rem;
      padding-top: .8rem; border-top: 1px solid var(--border); }
    .pw-form .field { flex: 1 1 240px; max-width: 340px; }
    .err { color: var(--danger); } .ok { color: var(--success); }
    .small.err, .small.ok { display: block; margin-top: .5rem; }
  `]
})
export class AdminComponent {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  readonly users = signal<AdminUser[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal('');

  /** Id of the user whose password form is open, or null. */
  readonly passwordFor = signal<number | null>(null);
  /** Id of the row waiting on a request, so only its buttons disable. */
  readonly busy = signal<number | null>(null);
  readonly message = signal('');
  readonly messageErr = signal(false);
  readonly messageFor = signal<number | null>(null);

  newPassword = '';

  readonly adminCount = computed(() => this.users().filter(u => u.role === 'ADMIN').length);
  readonly grandTotal = computed(() => this.users().reduce((sum, u) => sum + u.usage.totalBytes, 0));

  readonly purgeActions: PurgeAction[] = [
    { scope: 'files', label: 'Clear files', confirm: u => `Delete all ${u.usage.filesCount} files owned by ${u.displayName}?` },
    { scope: 'pictures', label: 'Clear photos', confirm: u => `Delete all ${u.usage.picturesCount} photos owned by ${u.displayName}?` },
    { scope: 'videos', label: 'Clear videos', confirm: u => `Delete all ${u.usage.videosCount} videos owned by ${u.displayName}?` },
    { scope: 'all', label: 'Clear everything', confirm: u => `Delete ALL files, photos and videos owned by ${u.displayName} (${this.formatBytes(u.usage.totalBytes)})?` }
  ];

  constructor() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.adminUsers().subscribe({
      next: list => { this.users.set(list); this.loadError.set(''); this.loading.set(false); },
      error: e => {
        this.loadError.set(e?.error?.message || 'Could not load accounts.');
        this.loading.set(false);
      }
    });
  }

  // ----- disk usage helpers -----

  /** Percentage of this user's total taken by one media type (0 when they have nothing). */
  share(u: AdminUser, scope: 'files' | 'pictures' | 'videos'): number {
    const total = u.usage.totalBytes;
    if (!total) return 0;
    const bytes = scope === 'files' ? u.usage.filesBytes
      : scope === 'pictures' ? u.usage.picturesBytes : u.usage.videosBytes;
    return (bytes / total) * 100;
  }

  hasData(u: AdminUser, scope: PurgeScope): boolean {
    switch (scope) {
      case 'files': return u.usage.filesCount > 0;
      case 'pictures': return u.usage.picturesCount > 0;
      case 'videos': return u.usage.videosCount > 0;
      default: return u.usage.filesCount + u.usage.picturesCount + u.usage.videosCount > 0;
    }
  }

  formatBytes(bytes: number): string {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / Math.pow(1024, i);
    return `${value.toFixed(i === 0 ? 0 : value >= 10 ? 0 : 1)} ${units[i]}`;
  }

  // ----- actions -----

  togglePassword(id: number) {
    this.passwordFor.set(this.passwordFor() === id ? null : id);
    this.newPassword = '';
    this.clearMessage();
  }

  savePassword(u: AdminUser) {
    const password = this.newPassword.trim();
    if (!password) return;
    this.busy.set(u.id);
    this.api.adminResetPassword(u.id, password).subscribe({
      next: () => {
        this.busy.set(null);
        this.newPassword = '';
        this.passwordFor.set(null);
        this.notify(u.id, `Password updated for ${u.username}.`, false);
      },
      error: e => this.fail(u.id, e, 'Could not update the password.')
    });
  }

  setRole(u: AdminUser, role: Role) {
    if (role === 'USER' && !confirm(`Remove admin access from ${u.displayName}?`)) return;
    this.busy.set(u.id);
    this.api.adminSetRole(u.id, role).subscribe({
      next: updated => {
        this.replace(updated);
        this.busy.set(null);
        this.notify(u.id, role === 'ADMIN'
          ? `${u.displayName} is now an administrator.`
          : `${u.displayName} is no longer an administrator.`, false);
      },
      error: e => this.fail(u.id, e, 'Could not change the role.')
    });
  }

  purge(u: AdminUser, action: PurgeAction) {
    if (!confirm(`${action.confirm(u)}\n\nThis permanently deletes the files from disk and cannot be undone.`)) return;
    this.busy.set(u.id);
    this.api.adminPurgeStorage(u.id, action.scope).subscribe({
      next: result => {
        this.replace({ ...u, usage: result.usage });
        this.busy.set(null);
        this.notify(u.id, `Deleted ${result.deletedItems} item(s), freeing ${this.formatBytes(result.freedBytes)}.`, false);
      },
      error: e => this.fail(u.id, e, 'Could not clear the storage.')
    });
  }

  private replace(updated: AdminUser) {
    this.users.update(list => list.map(u => u.id === updated.id ? { ...u, ...updated } : u));
    // A change to your own account (e.g. role) should refresh the sidebar too.
    if (updated.id === this.auth.user()?.id) {
      this.auth.me().subscribe({ error: () => {} });
    }
  }

  private notify(id: number, text: string, isError: boolean) {
    this.messageFor.set(id);
    this.message.set(text);
    this.messageErr.set(isError);
  }

  private fail(id: number, e: any, fallback: string) {
    this.busy.set(null);
    this.notify(id, e?.error?.message || fallback, true);
  }

  private clearMessage() {
    this.message.set('');
    this.messageFor.set(null);
  }
}
