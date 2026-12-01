import { Routes } from '@angular/router';
import { adminGuard, authGuard } from './core/auth.guard';

export const routes: Routes = [
  // Public
  { path: 'login', loadComponent: () => import('./features/login.component').then(m => m.LoginComponent) },
  { path: 'signup', loadComponent: () => import('./features/signup.component').then(m => m.SignupComponent) },

  // Protected
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'dashboard', canActivate: [authGuard], loadComponent: () => import('./features/dashboard.component').then(m => m.DashboardComponent) },
  { path: 'pictures', canActivate: [authGuard], loadComponent: () => import('./features/pictures.component').then(m => m.PicturesComponent) },
  { path: 'videos', canActivate: [authGuard], loadComponent: () => import('./features/videos.component').then(m => m.VideosComponent) },
  { path: 'files', canActivate: [authGuard], loadComponent: () => import('./features/files.component').then(m => m.FilesComponent) },
  { path: 'admin', canActivate: [authGuard, adminGuard], loadComponent: () => import('./features/admin.component').then(m => m.AdminComponent) },
  { path: 'profile', canActivate: [authGuard], loadComponent: () => import('./features/profile.component').then(m => m.ProfileComponent) },
  { path: '**', redirectTo: 'dashboard' }
];
