import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { of, switchMap } from 'rxjs';
import { DonationService, MyDonation } from '../../services/donation.service';
import {
  RecurringService,
  MyRecurringInstruction,
  RecurringCharge,
  recurringStatusLabel,
} from '../../services/recurring.service';
import { AuthService } from '../../../../core/services/auth.service';

import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
@Component({
  selector: 'app-my-donations',
  standalone: true,
  imports: [HmIconComponent, CommonModule, RouterLink],
  templateUrl: './my-donations.component.html',
  styleUrl: './my-donations.component.css',
})
export class MyDonationsComponent implements OnInit {
  private donationService = inject(DonationService);
  private recurringService = inject(RecurringService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private auth = inject(AuthService);
  private destroyRef = inject(DestroyRef);

  get greetingFirstName(): string | null {
    const fullName = this.auth.currentUser()?.full_name?.trim();
    return fullName ? fullName.split(' ')[0] : null;
  }

  donations: MyDonation[] = [];
  totalsByCurrency: { currency: string; cents: number }[] = [];
  campaignsSupported = 0;
  hasUnclassifiedAmounts = false;
  receiptLoadingId: string | null = null;
  receiptMessages: Record<string, string> = {};
  loading = true;
  error: string | null = null;

  recurringInstructions: MyRecurringInstruction[] = [];
  recurringLoading = true;
  recurringError: string | null = null;

  expandedInstructionId: string | null = null;
  historyByInstruction: Record<string, RecurringCharge[]> = {};
  historyLoading: Record<string, boolean> = {};

  // Pause/Resume/Cancel confirmation — one dialog, content driven by
  // `pendingAction`. Deliberately does NOT touch recurringInstructions on
  // submit; only a successful response (re-fetched from the server, never
  // guessed locally) is allowed to change what a donor sees as the current
  // status — see confirmAction() below.
  pendingAction: 'pause' | 'resume' | 'cancel' | null = null;
  actionTarget: MyRecurringInstruction | null = null;
  actionInFlight = false;
  actionError: string | null = null;

  private setPaidDonations(rows: MyDonation[]): void {
    this.hasUnclassifiedAmounts = false;
    const paid = new Map<string, MyDonation>();
    for (const row of rows) {
      if (row?.status === 'paid' && row.id && !paid.has(row.id)) paid.set(row.id, row);
    }
    this.donations = [...paid.values()];
    const campaignSlugs = this.donations.map(d => d.campaign_slug);
    this.campaignsSupported = new Set(campaignSlugs.filter(slug => typeof slug === 'string' && slug.trim())).size;

    const totals = new Map<string, number>();
    for (const donation of this.donations) {
      const currency = donation.currency;
      const cents = this.amountInCents(donation.amount);
      if (!currency || !/^[A-Z]{3}$/.test(currency) || cents === null) {
        this.hasUnclassifiedAmounts = true;
        continue;
      }
      totals.set(currency, (totals.get(currency) ?? 0) + cents);
    }
    this.totalsByCurrency = [...totals].map(([currency, cents]) => ({ currency, cents }));
  }

  verificationEmail = '';
  verificationStatus: 'loading' | 'required' | 'verified' | 'unavailable' = 'loading';
  verificationBusy = false;
  verificationNotice = '';
  verificationError = '';

  ngOnInit(): void {
    const token = this.route.snapshot.queryParamMap.get('verification');
    if (token) {
      const session = this.auth.getToken();
      this.verificationBusy = true;
      this.auth.verifyDonationOwnership(token).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.verificationNotice = 'כתובת הדוא״ל אומתה והתרומות המשויכות נטענות.';
          this.finishVerification();
        },
        error: (err) => {
          if (err.status === 401) {
            this.requireNewLogin(session);
            return;
          }
          this.verificationError = 'לא ניתן להשלים את האימות. בדקו שנכנסתם עם כתובת הדוא״ל שקיבלה את הקישור, או בקשו קישור חדש.';
          this.finishVerification();
        },
      });
      return;
    }
    this.loadAccount();
  }

  sendVerification(): void {
    if (this.verificationBusy) return;
    this.verificationBusy = true;
    this.verificationNotice = '';
    this.verificationError = '';
    this.auth.requestDonationVerification().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.verificationBusy = false;
        this.verificationNotice = 'קישור אימות נשלח לכתובת הדוא״ל של החשבון.';
      },
      error: (err) => {
        this.verificationBusy = false;
        this.verificationError = err.status === 429
          ? 'יש להמתין דקה לפני שליחת קישור נוסף.'
          : 'לא ניתן לשלוח קישור אימות כרגע. נסו שוב מאוחר יותר.';
      },
    });
  }

  private finishVerification(): void {
    this.verificationBusy = false;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { verification: null }, queryParamsHandling: 'merge', replaceUrl: true });
    this.loadAccount();
  }

  private requireNewLogin(session: string | null): void {
    const current = this.auth.getToken();
    if (current && current !== session) return;
    this.auth.expireSession(session);
    void this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url }, replaceUrl: true });
  }

  private loadAccount(): void {
    const session = this.auth.getToken();
    this.auth.donationVerificationStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ email, verified }) => {
        this.verificationEmail = email;
        this.verificationStatus = verified ? 'verified' : 'required';
      },
      error: () => { this.verificationStatus = 'unavailable'; },
    });
    this.donationService.getMyDonations().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (donations) => {
        this.setPaidDonations(donations);
        this.loading = false;
      },
      error: (err) => {
        this.error = err.status === 401 ? null : 'שגיאה בטעינת התרומות';
        this.loading = false;
        if (err.status === 401) this.requireNewLogin(session);
      },
    });

    this.loadRecurring();
  }

  private loadRecurring(): void {
    this.recurringService.getMyRecurring().subscribe({
      next: (instructions) => {
        this.recurringInstructions = instructions;
        this.recurringLoading = false;
      },
      error: (err) => {
        // A 401 here is already handled by the donations call in ngOnInit
        // (same token, same redirect) — no need to duplicate that logic.
        this.recurringError = err.status === 401 ? null : 'שגיאה בטעינת הוראות הקבע';
        this.recurringLoading = false;
      },
    });
  }

  statusLabel(status: string): string {
    return recurringStatusLabel(status);
  }

  toggleHistory(instructionId: string): void {
    if (this.expandedInstructionId === instructionId) {
      this.expandedInstructionId = null;
      return;
    }
    this.expandedInstructionId = instructionId;
    if (this.historyByInstruction[instructionId]) return; // already loaded, no re-fetch

    this.historyLoading[instructionId] = true;
    this.recurringService.getHistory(instructionId).subscribe({
      next: (history) => {
        this.historyByInstruction[instructionId] = history;
        this.historyLoading[instructionId] = false;
      },
      error: () => {
        // Keep the invariant the template relies on (loading=false implies
        // historyByInstruction[id] is a real array, never undefined) — an
        // empty result here reads as "no charges yet", not as a crash.
        this.historyByInstruction[instructionId] = [];
        this.historyLoading[instructionId] = false;
      },
    });
  }

  openAction(action: 'pause' | 'resume' | 'cancel', instruction: MyRecurringInstruction): void {
    this.pendingAction = action;
    this.actionTarget = instruction;
    this.actionError = null;
  }

  closeAction(): void {
    if (this.actionInFlight) return; // don't let a stray click abandon an in-flight request
    this.pendingAction = null;
    this.actionTarget = null;
    this.actionError = null;
  }

  confirmAction(): void {
    if (!this.pendingAction || !this.actionTarget) return;
    const action = this.pendingAction;
    const instructionId = this.actionTarget.id;

    this.actionInFlight = true;
    this.actionError = null;

    const call$ =
      action === 'pause'  ? this.recurringService.pause(instructionId)
      : action === 'resume' ? this.recurringService.resume(instructionId)
      : this.recurringService.cancel(instructionId);

    call$.subscribe({
      next: () => {
        this.actionInFlight = false;
        this.pendingAction = null;
        this.actionTarget = null;
        // Re-fetch from the server rather than mutating recurringInstructions
        // locally — the new status is only ever what the server actually
        // wrote (after a real Cardcom success), never assumed from the
        // action that was requested.
        this.loadRecurring();
      },
      error: (err) => {
        this.actionInFlight = false;
        // Deliberately leave pendingAction/actionTarget/recurringInstructions
        // untouched — the dialog stays open showing the error, and the card
        // behind it still shows whatever status it had before this attempt.
        this.actionError = err?.error?.error || 'הפעולה נכשלה, נסו שוב';
      },
    });
  }

  downloadReceipt(id: string): void {
    if (this.receiptLoadingId || typeof id !== 'string' || !id.trim()) return;
    this.receiptLoadingId = id;
    delete this.receiptMessages[id];
    this.donationService.getOfficialReceiptAvailability(id).pipe(
      switchMap(available => available ? this.donationService.getOfficialReceiptPdf(id) : of(null)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: pdf => {
        this.receiptLoadingId = null;
        if (pdf) this.donationService.saveOfficialReceiptPdf(pdf);
        else this.receiptMessages[id] = 'אין כרגע קבלה רשמית זמינה';
      },
      error: err => {
        this.receiptLoadingId = null;
        this.receiptMessages[id] = err.status === 404
          ? 'אין כרגע קבלה רשמית זמינה'
          : 'הורדת הקבלה נכשלה. אפשר לנסות שוב.';
      },
    });
  }

  private amountInCents(amount: unknown): number | null {
    if (typeof amount !== 'string' && typeof amount !== 'number') return null;
    const match = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(amount));
    if (!match) return null;
    const cents = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
    return Number.isSafeInteger(cents) ? (match[1] ? -cents : cents) : null;
  }

  fmtMoney(amount: unknown, currency: string | null = 'ILS'): string {
    const cents = this.amountInCents(amount);
    if (cents === null) return 'סכום לא זמין';
    if (!currency || !/^[A-Z]{3}$/.test(currency)) {
      return `${new Intl.NumberFormat('he-IL').format(cents / 100)} (מטבע לא זמין)`;
    }
    return new Intl.NumberFormat('he-IL', { style: 'currency', currency, maximumFractionDigits: 2 }).format(cents / 100);
  }

  fmtDate(iso: unknown): string {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(iso) || !Number.isFinite(Date.parse(iso))) {
      return 'תאריך לא זמין';
    }
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  entityInitial(name: unknown): string {
    return typeof name === 'string' ? name.trim().slice(0, 1) : '';
  }

  logout(): void {
    this.auth.logout();
  }
}
