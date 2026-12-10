import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';

import { EntitiesService } from '../../../../core/services/entities.service';
import { CurrentEntityService } from '../../../../core/services/current-entity.service';
import { CurrentContextService } from '../../../../core/services/current-context.service';
import { IncompleteRegistrationsComponent } from '../../../../shared/components/incomplete-registrations/incomplete-registrations.component';
import { registeredOrganizations, registrationDrafts } from '../../../../core/utils/organization-registration-status';

import { PortalViewPickerComponent } from '../../../onboarding/pages/portal-home/portal-view-picker.component';
import { ENTITY_CONFIGS, EntityType } from '../../../organization-registration/config/entity-config';
import { LucideAngularModule, Flag, Users, Eye, EyeOff, Trash2, Building2, Search, Ellipsis, ChevronDown } from 'lucide-angular';

type OrganizationSort = 'name' | 'created' | 'campaigns';

// Promoted out of SettingsPageComponent (2026-09-28, "הישויות שלי" ->
// "ארגונים" main-nav item) — an organization/nonprofit is a primary
// workspace object, not a system setting. This is the SAME data/actions
// that used to live inside the Settings page's entities section, moved
// verbatim (getMyEntities, hide/unhide, delete-with-confirm, manage link to
// the existing /settings/entities/:id page which is unchanged). Only the
// entry point and user-facing terminology changed — no business logic.
@Component({
  selector: 'app-my-organizations-page',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, LucideAngularModule, IncompleteRegistrationsComponent, PortalViewPickerComponent],
  templateUrl: './my-organizations-page.component.html',
  styleUrls: ['./my-organizations-page.component.css'],
})
export class MyOrganizationsPageComponent implements OnInit {
  private entitiesService = inject(EntitiesService);
  private currentEntityService = inject(CurrentEntityService);
  private ctx = inject(CurrentContextService);

  readonly SearchIcon = Search;
  readonly ChevronIcon = ChevronDown;
  readonly MoreIcon = Ellipsis;
  search = '';
  typeFilter = '';
  statusFilter = '';
  sort: OrganizationSort = 'name';
  sortDescending = false;

  get organizationTypes(): string[] {
    return [...new Set<string>(this.entities.map(entity => entity.entity_type).filter(Boolean))];
  }

  get organizationStatuses(): string[] {
    return [...new Set<string>(this.entities.map(entity => entity.status).filter(status => this.getStatusLabel(status)))];
  }

  get filteredEntities(): any[] {
    const query = this.search.trim().toLocaleLowerCase('he');
    return this.entities.filter(entity =>
      (!query || [entity.display_name, entity.legal_name, entity.registration_number].some(value => String(value ?? '').toLocaleLowerCase('he').includes(query))) &&
      (!this.typeFilter || entity.entity_type === this.typeFilter) &&
      (!this.statusFilter || (this.statusFilter === 'hidden' ? entity.is_hidden : entity.status === this.statusFilter)),
    ).sort((left, right) => {
      if (this.sort === 'name') {
        const diff = this.entityName(left).localeCompare(this.entityName(right), 'he');
        return this.sortDescending ? -diff : diff;
      }
      const value = (entity: any) => this.sort === 'created' ? Date.parse(entity.created_at) : (entity.campaignsCount ?? NaN);
      const first = value(left), second = value(right);
      if (!Number.isFinite(first)) return Number.isFinite(second) ? 1 : 0;
      if (!Number.isFinite(second)) return -1;
      return this.sortDescending ? second - first : first - second;
    });
  }

  setSort(sort: OrganizationSort, fromHeader = false): void {
    this.sortDescending = fromHeader && this.sort === sort ? !this.sortDescending : sort !== 'name';
    this.sort = sort;
  }

  sortDirection(sort: OrganizationSort): 'ascending' | 'descending' | null {
    return this.sort === sort ? (this.sortDescending ? 'descending' : 'ascending') : null;
  }

  closeActions(menu: HTMLDetailsElement, restoreFocus = false): void {
    menu.open = false;
    if (restoreFocus) menu.querySelector('summary')?.focus();
  }

  readonly FlagIcon = Flag;
  readonly UsersIcon = Users;
  readonly EyeIcon = Eye;
  readonly EyeOffIcon = EyeOff;
  readonly TrashIcon = Trash2;
  readonly OrganizationIcon = Building2;

  entities: any[] = [];
  drafts: any[] = [];
  loading = true;
  loadError = '';
  readonly failedLogos = new Set<string>();

  ngOnInit(): void {
    const currentEntity = this.currentEntityService.currentEntity();

    if (currentEntity) {
      this.entities = [currentEntity];
      this.loading = false;
    }

    this.entitiesService.getMyEntities().subscribe({
      next: (res) => {
        this.entities = registeredOrganizations(res.entities || []);
        this.drafts = registrationDrafts(res.entities || []);
        this.loading = false;
      },
      error: (err) => {
        console.error(err);
        this.loadError = 'לא ניתן לטעון את רשימת הארגונים.';
        this.loading = false;
      },
    });
  }

  selectEntity(entity: any) {
    this.currentEntityService.currentEntity.set(entity);
  }

  // display_name is only filled in step 2 of the registration wizard — an
  // entity that only completed step 1 would otherwise show a blank name.
  entityName(entity: any): string {
    return entity?.display_name || entity?.legal_name || 'ללא שם';
  }

  getStatusLabel(status: string): string {
    switch (status) {
      case 'active':
        return 'פעילה';
      case 'draft':
        return 'הגדרה לא הושלמה';
      case 'pending_review':
        return 'ממתינה לאישור';
      case 'changes_requested':
        return 'נדרשת השלמה';
      case 'rejected':
        return 'נדחתה';
      case 'suspended':
        return 'מושעית';
      default:
        return '';
    }
  }

  getEntityTypeLabel(type: string): string {
    return ENTITY_CONFIGS[type as EntityType]?.labels?.entity ?? 'ארגון';
  }

  // ── HIDE / UNHIDE FROM CARD ──
  hidingEntityId: string | null = null;
  visibilityTarget: any = null;
  visibilityError = '';

  openVisibilityConfirmation(entity: any): void {
    if (this.hidingEntityId) return;
    this.visibilityTarget = entity;
    this.visibilityError = '';
  }

  closeOrganizationDrawer(): void {
    if (this.hidingEntityId || this.isDeletingEntityCard) return;
    this.visibilityTarget = null;
    this.closeDeleteEntityCardModal();
  }

  toggleEntityCardVisibility(event: Event, entity: any): void {
    event.stopPropagation();
    event.preventDefault();
    if (this.hidingEntityId) return;

    const nextHidden = !entity.is_hidden;
    this.hidingEntityId = entity.id;

    this.entitiesService.setVisibility(entity.id, nextHidden).subscribe({
      next: () => {
        entity.is_hidden = nextHidden;
        this.visibilityTarget = null;
        this.hidingEntityId = null;
      },
      error: () => {
        this.hidingEntityId = null;
        this.visibilityError = 'שינוי הנראות נכשל. יש לנסות שוב.';
      },
    });
  }

  // ── DELETE FROM CARD ──
  deleteEntityTarget: any = null;
  deleteEntityConfirmText = '';
  isDeletingEntityCard = false;
  deleteEntityCardError = '';

  get deleteEntityCardConfirmValid(): boolean {
    return this.deleteEntityConfirmText.trim() === this.entityName(this.deleteEntityTarget).trim();
  }

  openDeleteEntityCardModal(event: Event, entity: any): void {
    event.stopPropagation();
    event.preventDefault();
    this.deleteEntityTarget = entity;
    this.deleteEntityConfirmText = '';
    this.deleteEntityCardError = '';
  }

  closeDeleteEntityCardModal(): void {
    this.deleteEntityTarget = null;
  }

  confirmDeleteEntityCard(): void {
    if (!this.deleteEntityCardConfirmValid || this.isDeletingEntityCard || !this.deleteEntityTarget) return;

    this.isDeletingEntityCard = true;
    const entityId = this.deleteEntityTarget.id;
    this.entitiesService.deleteEntity(entityId).subscribe({
      next: () => {
        this.entities = this.entities.filter((e) => e.id !== entityId);
        this.ctx.removeEntityContext(entityId);
        if (this.currentEntityService.currentEntity()?.id === entityId) {
          this.currentEntityService.setEntity(null);
        }
        this.isDeletingEntityCard = false;
        this.deleteEntityTarget = null;
      },
      error: (err) => {
        this.isDeletingEntityCard = false;
        this.deleteEntityCardError = err?.error?.error || 'שגיאה במחיקת הארגון';
      },
    });
  }
}
