import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-signup',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
  <div class="auth-wrap">
    <div class="card auth-card">
      <div class="auth-brand"><span class="brand-mark">◈</span> DailyTracker</div>
      <h1>Create your account</h1>
      <p class="muted small">Join your family's shared tracker.</p>

      <div class="field">
        <label>Display name</label>
        <input [(ngModel)]="displayName" placeholder="e.g. Priya" autofocus>
      </div>
      <div class="field">
        <label>Username <span class="muted small">(your login id)</span></label>
        <input [(ngModel)]="username" autocomplete="username" (keyup.enter)="submit()">
      </div>
      <div class="field">
        <label>Password <span class="muted small">(any word or number)</span></label>
        <input type="password" [(ngModel)]="password" autocomplete="new-password" (keyup.enter)="submit()">
      </div>

      <div *ngIf="error" class="badge danger auth-error">{{ error }}</div>

      <button class="auth-submit" (click)="submit()" [disabled]="loading || !username.trim() || !password">
        {{ loading ? 'Creating…' : 'Sign up' }}
      </button>

      <p class="muted small mt">Already have an account? <a routerLink="/login">Log in</a></p>
    </div>
  </div>
  `,
  styles: [`
    .auth-wrap { width: 100%; display: flex; justify-content: center; padding-top: 6vh; }
    .auth-card { width: 360px; max-width: 92vw; }
    .auth-brand { font-weight: 700; font-size: 1.1rem; margin-bottom: 1rem; }
    .auth-brand .brand-mark { color: var(--primary); }
    .auth-card h1 { margin: 0 0 .25rem; font-size: 1.4rem; }
    .auth-submit { width: 100%; margin-top: .5rem; }
    .auth-error { display: inline-block; margin-bottom: .6rem; }
  `]
})
export class SignupComponent {
  private auth = inject(AuthService);
  private router = inject(Router);

  displayName = '';
  username = '';
  password = '';
  loading = false;
  error = '';

  submit() {
    if (!this.username.trim() || !this.password) return;
    this.loading = true;
    this.error = '';
    this.auth.signup(this.username.trim(), this.password, this.displayName.trim()).subscribe({
      next: () => this.router.navigate(['/dashboard']),
      error: (e) => {
        this.error = e?.error?.message || 'Could not create the account.';
        this.loading = false;
      }
    });
  }
}
