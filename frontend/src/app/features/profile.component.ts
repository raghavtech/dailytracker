import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Profile</h1><p class="muted">Manage your account, photo, and browser-extension token.</p></header>

  <ng-container *ngIf="user() as u">
    <!-- avatar + identity -->
    <div class="card">
      <div class="avatar-row">
        <div class="avatar-lg">
          <img *ngIf="u.avatarUrl" [src]="u.avatarUrl" alt="Your photo">
          <span *ngIf="!u.avatarUrl">{{ u.displayName.charAt(0).toUpperCase() }}</span>
        </div>
        <div>
          <div class="who">{{ u.displayName }}</div>
          <div class="muted small">{{ u.username }}</div>
          <div class="avatar-actions">
            <input #fileInput type="file" accept="image/*" hidden (change)="onFile($event)">
            <button class="secondary" (click)="fileInput.click()" [disabled]="uploading">
              {{ uploading ? 'Uploading…' : (u.avatarUrl ? 'Change photo' : 'Upload photo') }}
            </button>
            <button *ngIf="u.avatarUrl" class="ghost" (click)="removePhoto()">Remove</button>
          </div>
          <div *ngIf="avatarMsg" class="small" [class.err]="avatarErr">{{ avatarMsg }}</div>
        </div>
      </div>
    </div>

    <!-- edit name / username -->
    <div class="card">
      <h3 style="margin-top:0">Account details</h3>
      <div class="form-row">
        <div class="field"><label>Display name</label><input [(ngModel)]="displayName" placeholder="e.g. Priya"></div>
        <div class="field"><label>Username (login id)</label><input [(ngModel)]="username"></div>
      </div>
      <div *ngIf="profileMsg" class="small" [class.err]="profileErr" [class.ok]="!profileErr">{{ profileMsg }}</div>
      <div class="form-row">
        <button (click)="saveProfile()" [disabled]="savingProfile || !username.trim()">
          {{ savingProfile ? 'Saving…' : 'Save changes' }}
        </button>
      </div>
    </div>

    <!-- change password -->
    <div class="card">
      <h3 style="margin-top:0">Change password</h3>
      <div class="form-row">
        <div class="field"><label>Current password</label><input type="password" [(ngModel)]="currentPassword" autocomplete="current-password"></div>
        <div class="field"><label>New password</label><input type="password" [(ngModel)]="newPassword" autocomplete="new-password"></div>
      </div>
      <div *ngIf="pwMsg" class="small" [class.err]="pwErr" [class.ok]="!pwErr">{{ pwMsg }}</div>
      <div class="form-row">
        <button (click)="savePassword()" [disabled]="savingPw || !currentPassword || !newPassword">
          {{ savingPw ? 'Updating…' : 'Update password' }}
        </button>
      </div>
    </div>

    <!-- install extension -->
    <div class="card">
      <h3 style="margin-top:0">Browser extension</h3>
      <p class="small muted">
        Save bookmarks with a right-click. Download the extension, load it in your
        browser, then paste your token (below) into its popup.
      </p>
      <a class="dl-btn" href="/dailytracker-extension.zip" download>⬇ Download extension (.zip)</a>
      <ol class="steps small">
        <li>Unzip the downloaded file.</li>
        <li>Open <code>chrome://extensions</code> (or <code>edge://extensions</code> / <code>brave://extensions</code>).</li>
        <li>Turn on <strong>Developer mode</strong> (top-right).</li>
        <li>Click <strong>Load unpacked</strong> and pick the unzipped folder.</li>
        <li>Open the extension popup, paste your <strong>API token</strong> (below), and Save settings.</li>
      </ol>
      <p class="small muted">Firefox: use <code>about:debugging</code> → This Firefox → Load Temporary Add-on.</p>
    </div>

    <!-- extension token -->
    <div class="card">
      <h3 style="margin-top:0">Browser extension token</h3>
      <p class="small muted">
        Paste this into the DailyTracker browser extension (its popup → API token) so
        right-click "Save to DailyTracker" files bookmarks under your account.
        Keep it private — anyone with this token can save to your account.
      </p>
      <div class="token-row">
        <code class="token">{{ u.apiToken }}</code>
        <button class="secondary" (click)="copy(u.apiToken)">{{ copied() ? 'Copied ✓' : 'Copy' }}</button>
      </div>
    </div>
  </ng-container>
  `,
  styles: [`
    .avatar-row { display: flex; gap: 1rem; align-items: center; }
    .avatar-lg {
      width: 76px; height: 76px; flex-shrink: 0; border-radius: 50%;
      background: var(--primary); color: #fff; overflow: hidden;
      display: flex; align-items: center; justify-content: center; font-size: 2rem; font-weight: 700;
    }
    .avatar-lg img { width: 100%; height: 100%; object-fit: cover; }
    .who { font-size: 1.2rem; font-weight: 700; }
    .avatar-actions { display: flex; gap: .5rem; margin-top: .5rem; }
    .token-row { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
    .token {
      flex: 1 1 260px; background: var(--surface-alt); border: 1px solid var(--border);
      border-radius: var(--radius); padding: .55rem .7rem; font-family: monospace; word-break: break-all;
    }
    .err { color: var(--danger); } .ok { color: var(--success); }
    .small.err, .small.ok { margin: .2rem 0 .4rem; }
    .dl-btn { display: inline-block; background: var(--primary); color: #fff; text-decoration: none;
      padding: .5rem .9rem; border-radius: var(--radius); font-weight: 600; }
    .dl-btn:hover { background: var(--primary-hover); text-decoration: none; }
    .steps { margin: .7rem 0 .3rem; padding-left: 1.2rem; line-height: 1.6; }
    .steps code { background: var(--surface-alt); padding: 0 .3rem; border-radius: 4px; }
  `]
})
export class ProfileComponent {
  private auth = inject(AuthService);
  readonly user = this.auth.user;
  readonly copied = signal(false);

  // account details form (seeded from current user)
  displayName = this.user()?.displayName ?? '';
  username = this.user()?.username ?? '';
  savingProfile = false; profileMsg = ''; profileErr = false;

  // password form
  currentPassword = ''; newPassword = '';
  savingPw = false; pwMsg = ''; pwErr = false;

  // avatar
  uploading = false; avatarMsg = ''; avatarErr = false;

  saveProfile() {
    if (!this.username.trim()) return;
    this.savingProfile = true; this.profileMsg = '';
    this.auth.updateProfile(this.username.trim(), this.displayName.trim()).subscribe({
      next: () => { this.profileErr = false; this.profileMsg = 'Saved.'; this.savingProfile = false; },
      error: (e) => { this.profileErr = true; this.profileMsg = e?.error?.message || 'Could not save.'; this.savingProfile = false; }
    });
  }

  savePassword() {
    if (!this.currentPassword || !this.newPassword) return;
    this.savingPw = true; this.pwMsg = '';
    this.auth.changePassword(this.currentPassword, this.newPassword).subscribe({
      next: () => { this.pwErr = false; this.pwMsg = 'Password updated.'; this.currentPassword = ''; this.newPassword = ''; this.savingPw = false; },
      error: (e) => { this.pwErr = true; this.pwMsg = e?.error?.message || 'Could not update password.'; this.savingPw = false; }
    });
  }

  onFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.uploading = true; this.avatarMsg = '';
    this.auth.uploadAvatar(file).subscribe({
      next: () => { this.avatarErr = false; this.avatarMsg = 'Photo updated.'; this.uploading = false; input.value = ''; },
      error: (e) => { this.avatarErr = true; this.avatarMsg = e?.error?.message || 'Upload failed.'; this.uploading = false; input.value = ''; }
    });
  }

  removePhoto() {
    this.auth.removeAvatar().subscribe({
      next: () => { this.avatarErr = false; this.avatarMsg = 'Photo removed.'; },
      error: (e) => { this.avatarErr = true; this.avatarMsg = e?.error?.message || 'Could not remove photo.'; }
    });
  }

  copy(token: string) {
    navigator.clipboard?.writeText(token).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    });
  }
}
