import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Contact } from '../core/models';

@Component({
  selector: 'app-contacts',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Contacts &amp; Connections</h1><p class="muted">People worth staying in touch with.</p></header>

  <div class="card">
    <div class="form-row">
      <div class="field"><label>Name</label><input [(ngModel)]="draft.name" placeholder="Full name"></div>
      <div class="field"><label>Email</label><input [(ngModel)]="draft.email" placeholder="name@example.com"></div>
      <div class="field"><label>Phone</label><input [(ngModel)]="draft.phone" placeholder="+1…"></div>
    </div>
    <div class="form-row">
      <div class="field"><label>Company</label><input [(ngModel)]="draft.company"></div>
      <div class="field"><label>Role</label><input [(ngModel)]="draft.role"></div>
      <div class="field"><label>Relationship</label><input [(ngModel)]="draft.relationship" placeholder="Friend, Colleague…"></div>
    </div>
    <div class="form-row">
      <div class="field"><label>Tags</label><input [(ngModel)]="draft.tags" placeholder="comma,separated"></div>
      <div class="field" style="flex:2 1 200px;"><label>Notes</label><input [(ngModel)]="draft.notes"></div>
      <button (click)="save()" [disabled]="!draft.name.trim()">{{ editingId ? 'Save changes' : 'Add' }}</button>
      <button *ngIf="editingId" class="secondary" (click)="cancelEdit()">Cancel</button>
    </div>
  </div>

  <div class="field" style="max-width:320px;margin-bottom:.75rem;">
    <input [(ngModel)]="search" placeholder="🔍 Search contacts">
  </div>

  <div *ngIf="filtered().length === 0" class="empty">No contacts found.</div>

  <div class="grid">
    <div *ngFor="let c of filtered()" class="card">
      <div class="row-between">
        <strong>{{ c.name }}</strong>
        <div>
          <button class="ghost" (click)="edit(c)">Edit</button>
          <button class="danger" (click)="remove(c)">Delete</button>
        </div>
      </div>
      <div class="small muted mt">
        <span *ngIf="c.role">{{ c.role }}</span><span *ngIf="c.role && c.company"> · </span><span *ngIf="c.company">{{ c.company }}</span>
      </div>
      <div class="small mt">
        <div *ngIf="c.email">✉️ <a [href]="'mailto:' + c.email">{{ c.email }}</a></div>
        <div *ngIf="c.phone">📞 {{ c.phone }}</div>
        <div *ngIf="c.relationship"><span class="badge info">{{ c.relationship }}</span></div>
      </div>
      <p *ngIf="c.notes" class="small mt">{{ c.notes }}</p>
      <div class="mt"><span *ngFor="let tag of tags(c)" class="tag">{{ tag }}</span></div>
    </div>
  </div>
  `,
  styles: [`.tag{margin-right:.3rem}`]
})
export class ContactsComponent implements OnInit {
  private api = inject(ApiService);
  items: Contact[] = [];
  search = '';
  draft: Contact = this.blank();
  editingId: number | null = null;

  ngOnInit() { this.load(); }
  blank(): Contact { return { name: '' }; }
  load() { this.api.contacts.list().subscribe(d => this.items = d); }
  tags(c: Contact) { return (c.tags || '').split(',').map(t => t.trim()).filter(Boolean); }
  edit(c: Contact) { this.editingId = c.id!; this.draft = { ...c }; window.scrollTo({ top: 0, behavior: 'smooth' }); }
  cancelEdit() { this.editingId = null; this.draft = this.blank(); }
  filtered() {
    const q = this.search.trim().toLowerCase();
    if (!q) return this.items;
    return this.items.filter(c =>
      [c.name, c.company, c.role, c.email, c.relationship, c.tags]
        .some(v => (v || '').toLowerCase().includes(q)));
  }
  save() {
    if (!this.draft.name.trim()) return;
    const done = () => { this.cancelEdit(); this.load(); };
    if (this.editingId) {
      this.api.contacts.update(this.editingId, this.draft).subscribe(done);
    } else {
      this.api.contacts.create(this.draft).subscribe(done);
    }
  }
  remove(c: Contact) { this.api.contacts.remove(c.id!).subscribe(() => this.load()); }
}
