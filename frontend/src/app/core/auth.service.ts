import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { CurrentUser } from './models';

/**
 * Holds the signed-in user and talks to the /api/auth endpoints. Auth is
 * session-cookie based, so requests just need `withCredentials` (set by the
 * interceptor) — there is no token to store client-side.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);

  private _user = signal<CurrentUser | null>(null);
  /** null = unknown/loading, set once me() resolves. */
  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => this._user() !== null);
  readonly isAdmin = computed(() => this._user()?.role === 'ADMIN');

  signup(username: string, password: string, displayName: string): Observable<CurrentUser> {
    return this.http.post<CurrentUser>('/api/auth/signup', { username, password, displayName })
      .pipe(tap(u => this._user.set(u)));
  }

  login(username: string, password: string): Observable<CurrentUser> {
    return this.http.post<CurrentUser>('/api/auth/login', { username, password })
      .pipe(tap(u => this._user.set(u)));
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/auth/logout', {})
      .pipe(tap(() => this._user.set(null)));
  }

  /** Fetches the current user; used by the guard on app load. */
  me(): Observable<CurrentUser> {
    return this.http.get<CurrentUser>('/api/auth/me')
      .pipe(tap(u => this._user.set(u)));
  }

  // ----- profile editing -----
  updateProfile(username: string, displayName: string): Observable<CurrentUser> {
    return this.http.put<CurrentUser>('/api/profile', { username, displayName })
      .pipe(tap(u => this._user.set(u)));
  }

  changePassword(currentPassword: string, newPassword: string): Observable<CurrentUser> {
    return this.http.put<CurrentUser>('/api/profile/password', { currentPassword, newPassword })
      .pipe(tap(u => this._user.set(u)));
  }

  uploadAvatar(file: File): Observable<CurrentUser> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<CurrentUser>('/api/profile/avatar', form)
      .pipe(tap(u => this._user.set(u)));
  }

  removeAvatar(): Observable<CurrentUser> {
    return this.http.delete<CurrentUser>('/api/profile/avatar')
      .pipe(tap(u => this._user.set(u)));
  }

  clear(): void {
    this._user.set(null);
  }
}
