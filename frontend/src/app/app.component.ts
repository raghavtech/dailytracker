import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterOutlet, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from './core/auth.service';
import { UploadService } from './core/upload.service';
import { VideoUploadService } from './core/video-upload.service';

interface NavItem { path: string; label: string; icon: string; }

const NAV_COLLAPSED_KEY = 'nav.collapsed';

function readNavCollapsed(): boolean {
  try { return localStorage.getItem(NAV_COLLAPSED_KEY) === 'true'; } catch { return false; }
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  readonly upload = inject(UploadService);
  readonly videoUpload = inject(VideoUploadService);

  readonly user = this.auth.user;

  /** The sidebar can shrink to an icon rail; remembered per browser. */
  readonly navCollapsed = signal(readNavCollapsed());

  toggleNav() {
    const collapsed = !this.navCollapsed();
    this.navCollapsed.set(collapsed);
    try { localStorage.setItem(NAV_COLLAPSED_KEY, String(collapsed)); } catch { /* storage unavailable */ }
  }

  /** Sidebar links; the Admin entry only appears for administrators. */
  readonly nav = computed<NavItem[]>(() =>
    this.auth.isAdmin() ? [...this.baseNav, { path: '/admin', label: 'Admin', icon: '🛡️' }] : this.baseNav);

  private baseNav: NavItem[] = [
    { path: '/dashboard', label: 'Dashboard', icon: '🏠' },
    { path: '/calendar', label: 'Calendar', icon: '📅' },
    { path: '/activities', label: 'Activities', icon: '📆' },
    { path: '/bookmarks', label: 'Bookmarks', icon: '🔖' },
    { path: '/todos', label: 'To-Dos', icon: '✅' },
    { path: '/goals', label: 'Goals', icon: '🎯' },
    { path: '/memories', label: 'Memory Store', icon: '📌' },
    { path: '/notes', label: 'Notes', icon: '📝' },
    { path: '/quotes', label: 'Quotes', icon: '💬' },
    { path: '/pictures', label: 'Pictures', icon: '🖼️' },
    { path: '/videos', label: 'Videos', icon: '🎬' },
    { path: '/files', label: 'Files', icon: '📁' },
    { path: '/contacts', label: 'Contacts', icon: '👥' }
  ];

  logout() {
    this.auth.logout().subscribe({
      next: () => this.router.navigate(['/login']),
      error: () => this.router.navigate(['/login'])
    });
  }
}
