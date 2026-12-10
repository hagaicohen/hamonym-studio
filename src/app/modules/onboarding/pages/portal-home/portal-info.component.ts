import { CategorySelectorComponent } from '../../../../shared/ui/category-picker/category-selector.component';
﻿import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { CATEGORY_CATALOG, campaignCategoryId } from '../../../../shared/config/shared-category-catalog';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { PortalActivityService } from './portal-activity.service';
import { PortalCampaignCardComponent, isCurrentPortalCampaign } from './portal-campaign-card.component';
import { defaultPortalSettings, portalAccent, PortalSettingsService } from './portal-settings.service';
import { DiscoverCampaign } from '../../../campaigns/services/campaign-api.service';

@Component({
  standalone:true, imports:[CategorySelectorComponent,RouterLink,FormsModule,HmIconComponent,PortalCampaignCardComponent],
  templateUrl:'./portal-info.component.html',
  styles:[`
    :host{display:block}.crumb{font-size:13px;color:#697181;padding-block:12px}h1{font-size:32px;margin:0}h2{font-size:23px;margin:18px 0 8px}
    h3,p{margin:0}p{color:#697181}header{margin-block-end:18px}a{color:inherit}
    .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
    .tile,details{border:1px solid #e4e7eb;border-radius:12px;padding:14px;background:#f8f9fb;overflow-wrap:anywhere}
    .tile{display:flex;align-items:center;gap:10px;text-decoration:none}.tile img{width:42px;height:42px;object-fit:contain}
    details{margin-block:8px}summary{font-weight:600;cursor:pointer}details p{margin-block-start:8px}
    .actions{display:flex;flex-wrap:wrap;gap:8px;margin-block:16px}
    .actions a{border:1px solid #e4e7eb;border-radius:8px;padding:8px 12px;max-width:100%;font:inherit;background:white;box-sizing:border-box}
    .organization-filters {
      --hm-control-height:36px; --hm-control-radius:7px;
      --hm-control-padding-block:0px; --hm-compact-control-padding-inline:10px;
      display:flex; justify-content:flex-start; align-items:center; gap:8px; margin-block:20px 16px;
    }
    .organization-filter { position:relative; min-inline-size:0; }
    .organization-search { inline-size:260px; }
    .organization-category {
      inline-size:180px;
      --hm-category-control-border:var(--hm-control-border);
      --hm-category-control-focus:var(--hm-control-focus);
      --hm-category-control-radius:var(--hm-control-radius);
      --hm-category-control-font-size:var(--hm-control-font-size);
      --hm-category-control-padding:0 var(--hm-compact-control-padding-inline);
      --hm-category-control-line-height:1.125;
    }
    .organization-search input { inline-size:100%; box-sizing:border-box; }
    .organization-search input { padding-inline:34px 10px; }
    .organization-search app-icon {
      position:absolute; inset-block-start:50%; transform:translateY(-50%);
      display:inline-flex; color:var(--hm-control-muted); pointer-events:none;
    }
    .organization-search app-icon { inset-inline-start:10px; }
    @media(max-width:520px) {
      .organization-filters { --hm-control-font-size:12px; --hm-compact-control-padding-inline:8px;
        display:grid; grid-template-columns:minmax(0,1.3fr) minmax(0,1fr); margin-block:16px; }
      .organization-filter { inline-size:100%; }
      .organization-category { --hm-category-popup-start:auto; --hm-category-popup-end:0; }
    }
    @media(max-width:320px) { .organization-filters { grid-template-columns:minmax(0,1fr); } }
    .actions a{text-decoration:none}.actions .primary{background:#5239ba;color:white}
    @media(max-width:900px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:560px){.grid{grid-template-columns:minmax(0,1fr)}h1{font-size:26px}}
  `],
})
export class PortalInfoComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PortalActivityService);
  readonly page = this.route.snapshot.data['portalPage'];
  readonly params = toSignal(this.route.queryParamMap);
  readonly title = this.page === 'organizations' ? 'עמותות וארגונים' : this.page === 'how-it-works' ? 'איך זה עובד' : 'מידע ותמיכה';
  readonly categories = CATEGORY_CATALOG.map(({id, campaign, entityLabel}) => ({
    id, label:campaign?.label ?? entityLabel ?? id, sub:campaign?.sub,
  }));
  private readonly settings = toSignal(inject(PortalSettingsService).publicSettings().pipe(
    catchError(() => of(defaultPortalSettings())),
  ), {initialValue:defaultPortalSettings()});
  readonly rows = toSignal(this.page === 'organizations' ? this.activity.discover().pipe(
    map(result=>result.campaigns), catchError(()=>of(null)),
  ) : of([]));
  search = '';
  category = '';

  get organization() { return this.params()?.get('organization') ?? ''; }
  get organizationCampaigns() {
    return (this.rows() ?? []).filter(row => row.entity_name === this.organization && isCurrentPortalCampaign(row));
  }
  color(campaign: DiscoverCampaign) {
    return portalAccent(this.settings(),campaignCategoryId(campaign.category),campaign.id);
  }

  get organizations() {
    const query = this.search.trim().toLocaleLowerCase('he');
    const rows = (this.rows() ?? []).filter(row=>row.entity_name &&
      row.entity_name.toLocaleLowerCase('he').includes(query) &&
      (!this.category || campaignCategoryId(row.category) === this.category));
    return Array.from(new Map(rows.map(row=>[row.entity_name,row])).values());
  }
}
