import { Injectable, computed, inject, signal } from '@angular/core';
import { Subject, from, mergeMap, finalize, tap } from 'rxjs';
import { ApiService } from './api.service';

type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';

/**
 * Root-level video uploader — mirrors UploadService but for videos. Uploads one
 * file per request (videos are large) with a little parallelism, keeps running
 * across navigation, and reports a clear success/failure outcome.
 */
@Injectable({ providedIn: 'root' })
export class VideoUploadService {
  private api = inject(ApiService);

  readonly status = signal<UploadStatus>('idle');
  readonly total = signal(0);
  readonly done = signal(0);
  readonly message = signal('');
  readonly percent = computed(() => this.total() === 0 ? 0 : Math.round((this.done() / this.total()) * 100));
  readonly active = computed(() => this.status() === 'uploading');

  private completedSubject = new Subject<number | null>();
  readonly completed = this.completedSubject.asObservable();

  private clearTimer: ReturnType<typeof setTimeout> | undefined;

  start(files: File[], folderId: number | null, tags: string, concurrency = 3) {
    if (files.length === 0 || this.active()) return;

    clearTimeout(this.clearTimer);
    this.status.set('uploading');
    this.total.set(files.length);
    this.done.set(0);
    this.message.set('');

    from(files).pipe(
      mergeMap(file => this.api.uploadVideos([file], folderId, tags)
        .pipe(tap(() => this.done.update(d => d + 1))), concurrency),
      finalize(() => this.completedSubject.next(folderId))
    ).subscribe({
      complete: () => {
        const n = this.total();
        this.status.set('success');
        this.message.set(`Uploaded ${n} video${n === 1 ? '' : 's'} ✓`);
        this.autoClear();
      },
      error: () => {
        this.status.set('error');
        this.message.set(`Video upload failed after ${this.done()} of ${this.total()} — please retry the rest.`);
      }
    });
  }

  dismiss() {
    clearTimeout(this.clearTimer);
    this.status.set('idle');
  }

  private autoClear() {
    this.clearTimer = setTimeout(() => {
      if (this.status() === 'success') this.status.set('idle');
    }, 6000);
  }
}
