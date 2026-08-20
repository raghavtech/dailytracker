import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
  <div class="auth-wrap">
    <div class="card auth-card">
      <div class="auth-brand"><span class="brand-mark">◈</span> DailyTracker</div>
      <h1>Welcome back</h1>
      <p class="muted small">Log in to your family space.</p>

      <div class="field">
        <label>Username</label>
        <input [(ngModel)]="username" autocomplete="username" (keyup.enter)="submit()" autofocus>
      </div>
      <div class="field">
        <label>Password</label>
        <input type="password" [(ngModel)]="password" autocomplete="current-password" (keyup.enter)="submit()">
      </div>

      <div *ngIf="error" class="badge danger auth-error">{{ error }}</div>

      <button class="auth-submit" (click)="submit()" [disabled]="loading || !username.trim() || !password">
        {{ loading ? 'Logging in…' : 'Log in' }}
      </button>

      <p class="muted small mt">No account yet? <a routerLink="/signup">Create one</a></p>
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
export class LoginComponent {
  private auth = inject(AuthService);
  private router = inject(Router);

  username = '';
  password = '';
  loading = false;
  error = '';

  submit() {
    if (!this.username.trim() || !this.password) return;
    this.loading = true;
    this.error = '';
    this.auth.login(this.username.trim(), this.password).subscribe({
      next: () => this.router.navigate(['/dashboard']),
      error: (e) => {
        this.error = e?.error?.message || 'Login failed. Check your username and password.';
        this.loading = false;
      }
    });
  }
}
