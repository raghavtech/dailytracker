import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CalendarEvent, CalendarEventRequest, Recurrence, UserSummary } from '../core/models';

interface DayColumn { date: Date; key: string; label: string; weekday: string; isToday: boolean; }
interface FreeSlot { startMin: number; endMin: number; label: string; startT: string; endT: string; }

// Working-hours window used when suggesting free slots (minutes from midnight).
const FREE_WINDOW_START = 7 * 60;   // 7:00 AM
const FREE_WINDOW_END = 22 * 60;    // 10:00 PM
const MIN_FREE_MINUTES = 30;

@Component({
  selector: 'app-calendar',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header class="row-between">
    <div>
      <h1>Calendar</h1>
      <p class="muted">Your schedule and family events. Invite others, see their calendars, and pick a time that works for everyone.</p>
    </div>
    <button (click)="startNew()">+ New event</button>
  </header>

  <!-- week navigation -->
  <div class="week-bar">
    <button class="ghost" (click)="shiftWeek(-1)">‹ Prev</button>
    <button class="ghost" (click)="goToday()">Today</button>
    <button class="ghost" (click)="shiftWeek(1)">Next ›</button>
    <span class="week-label">{{ weekLabel() }}</span>
  </div>

  <!-- event form -->
  <div class="card" *ngIf="showForm">
    <h3 style="margin-top:0">{{ editingId ? 'Edit event' : 'New event' }}</h3>
    <div class="form-row">
      <div class="field" style="flex: 3 1 240px;">
        <label>Title</label>
        <input [(ngModel)]="draft.title" placeholder="e.g. Family dinner">
      </div>
      <div class="field"><label>Date</label><input type="date" [(ngModel)]="draft.date" (ngModelChange)="invalidateSchedule()"></div>
      <label class="checkbox-field"><input type="checkbox" [(ngModel)]="draft.allDay"> All day</label>
    </div>
    <div class="form-row" *ngIf="!draft.allDay">
      <div class="field"><label>Start</label><input type="time" [(ngModel)]="draft.startT"></div>
      <div class="field"><label>End</label><input type="time" [(ngModel)]="draft.endT"></div>
      <div class="field" style="flex: 2 1 200px;"><label>Location</label><input [(ngModel)]="draft.location" placeholder="Optional"></div>
    </div>
    <div class="form-row" *ngIf="draft.allDay">
      <div class="field" style="flex: 2 1 200px;"><label>Location</label><input [(ngModel)]="draft.location" placeholder="Optional"></div>
    </div>
    <div class="form-row">
      <div class="field" style="flex: 3 1 100%;"><label>Notes</label><input [(ngModel)]="draft.description" placeholder="Optional"></div>
    </div>

    <!-- recurrence -->
    <div class="form-row">
      <div class="field">
        <label>Repeats</label>
        <select [(ngModel)]="draft.recurrence">
          <option value="NONE">Does not repeat</option>
          <option value="DAILY">Daily</option>
          <option value="WEEKLY">Weekly</option>
          <option value="MONTHLY">Monthly</option>
          <option value="YEARLY">Yearly</option>
        </select>
      </div>
      <div class="field" *ngIf="draft.recurrence !== 'NONE'">
        <label>Until <span class="muted small">(optional)</span></label>
        <input type="date" [(ngModel)]="draft.recurrenceUntil">
      </div>
    </div>

    <!-- invite -->
    <div class="field">
      <label>Invite family members</label>
      <div class="invitees">
        <label *ngFor="let u of otherUsers()" class="invitee">
          <input type="checkbox" [checked]="draft.participantIds.has(u.id)" (change)="toggleInvitee(u.id)">
          {{ u.displayName }}
        </label>
        <span *ngIf="otherUsers().length === 0" class="muted small">No other family members yet.</span>
      </div>
    </div>

    <div class="form-row">
      <button class="secondary" (click)="loadSchedules()"
              [disabled]="draft.participantIds.size === 0 || !draft.date">
        {{ scheduleLoaded ? 'Refresh schedules' : 'View everyone’s schedule' }}
      </button>
      <span *ngIf="checking" class="muted small">Loading…</span>
    </div>

    <!-- SCHEDULING ASSISTANT -->
    <div *ngIf="scheduleLoaded" class="assistant">
      <!-- conflict / clear banner for the proposed time -->
      <div *ngIf="!draft.allDay" class="assist-status">
        <span *ngIf="proposedConflicts().length === 0" class="badge success">Everyone is free at the selected time 🎉</span>
        <span *ngIf="proposedConflicts().length > 0" class="badge danger">
          {{ proposedConflicts().length }} conflict(s): {{ conflictSummary() }}
        </span>
      </div>

      <!-- free-for-all slot suggestions -->
      <div class="free-slots" *ngIf="!draft.allDay">
        <span class="small muted">Times everyone is free ({{ freeHint }}):</span>
        <div class="chips">
          <button *ngFor="let s of freeSlots()" class="chip free" (click)="applyFreeSlot(s)">{{ s.label }}</button>
          <span *ngIf="freeSlots().length === 0" class="muted small">No common free window in working hours — try another day.</span>
        </div>
      </div>

      <!-- per-member timeline -->
      <div class="assist-scroll">
        <div class="assist">
          <!-- hour axis -->
          <div class="assist-row axis">
            <div class="assist-name"></div>
            <div class="assist-track ticks">
              <span *ngFor="let h of hourTicks" class="tick" [style.left.%]="h / 24 * 100">{{ hourLabel(h) }}</span>
            </div>
          </div>
          <!-- one row per person -->
          <div class="assist-row" *ngFor="let m of scheduleMembers">
            <div class="assist-name" [title]="m.name">{{ m.name }}</div>
            <div class="assist-track">
              <!-- proposed time band -->
              <div *ngIf="!draft.allDay" class="proposed"
                   [style.left.%]="proposedLeftPct()" [style.width.%]="proposedWidthPct()"></div>
              <!-- this person's busy blocks -->
              <div *ngFor="let e of memberBusy(m.id)" class="busy"
                   [style.left.%]="blockLeftPct(e)" [style.width.%]="blockWidthPct(e)"
                   [title]="e.title + ' · ' + fmtRange(e)">
                <span class="busy-label">{{ e.title }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="legend small muted">
        <span class="lg busy-lg"></span> Busy
        <span class="lg prop-lg"></span> Your proposed time
      </div>
    </div>

    <div class="form-row" style="margin-top:.6rem">
      <button (click)="save()" [disabled]="!draft.title.trim() || !draft.date">
        {{ editingId ? 'Save changes' : 'Create event' }}
      </button>
      <button class="secondary" (click)="cancel()">Cancel</button>
      <button *ngIf="editingId" class="danger" (click)="deleteEvent()">Delete</button>
    </div>
  </div>

  <!-- week grid -->
  <div class="week-grid">
    <div *ngFor="let day of week" class="day-col" [class.today]="day.isToday">
      <div class="day-head">
        <span class="weekday">{{ day.weekday }}</span>
        <span class="daynum">{{ day.label }}</span>
      </div>
      <div class="day-events">
        <div *ngFor="let e of eventsForDay(day.key)" class="ev" [class.mine]="e.mine" (click)="edit(e)">
          <div class="ev-time">{{ e.allDay ? 'All day' : fmtTime(e.startTime) }}</div>
          <div class="ev-title">
            <span *ngIf="e.recurrence && e.recurrence !== 'NONE'" title="Repeating event">🔁 </span>{{ e.title }}
          </div>
          <div class="ev-meta small">
            <span *ngIf="!e.mine">by {{ e.organizerName }}</span>
            <span *ngIf="e.participants && e.participants.length"> · 👥 {{ e.participants.length }}</span>
          </div>
        </div>
        <div *ngIf="eventsForDay(day.key).length === 0" class="day-empty"></div>
      </div>
    </div>
  </div>
  `,
  styles: [`
    .week-bar { display: flex; align-items: center; gap: .4rem; margin-bottom: 1rem; }
    .week-label { margin-left: auto; font-weight: 600; }
    .invitees { display: flex; flex-wrap: wrap; gap: .8rem; padding: .3rem 0; }
    .invitee { display: flex; align-items: center; gap: .35rem; font-weight: 500; }

    /* scheduling assistant */
    .assistant { border: 1px solid var(--border); border-radius: var(--radius); padding: .7rem; margin: .3rem 0 .6rem; background: var(--surface-alt); }
    .assist-status { margin-bottom: .5rem; }
    .free-slots { margin-bottom: .7rem; }
    .free-slots .chips { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .35rem; }
    .chip.free { cursor: pointer; background: rgba(22,163,74,.12); border: 1px solid rgba(22,163,74,.4); color: var(--text); border-radius: 999px; padding: .3rem .7rem; font-size: .8rem; font-weight: 600; }
    .chip.free:hover { background: rgba(22,163,74,.22); }

    .assist-scroll { overflow-x: auto; }
    .assist { min-width: 720px; }
    .assist-row { display: grid; grid-template-columns: 130px 1fr; align-items: center; height: 30px; }
    .assist-row.axis { height: 20px; }
    .assist-name { font-size: .8rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: .5rem; }
    .assist-track { position: relative; height: 24px; background: var(--surface); border-radius: 4px;
      background-image: repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px calc(100% / 12)); }
    .assist-track.ticks { background: none; height: 16px; }
    .tick { position: absolute; font-size: .65rem; color: var(--text-muted); transform: translateX(-50%); }
    .busy { position: absolute; top: 2px; bottom: 2px; background: #c0392b; opacity: .85; border-radius: 3px; overflow: hidden; }
    .busy-label { color: #fff; font-size: .62rem; line-height: 20px; padding: 0 3px; white-space: nowrap; }
    .proposed { position: absolute; top: 0; bottom: 0; background: rgba(79,70,229,.28); border: 1px dashed var(--primary); border-radius: 3px; }
    .legend { margin-top: .5rem; display: flex; align-items: center; gap: .4rem; }
    .lg { display: inline-block; width: 14px; height: 10px; border-radius: 2px; margin-left: .6rem; }
    .lg.busy-lg { background: #c0392b; }
    .lg.prop-lg { background: rgba(79,70,229,.28); border: 1px dashed var(--primary); }

    /* week grid */
    .week-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: .5rem; }
    .day-col { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); min-height: 140px; display: flex; flex-direction: column; }
    .day-col.today { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary) inset; }
    .day-head { padding: .45rem .55rem; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; }
    .day-head .weekday { font-size: .7rem; text-transform: uppercase; color: var(--text-muted); }
    .day-head .daynum { font-weight: 700; }
    .day-events { padding: .35rem; display: flex; flex-direction: column; gap: .35rem; flex: 1; }
    .ev { background: var(--surface-alt); border-left: 3px solid var(--text-muted); border-radius: 6px; padding: .35rem .45rem; cursor: pointer; }
    .ev.mine { border-left-color: var(--primary); }
    .ev:hover { background: rgba(79,70,229,.08); }
    .ev-time { font-size: .7rem; color: var(--text-muted); }
    .ev-title { font-weight: 600; font-size: .82rem; }
    .ev-meta { color: var(--text-muted); }
    @media (max-width: 860px) {
      .week-grid { grid-template-columns: 1fr; }
      .day-col { min-height: auto; }
    }
  `]
})
export class CalendarComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  weekStart = this.startOfWeek(new Date());
  week: DayColumn[] = [];
  events: CalendarEvent[] = [];
  users: UserSummary[] = [];

  showForm = false;
  editingId: number | null = null;
  draft = this.blankDraft();

  // scheduling assistant state
  checking = false;
  scheduleLoaded = false;
  scheduleEvents: CalendarEvent[] = [];   // all events on the chosen day for the chosen members
  scheduleMembers: { id: number; name: string }[] = [];
  hourTicks = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24];
  freeHint = '7:00 AM–10:00 PM';

  ngOnInit() {
    this.buildWeek();
    this.api.users().subscribe(u => this.users = u);
    this.load();
  }

  // ----- data -----
  load() {
    this.api.calendarEvents(this.windowFrom(), this.windowTo())
      .subscribe(ev => this.events = ev);
  }

  otherUsers(): UserSummary[] {
    const meId = this.auth.user()?.id;
    return this.users.filter(u => u.id !== meId);
  }

  eventsForDay(key: string): CalendarEvent[] {
    return this.events
      .filter(e => e.startTime && this.localKey(new Date(e.startTime)) === key)
      .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  }

  // ----- week nav -----
  shiftWeek(delta: number) {
    this.weekStart = new Date(this.weekStart);
    this.weekStart.setDate(this.weekStart.getDate() + delta * 7);
    this.buildWeek();
    this.load();
  }
  goToday() { this.weekStart = this.startOfWeek(new Date()); this.buildWeek(); this.load(); }

  buildWeek() {
    const todayKey = this.localKey(new Date());
    this.week = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(this.weekStart);
      d.setDate(d.getDate() + i);
      const key = this.localKey(d);
      return {
        date: d, key,
        weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
        label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        isToday: key === todayKey
      };
    });
  }

  weekLabel(): string {
    const end = new Date(this.weekStart);
    end.setDate(end.getDate() + 6);
    return `${this.weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }

  // ----- form -----
  startNew() {
    this.editingId = null;
    this.draft = this.blankDraft();
    this.invalidateSchedule();
    this.showForm = true;
  }

  edit(e: CalendarEvent) {
    if (!e.mine) { return; } // only the organizer can edit
    this.editingId = e.id!;
    const recurring = !!e.recurrence && e.recurrence !== 'NONE';
    // For a recurring event, edit the whole series: seed from the master's anchor,
    // not the clicked occurrence, so saving preserves the recurrence start.
    const startSrc = recurring && e.seriesStartTime ? e.seriesStartTime : e.startTime;
    const endSrc = recurring && e.seriesEndTime ? e.seriesEndTime : e.endTime;
    const start = startSrc ? new Date(startSrc) : new Date();
    const end = endSrc ? new Date(endSrc) : new Date();
    this.draft = {
      title: e.title,
      date: this.localKey(start),
      startT: this.hhmm(start),
      endT: this.hhmm(end),
      location: e.location || '',
      description: e.description || '',
      allDay: !!e.allDay,
      recurrence: (e.recurrence || 'NONE') as Recurrence,
      recurrenceUntil: e.recurrenceUntil || '',
      participantIds: new Set((e.participants || []).map(p => p.id))
    };
    this.invalidateSchedule();
    this.showForm = true;
  }

  toggleInvitee(id: number) {
    if (this.draft.participantIds.has(id)) this.draft.participantIds.delete(id);
    else this.draft.participantIds.add(id);
    this.invalidateSchedule();
  }

  save() {
    if (!this.draft.title.trim() || !this.draft.date) return;
    const body: CalendarEventRequest = {
      title: this.draft.title.trim(),
      description: this.draft.description.trim() || undefined,
      location: this.draft.location.trim() || undefined,
      startTime: this.startIso(),
      endTime: this.endIso(),
      allDay: this.draft.allDay,
      recurrence: this.draft.recurrence,
      recurrenceUntil: (this.draft.recurrence !== 'NONE' && this.draft.recurrenceUntil)
        ? this.draft.recurrenceUntil : undefined,
      participantIds: Array.from(this.draft.participantIds)
    };
    const done = () => { this.showForm = false; this.load(); };
    if (this.editingId) {
      this.api.updateCalendarEvent(this.editingId, body).subscribe(done);
    } else {
      this.api.createCalendarEvent(body).subscribe(done);
    }
  }

  cancel() { this.showForm = false; this.editingId = null; }

  deleteEvent() {
    if (this.editingId) {
      this.api.deleteCalendarEvent(this.editingId).subscribe(() => { this.showForm = false; this.load(); });
    }
  }

  // ----- scheduling assistant -----
  loadSchedules() {
    const ids = this.selectedMemberIds();
    if (ids.length === 0 || !this.draft.date) return;
    const dayFrom = new Date(this.draft.date + 'T00:00:00').toISOString();
    const dayTo = new Date(this.draft.date + 'T23:59:59').toISOString();
    this.checking = true;
    this.api.calendarSchedule(ids, dayFrom, dayTo).subscribe(evts => {
      this.scheduleEvents = evts;
      this.scheduleMembers = ids.map(id => ({ id, name: this.memberName(id) }));
      this.scheduleLoaded = true;
      this.checking = false;
    });
  }

  /** Invalidate the loaded grid when the day or invitee set changes. */
  invalidateSchedule() {
    this.scheduleLoaded = false;
    this.scheduleEvents = [];
    this.scheduleMembers = [];
  }

  private selectedMemberIds(): number[] {
    const meId = this.auth.user()?.id;
    const ids = Array.from(this.draft.participantIds);
    return meId ? [meId, ...ids] : ids;
  }

  private memberName(id: number): string {
    const me = this.auth.user();
    if (me && id === me.id) return `${me.displayName} (you)`;
    return this.users.find(u => u.id === id)?.displayName || 'Member';
  }

  memberBusy(id: number): CalendarEvent[] {
    return this.scheduleEvents
      .filter(e => e.organizerId === id || (e.participants || []).some(p => p.id === id))
      .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  }

  /** Events on the loaded day that overlap the currently proposed start/end. */
  proposedConflicts(): { who: string; title: string }[] {
    if (this.draft.allDay) return [];
    const s = new Date(this.startIso()).getTime();
    const e = new Date(this.endIso()).getTime();
    return this.scheduleEvents
      .filter(ev => (this.editingId == null || ev.id !== this.editingId))
      .filter(ev => ev.startTime && ev.endTime &&
        new Date(ev.startTime).getTime() < e && new Date(ev.endTime).getTime() > s)
      .map(ev => ({ who: ev.organizerName || 'Someone', title: ev.title }));
  }

  conflictSummary(): string {
    return this.proposedConflicts().map(c => `${c.who} (${c.title})`).join(', ');
  }

  /** Windows in working hours where NO selected member is busy. */
  freeSlots(): FreeSlot[] {
    // Merge every busy interval (clamped to the day) across all members.
    const busy = this.scheduleEvents
      .map(e => [this.relMin(e.startTime), this.relMin(e.endTime)] as [number, number])
      .filter(([a, b]) => b > a)
      .sort((x, y) => x[0] - y[0]);
    const merged: [number, number][] = [];
    for (const [a, b] of busy) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    // Walk the working window, collecting gaps not covered by a merged interval.
    const slots: FreeSlot[] = [];
    let cursor = FREE_WINDOW_START;
    for (const [a, b] of merged) {
      if (b <= FREE_WINDOW_START || a >= FREE_WINDOW_END) continue;
      const gapEnd = Math.min(a, FREE_WINDOW_END);
      if (gapEnd - cursor >= MIN_FREE_MINUTES) slots.push(this.slot(cursor, gapEnd));
      cursor = Math.max(cursor, Math.min(b, FREE_WINDOW_END));
    }
    if (FREE_WINDOW_END - cursor >= MIN_FREE_MINUTES) slots.push(this.slot(cursor, FREE_WINDOW_END));
    return slots;
  }

  applyFreeSlot(s: FreeSlot) {
    // Default to a one-hour meeting at the start of the free window (capped to it).
    const endMin = Math.min(s.endMin, s.startMin + 60);
    this.draft.startT = this.minToHHMM(s.startMin);
    this.draft.endT = this.minToHHMM(endMin);
  }

  // ----- positioning (percent of a 24h day) -----
  blockLeftPct(e: CalendarEvent): number { return this.clampPct(this.relMin(e.startTime) / 1440 * 100); }
  blockWidthPct(e: CalendarEvent): number {
    const s = this.relMin(e.startTime);
    let en = this.relMin(e.endTime);
    if (en <= s) en = s + 30;
    return this.clampPct((Math.min(en, 1440) - Math.max(s, 0)) / 1440 * 100);
  }
  proposedLeftPct(): number { return this.clampPct(this.relMinIso(this.startIso()) / 1440 * 100); }
  proposedWidthPct(): number {
    const s = this.relMinIso(this.startIso());
    const e = this.relMinIso(this.endIso());
    return this.clampPct((e - s) / 1440 * 100);
  }

  // ----- formatting helpers -----
  fmtTime(iso?: string): string {
    if (!iso) return '';
    return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  fmtRange(e: CalendarEvent): string {
    if (e.allDay) return 'All day';
    return `${this.fmtTime(e.startTime)}–${this.fmtTime(e.endTime)}`;
  }
  hourLabel(h: number): string {
    if (h === 0 || h === 24) return '12a';
    if (h === 12) return '12p';
    return h < 12 ? `${h}a` : `${h - 12}p`;
  }

  // ----- internals -----
  private slot(startMin: number, endMin: number): FreeSlot {
    return {
      startMin, endMin,
      startT: this.minToHHMM(startMin), endT: this.minToHHMM(endMin),
      label: `${this.minToLabel(startMin)} – ${this.minToLabel(endMin)}`
    };
  }

  private blankDraft() {
    const now = new Date();
    return {
      title: '',
      date: this.localKey(now),
      startT: '18:00',
      endT: '19:00',
      location: '',
      description: '',
      allDay: false,
      recurrence: 'NONE' as Recurrence,
      recurrenceUntil: '',
      participantIds: new Set<number>()
    };
  }

  private startIso(): string {
    if (this.draft.allDay) return new Date(this.draft.date + 'T00:00:00').toISOString();
    return new Date(`${this.draft.date}T${this.draft.startT || '00:00'}`).toISOString();
  }
  private endIso(): string {
    if (this.draft.allDay) return new Date(this.draft.date + 'T23:59:59').toISOString();
    return new Date(`${this.draft.date}T${this.draft.endT || this.draft.startT || '00:00'}`).toISOString();
  }

  private startOfWeek(d: Date): Date {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - x.getDay()); // Sunday start
    return x;
  }
  private windowFrom(): string { return new Date(this.weekStart).toISOString(); }
  private windowTo(): string {
    const end = new Date(this.weekStart);
    end.setDate(end.getDate() + 7);
    return end.toISOString();
  }
  private localKey(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  private hhmm(d: Date): string {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** Minutes from the selected day's midnight for an event field (clamped to 0..1440). */
  private relMin(iso?: string): number {
    if (!iso) return 0;
    return this.relMinIso(iso);
  }
  private relMinIso(iso: string): number {
    const dayStart = new Date(this.draft.date + 'T00:00:00').getTime();
    const m = (new Date(iso).getTime() - dayStart) / 60000;
    return Math.max(0, Math.min(1440, m));
  }
  private clampPct(v: number): number { return Math.max(0, Math.min(100, v)); }

  private minToHHMM(min: number): string {
    const h = Math.floor(min / 60), m = min % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  private minToLabel(min: number): string {
    const h = Math.floor(min / 60), m = min % 60;
    const ampm = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  }
}
