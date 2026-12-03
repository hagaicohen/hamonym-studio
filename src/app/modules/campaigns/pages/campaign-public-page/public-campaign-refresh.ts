import { Observable, Subscription, defer, finalize, timeout } from 'rxjs';

/** Serializes reads and coalesces triggers received while a read is active. */
export class PublicCampaignRefresh {
  private active?: Subscription;
  private pending?: () => void;

  constructor(private readonly deadline = 15000) {}

  run<T>(read: () => Observable<T>, apply: (value: T) => void): void {
    if (this.active) {
      this.pending = () => this.run(read, apply);
      return;
    }
    const slot = new Subscription();
    this.active = slot;
    slot.add(defer(read).pipe(
      timeout({ first: this.deadline }),
      finalize(() => {
        if (this.active !== slot) return;
        this.active = undefined;
        const pending = this.pending;
        this.pending = undefined;
        pending?.();
      }),
    ).subscribe({ next: apply, error: () => undefined }));
  }

  clear(): void {
    this.pending = undefined;
    const active = this.active;
    this.active = undefined;
    active?.unsubscribe();
  }
}

export function publicDonationEventKey(event: {
  id?: string; completedAt: Date; currency?: string; amount: number;
  name: string; isAnonymous: boolean; note?: string | null;
}): string {
  return event.id ? 'id:' + event.id : JSON.stringify([
    event.completedAt.getTime(), event.currency, event.amount, event.name, event.isAnonymous, event.note,
  ]);
}
