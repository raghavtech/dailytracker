import { Routes } from '@angular/router';
import { adminGuard, authGuard } from './core/auth.guard';

export const routes: Routes = [
  // Public
  { path: 'login', loadComponent: () => import('./features/login.component').then(m => m.LoginComponent) },
  { path: 'signup', loadComponent: () => import('./features/signup.component').then(m => m.SignupComponent) },

  // Protected
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'dashboard', canActivate: [authGuard], loadComponent: () => import('./features/dashboard.component').then(m => m.DashboardComponent) },
  { path: 'calendar', canActivate: [authGuard], loadComponent: () => import('./features/calendar.component').then(m => m.CalendarComponent) },
  { path: 'activities', canActivate: [authGuard], loadComponent: () => import('./features/activities.component').then(m => m.ActivitiesComponent) },
  { path: 'bookmarks', canActivate: [authGuard], loadComponent: () => import('./features/articles.component').then(m => m.ArticlesComponent) },
  { path: 'articles', redirectTo: 'bookmarks', pathMatch: 'full' },
  { path: 'todos', canActivate: [authGuard], loadComponent: () => import('./features/todos.component').then(m => m.TodosComponent) },
  { path: 'goals', canActivate: [authGuard], loadComponent: () => import('./features/goals.component').then(m => m.GoalsComponent) },
  { path: 'brain', canActivate: [authGuard], loadComponent: () => import('./features/brain/brain.component').then(m => m.BrainComponent) },
  { path: 'memories', canActivate: [authGuard], loadComponent: () => import('./features/memories.component').then(m => m.MemoriesComponent) },
  { path: 'notes', canActivate: [authGuard], loadComponent: () => import('./features/notes.component').then(m => m.NotesComponent) },
  { path: 'quotes', canActivate: [authGuard], loadComponent: () => import('./features/quotes.component').then(m => m.QuotesComponent) },
  { path: 'pictures', canActivate: [authGuard], loadComponent: () => import('./features/pictures.component').then(m => m.PicturesComponent) },
  { path: 'videos', canActivate: [authGuard], loadComponent: () => import('./features/videos.component').then(m => m.VideosComponent) },
  { path: 'files', canActivate: [authGuard], loadComponent: () => import('./features/files.component').then(m => m.FilesComponent) },
  { path: 'contacts', canActivate: [authGuard], loadComponent: () => import('./features/contacts.component').then(m => m.ContactsComponent) },
  { path: 'network', canActivate: [authGuard], loadComponent: () => import('./features/network.component').then(m => m.NetworkComponent) },
  { path: 'blocking', canActivate: [authGuard], loadComponent: () => import('./features/blocking.component').then(m => m.BlockingComponent) },
  { path: 'admin', canActivate: [authGuard, adminGuard], loadComponent: () => import('./features/admin.component').then(m => m.AdminComponent) },
  { path: 'profile', canActivate: [authGuard], loadComponent: () => import('./features/profile.component').then(m => m.ProfileComponent) },
  { path: '**', redirectTo: 'dashboard' }
];
