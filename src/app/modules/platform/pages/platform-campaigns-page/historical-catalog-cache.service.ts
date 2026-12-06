import { effect, inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, EMPTY, catchError, from, map, mergeMap, shareReplay, throwError } from 'rxjs';
import { AuthService } from '../../../../core/services/auth.service';

@Injectable({ providedIn: 'root' })
export class HistoricalCatalogCache {
  readonly selectedPath = '/api/local/historical-campaigns/portal?selection=chosen';
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly catalogues = new Map<string, Observable<unknown>>();
  private readonly covers = new Map<string, Observable<string>>();
  private readonly retainedCovers = new Set<string>();
  private readonly objectUrls = new Map<string, string>();
  private token: string | null = null;
  private expiryTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      this.auth.currentUser();
      this.syncSession();
    });
  }

  private syncSession(): void {
    const token = this.auth.getToken();
    const expiry = this.expiry(token);
    const active = expiry !== null && expiry <= Date.now() ? null : token;
    if (active === this.token) return;
    this.token = active;
    clearTimeout(this.expiryTimer);
    if (active && expiry !== null) {
      this.expiryTimer = setTimeout(() => this.syncSession(), Math.min(expiry - Date.now(), 2_147_483_647));
    }
    this.invalidateCatalogue();
    this.covers.clear();
    this.retainedCovers.clear();
    for (const url of this.objectUrls.values()) URL.revokeObjectURL(url);
    this.objectUrls.clear();
  }

  private expiry(token: string | null): number | null {
    try {
      const payload = token?.split('.')[1];
      if (!payload) return null;
      const {exp} = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
      return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
    } catch {
      return null;
    }
  }

  load<T>(path: string): Observable<T> {
    this.syncSession();
    const existing = this.catalogues.get(path);
    if (existing) return existing as Observable<T>;
    const request = this.http.get<T>(path, {headers: {Authorization: 'Bearer ' + this.token}}).pipe(
      catchError(error => {
        if (this.catalogues.get(path) === request) this.catalogues.delete(path);
        return throwError(() => error);
      }),
      shareReplay({bufferSize: 1, refCount: false}),
    );
    this.catalogues.set(path, request);
    return request;
  }

  warmSelected(): void {
    this.syncSession();
    const token = this.token;
    if (!token) return;
    this.load<{rows:{id:string; cardHandle:string|null; localCoverHandle?:string; localCoverUrl?:string}[]}>(this.selectedPath).pipe(
      mergeMap(({rows}) => from(rows.filter(row => (row.localCoverHandle || row.cardHandle) && row.localCoverUrl).slice(0,23))),
      mergeMap(row => this.localCover(row.id + ':' + (row.localCoverHandle || row.cardHandle), row.localCoverUrl!, token).pipe(catchError(() => EMPTY)), 4),
      catchError(() => EMPTY),
    ).subscribe();
  }

  localCover(key: string, path: string, token: string): Observable<string> {
    this.syncSession();
    if (token !== this.token || !/^\/api\/local\/historical-campaigns\/local-\d+-r7\/media\/[a-f0-9]{64}\.webp$/.test(path)) return EMPTY;
    if (this.retainedCovers.size < 23) this.retainedCovers.add(key);
    return this.cover(key, () => this.http.get(path, {
      headers:{Authorization:'Bearer ' + token}, responseType:'blob',
    }).pipe(map(blob => this.addCover(key,blob,token))));
  }

  cover(key: string, load: () => Observable<string>): Observable<string> {
    this.syncSession();
    const existing = this.covers.get(key);
    if (existing) return existing;
    const request = load().pipe(
      catchError(error => {
        if (this.covers.get(key) === request) this.covers.delete(key);
        return throwError(() => error);
      }),
      shareReplay({bufferSize: 1, refCount: false}),
    );
    this.covers.set(key, request);
    if (this.covers.size > 48) {
      const stale = Array.from(this.covers.keys()).find(id => !this.retainedCovers.has(id));
      if (stale) this.invalidateCover(stale);
    }
    return request;
  }

  addCover(key: string, blob: Blob, token: string): string {
    this.syncSession();
    if (token !== this.token || !this.covers.has(key) || !/^image\/(jpeg|png|webp|gif|avif)$/.test(blob.type)) return '';
    const url = URL.createObjectURL(blob);
    this.objectUrls.set(key, url);
    return url;
  }

  invalidateCover(key: string): void {
    this.covers.delete(key);
    this.retainedCovers.delete(key);
    const url = this.objectUrls.get(key);
    if (url) URL.revokeObjectURL(url);
    this.objectUrls.delete(key);
  }

  invalidateCatalogue(): void {
    this.catalogues.clear();
  }
}
