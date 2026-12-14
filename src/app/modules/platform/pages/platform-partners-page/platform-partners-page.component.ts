import { DropdownOptionComponent } from '../../../../shared/ui/dropdown/dropdown.component';
import { DropdownComponent } from '../../../../shared/ui/dropdown/dropdown.component';
import { AdminMobileCardDirective, AdminMobileDetailsComponent, injectAdminMobile } from '../../../../shared/components/admin-mobile/admin-mobile-presentation';
import { AdminMobileRecordComponent } from '../../../../shared/components/admin-mobile/admin-mobile-record.component';
import { AdminMobileFiltersComponent } from '../../../../shared/components/admin-mobile/admin-mobile-filters.component';
import { ManagementPaginationComponent } from '../../../../shared/components/management-pagination/management-pagination.component';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PlatformService } from '../../services/platform.service';
import { relativeTime } from '../../utils/relative-time';
import { ColumnPickerComponent, ColumnDef } from '../../components/column-picker/column-picker.component';
import { AdminDetailsDrawerComponent } from '../../components/admin-details-drawer/admin-details-drawer.component';
import { israelDate } from '../../utils/admin-display';
import { Subscription } from 'rxjs';

const COLUMNS: ColumnDef[] = [
  { key: 'website',    label: 'קישור בקמפיין' },
  { key: 'owner',      label: 'מנהל' },
  { key: 'campaigns',  label: 'קמפיינים' },
  { key: 'created_at', label: 'תאריך הרשמה' },
  { key: 'activity',   label: 'עדכון פרטים אחרון' },
  { key: 'hidden',     label: 'נראות' },
];

interface Partner {
  id: string;
  display_name: string;
  legal_name: string | null;
  logo_url: string | null;
  website: string | null;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
  owner_name: string | null;
  owner_email: string | null;
  campaigns_count: number;
  campaign_slug: string | null;
}

type SortField = 'name' | 'created_at' | 'campaigns';
type SortDir = 'asc' | 'desc';

// Partners never go through the nonprofit approval lifecycle (no status
// chips, no document/profile-completion columns) — see
// platform.service.js#getPartners. Rows are deliberately NOT clickable: the
// Partner Builder route is gated by requireEntityOwnership (user_entities
// membership), which most platform admins won't have — a click-through
// admin detail view is real future work, not built here (see
// PARTNER_DOMAIN_MODEL_ADR.md §14 for the "Partner Library owns manual
// management" split this respects).

@Component({
  host: { 'class': 'admin-mobile-optin' },
  selector: 'app-platform-partners-page',
  standalone: true,
  imports: [DropdownOptionComponent, DropdownComponent, AdminMobileCardDirective, AdminMobileDetailsComponent, AdminMobileRecordComponent, AdminMobileFiltersComponent, ManagementPaginationComponent, CommonModule, FormsModule, ColumnPickerComponent, AdminDetailsDrawerComponent],
  templateUrl: './platform-partners-page.component.html',
  styleUrls: ['./platform-partners-page.component.css', '../../styles/admin-mobile.css', '../../styles/admin-mobile-foundation.css'],
})
export class PlatformPartnersPageComponent implements OnInit, OnDestroy {
  readonly mobile = injectAdminMobile();
  private platformService = inject(PlatformService);

  readonly columns = COLUMNS;
  visibleColumns = new Set(COLUMNS.map((c) => c.key));

  onVisibleColumnsChange(v: Set<string>): void {
    this.visibleColumns = v;
  }

  activeTab: 'partners' | 'sponsors' = 'partners';
  partners: Partner[] = [];
  total = 0;
  page = 0;
  limit = 25;
  loading = false;
  refreshing = false;
  error: string | null = null;
  selectedPartner: Partner | null = null;
  private request?: Subscription;
  private requestId = 0;
  get hasFilters(): boolean { return !!this.activeChip || !!this.searchQuery.trim(); }
  clearFilters(): void { this.activeChip = null; this.searchQuery = ''; this.page = 0; this.load(); }
  ngOnDestroy(): void { clearTimeout(this.searchTimer); this.requestId++; this.request?.unsubscribe(); }

  activeChip: 'no_campaigns' | 'new_week' | 'hidden' | null = null;
  searchQuery = '';
  sortField: SortField = 'created_at';
  sortDir: SortDir = 'desc';

  private searchTimer: any;

  get totalPages(): number { return Math.max(1, Math.ceil(this.total / this.limit)); }

  directoryCounts: (number | null)[] = [];

  ngOnInit(): void {
    this.platformService.getDirectoryCounts('partners').subscribe(counts => {
      const [all, unassigned, recent, hidden] = counts;
      this.directoryCounts = [all, all != null && unassigned != null ? all - unassigned : null, recent, hidden];
    });
    this.load();
  }

  load(): void {
    clearTimeout(this.searchTimer);
    this.request?.unsubscribe();
    const requestId = ++this.requestId;
    this.error = null;
    if (this.partners.length === 0) this.loading = true;
    else this.refreshing = true;

    this.request = this.platformService
      .getPartners({
        search: this.searchQuery.trim() || undefined,
        sortBy: this.sortField,
        sortDir: this.sortDir,
        page: this.page,
        limit: this.limit,
        noCampaigns: this.activeChip === 'no_campaigns',
        hidden: this.activeChip === 'hidden',
        newSince: this.activeChip === 'new_week' ? 7 : undefined,
      })
      .subscribe({
        next: (res) => {
          if (requestId !== this.requestId) return;
          this.partners = res.partners ?? [];
          this.total = res.total ?? 0;
          this.loading = false;
          this.refreshing = false;
        },
        error: (err) => {
          if (requestId !== this.requestId) return;
          this.error = 'לא ניתן לטעון את השותפים. נסה שוב.';
          this.loading = false;
          this.refreshing = false;
        },
      });
  }

  selectChip(chip: 'no_campaigns' | 'new_week' | 'hidden'): void {
    this.activeChip = this.activeChip === chip ? null : chip;
    this.page = 0;
    this.load();
  }

  onSearch(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.page = 0; this.load(); }, 400);
  }

  sortBy(field: SortField): void {
    if (this.sortField === field) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDir = 'asc';
    }
    this.page = 0;
    this.load();
  }

  prevPage(): void { if (this.page > 0) { this.page--; this.load(); } }
  nextPage(): void { if (this.page < this.totalPages - 1) { this.page++; this.load(); } }

  // display_name is only filled in step 2 of the registration wizard —
  // a partner that only completed step 1 would otherwise show a blank name.
  partnerName(p: Partner): string {
    return p.display_name || p.legal_name || 'ללא שם';
  }

  relativeTime(iso: string): string {
    return relativeTime(iso);
  }

  fmtDate(iso: string | null): string {
    return israelDate(iso);
  }

  // A link into OUR OWN system, not the partner's own external website —
  // entities.website is unreliable for clone-imported partners (it holds
  // the SOURCE page's URL the content was cloned from, e.g. an old
  // hamonym.com page — not a real site of theirs, and not useful to an
  // admin trying to see this partner live in the current system).
  partnerLink(p: Partner): string | null {
    return p.campaign_slug ? `${window.location.origin}/campaigns/${p.campaign_slug}` : null;
  }
}
