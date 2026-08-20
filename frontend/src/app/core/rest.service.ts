import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

/**
 * Thin generic CRUD client bound to one API resource path.
 * Feature services instantiate this with their endpoint, e.g. `/api/todos`.
 */
export class RestService<T extends { id?: number }> {

  constructor(private http: HttpClient, private resource: string) {}

  list(params?: Record<string, string | boolean>): Observable<T[]> {
    let httpParams = new HttpParams();
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        httpParams = httpParams.set(key, String(value));
      }
    }
    return this.http.get<T[]>(this.resource, { params: httpParams });
  }

  get(id: number): Observable<T> {
    return this.http.get<T>(`${this.resource}/${id}`);
  }

  create(body: T): Observable<T> {
    return this.http.post<T>(this.resource, body);
  }

  update(id: number, body: T): Observable<T> {
    return this.http.put<T>(`${this.resource}/${id}`, body);
  }

  remove(id: number): Observable<void> {
    return this.http.delete<void>(`${this.resource}/${id}`);
  }
}
