import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Todo, Goal, Quote, Activity } from '../core/models';

interface Stat { label: string; value: number; icon: string; link: string; }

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
      <p class="muted">Your day at a glance.</p>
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
    <div class="card">
      <h3>🔜 Upcoming tasks</h3>
      <div *ngIf="upcoming.length === 0" class="muted small">Nothing pending. Nice work!</div>
      <div *ngFor="let t of upcoming" class="line">
        <span class="badge" [ngClass]="t.priority.toLowerCase()">{{ t.priority }}</span>
        <span>{{ t.title }}</span>
        <span class="muted small" *ngIf="t.targetDate">🎯 {{ t.targetDate }}</span>
      </div>
      <a routerLink="/todos" class="small">View all →</a>
    </div>

    <div class="card">
      <h3>🎯 Active goals</h3>
      <div *ngIf="goals.length === 0" class="muted small">No active goals yet.</div>
      <div *ngFor="let g of goals" class="goal-line">
        <div class="row-between"><span>{{ g.title }}</span><span class="muted small">{{ g.progress }}%</span></div>
        <div class="progress"><span [style.width.%]="g.progress"></span></div>
      </div>
      <a routerLink="/goals" class="small">View all →</a>
    </div>

    <div class="card">
      <h3>📆 Logged today</h3>
      <div *ngIf="todayActivities.length === 0" class="muted small">No activities logged today.</div>
      <div *ngFor="let a of todayActivities" class="line">
        <span>{{ a.title }}</span>
        <span class="muted small" *ngIf="a.durationMinutes">⏱ {{ a.durationMinutes }}m</span>
      </div>
      <a routerLink="/activities" class="small">View all →</a>
    </div>

    <div class="card quote-spot" *ngIf="quote">
      <h3>💬 Quote of the moment</h3>
      <blockquote>“{{ quote.text }}”</blockquote>
      <div class="muted small mt">— {{ quote.author || 'Unknown' }}</div>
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
    .line{display:flex;align-items:center;gap:.5rem;padding:.35rem 0;border-bottom:1px solid var(--border)}
    .goal-line{padding:.4rem 0}
    .quote-spot blockquote{margin:.3rem 0 0;border-left:3px solid var(--primary);padding-left:.75rem;font-size:1.05rem}
    h3{margin-bottom:.6rem}
  `]
})
export class DashboardComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  readonly user = this.auth.user;
  stats: Stat[] = [];
  upcoming: Todo[] = [];
  goals: Goal[] = [];
  todayActivities: Activity[] = [];
  quote?: Quote;

  greeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }

  ngOnInit() {
    const today = new Date().toISOString().slice(0, 10);
    forkJoin({
      todos: this.api.todos.list(),
      goals: this.api.goals.list({ status: 'ACTIVE' }),
      activities: this.api.activities.list({ date: today }),
      quotes: this.api.quotes.list(),
      articles: this.api.articles.list(),
      memories: this.api.memories.list(),
      notes: this.api.notes.list(),
      contacts: this.api.contacts.list()
    }).subscribe(r => {
      this.upcoming = r.todos.filter(t => t.status !== 'DONE').slice(0, 5);
      this.goals = r.goals.slice(0, 5);
      this.todayActivities = r.activities;
      this.quote = r.quotes.length ? r.quotes[Math.floor(Math.random() * r.quotes.length)] : undefined;
      this.stats = [
        { label: 'Open tasks', value: r.todos.filter(t => t.status !== 'DONE').length, icon: '✅', link: '/todos' },
        { label: 'Active goals', value: r.goals.length, icon: '🎯', link: '/goals' },
        { label: 'Bookmarks', value: r.articles.length, icon: '🔖', link: '/bookmarks' },
        { label: 'Memories', value: r.memories.length, icon: '🧠', link: '/memories' },
        { label: 'Notes', value: r.notes.length, icon: '📝', link: '/notes' },
        { label: 'Contacts', value: r.contacts.length, icon: '👥', link: '/contacts' }
      ];
    });
  }
}
