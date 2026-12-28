import { Component, EventEmitter, Input, Output, TemplateRef } from '@angular/core';
import { CurrencyPipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HmIconComponent } from '../../../shared/ui/design-system/icon.component';
import { CampaignDraft } from '../services/campaign-studio-state.service';
import { FundraisingMeterComponent } from '../shared/components/fundraising-meter.component';
import { acceptedMarks, PaymentMarkComponent } from '../shared/payment-marks.component';
import { gadiVisibility } from './gadi-identity';
import { visibleStudioAmbassadorCount } from '../utils/ambassador-count';
import { campaignCategoryId, sharedCategoryName } from '../../../shared/config/shared-category-catalog';
import { Area, GadiDesign, storyManager, heroImage } from './gadi-template';

@Component({
  selector:'ham-gadi-opening',
  standalone:true,
  imports:[NgTemplateOutlet, CurrencyPipe, DecimalPipe, HmIconComponent, PaymentMarkComponent, FundraisingMeterComponent],
  template:`
    @if (shown('hero')) {
      <section class="photo" (click)="select.emit('hero')">
        @if (image; as cover) {<img class="cover" [src]="cover" alt="">}
        <div class="wrap">
          @if (hero.showOrgLogo && hero.orgLogo) {
            <div class="seal" [class.round]="config.logoStyle==='round'" [class.clear]="config.logoStyle==='clear'"
              [style.border-radius.%]="config.logoRadius" [style.opacity]="config.logoOpacity / 100"
              [style.align-self]="config.logoPosition === 'center' ? 'center' : config.logoPosition === 'left' ? 'flex-end' : 'flex-start'">
              <img [src]="hero.orgLogo" alt="לוגו הקמפיין"
                [style.width.%]="config.logoSize ?? 70" [style.height.%]="config.logoSize ?? 77">
            </div>
          }
          @if (hero.showText !== false && (!mobile || hero.showTextMobile !== false)) {
            <h1>{{draft.title}}</h1>
            @if(hero.subtitle){<p>{{hero.subtitle}}</p>}
          }
          <div class="facts">
            @if(shown('campaignInfo') && info.showLocation && info.location){<span><app-icon name="map-pin"/>{{info.location}}</span>}
            @if (shown('campaignInfo') && info.showCategory !== false && category) {<span>{{category}}</span>}
            @if (ambassadorCount) {<span><app-icon name="users"/>{{ambassadorCount | number}} שגרירים</span>}
            @if(shown('stats') && stats.showDonors && draft.supportersCount != null){
              @if (shown('donors')) {
                <button (click)="$event.stopPropagation();donors.emit()"><app-icon name="users"/>{{draft.supportersCount | number}} תומכים</button>
              } @else {
                <span><app-icon name="users"/>{{draft.supportersCount | number}} תומכים</span>
              }
            }
            @if (shown('stats') && stats.showDays && draft.campaignLifecycle !== 'ongoing' && draft.endDate) {
              <span><app-icon name="calendar"/>עד {{draft.endDate.split('-').reverse().join('.')}}</span>
            }
          </div>
        </div>
      </section>
    }
    @if ((draft.entityName && draft.showEntityName) || showManager || marks.length) {
      <section class="wrap trust">
        <div class="organization">
          @if(draft.showEntityName && draft.entityName){<span><app-icon name="building"/>גוף מגייס <strong>{{draft.entityName}}</strong></span>}
          @if (showManager) {
            <div class="manager" (click)="select.emit('hero')">
              @if (manager.photo && failedPhoto !== manager.photo) {
                <img [src]="manager.photo" alt="" (error)="failedPhoto=manager.photo">
              } @else {<span aria-hidden="true">{{initials}}</span>}
              <div><strong>{{manager.manager}}</strong><small>{{manager.role.trim() || 'מנהל הקמפיין'}}</small></div>
            </div>
          }
        </div>
        <div class="marks">@for(mark of marks;track mark.method){<ham-payment-mark [method]="mark.method"/>}</div>
      </section>
    }
    <div class="wrap mvp-tools"><ng-container [ngTemplateOutlet]="tools" /></div>
    @if (shown('stats')) {
      <section class="wrap fund" (click)="select.emit('campaign')">
        <app-fundraising-meter [raised]="draft.currentAmount ?? 0" [goal]="draft.targetAmount"
          [animated]="config.animate" [replay]="replay" [presentation]="meter"/>
        <ng-template #meter let-m>
          <div class="row">
            @if(stats.showRaised !== false){<strong [attr.aria-label]="draft.currentAmount ?? 0"><bdi>{{m.displayed() | currency:'ILS':'symbol':'1.0-2'}}</bdi></strong>}
            @if(stats.showGoal !== false && draft.targetAmount>0){<span>מתוך יעד של <bdi>{{draft.targetAmount | currency:'ILS':'symbol':'1.0-2'}}</bdi></span>}
            @if(showMeter){<b><bdi>{{m.percent | number:'1.0-2'}}%</bdi></b>}
          </div>
          @if(showMeter){
            <div class="track" role="progressbar" aria-label="התקדמות בגיוס" [attr.aria-valuenow]="m.finalFill" [attr.aria-valuetext]="m.finalPercent + '%'">
              <div [style.width.%]="m.fill"></div>
            </div>
          }
          @if (showMeter) {
            <div class="meta">
              <span>{{(draft.currentAmount ?? 0) >= draft.targetAmount ? 'היעד הושג' : 'נותרו ' + ((draft.targetAmount - (draft.currentAmount ?? 0)) | currency:'ILS':'symbol':'1.0-2') + ' ליעד'}}</span>
              @if (stats.showDays && draft.endDate && draft.campaignLifecycle !== 'ongoing') {<span>סיום הגיוס {{draft.endDate.split('-').reverse().join('.')}}</span>}
            </div>
          }
        </ng-template>
      </section>
    }
`,
  styleUrl:'./gadi-opening.component.css'
})
export class GadiOpeningComponent {
  @Input({ required:true }) draft!: CampaignDraft;
  @Input({ required:true }) config!: GadiDesign;
  @Input() mobile = false;
  @Input() replay = 0;
  @Output() select = new EventEmitter<Area>();
  @Output() donors = new EventEmitter<void>();
  get doc() { return this.draft.layout.simpleStudio! as Record<string,any>; }
  @Input() tools: TemplateRef<unknown> | null = null;
  @Input() personal = false;
  failedPhoto = '';
  get image() { return heroImage(this.draft); }
  get category() { return sharedCategoryName(campaignCategoryId(this.draft.category) || ''); }
  get manager() { return storyManager(this.info); }
  get showManager() { return this.shown('campaignInfo') && this.info.showManager && !!this.manager.manager.trim(); }
  get initials() { return this.manager.manager.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join(''); }
  get ambassadorCount() {
    return !this.personal && visibleStudioAmbassadorCount(this.draft.ambassadorCount,
      this.shown('ambassadors'), this.doc['management']?.modules?.ambassadors);
  }
  get hero() { return this.doc['content'].hero; }
  get stats() { return this.doc['content'].stats; }
  get info() { return this.doc['content'].campaignInfo; }
  get marks() { return acceptedMarks(this.draft,0,'ILS',false); }
  get showMeter() { return gadiVisibility(this.draft).progress && this.draft.targetAmount > 0; }
  shown(key: string) {
    return this.doc['visible']?.[key] !== false && this.doc['deviceVisibility']?.[key] !== (this.mobile?'desktop':'mobile');
  }
}
