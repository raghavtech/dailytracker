import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Profile</h1><p class="muted">Manage your account and photo.</p></header>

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
    .err { color: var(--danger); } .ok { color: var(--success); }
    .small.err, .small.ok { margin: .2rem 0 .4rem; }
  `]
})
export class ProfileComponent {
  private auth = inject(AuthService);
  readonly user = this.auth.user;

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
}
