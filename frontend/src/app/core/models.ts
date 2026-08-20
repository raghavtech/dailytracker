// TypeScript mirrors of the backend entities.

export interface BaseEntity {
  id?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** Access level. Admins can manage every account from the Admin screen. */
export type Role = 'USER' | 'ADMIN';

/** The signed-in account (from /api/auth/me). */
export interface CurrentUser {
  id: number;
  username: string;
  displayName: string;
  apiToken: string;
  avatarUrl?: string | null;
  role: Role;
}

/** A family member, for the calendar invite picker (from /api/users). */
export interface UserSummary {
  id: number;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
}

/** Bytes and item counts a user occupies on disk (admin view). */
export interface DiskUsage {
  filesBytes: number;
  picturesBytes: number;
  videosBytes: number;
  totalBytes: number;
  filesCount: number;
  picturesCount: number;
  videosCount: number;
}

/** One row of the admin user table (from /api/admin/users). */
export interface AdminUser {
  id: number;
  username: string;
  displayName: string;
  role: Role;
  avatarUrl?: string | null;
  createdAt?: string;
  usage: DiskUsage;
  /** True for the signed-in admin's own row. */
  self: boolean;
}

/** What clearing a user's uploads actually removed. */
export interface PurgeResult {
  scope: PurgeScope;
  deletedItems: number;
  freedBytes: number;
  usage: DiskUsage;
}

export type PurgeScope = 'files' | 'pictures' | 'videos' | 'all';

export type Recurrence = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/** A shared calendar event (occurrence) as returned by the API. */
export interface CalendarEvent extends BaseEntity {
  title: string;
  description?: string;
  location?: string;
  startTime?: string;         // this occurrence's start (ISO instant)
  endTime?: string;           // this occurrence's end
  allDay?: boolean;
  recurrence?: Recurrence;
  recurrenceUntil?: string;   // ISO date (yyyy-MM-dd)
  seriesStartTime?: string;   // the master's first-occurrence start (for editing the series)
  seriesEndTime?: string;
  organizerId?: number;
  organizerName?: string;
  participants?: UserSummary[];
  mine?: boolean;
}

/** Payload for creating/updating a calendar event. */
export interface CalendarEventRequest {
  title: string;
  description?: string;
  location?: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  recurrence?: Recurrence;
  recurrenceUntil?: string;
  participantIds?: number[];
}

export interface Activity extends BaseEntity {
  title: string;
  description?: string;
  category?: string;
  activityDate?: string;      // ISO date (yyyy-MM-dd)
  durationMinutes?: number;
}

export interface Article extends BaseEntity {
  title: string;
  url: string;
  source?: string;
  category?: string;
  notes?: string;
  tags?: string;
  readDate?: string;
  favorite?: boolean;
}

export type Horizon = 'SHORT_TERM' | 'LONG_TERM';
export type TodoStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH';

export interface Todo extends BaseEntity {
  title: string;
  description?: string;
  horizon: Horizon;
  status: TodoStatus;
  priority: Priority;
  targetDate?: string;
  completedAt?: string;
}

export type GoalStatus = 'ACTIVE' | 'ACHIEVED' | 'PAUSED' | 'DROPPED';

export interface Goal extends BaseEntity {
  title: string;
  description?: string;
  category?: string;
  targetDate?: string;
  progress: number;
  status: GoalStatus;
}

export interface MemoryItem extends BaseEntity {
  title: string;
  content?: string;
  tags?: string;
  pinned?: boolean;
}

export interface Note extends BaseEntity {
  title: string;
  content?: string;
  tags?: string;
}

export interface Quote extends BaseEntity {
  text: string;
  author?: string;
  source?: string;
  favorite?: boolean;
}

export interface Contact extends BaseEntity {
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  role?: string;
  relationship?: string;
  tags?: string;
  notes?: string;
}

export interface StoredFile extends BaseEntity {
  storedName?: string;
  originalName?: string;
  contentType?: string;
  size?: number;
  description?: string;
  tags?: string;
}

export interface Picture extends BaseEntity {
  storedName?: string;
  originalName?: string;
  contentType?: string;
  size?: number;
  caption?: string;
  tags?: string;
  folderId?: number | null;
}

export interface PictureFolder extends BaseEntity {
  name: string;
}

/** Generic pagination envelope from the API. */
export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/** Folder-first landing counts for the Pictures page. */
export interface PictureOverview {
  total: number;
  unfiled: number;
  folders: { id: number; name: string; count: number }[];
}

export type TranscodeState = 'NOT_NEEDED' | 'PENDING' | 'DONE' | 'FAILED';

export interface Video extends BaseEntity {
  storedName?: string;
  originalName?: string;
  contentType?: string;
  size?: number;
  caption?: string;
  tags?: string;
  folderId?: number | null;
  transcodeState?: TranscodeState;
}

export interface VideoFolder extends BaseEntity {
  name: string;
}

export interface VideoOverview {
  total: number;
  unfiled: number;
  needsTranscode: number;
  folders: { id: number; name: string; count: number }[];
}

/** A device discovered on the local network. */
export interface NetworkDevice {
  ip: string;
  mac?: string | null;
  hostname?: string | null;
  vendor?: string | null;
  label?: string | null;
  online: boolean;
  thisComputer: boolean;
}

export interface NetworkScan {
  devices: NetworkDevice[];
  scannedAt?: string | null;
}

export interface Blocklist extends BaseEntity {
  name: string;
  domains?: string;
}

export interface DeviceBlock {
  id?: number;
  mac: string;
  blocklistId: number;
}

export interface DnsStatus {
  running: boolean;
  port: number;
  upstream: string;
  lastError?: string | null;
  blocked: number;
  allowed: number;
}

/** A background job (e.g. a large delete) the client polls for progress. */
export interface Job {
  id: string;
  type: 'DELETE' | 'UPLOAD' | 'ORGANIZE' | 'TRANSCODE';
  state: 'RUNNING' | 'DONE' | 'FAILED';
  total: number;
  done: number;
  percent: number;
  message?: string;
}
