import { ChevronDown, LucideAngularModule, Phone } from 'lucide-angular';
import { AdminMobileSortComponent, AdminSortDirection } from '../../../../shared/components/admin-mobile/admin-mobile-sort.component';
import { AdminDrawerFocusDirective, AdminMobileCardDirective, injectAdminMobile } from '../../../../shared/components/admin-mobile/admin-mobile-presentation';
import { AdminMobileRecordComponent } from '../../../../shared/components/admin-mobile/admin-mobile-record.component';
import { CurrentContextService } from '../../../../core/services/current-context.service';
import { DropdownComponent, DropdownOptionComponent } from '../../../../shared/ui/dropdown/dropdown.component';
import { ManagementPaginationComponent } from '../../../../shared/components/management-pagination/management-pagination.component';
import { Component, DestroyRef, OnInit, inject, effect, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { CommonModule } from '@angular/common';
import { Users } from 'lucide-angular';
import { EmptyStateComponent } from '../../../../shared/ui/empty-state/empty-state.component';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from '../../../../../environments/environment';
import { CurrentEntityService } from '../../../../core/services/current-entity.service';
import { AppLoaderService } from '../../../../core/services/app-loader.service';
import { formatMoney } from '../../../campaigns/utils/donation-currency';
import { CampaignApiService } from '../../../campaigns/services/campaign-api.service';


import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
interface Kpi {
  donorCount:  number;
  totalRaised: number;
  avgPerDonor: number;
}

interface DonorTransaction {
  id: string;
  amount: number;
  created_at: string;
  completed_at: string | null;
  ambassador_name?: string | null;
  campaign_title?: string;
  currency?: 'ILS' | 'USD' | 'EUR';
}

interface DonorRow {
  ambassador_names?: string | null;
  donor_key:        string;
  email:            string | null;
  phone:            string | null;
  display_name:     string;
  has_anonymous:    boolean;
  total_donated:    number;
  donation_count:   number;
  first_donation_at: string;
  last_donation_at:  string;
  campaigns_count:  number;
}

type SortField = 'name' | 'total' | 'count' | 'last';
type SortDir   = 'asc' | 'desc';
type ColumnKey = 'email' | 'phone' | 'count' | 'campaigns' | 'last';

const COLUMN_DEFS: { key: ColumnKey; label: string }[] = [
  { key: 'email',      label: 'אימייל' },
  { key: 'phone',      label: 'טלפון' },
  { key: 'count',      label: 'תרומות' },
  { key: 'campaigns',  label: 'קמפיינים' },
  { key: 'last',       label: 'תרומה אחרונה' },
];
const COLUMNS_STORAGE_KEY = 'donors-hidden-columns';


@Component({
  host: { '[class.admin-mobile-optin]': 'mobileAdminContext.adminMode() && mobileAdminContext.isSuperAdmin()' },
  selector: 'app-donors-page',
  standalone: true,
  imports: [LucideAngularModule, AdminMobileSortComponent, AdminDrawerFocusDirective, AdminMobileCardDirective, AdminMobileRecordComponent, DropdownComponent, DropdownOptionComponent, ManagementPaginationComponent, HmIconComponent, CommonModule, FormsModule, EmptyStateComponent],
  templateUrl: './donors-page.component.html',
  styleUrls: ['./donors-page.component.css', '../../../platform/styles/admin-mobile.css', '../../../platform/styles/admin-mobile-foundation.css'],
})
export class DonorsPageComponent implements OnInit {
  readonly mobile = injectAdminMobile();
  protected readonly mobileAdminContext = inject(CurrentContextService);
  readonly Users = Users;
  private http          = inject(HttpClient);
  private currentEntity = inject(CurrentEntityService);
  private loader        = inject(AppLoaderService);
  private route         = inject(ActivatedRoute);
  private router        = inject(Router);
  private campaignApi   = inject(CampaignApiService);

  // Two entry points: /campaigns/:id/donors (campaign-scoped — Workspace
  // sidebar's own route, shows the Workspace shell below) and
  // /donors?campaignId= (entity-wide, optionally pre-filtered). Either way,
  // campaignTitle drives a visible "filtered by X" banner in the entity-wide
  // case — there's no dropdown filter on this page (unlike Donations), so a
  // silent, unclearable filter would look like the entity just has few donors.
  campaignScoped = !!this.route.snapshot.paramMap.get('id');
  campaignId = this.route.snapshot.paramMap.get('id') || this.route.snapshot.queryParamMap.get('campaignId') || '';
  campaignTitle: string | null = null;
  isOngoing = false;

  donors: DonorRow[] = [];
  kpi: Kpi = { donorCount: 0, totalRaised: 0, avgPerDonor: 0 };
  selected: DonorRow | null = null;
  private readonly destroyRef = inject(DestroyRef);
  private historyRequest?: Subscription;
  historyRows: DonorTransaction[] = [];
  historyTotal = 0;
  historyPage = 0;
  readonly historyLimit = 25;
  historyLoading = false;
  historyError = '';

  historyAmount(transaction: DonorTransaction): string {
    return transaction.currency ? formatMoney(transaction.amount, transaction.currency) : this.fmtMoney(transaction.amount);
  }

  donorCampaigns: { id: string; title: string }[] = [];
  ambassadorQuery = '';

  private loadCampaignOptions(entityId: string): void {
    this.donorCampaigns = [];
    this.campaignApi.list(entityId).subscribe({
      next: campaigns => {
        if (this.currentEntity.currentEntity()?.id !== entityId) return;
        this.donorCampaigns = campaigns.flatMap(campaign => campaign.id ? [{ id: campaign.id, title: campaign.title }] : []);
      },
    });
  }

  loadHistory(page: number): void {
    const row = this.selected;
    const entityId = this.currentEntity.currentEntity()?.id;
    if (!row || !entityId) return;
    this.historyRequest?.unsubscribe();
    this.historyLoading = true;
    this.historyError = '';
    const headers = new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token')}` });
    let params = new HttpParams().set('donorKey', row.donor_key)
      .set('status', 'paid').set('limit', this.historyLimit).set('page', page);
    if (this.campaignId) params = params.set('campaignId', this.campaignId);
    this.historyRequest = this.http.get<{ donations: DonorTransaction[]; total: number }>(
      `${environment.apiUrl}/api/donations/entity/${entityId}`, { headers, params },
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        this.historyRows = response.donations;
        this.historyTotal = response.total;
        this.historyPage = page;
        this.historyLoading = false;
      },
      error: () => { this.historyError = 'טעינת היסטוריית התרומות נכשלה'; this.historyLoading = false; },
    });
  }

  searchQuery = '';
  readonly contactPhoneIcon = Phone;
  readonly detailsChevronIcon = ChevronDown;
  readonly mobileSortFields = [{ key: 'name', label: 'שם התורם', asc: 'א–ת', desc: 'ת–א' }, { key: 'total', label: 'סה״כ נתרם' }, { key: 'count', label: 'מספר תרומות' }, { key: 'last', label: 'תרומה אחרונה', asc: 'הישן ביותר', desc: 'החדש ביותר' }];
  sortField: SortField = 'total';
  sortDir:   SortDir   = 'desc';

  page  = 0;
  limit = 25;
  total = 0;
  loading    = false;
  refreshing = false;
  error: string | null = null;

  private searchTimer: any;

  get totalPages(): number { return Math.max(1, Math.ceil(this.total / this.limit)); }

  readonly columnDefs = COLUMN_DEFS;
  hiddenColumns = new Set<ColumnKey>();
  columnsMenuOpen = false;
  private lastLoadedEntityId: string | null = null;

  constructor() {
    // Same "two spinners" fix as campaign-ambassadors-page/registrations-page
    // — forceHide() clears the global self-hiding loader immediately instead
    // of waiting out hide()'s 600ms minimum-visible window.
    if (this.campaignScoped) this.loader.forceHide();

    effect(() => {
      const id = this.currentEntity.currentEntity()?.id ?? null;
      if (id === this.lastLoadedEntityId) return;
      this.lastLoadedEntityId = id;
      untracked(() => { this.load(); if (id && !this.campaignScoped) this.loadCampaignOptions(id); });
    });
  }

  ngOnInit(): void {
    try {
      const saved = localStorage.getItem(COLUMNS_STORAGE_KEY);
      if (saved) this.hiddenColumns = new Set(JSON.parse(saved));
    } catch { /* ignore malformed storage */ }

    if (this.campaignId) {
      this.campaignApi.getById(this.campaignId).subscribe({
        next: (draft) => { this.campaignTitle = draft.title; this.isOngoing = draft.campaignLifecycle === 'ongoing'; },
        error: () => { this.campaignTitle = 'קמפיין זה'; },
      });
    }
  }

  back(): void { this.router.navigate(['/campaigns', this.campaignId, 'dashboard']); }

  applyCampaignFilter(id: string): void {
    this.campaignId = id;
    this.campaignTitle = this.donorCampaigns.find(campaign => campaign.id === id)?.title ?? null;
    this.page = 0;
    this.load();
  }

  clearCampaignFilter(): void {
    this.campaignId    = '';
    this.campaignTitle = null;
    this.page = 0;
    this.load();
    this.router.navigate(['/donors']); // reflect in the URL; component state is already reset above
  }

  isColVisible(key: ColumnKey): boolean {
    return !this.hiddenColumns.has(key);
  }

  toggleColumn(key: ColumnKey): void {
    if (this.hiddenColumns.has(key)) this.hiddenColumns.delete(key);
    else this.hiddenColumns.add(key);
    localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify([...this.hiddenColumns]));
  }

  toggleColumnsMenu(): void { this.columnsMenuOpen = !this.columnsMenuOpen; }
  closeColumnsMenu(): void  { this.columnsMenuOpen = false; }

  sortBy(field: SortField, direction?: AdminSortDirection): void {
    if (direction) {
      this.sortField = field;
      this.sortDir = direction;
    } else if (this.sortField === field) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDir   = 'asc';
    }
    this.page = 0;
    this.load();
  }

  onSearch(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.page = 0; this.load(); }, 400);
  }

  prevPage(): void { if (this.page > 0) { this.page--; this.load(); } }
  nextPage(): void { if (this.page < this.totalPages - 1) { this.page++; this.load(); } }


  openDrawer(row: DonorRow): void {
    this.selected = row;
    this.historyRows = [];
    this.historyTotal = 0;
    this.loadHistory(0);
  }

  closeDrawer(): void {
    this.selected = null;
    this.historyRequest?.unsubscribe();
    this.historyLoading = false;
    this.historyError = '';
  }

  load(): void {
    const entity = this.currentEntity.currentEntity();
    if (!entity?.id) { this.error = 'לא נמצאה ישות'; return; }

    if (this.donors.length === 0) this.loading = true;
    else this.refreshing = true;

    const headers = new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token')}` });

    let params = new HttpParams()
      .set('page',    String(this.page))
      .set('limit',   String(this.limit))
      .set('sortBy',  this.sortField)
      .set('sortDir', this.sortDir);

    if (this.campaignId)         params = params.set('campaignId', this.campaignId);
    params = params.set('workspace', '1');
    if (!this.campaignScoped && this.ambassadorQuery.trim()) params = params.set('ambassadorName', this.ambassadorQuery.trim());
    if (this.searchQuery.trim()) params = params.set('search', this.searchQuery.trim());

    this.http.get<any>(`${environment.apiUrl}/api/donations/entity/${entity.id}/donors`, { headers, params })
      .subscribe({
        next: (res) => {
          this.donors     = res.donors ?? [];
          this.kpi        = res.kpi;
          this.total      = res.total ?? 0;
          this.loading    = false;
          this.refreshing = false;
          this.loader.hide();
        },
        error: (err) => {
          console.error('donors load error', err.status, err.error);
          this.error      = err.error?.error || err.error?.message || `שגיאה בטעינה (${err.status})`;
          this.loading    = false;
          this.refreshing = false;
          this.loader.hide();
        },
      });
  }

  exporting = false;

  exportCsv(): void {
    const entity = this.currentEntity.currentEntity();
    if (!entity?.id) return;

    this.exporting = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token')}` });

    let params = new HttpParams()
      .set('page',    '0')
      .set('limit',   '10000')
      .set('sortBy',  this.sortField)
      .set('sortDir', this.sortDir);

    if (this.campaignId)         params = params.set('campaignId', this.campaignId);
    params = params.set('workspace', '1');
    if (!this.campaignScoped && this.ambassadorQuery.trim()) params = params.set('ambassadorName', this.ambassadorQuery.trim());
    if (this.searchQuery.trim()) params = params.set('search', this.searchQuery.trim());

    this.http.get<any>(`${environment.apiUrl}/api/donations/entity/${entity.id}/donors`, { headers, params })
      .subscribe({
        next: (res) => {
          this.downloadCsv(res.donors ?? []);
          this.exporting = false;
        },
        error: (err) => {
          console.error('donors export error', err.status, err.error);
          this.exporting = false;
        },
      });
  }

  private downloadCsv(rows: DonorRow[]): void {
    const headerRow = ['שם', 'אימייל', 'טלפון', 'סה"כ נתרם', 'מספר תרומות', 'קמפיינים', 'תרומה ראשונה', 'תרומה אחרונה'];
    const csvRows = rows.map(d => [
      d.display_name,
      d.email ?? '',
      d.phone ?? '',
      d.total_donated,
      d.donation_count,
      d.campaigns_count,
      this.fmtDate(d.first_donation_at),
      this.fmtDate(d.last_donation_at),
    ]);

    const escape = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [headerRow, ...csvRows].map(row => row.map(escape).join(',')).join('\r\n');

    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `תורמים-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  fmtMoney(n: number): string {
    return '₪' + Math.round(n).toLocaleString('he-IL');
  }

  fmtDate(iso: string | null): string {
    if (!iso) return '—';
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }
}
