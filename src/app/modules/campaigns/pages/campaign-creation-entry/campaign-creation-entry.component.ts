import { Location } from '@angular/common';
import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, timeout } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LucideAngularModule, Pencil, Target, ArrowUpRight } from 'lucide-angular';
import { AuthService } from '../../../../core/services/auth.service';
import { CurrentContextService } from '../../../../core/services/current-context.service';
import { CurrentEntityService } from '../../../../core/services/current-entity.service';
import { EntitiesService } from '../../../../core/services/entities.service';
import { campaignCreatePath } from '../../campaign-editor-route';
import { CAMPAIGN_ENTRY, CAMPAIGN_INTENT, creationIntent, canPrepareCampaign, decideCreation, Decision, Membership } from './creation-flow';

@Component({
  standalone:true,
  imports:[RouterLink, LucideAngularModule],
  templateUrl:'./campaign-creation-entry.component.html',
  styleUrl:'./campaign-creation-entry.component.css',
})
export class CampaignCreationEntryComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly entities = inject(EntitiesService);
  private readonly context = inject(CurrentContextService);
  private readonly current = inject(CurrentEntityService);
  private readonly destroy = inject(DestroyRef);
  private readonly location = inject(Location);
  readonly icons = [Pencil, Target, ArrowUpRight];
  stage: Decision['kind'] | 'landing' | 'error' = 'landing';
  options: Membership[] = [];
  selected = '';
  busy = false;
  private destroyed = false;
  private preferred?: string;
  private special = this.route.snapshot.queryParamMap.get('kind') === 'special';

  beginSpecial() {
    this.special = true;
    return this.begin();
  }

  ngOnInit(): void {
    this.destroy.onDestroy(() => this.destroyed = true);
    if (this.route.snapshot.queryParamMap.get('intent') !== CAMPAIGN_INTENT) return;
    const state = this.location.getState() as {campaignOrganization?:unknown} | null;
    if (typeof state?.campaignOrganization === 'string') this.preferred = state.campaignOrganization;
    void this.begin();
  }

  name(org: Membership) { return org.display_name || org.legal_name || 'ארגון ללא שם'; }

  back() {
    this.preferred = undefined;
    this.special = false;
    this.stage = 'landing';
    void this.router.navigateByUrl(CAMPAIGN_ENTRY, {replaceUrl:true});
  }

  private async go(url: string, replaceUrl = false) {
    if (!await this.router.navigateByUrl(url, {replaceUrl})) this.stage = 'error';
  }

  async begin(preferred = this.preferred) {
    if (this.busy) return;
    this.busy = true;
    this.preferred = preferred;
    const session = this.auth.getToken();
    try {
      if (!session) {
        await this.go(this.router.serializeUrl(this.router.createUrlTree(['/login'], {
          queryParams:{returnUrl: creationIntent(this.special)},
        })));
        return;
      }
      const result = await firstValueFrom(this.entities.getMyEntities().pipe(
        timeout(15000), takeUntilDestroyed(this.destroy),
      ));
      if (session !== this.auth.getToken() || !Array.isArray(result?.entities)) throw new Error();
      const decision = decideCreation(result.entities, preferred);
      if (decision.kind !== 'open') {
        this.stage = decision.kind;
        this.options = decision.options;
        this.selected = this.options.length === 1 ? this.options[0].id : '';
        return;
      }
      const org = decision.organization;
      this.context.addEntityContext(org);
      const entity = await firstValueFrom(this.current.selectEntity(org.id).pipe(
        timeout(15000), takeUntilDestroyed(this.destroy),
      ));
      if (session !== this.auth.getToken() || entity.id !== org.id || !canPrepareCampaign(entity.status)) {
        this.stage = 'blocked';
        this.options = [];
        return;
      }
      await this.go(this.router.serializeUrl(this.router.createUrlTree(this.special ? campaignCreatePath('simple-studio') : campaignCreatePath())), true);
    } catch (error: any) {
      if (this.destroyed) return;
      this.options = [];
      if (error?.status === 401 && this.auth.getToken() === session) {
        this.auth.expireSession(session);
        await this.go(this.router.serializeUrl(this.router.createUrlTree(['/login'], {
          queryParams:{returnUrl: creationIntent(this.special)},
        })));
      } else {
        this.stage = error?.status === 403 ? 'blocked' : 'error';
      }
    } finally {
      this.busy = false;
    }
  }

  async register() {
    if (this.busy || (this.stage !== 'join' && this.stage !== 'resume')) return;
    const draft = this.stage === 'resume' ? this.options.find(row => row.id === this.selected) : null;
    if (this.stage === 'resume' && !draft) return;
    this.busy = true;
    try {
      await this.go(this.router.serializeUrl(this.router.createUrlTree(['/organization-registration'], {
        queryParams:{intent:CAMPAIGN_INTENT, draft:draft?.id},
      })));
    } catch { this.stage = 'error'; }
    finally { this.busy = false; }
  }
}
