import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { CATEGORY_CATALOG, campaignCategoryId, categoryLabelOverride } from '../../../../shared/config/shared-category-catalog';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { PortalActivityService } from './portal-activity.service';
import { PortalCampaignCardComponent, isCurrentPortalCampaign } from './portal-campaign-card.component';
import { defaultPortalSettings, portalAccent, PortalSettingsService } from './portal-settings.service';
import { DiscoverCampaign } from '../../../campaigns/services/campaign-api.service';

@Component({
  standalone:true, imports:[RouterLink,FormsModule,HmIconComponent,PortalCampaignCardComponent],
  templateUrl:'./portal-info.component.html',
  styles:[`
    :host{display:block}.crumb{font-size:13px;color:#697181;padding-block:12px}h1{font-size:32px;margin:0}h2{font-size:23px;margin:18px 0 8px}
    h3,p{margin:0}p{color:#697181}header{margin-block-end:18px}a{color:inherit}
    .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
    .tile,details{border:1px solid #e4e7eb;border-radius:12px;padding:14px;background:#f8f9fb;overflow-wrap:anywhere}
    .tile{display:flex;align-items:center;gap:10px;text-decoration:none}.tile img{width:42px;height:42px;object-fit:contain}
    details{margin-block:8px}summary{font-weight:600;cursor:pointer}details p{margin-block-start:8px}
    .actions,.filters{display:flex;flex-wrap:wrap;gap:8px;margin-block:16px}
    input,select,.actions a{border:1px solid #e4e7eb;border-radius:8px;padding:8px 12px;max-width:100%;font:inherit;background:white;box-sizing:border-box}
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
  readonly categories = CATEGORY_CATALOG;
  readonly labelOverride = categoryLabelOverride;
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
