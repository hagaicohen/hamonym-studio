import { Observable, Subscription, timeout } from 'rxjs';
import { DonationService, DonationStatusResult } from '../../../services/donation.service';

export interface PaymentConfirmation {
  state: 'confirming' | 'uncertain' | 'paid' | 'failed';
  /** Only the first foreground read, never the interval between polls. */
  initialCheck?: boolean;
  snapshot?: DonationStatusResult;
  unavailable?: boolean;
  result?: DonationStatusResult;
}

/** Checkout V2's paced foreground/background polling, shared by both checkout presentations. */
export function paymentConfirmation(api: DonationService, donationId: string): Observable<PaymentConfirmation> {
  return new Observable(observer => {
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let nextVerification = 0;
    const requests = new Subscription();
    const schedule = (snapshot?: DonationStatusResult) => {
      if (observer.closed) return;
      attempts++;
      const foreground = attempts < 15;
      observer.next({ snapshot, state: foreground ? 'confirming' : 'uncertain' });

      timer = setTimeout(poll, foreground ? 1500 : 15000);
    };
    const poll = () => {
      if (observer.closed) return;
      requests.add(api.getStatus(donationId).pipe(timeout(12000)).subscribe({
        next: result => {
          if (result.id !== donationId) { schedule(); return; }
          if (result.status === 'paid' || result.status === 'failed') {
            observer.next({ state: result.status, result });
            observer.complete();
          } else {
            if (result.status === 'pending' && result.campaign_id && Date.now() >= nextVerification) {
              nextVerification = Date.now() + (attempts < 15 ? 12000 : 60000);
              void api.checkAttempt(result.campaign_id, donationId).catch(() => undefined);
            }
            schedule(result);
          }
        },
        // A network failure is an unknown outcome, never permission to retry a charge.
        error: error => {
          if (error?.status === 404 && !attempts) {
            observer.next({ state: 'uncertain', unavailable: true });
            observer.complete();
          } else schedule();
        }
      }));
    };
    observer.next({ state: 'confirming', initialCheck: true });
    poll();
    return () => { clearTimeout(timer); requests.unsubscribe(); };
  });
}
