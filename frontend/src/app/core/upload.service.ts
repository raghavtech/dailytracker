import { Injectable, computed, inject, signal } from '@angular/core';
import { Subject, from, mergeMap, finalize, tap } from 'rxjs';
import { ApiService } from './api.service';

type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';

/**
 * Owns picture uploads at the app (root) level so they keep running and stay
 * visible while the user navigates between pages or tabs away — they only stop
 * if the browser tab itself is closed. A global banner in the app shell reflects
 * this state, and interested pages subscribe to `completed` to refresh.
 */
@Injectable({ providedIn: 'root' })
export class UploadService {
  private api = inject(ApiService);

  readonly status = signal<UploadStatus>('idle');
  readonly total = signal(0);
  readonly done = signal(0);
  readonly message = signal('');
  readonly percent = computed(() => this.total() === 0 ? 0 : Math.round((this.done() / this.total()) * 100));
  readonly active = computed(() => this.status() === 'uploading');

  /** Emits the target folder (or null) each time an upload run finishes, so pages can refresh. */
  private completedSubject = new Subject<number | null>();
  readonly completed = this.completedSubject.asObservable();

  private clearTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Uploads files in batches. `concurrency` controls how many batches upload in
   * parallel — 1 for a normal upload, higher for fast bulk folder uploads.
   */
  start(files: File[], folderId: number | null, tags: string, concurrency = 1) {
    if (files.length === 0 || this.active()) return;

    // Upload in small batches: shows progress and avoids one huge request.
    const CHUNK = 5;
    const chunks: File[][] = [];
    for (let i = 0; i < files.length; i += CHUNK) chunks.push(files.slice(i, i + CHUNK));

    clearTimeout(this.clearTimer);
    this.status.set('uploading');
    this.total.set(files.length);
    this.done.set(0);
    this.message.set('');

    from(chunks).pipe(
      mergeMap(chunk => this.api.uploadPictures(chunk, folderId, tags)
        .pipe(tap(() => this.done.update(d => d + chunk.length))), concurrency),
      finalize(() => this.completedSubject.next(folderId))
    ).subscribe({
      complete: () => {
        const n = this.total();
        this.status.set('success');
        this.message.set(`Uploaded ${n} photo${n === 1 ? '' : 's'} ✓`);
        this.autoClear();
      },
      error: () => {
        this.status.set('error');
        this.message.set(`Upload failed after ${this.done()} of ${this.total()} — please retry the rest.`);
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
