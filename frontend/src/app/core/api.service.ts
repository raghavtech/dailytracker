import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { RestService } from './rest.service';
import {
  Activity, Article, Todo, Goal, MemoryItem, Note, Quote, Contact, StoredFile, Picture, PictureFolder,
  Page, PictureOverview, Video, VideoFolder, VideoOverview, Job, NetworkScan,
  Blocklist, DeviceBlock, DnsStatus, UserSummary, CalendarEvent, CalendarEventRequest,
  AdminUser, PurgeResult, PurgeScope, Role
} from './models';

/**
 * Central access point for every backend resource. Exposes a typed
 * RestService per domain plus the binary upload/download helpers.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  readonly activities = new RestService<Activity>(this.http, '/api/activities');
  readonly articles = new RestService<Article>(this.http, '/api/articles');
  readonly todos = new RestService<Todo>(this.http, '/api/todos');
  readonly goals = new RestService<Goal>(this.http, '/api/goals');
  readonly memories = new RestService<MemoryItem>(this.http, '/api/memories');
  readonly notes = new RestService<Note>(this.http, '/api/notes');
  readonly quotes = new RestService<Quote>(this.http, '/api/quotes');
  readonly contacts = new RestService<Contact>(this.http, '/api/contacts');

  constructor(private http: HttpClient) {}

  /** Available bookmark categories: starter taxonomy plus any already in use. */
  articleCategories(): Observable<string[]> {
    return this.http.get<string[]>('/api/articles/categories');
  }

  /** Just the user's own bookmark categories (created or in use) — the removable ones. */
  myArticleCategories(): Observable<string[]> {
    return this.http.get<string[]>('/api/articles/categories/mine');
  }

  /** Creates a bookmark category; returns the full updated list. */
  addArticleCategory(name: string): Observable<string[]> {
    return this.http.post<string[]>('/api/articles/categories', { name });
  }

  /** Removes one of the user's categories; its bookmarks become uncategorized. Returns the updated list. */
  removeArticleCategory(name: string): Observable<string[]> {
    return this.http.delete<string[]>('/api/articles/categories', { params: { name } });
  }

  // ----- Users (calendar invite picker) -----
  users(): Observable<UserSummary[]> {
    return this.http.get<UserSummary[]>('/api/users');
  }

  // ----- Calendar -----
  /** The current user's events (organized or invited) overlapping the window. */
  calendarEvents(fromIso: string, toIso: string): Observable<CalendarEvent[]> {
    return this.http.get<CalendarEvent[]>('/api/calendar/events', {
      params: { from: fromIso, to: toIso }
    });
  }

  /** Schedules of the given users in the window — for checking conflicts. */
  calendarSchedule(userIds: number[], fromIso: string, toIso: string): Observable<CalendarEvent[]> {
    return this.http.get<CalendarEvent[]>('/api/calendar/schedule', {
      params: { userIds: userIds.join(','), from: fromIso, to: toIso }
    });
  }

  createCalendarEvent(body: CalendarEventRequest): Observable<CalendarEvent> {
    return this.http.post<CalendarEvent>('/api/calendar/events', body);
  }

  updateCalendarEvent(id: number, body: CalendarEventRequest): Observable<CalendarEvent> {
    return this.http.put<CalendarEvent>(`/api/calendar/events/${id}`, body);
  }

  deleteCalendarEvent(id: number): Observable<void> {
    return this.http.delete<void>(`/api/calendar/events/${id}`);
  }

  // ----- Files -----
  listFiles(): Observable<StoredFile[]> {
    return this.http.get<StoredFile[]>('/api/files');
  }

  uploadFile(file: File, description?: string, tags?: string): Observable<StoredFile> {
    const form = new FormData();
    form.append('file', file);
    if (description) form.append('description', description);
    if (tags) form.append('tags', tags);
    return this.http.post<StoredFile>('/api/files', form);
  }

  fileDownloadUrl(id: number): string {
    return `/api/files/${id}/download`;
  }

  updateFile(id: number, body: StoredFile): Observable<StoredFile> {
    return this.http.put<StoredFile>(`/api/files/${id}`, body);
  }

  deleteFile(id: number): Observable<void> {
    return this.http.delete<void>(`/api/files/${id}`);
  }

  // ----- Pictures -----
  /** Folder-first landing: counts only, no image bytes. */
  pictureOverview(): Observable<PictureOverview> {
    return this.http.get<PictureOverview>('/api/pictures/overview');
  }

  /** A page of pictures: all (default), a folder (folderId), or unfiled ('none'). */
  picturesPage(folder: 'all' | 'none' | number, page: number, size: number): Observable<Page<Picture>> {
    const params: Record<string, string> = { page: String(page), size: String(size) };
    if (folder === 'none') params['unfiled'] = 'true';
    else if (typeof folder === 'number') params['folderId'] = String(folder);
    return this.http.get<Page<Picture>>('/api/pictures', { params });
  }

  /** Upload one or many images in a single request, optionally into a folder. */
  uploadPictures(files: File[], folderId?: number | null, tags?: string): Observable<Picture[]> {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    if (folderId != null) form.append('folderId', String(folderId));
    if (tags) form.append('tags', tags);
    return this.http.post<Picture[]>('/api/pictures', form);
  }

  pictureRawUrl(id: number): string {
    return `/api/pictures/${id}/raw`;
  }

  updatePicture(id: number, body: Picture): Observable<Picture> {
    return this.http.put<Picture>(`/api/pictures/${id}`, body);
  }

  movePictures(pictureIds: number[], folderId: number | null): Observable<Picture[]> {
    return this.http.put<Picture[]>('/api/pictures/move', { pictureIds, folderId });
  }

  deletePicture(id: number): Observable<void> {
    return this.http.delete<void>(`/api/pictures/${id}`);
  }

  bulkDeletePictures(ids: number[]): Observable<void> {
    return this.http.post<void>('/api/pictures/bulk-delete', { ids });
  }

  /** Start a background delete; returns a job to poll. Continues server-side if the client leaves. */
  bulkDeletePicturesAsync(ids: number[]): Observable<Job> {
    return this.http.post<Job>('/api/pictures/bulk-delete-async', { ids });
  }

  /** Files all unfiled pictures into albums derived from their original folders. Returns a job to poll. */
  organizePictures(): Observable<Job> {
    return this.http.post<Job>('/api/pictures/organize', {});
  }

  // ----- Videos -----
  videoOverview(): Observable<VideoOverview> {
    return this.http.get<VideoOverview>('/api/videos/overview');
  }

  videosPage(folder: 'all' | 'none' | number, page: number, size: number): Observable<Page<Video>> {
    const params: Record<string, string> = { page: String(page), size: String(size) };
    if (folder === 'none') params['unfiled'] = 'true';
    else if (typeof folder === 'number') params['folderId'] = String(folder);
    return this.http.get<Page<Video>>('/api/videos', { params });
  }

  uploadVideos(files: File[], folderId?: number | null, tags?: string): Observable<Video[]> {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    if (folderId != null) form.append('folderId', String(folderId));
    if (tags) form.append('tags', tags);
    return this.http.post<Video[]>('/api/videos', form);
  }

  videoStreamUrl(id: number): string {
    return `/api/videos/${id}/stream`;
  }

  updateVideo(id: number, body: Video): Observable<Video> {
    return this.http.put<Video>(`/api/videos/${id}`, body);
  }

  moveVideos(videoIds: number[], folderId: number | null): Observable<Video[]> {
    return this.http.put<Video[]>('/api/videos/move', { videoIds, folderId });
  }

  bulkDeleteVideosAsync(ids: number[]): Observable<Job> {
    return this.http.post<Job>('/api/videos/bulk-delete-async', { ids });
  }

  organizeVideos(): Observable<Job> {
    return this.http.post<Job>('/api/videos/organize', {});
  }

  transcodeVideos(): Observable<Job> {
    return this.http.post<Job>('/api/videos/transcode', {});
  }

  videoFolders(): Observable<VideoFolder[]> {
    return this.http.get<VideoFolder[]>('/api/video-folders');
  }

  createVideoFolder(name: string): Observable<VideoFolder> {
    return this.http.post<VideoFolder>('/api/video-folders', { name });
  }

  deleteVideoFolder(id: number): Observable<void> {
    return this.http.delete<void>(`/api/video-folders/${id}`);
  }

  // ----- Network -----
  networkDevices(): Observable<NetworkScan> {
    return this.http.get<NetworkScan>('/api/network/devices');
  }

  scanNetwork(): Observable<NetworkScan> {
    return this.http.post<NetworkScan>('/api/network/scan', {});
  }

  setDeviceLabel(mac: string, label: string): Observable<NetworkScan> {
    return this.http.put<NetworkScan>('/api/network/label', { mac, label });
  }

  // ----- Website blocking (DNS) -----
  blocklists(): Observable<Blocklist[]> {
    return this.http.get<Blocklist[]>('/api/blocklists');
  }
  createBlocklist(name: string, domains: string): Observable<Blocklist> {
    return this.http.post<Blocklist>('/api/blocklists', { name, domains });
  }
  updateBlocklist(id: number, name: string, domains: string): Observable<Blocklist> {
    return this.http.put<Blocklist>(`/api/blocklists/${id}`, { name, domains });
  }
  deleteBlocklist(id: number): Observable<void> {
    return this.http.delete<void>(`/api/blocklists/${id}`);
  }

  dnsStatus(): Observable<DnsStatus> {
    return this.http.get<DnsStatus>('/api/dns/status');
  }
  dnsStart(): Observable<DnsStatus> {
    return this.http.post<DnsStatus>('/api/dns/start', {});
  }
  dnsStop(): Observable<DnsStatus> {
    return this.http.post<DnsStatus>('/api/dns/stop', {});
  }
  dnsAssignments(): Observable<DeviceBlock[]> {
    return this.http.get<DeviceBlock[]>('/api/dns/assignments');
  }
  dnsAssign(mac: string, blocklistId: number): Observable<DeviceBlock[]> {
    return this.http.post<DeviceBlock[]>('/api/dns/assign', { mac, blocklistId });
  }
  dnsUnassign(mac: string, blocklistId: number): Observable<DeviceBlock[]> {
    return this.http.delete<DeviceBlock[]>('/api/dns/assign', { params: { mac, blocklistId: String(blocklistId) } });
  }

  // ----- Background jobs -----
  getJob(id: string): Observable<Job> {
    return this.http.get<Job>(`/api/jobs/${id}`);
  }

  listJobs(): Observable<Job[]> {
    return this.http.get<Job[]>('/api/jobs');
  }

  // ----- Picture folders -----
  pictureFolders(): Observable<PictureFolder[]> {
    return this.http.get<PictureFolder[]>('/api/picture-folders');
  }

  createPictureFolder(name: string): Observable<PictureFolder> {
    return this.http.post<PictureFolder>('/api/picture-folders', { name });
  }

  renamePictureFolder(id: number, name: string): Observable<PictureFolder> {
    return this.http.put<PictureFolder>(`/api/picture-folders/${id}`, { name });
  }

  deletePictureFolder(id: number): Observable<void> {
    return this.http.delete<void>(`/api/picture-folders/${id}`);
  }

  // ----- Admin (ROLE_ADMIN only; the API returns 403 for everyone else) -----
  adminUsers(): Observable<AdminUser[]> {
    return this.http.get<AdminUser[]>('/api/admin/users');
  }

  adminResetPassword(id: number, newPassword: string): Observable<AdminUser> {
    return this.http.put<AdminUser>(`/api/admin/users/${id}/password`, { newPassword });
  }

  adminSetRole(id: number, role: Role): Observable<AdminUser> {
    return this.http.put<AdminUser>(`/api/admin/users/${id}/role`, { role });
  }

  /** Permanently deletes the user's uploads in one scope to reclaim disk space. */
  adminPurgeStorage(id: number, scope: PurgeScope): Observable<PurgeResult> {
    return this.http.delete<PurgeResult>(`/api/admin/users/${id}/storage/${scope}`);
  }
}
