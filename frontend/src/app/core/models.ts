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
