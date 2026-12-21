import { DonorAmountComponent } from './donor-amount.component';
import { distribution, paymentCharts, Part } from './giving-charts';
import { FormsModule } from '@angular/forms';
import { GivingDraft, GivingTarget, TargetKind, keyOf, paymentYear } from './giving-draft';
import { CampaignApiService, DiscoverCampaign } from '../../services/campaign-api.service';
import { PortalSettingsService } from '../../../onboarding/pages/portal-home/portal-settings.service';
import { isCurrentPortalCampaign, PortalCampaignCardComponent } from '../../../onboarding/pages/portal-home/portal-campaign-card.component';
import { CategoryLabelComponent } from '../../../../shared/ui/category-picker/category-label.component';
import { campaignCategoryId, CATEGORY_CATALOG, categorySearchText } from '../../../../shared/config/shared-category-catalog';
import { canonicalCategoryLabel } from '../../../../shared/config/category-presentation';
import { Component, DestroyRef, ElementRef, Injector, OnInit, QueryList, ViewChildren, afterNextRender, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { of, switchMap } from 'rxjs';
import { DonationService, MyDonation } from '../../services/donation.service';
import {
  RecurringService,
  MyRecurringInstruction,
  RecurringCharge,
  recurringStatusLabel,
} from '../../services/recurring.service';
import { PortalShellComponent } from '../../../onboarding/pages/portal-home/portal-shell.component';
import { AuthService } from '../../../../core/services/auth.service';

import { activeMonthlySummary, amountInCents, paidDonations, summarize } from './giving-summary';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
@Component({
  selector: 'app-my-donations',
  standalone: true,
  imports: [DonorAmountComponent, PortalCampaignCardComponent, FormsModule, CategoryLabelComponent, HmIconComponent, CommonModule, RouterLink],
  templateUrl: './my-donations.component.html',
  styleUrl: './my-donations.component.css',
})
export class MyDonationsComponent implements OnInit {
  protected readonly portal = inject(PortalShellComponent);
  private donationService = inject(DonationService);
  private recurringService = inject(RecurringService);
  private router = inject(Router);
  private auth = inject(AuthService);
  private destroyRef = inject(DestroyRef);

  get greetingFirstName(): string | null {
    const fullName = this.auth.currentUser()?.full_name?.trim();
    return fullName ? fullName.split(' ')[0] : null;
  }

  donations: MyDonation[] = [];
  readonly tabs = [
    ['overview', 'סקירה אישית'], ['plan', 'תיק הנתינה'], ['preferences', 'העדפות הנתינה'],
    ['recommendations', 'המלצות עבורי'], ['activity', 'תרומות וקבלות'],
  ] as const;
  view: typeof this.tabs[number][0] = 'overview';
  @ViewChildren('viewButton') private viewButtons!: QueryList<ElementRef<HTMLButtonElement>>;
  private readonly injector = inject(Injector);

  openView(view: typeof this.view) {
    this.view = view;
    afterNextRender(() => {
      const index = this.tabs.findIndex(([id]) => id === view);
      const button = this.viewButtons.get(index)?.nativeElement;
      button?.focus({preventScroll:true});
      button?.scrollIntoView({block:'start', inline:'nearest'});
    }, {injector:this.injector});
  }

  recurringView = false;
  readonly draft = new GivingDraft({kind:'personal', userId: String(this.auth.currentUser()?.id ?? '')});
  readonly keyOf = keyOf;
  readonly categoryId = campaignCategoryId;
  readonly subcategories = new Map(CATEGORY_CATALOG.map(row => [row.id, row.campaign?.sub ?? []]));
  preferenceType: TargetKind = 'category';
  readonly preferences = [['category','תחומים'], ['organization','עמותות'], ['campaign','קמפיינים']] as const;
  count(kind: TargetKind) {
    return Array.from(this.draft.preferences.values()).filter(item => item.kind === kind).length;
  }
  get newDonor() {
    return !this.loading && !this.error && !this.recurringLoading && !this.recurringError
      && !this.donations.length && !this.recurringInstructions.length;
  }
  chartMode: 'months' | 'categories' = 'months';
  currency = 'ILS';
  charts = paymentCharts(this.donations, this.currency, new Date());
  selectCurrency(currency: string) {
    this.currency = currency;
    this.charts = paymentCharts(this.donations, currency, new Date());
  }
  sliceIndex(target: GivingTarget) {
    const offset = this.draft.includeExisting && this.committed ? 1 : 0;
    return offset + Array.from(this.draft.allocations.values()).filter(row => row.cents)
      .findIndex(row => row.target === target);
  }
  get planChart() {
    const left = this.remaining;
    if (!this.draft.budget || left === null || left < 0) return null;
    const parts: Part[] = [];
    if (this.draft.includeExisting && this.committed) parts.push({label:'הוראות קבע', cents:this.committed});
    for (const row of this.draft.allocations.values()) {
      if (row.cents) parts.push({label:this.targetName(row.target), cents:row.cents});
    }
    parts.push({label:'נותר להקצאה', cents:left});
    return distribution(parts);
  }
  readonly targetTypes = [['organization','עמותות'], ['campaign','קמפיינים'], ['category','תחומים']] as const;
  targetType: TargetKind = 'organization';
  pickerOpen = false;
  targetSearch = '';
  query = {organization:'', campaign:'', category:''};
  historyQuery = '';
  historyYear = '';
  years: string[] = [];
  yearSummary = summarize([]);
  private readonly portalSettings = inject(PortalSettingsService);
  private readonly api = inject(CampaignApiService);
  get missingOrganizationIds() {
    return this.campaigns.some(c => !c.entity_id);
  }
  private page = 0;
  hasMore = true;
  searching = false;
  searchError = false;
  settingsError = false;
  campaigns: DiscoverCampaign[] = [];
  organizations: GivingTarget[] = [];
  campaignTargets: GivingTarget[] = [];

  readonly categories = computed<GivingTarget[]>(() => {
    const rows = CATEGORY_CATALOG.map(row => ({...row, label: canonicalCategoryLabel(row.id)}));
    return rows.map(row => ({
      kind: 'category', id: row.id, label: row.label, aliases: categorySearchText(row.id),
      detail: rows.some(other => other.id !== row.id && other.label === row.label)
        ? (row.campaign ? 'קמפיין' : 'עמותה') : '',
    }));
  });

  targetName(item: GivingTarget) {
    const row = item.kind === 'category' ? this.categories().find(c => c.id === item.id) : item;
    return row ? row.label + (row.detail ? ' · ' + row.detail : '') : 'תחום לא זמין';
  }

  matches(kind: TargetKind, search: string) {
    const rows = kind === 'category' ? this.categories() : kind === 'organization' ? this.organizations : this.campaignTargets;
    const term = search.trim().toLocaleLowerCase();
    return term ? rows.filter(t => [t.label,t.detail,t.aliases].join(' ').toLocaleLowerCase().includes(term)) : rows;
  }

  loadTargets() {
    if (this.searching || !this.hasMore) return;
    this.searching = true;
    this.searchError = false;
    this.api.discover({page:this.page, limit:50, sortBy:'newest'}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.searching = false;
        this.page++;
        this.hasMore = result.campaigns.length > 0 && this.page * result.limit < result.total;
        this.campaigns = Array.from(new Map([...this.campaigns, ...result.campaigns]
          .filter(c => c.id && isCurrentPortalCampaign(c)).map(c => [c.id, c])).values());
        this.campaignTargets = this.campaigns.map(c => ({kind:'campaign', id:c.id, label:c.title, detail:c.entity_name}));
        const orgs = new Map<string, GivingTarget>();
        for (const c of this.campaigns) {
          if (c.entity_id && c.entity_name) orgs.set(c.entity_id, {kind:'organization', id:c.entity_id, label:c.entity_name});
        }
        this.organizations = Array.from(orgs.values());
      },
      error: () => { this.searching = false; this.searchError = true; },
    });
  }

  addPreferences() {
    for (const item of this.draft.preferences.values()) this.draft.add(item);
  }

  get committed() {
    if (this.recurringLoading || this.recurringError || this.monthlySummary.incomplete) return null;
    return this.monthlySummary.totals.find(t => t.currency === 'ILS')?.cents ?? 0;
  }
  get allocated() {
    const balance = this.remaining;
    return this.draft.budget === null || balance === null ? null : this.draft.budget - balance;
  }
  get remaining() { return this.draft.balance(this.committed); }
  get canDivide() {
    return this.draft.allocations.size > 0 && this.draft.budget !== null &&
      (!this.draft.includeExisting || (this.committed !== null && this.committed <= this.draft.budget));
  }
  cents(value: number | null) { return value === null ? 'לא זמין' : this.fmtMoney(value / 100); }
  get annual() { return this.draft.budget === null ? null : this.draft.budget * 12; }
  get filtered() {
    const q = this.historyQuery.trim().toLowerCase();
    return this.donations.filter(d => (!this.historyYear || paymentYear(d.completed_at) === this.historyYear)
      && [d.campaign_title,d.entity_name].join(' ').toLowerCase().includes(q));
  }
  get filteredSummary() { return summarize(this.filtered); }
  paidSummary = summarize([]);
  monthlySummary = summarize([]);
  campaignsSupported = 0;
  receiptLoadingId: string | null = null;
  receiptMessages: Record<string, string> = {};
  loading = true;
  error: string | null = null;

  recurringInstructions: MyRecurringInstruction[] = [];
  recurringLoading = true;
  recurringError: string | null = null;

  managedId: string | null = null;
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
    this.donations = paidDonations(rows);
    const campaignSlugs = this.donations.map(d => d.campaign_slug);
    this.campaignsSupported = new Set(campaignSlugs.filter(slug => typeof slug === 'string' && slug.trim())).size;

    this.paidSummary = summarize(this.donations);
    this.selectCurrency(this.paidSummary.totals[0]?.currency ?? 'ILS');
    this.years = [...new Set(this.donations.map(d => paymentYear(d.completed_at)).filter(Boolean))].sort().reverse();
    const year = String(new Date().getFullYear());
    this.yearSummary = summarize(this.donations.filter(d => paymentYear(d.completed_at) === year));
  }

  private requireNewLogin(session: string | null): void {
    const current = this.auth.getToken();
    if (current && current !== session) return;
    this.auth.expireSession(session);
    void this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url }, replaceUrl: true });
  }

  ngOnInit(): void {
    this.portalSettings.publicSettings().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      error: () => { this.settingsError = true; },
    });
    this.loadTargets();
    const session = this.auth.getToken();
    this.donationService.getMyDonations().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (donations) => {
        this.setPaidDonations(donations);
        this.loading = false;
      },
      error: (err) => {
        this.error = err.status === 401 ? 'נדרשת התחברות מחדש' : 'שגיאה בטעינת התרומות';
        this.loading = false;
        if (err.status === 401) this.requireNewLogin(session);
      },
    });

    this.loadRecurring();
  }

  private loadRecurring(): void {
    this.recurringService.getMyRecurring().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (instructions) => {
        this.recurringInstructions = instructions;
        this.monthlySummary = activeMonthlySummary(instructions);
        this.recurringError = null;
        this.recurringLoading = false;
      },
      error: (err) => {
        // A 401 here is already handled by the donations call in ngOnInit
        // (same token, same redirect) — no need to duplicate that logic.
        this.recurringError = err.status === 401 ? 'נדרשת התחברות מחדש' : 'שגיאה בטעינת הוראות הקבע';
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
    if (this.historyByInstruction[instructionId] || this.historyLoading[instructionId]) return; // already loaded, no re-fetch

    this.historyLoading[instructionId] = true;
    this.recurringService.getHistory(instructionId).subscribe({
      next: (history) => {
        this.historyByInstruction[instructionId] = history;
        this.historyLoading[instructionId] = false;
      },
      error: () => {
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

  fmtMoney(amount: unknown, currency: string | null = 'ILS'): string {
    const cents = amountInCents(amount);
    if (cents === null) return 'סכום לא זמין';
    if (!currency || !/^[A-Z]{3}$/.test(currency)) {
      return `${new Intl.NumberFormat('he-IL').format(cents / 100)} (מטבע לא זמין)`;
    }
    return new Intl.NumberFormat('he-IL', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(cents / 100);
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
}
