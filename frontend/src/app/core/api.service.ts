import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  StoredFile, Picture, PictureFolder,
  Page, PictureOverview, Video, VideoFolder, VideoOverview, Job,
  AdminUser, PurgeResult, PurgeScope, Role
} from './models';

/**
 * Central access point for the backend: files, pictures, videos, jobs and admin.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  constructor(private http: HttpClient) {}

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
