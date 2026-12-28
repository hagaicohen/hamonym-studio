import { DataLoad } from '../../../../shared/ui/data-load';
import { DataLoadStatusComponent } from '../../../../shared/ui/data-load-status.component';
import { DropdownComponent, DropdownOptionComponent } from '../../../../shared/ui/dropdown/dropdown.component';
import { Component, ElementRef, ViewChild, inject, OnInit, OnDestroy, effect, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { CampaignApiService } from '../../services/campaign-api.service';
import { CampaignsWelcomeService } from '../../../../core/services/campaigns-welcome.service';
import { AmbassadorService, AmbassadorCampaignSummary } from '../../services/ambassador.service';
import { AppLoaderService } from '../../../../core/services/app-loader.service';
import { CurrentContextService } from '../../../../core/services/current-context.service';
import { CurrentEntityService } from '../../../../core/services/current-entity.service';
import { LucideAngularModule, Trash2, Eye, EyeOff, Users, Pencil, Link, Sparkles, LayoutGrid } from 'lucide-angular';
import { CampaignDraft, FUNDING_TYPE_LABELS } from '../../services/campaign-studio-state.service';
import { CampaignPublicationService } from '../../services/campaign-publication.service';
import { ToastService } from '../../../../core/services/toast.service';

import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { CAMPAIGN_ENTRY, creationIntent } from '../campaign-creation-entry/creation-flow';
import { campaignEditPath } from '../../campaign-editor-route';
import { MediaStoreService } from '../../simple-studio/vendor-v462/media/media-store.service';

@Component({
  selector: 'app-campaigns-page',
  standalone: true,
  imports: [RouterLink, DataLoadStatusComponent, FormsModule, DropdownComponent, DropdownOptionComponent, HmIconComponent, CommonModule, LucideAngularModule],
  templateUrl: './campaigns-page.component.html',
  styleUrls: ['./campaigns-page.component.css'],
})
export class CampaignsPageComponent implements OnInit, OnDestroy {
  readonly publisher = inject(CampaignPublicationService);
  private readonly toasts = inject(ToastService);
  publishCandidate: CampaignDraft | null = null;
  publishing = false;
  publishError = '';
  @ViewChild('publishDialog') set publishDialog(ref: ElementRef<HTMLDialogElement> | undefined) {
    if (ref && !ref.nativeElement.open) ref.nativeElement.showModal();
  }
  publicationBlocker(campaign: CampaignDraft): string {
    const entity = this.currentEntity.currentEntity();
    return this.publisher.checks(campaign, entity?.id === campaign.entityId ? entity : null).find(check => check.required && !check.complete)?.detail || '';
  }
  requestPublication(campaign: CampaignDraft): void {
    const blocker = this.publicationBlocker(campaign);
    if (blocker) { this.toasts.show('warning', 'נדרשות השלמות', blocker); return; }
    this.publishError = '';
    this.publishCandidate = campaign;
  }
  cancelPublication(): void { if (!this.publishing) this.publishCandidate = null; }
  async confirmPublication(): Promise<void> {
    if (!this.publishCandidate?.id || this.publishing) return;
    const campaign = this.publishCandidate;
    const scope = this.campaignScope();
    this.publishing = true;
    this.publishError = '';
    const notification = this.toasts.show('info', 'מפרסם את הקמפיין…', 'הנתונים וההרשאות נבדקים שוב מול השרת.');
    try {
      const published = await this.publisher.publish(campaign.id!);
      if (scope === this.campaignScope()) {
        this.campaigns = this.campaigns.map(item => item.id === published.id ? published : item);
      }
      this.publishCandidate = null;
      this.toasts.dismiss(notification);
      this.toasts.show('success', 'הקמפיין פורסם בהצלחה', 'השרת אישר את הפרסום.');
      if (scope === this.campaignScope() && this.currentContext.active()?.context?.id === campaign.entityId) {
        try {
          const campaigns = await firstValueFrom(this.campaignApi.list(campaign.entityId));
          if (scope === this.campaignScope()) this.campaigns = campaigns;
        }
        catch { this.toasts.show('warning', 'הקמפיין פורסם, אך רענון הרשימה נכשל', 'ניתן לרענן את הדף.'); }
      }
    } catch (error) {
      const response = error as { error?: { error?: string; message?: string }; message?: string };
      this.publishError = response.error?.error || response.error?.message || response.message || 'השרת לא אישר פרסום. יש לבדוק את הנתונים ולנסות שוב.';
      this.toasts.dismiss(notification);
      this.toasts.show('error', 'הפרסום לא הושלם', this.publishError);
    } finally { this.publishing = false; }
  }
  private readonly media = inject(MediaStoreService);
  private readonly failedCovers = new Set<string>();

  coverFailed(url: string): void { this.failedCovers.add(url); }
  campaignQuery = '';
  campaignStatusFilter = '';
  campaignOrder: 'existing' | 'name' | 'raised' | 'raised-asc' = 'existing';

  readonly statusOptions: Record<string, string> = {
    '': 'כל הסטטוסים', published: 'פורסם', draft: 'טיוטה', paused: 'מושהה', ended: 'הסתיים',
  };
  readonly orderOptions = {
    existing: 'סדר קיים', name: 'לפי שם', raised: 'גיוס — מהגבוה לנמוך', 'raised-asc': 'גיוס — מהנמוך לגבוה',
  };
  readonly filterOptionKeys = Object.keys;
  readonly orderOptionKeys = Object.keys(this.orderOptions) as (keyof typeof this.orderOptions)[];

  filterCampaigns(rows: CampaignDraft[]): (CampaignDraft & { id: string })[] {
    const query = this.campaignQuery.trim().toLocaleLowerCase();
    const matches = rows.filter((campaign): campaign is CampaignDraft & { id: string } => !!campaign.id && (!query || campaign.title.toLocaleLowerCase().includes(query))
      && (!this.campaignStatusFilter || campaign.status === this.campaignStatusFilter));
    if (this.campaignOrder === 'name') return matches.sort((a, b) => a.title.localeCompare(b.title, 'he'));
    if (this.campaignOrder === 'raised') return matches.sort((a, b) => (b.currentAmount ?? 0) - (a.currentAmount ?? 0));
    if (this.campaignOrder === 'raised-asc') return matches.sort((a, b) => (a.currentAmount ?? 0) - (b.currentAmount ?? 0));
    return matches;
  }

  viewMode: 'grid' | 'list' = 'grid';
  get campaigns(): CampaignDraft[] { return this.campaignList().value?.manager ?? []; }
  set campaigns(manager: CampaignDraft[]) {
    this.listLoad.replace({manager, ambassador: []}, !manager.length);
  }
  private readonly listLoad = new DataLoad<{manager: CampaignDraft[]; ambassador: AmbassadorCampaignSummary[]}>();
  readonly campaignList = this.listLoad.state;
  deletingId: string | null = null;
  hidingId:   string | null = null;

  private readonly welcome = inject(CampaignsWelcomeService);

  readonly GridIcon = LayoutGrid;
  readonly TrashIcon  = Trash2;
  readonly EyeIcon    = Eye;
  readonly EyeOffIcon = EyeOff;
  readonly UsersIcon  = Users;
  readonly EditIcon   = Pencil;
  readonly LinkIcon   = Link;
  readonly SparklesIcon = Sparkles;

  confirmModal: { id: string; title: string; type: 'delete-draft' | 'hide-campaign' } | null = null;

  // Card redesign 2026-08-05 — the card is a gateway into the Campaign
  // Dashboard (root of all business actions on a campaign, see
  // docs/CAMPAIGN_MANAGEMENT_DASHBOARD_SPEC.md), not a panel of 5 competing
  // buttons. Whole card + a primary button both lead to Dashboard; the "AI
  // analyze" action is deliberately NOT in the "⋯" menu — it already lives
  // in the Builder topbar, adding a 3rd home for the same feature would be
  // duplication, not relocation.
  openMenuId: string | null = null;

  manageCampaign(id: string): void {
    this.router.navigate(['/campaigns', id, 'dashboard']);
  }

  toggleMenu(event: Event, id: string): void {
    event.stopPropagation();
    this.openMenuId = this.openMenuId === id ? null : id;
  }

  closeMenu(): void {
    this.openMenuId = null;
  }

  get ambassadorCampaigns(): AmbassadorCampaignSummary[] { return this.campaignList().value?.ambassador ?? []; }

  private router         = inject(Router);
  private campaignApi    = inject(CampaignApiService);
  private ambassadorSvc  = inject(AmbassadorService);
  private loader         = inject(AppLoaderService);
  private currentContext = inject(CurrentContextService);
  protected currentEntity = inject(CurrentEntityService);

  // AI Visibility Gate — hidden/greyed unless a Platform Admin has granted
  // this entity access (see entities.ai_features_enabled, migration 041).
  get aiEnabled(): boolean {
    return !!this.currentEntity.currentEntity()?.ai_features_enabled;
  }

  constructor() {
    effect(() => {
      const active = this.currentContext.active();
      untracked(() => this.loadCampaigns(active));
    });
    effect(() => {
      const empty = this.showWelcome;
      this.welcome.visible.set(empty);
      if (empty) untracked(() => void this.router.navigateByUrl(CAMPAIGN_ENTRY, {replaceUrl:true}));
    }, {allowSignalWrites:true});
  }

  retryCampaigns(): void { this.loadCampaigns(this.currentContext.active()); }

  private campaignScope(active = this.currentContext.active()): string {
    return JSON.stringify([active?.role, active?.context?.id, localStorage.getItem('token')]);
  }

  private loadCampaigns(active: ReturnType<CurrentContextService['active']>): void {
    const role = active?.role;
    const entityId = role === 'entity-manager' ? active?.context?.id : undefined;
    const scope = this.campaignScope(active);
    this.listLoad.load(scope, () => role === 'ambassador'
      ? this.ambassadorSvc.getMyCampaigns(true).pipe(map(ambassador => ({manager: [], ambassador})))
      : this.campaignApi.list(entityId).pipe(map(manager => ({manager, ambassador: []}))),
    value => !value.manager.length && !value.ambassador.length);
    this.loader.hide();
  }

  get isAmbassadorMode(): boolean {
    return this.currentContext.active()?.role === 'ambassador';
  }

  get isAmbassador(): boolean {
    return this.isAmbassadorMode;
  }

  private ambassadorCampaignIds(): Set<string> {
    const group = this.currentContext.roles().find(g => g.role === 'ambassador');
    return new Set(group?.contexts.map(c => c.id) ?? []);
  }

  private hasEntityManagerRole(): boolean {
    return this.currentContext.roles().some(g => g.role === 'entity-manager');
  }

  ngOnInit(): void {}

  ngOnDestroy(): void { this.welcome.visible.set(false); }

  resumeDraft(visible: CampaignDraft[]): { id: string } | null {
    const campaigns = this.campaigns;
    const id = campaigns[0]?.id;
    if (!id || campaigns.some(c => c.status !== 'draft') || visible.some(c => c.id === id)) return null;
    return { id };
  }

  get showWelcome(): boolean {
    return this.campaignList().phase === 'empty' && !this.isAmbassadorMode;
  }

  get entityAwaitingApproval(): boolean {
    return ['draft', 'pending_review', 'changes_requested'].includes(this.currentEntity.currentEntity()?.status);
  }

  // Minimal donation pages have no Hero image/video at all — showing the
  // same gray Hero placeholder as a full campaign implies a missing photo
  // that was never asked for. The card shows the entity's own logo instead.
  isMinimal(c: any): boolean {
    return c?.layout?.pageFormat === 'minimal';
  }

  // Same precedence MinimalDonationPageComponent's own logoUrl() uses — a
  // campaign-specific logo override wins over the entity's own logo when
  // set. Using entityLogo alone here showed the fallback icon even when
  // the donation page itself was already showing a real logo (a
  // campaignLogoUrl the card never checked).
  minimalLogoFor(c: any): string | null {
    return c?.campaignLogoUrl || c?.entityLogo || null;
  }

  // Video-hero campaigns have no coverImageUrl — fall back to the YouTube
  // thumbnail so the card isn't blank.
  cardCoverUrl(c: any): string | null {
    const studio = c.layout?.simpleStudio;
    if (studio) {
      const image = studio.content?.hero?.image;
      if (typeof image !== 'string' || !image) return null;
      const url = this.media.resolve(image);
      return url && !this.failedCovers.has(url) ? url : null;
    }
    if (c.coverImageUrl) return c.coverImageUrl;
    if (!c.videoUrl) return null;
    const patterns = [/youtube\.com\/watch\?v=([^&]+)/, /youtu\.be\/([^?]+)/, /youtube\.com\/embed\/([^?]+)/];
    for (const p of patterns) {
      const m = c.videoUrl.match(p);
      if (m) return `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg`;
    }
    return null;
  }

  openDeleteModal(event: Event, id: string, title: string): void {
    event.stopPropagation();
    this.confirmModal = { id, title: title || 'ללא כותרת', type: 'delete-draft' };
  }

  openHideModal(event: Event, c: any): void {
    event.stopPropagation();
    this.confirmModal = { id: c.id, title: c.title || 'ללא כותרת', type: 'hide-campaign' };
  }

  closeModal(): void {
    this.confirmModal = null;
  }

  confirmAction(): void {
    if (!this.confirmModal) return;
    const { id, type } = this.confirmModal;
    this.confirmModal = null;

    if (type === 'delete-draft') {
      this.deletingId = id;
      this.campaignApi.delete(id).subscribe({
        next: () => {
          this.campaigns  = this.campaigns.filter(c => c.id !== id);
          this.deletingId = null;
        },
        error: () => { this.deletingId = null; },
      });
    } else {
      this.hidingId = id;
      this.campaignApi.setVisibility(id, true).subscribe({
        next: () => {
          const c = this.campaigns.find(x => x.id === id);
          if (c) c.isHidden = true;
          this.hidingId = null;
        },
        error: () => { this.hidingId = null; },
      });
    }
  }

  unhide(event: Event, c: any): void {
    event.stopPropagation();
    this.hidingId = c.id;
    this.campaignApi.setVisibility(c.id, false).subscribe({
      next: () => {
        c.isHidden  = false;
        this.hidingId = null;
      },
      error: () => { this.hidingId = null; },
    });
  }

  createCampaign(special = false): void {
    const active = this.currentContext.active();
    const campaignOrganization = active?.role === 'entity-manager' ? active.context?.id : undefined;
    void this.router.navigateByUrl(creationIntent(special),
      {state:{campaignOrganization}});
  }

  createCampaignWithAi(): void {
    this.router.navigate(['/campaigns/create/ai']);
  }

  openAmbassadorStudio(id: string): void {
    this.router.navigate(['/campaigns', id, 'ambassador-studio']);
  }

  editCampaign(id: string): void {
    if (!this.hasEntityManagerRole() && this.ambassadorCampaignIds().has(id)) {
      this.router.navigate(['/campaigns', id, 'ambassador-studio']);
    } else {
      this.router.navigate(campaignEditPath(id));
    }
  }

  async copyCampaignLink(campaign: CampaignDraft): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.publisher.url(campaign));
      this.toasts.show('success', 'הקישור לקמפיין הועתק');
    } catch {
      this.toasts.show('error', 'לא ניתן להעתיק את הקישור לקמפיין');
    }
  }

  openReports(id: string): void {
    this.router.navigate(['/reports'], { queryParams: { campaignId: id } });
  }

  viewMyAmbassadorPage(c: AmbassadorCampaignSummary): void {
    if (c.ambassadorSlug) {
      this.router.navigate(['/campaigns', c.slug, c.ambassadorSlug]);
    } else {
      this.router.navigate(['/campaigns', c.slug, 'view']);
    }
  }

  viewAmbassadors(id: string): void {
    this.router.navigate(['/campaigns', id, 'ambassadors']);
  }

  statusLabel(status: string): string {
    const labels: Record<string, string> = {
      draft:     'טיוטה',
      published: 'פורסם',
      paused:    'מושהה',
      ended:     'הסתיים',
    };
    return labels[status] ?? status;
  }

  fundingLabel(type: string): string {
    return FUNDING_TYPE_LABELS[type as keyof typeof FUNDING_TYPE_LABELS] ?? type;
  }

  progressPercent(campaign: any): number {
    if (!campaign.targetAmount) return 0;
    return Math.round(((campaign.currentAmount ?? 0) / campaign.targetAmount) * 100);
  }

  daysRemaining(endDate: string): number {
    if (!endDate) return 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = new Date(endDate).getTime() - today.getTime();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }

  fmtDate(iso: string): string {
    const d = new Date(iso);
    return `${String(d.getDate()).padStart(2,'0')}.${String(d.getMonth()+1).padStart(2,'0')}.${d.getFullYear()}`;
  }

  advisingId: string | null = null;
  advisorCampaignTitle = '';
  advisorResult: { summary: string; strengths: string[]; tasks: { topic: string; severity: string; explanation: string; task: string }[] } | null = null;
  advisorError = '';

  analyzeCampaign(event: Event, c: any): void {
    event.stopPropagation();
    if (this.advisingId) return;
    this.advisingId = c.id;
    this.advisorCampaignTitle = c.title || 'ללא כותרת';
    this.advisorError = '';
    this.advisorResult = null;
    this.campaignApi.advise(c.id).subscribe({
      next: (result) => { this.advisorResult = result; this.advisingId = null; },
      error: (err) => { this.advisorError = err.error?.error || 'שגיאה בקבלת המלצות'; this.advisingId = null; },
    });
  }

  closeAdvisor(): void {
    this.advisorResult = null;
    this.advisorError = '';
  }
}
