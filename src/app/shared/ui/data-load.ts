import { DestroyRef, inject, signal, untracked } from '@angular/core';
import { defer, Observable, Subscription } from 'rxjs';

export type LoadPhase = 'loading' | 'refreshing' | 'success' | 'empty' | 'error' | 'refresh-error';

export function accessDenied(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'status' in error &&
    (error.status === 401 || error.status === 403);
}

export class DataLoad<T> {
  private readonly snapshot = signal<{phase: LoadPhase; value?: T; denied?: boolean}>({phase: 'loading'});
  readonly state = this.snapshot.asReadonly();
  private request?: Subscription;
  private scope?: string;

  constructor(destroy: Pick<DestroyRef, 'onDestroy'> = inject(DestroyRef)) {
    destroy.onDestroy(() => this.request?.unsubscribe());
  }

  reset(): void {
    this.request?.unsubscribe();
    this.scope = undefined;
    this.snapshot.set({phase: 'loading'});
  }

  replace(value: T, empty: boolean): void {
    if (untracked(this.state).value === undefined) return;
    this.snapshot.update(state => ({
      phase: state.phase === 'success' || state.phase === 'empty' ? (empty ? 'empty' : 'success') : state.phase,
      value,
    }));
  }

  load(scope: string, fetch: () => Observable<T>, empty: (value: T) => boolean = () => false): void {
    this.request?.unsubscribe();
    const retained = scope === this.scope ? untracked(this.state).value : undefined;
    this.scope = scope;
    this.snapshot.set({phase: retained === undefined ? 'loading' : 'refreshing', value: retained});
    this.request = defer(fetch).subscribe({
      next: value => this.snapshot.set({phase: empty(value) ? 'empty' : 'success', value}),
      error: error => {
        const denied = accessDenied(error);
        const value = denied ? undefined : untracked(this.state).value;
        this.snapshot.set({phase: value === undefined ? 'error' : 'refresh-error', value, denied});
      },
    });
  }
}
