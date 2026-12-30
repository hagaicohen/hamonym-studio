import { Component, EventEmitter, Input, Output, TemplateRef } from '@angular/core';
import { CurrencyPipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HmIconComponent } from '../../../shared/ui/design-system/icon.component';
import type { Ambassador } from '../services/ambassador.service';
import { CampaignDraft } from '../services/campaign-studio-state.service';
import { FundraisingMeterComponent } from '../shared/components/fundraising-meter.component';
import { acceptedMarks, PaymentMarkComponent } from '../shared/payment-marks.component';
import { gadiVisibility } from './gadi-identity';
import { visibleStudioAmbassadorCount } from '../utils/ambassador-count';
import { campaignCategoryId, sharedCategoryName } from '../../../shared/config/shared-category-catalog';
import { Area, GadiDesign, heroImage, heroSettings } from './gadi-template';

@Component({
  selector:'ham-gadi-opening',
  standalone:true,
  imports:[NgTemplateOutlet, CurrencyPipe, DecimalPipe, HmIconComponent, PaymentMarkComponent, FundraisingMeterComponent],
  template:`
    @if (shown('hero')) {
      @let placement = layoutSettings;
      <section class="photo" [attr.data-height]="placement.heroHeight" [style.--focus]="placement.focus+'%'" [style.--shade]="config.shade/100"
        [style.--align]="placement.heroAlign==='center'?'center':placement.heroAlign==='left'?'flex-end':'flex-start'"
        [style.text-align]="placement.heroText || placement.heroAlign || 'right'" (click)="select.emit('hero')">
        @if (image; as cover) {<img class="cover" [src]="cover" alt="">}
        <div class="wrap">
          @if (hero.showOrgLogo && hero.orgLogo) {
            <div class="seal" [style.width.px]="placement.frameSize" [class.round]="config.logoStyle==='round'" [class.clear]="config.logoStyle==='clear'"
              [style.border-radius.%]="config.logoRadius" [style.opacity]="config.logoOpacity / 100"
              [style.align-self]="placement.logoPosition === 'center' ? 'center' : placement.logoPosition === 'left' ? 'flex-end' : 'flex-start'">
              <img [src]="hero.orgLogo" alt="לוגו הקמפיין"
                [style.width.%]="placement.logoSize ?? 70" [style.height.%]="placement.logoSize ?? 77">
            </div>
          }
          @if (hero.showText !== false && (!mobile || hero.showTextMobile !== false)) {
            <div class="headlines"><h1>{{draft.title}}</h1>
            @if(hero.subtitle){<p>{{hero.subtitle}}</p>}</div>
          }
          <div class="facts">
            @if(shown('campaignInfo') && info.showLocation && info.location){<span><app-icon name="map-pin"/>{{info.location}}</span>}
            @if (shown('campaignInfo') && info.showCategory !== false && category) {<span><app-icon name="sprout"/>{{category}}</span>}
            @if (ambassadorCount) {<span><app-icon name="user"/>{{ambassadorCount | number}} שגרירים</span>}
            @if(shown('stats') && stats.showDonors && donorsTotal != null){
              @if (shown('donors')) {
                <button (click)="$event.stopPropagation();donors.emit()"><app-icon name="users"/>{{donorsTotal | number}} תורמים</button>
              } @else {
                <span><app-icon name="users"/>{{donorsTotal | number}} תורמים</span>
              }
            }
            @if (shown('stats') && stats.showDays && draft.campaignLifecycle !== 'ongoing' && draft.endDate) {
              <span><app-icon name="calendar"/>עד {{draft.endDate.split('-').reverse().join('.')}}</span>
            }
          </div>
        </div>
      </section>
    }
    <section class="wrap trust">
      @if((draft.showEntityName && draft.entityName) || config.section46){
        <div class="organization">
          @if(draft.showEntityName && draft.entityName){<span><app-icon name="building"/>גוף מגייס <strong>{{draft.entityName}}</strong></span>}
          @if(config.section46){<span class="tax"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L21 6V11Q21 18 12 22Q3 18 3 11V6ZM8 12L11 15L16 9"/></svg>אישור לפי סעיף 46</span>}
        </div>
      }
      @let available = marks;
      @if(available.length){
        <div class="marks" role="group" aria-label="אמצעי תשלום">
          @for(mark of available;track mark.method){
            @if(mobile){
              <ham-payment-mark [attr.data-method]="mark.method" [method]="mark.method"/>
            }@else{
              @switch(mark.method){
                @case('card'){<img class="credit-card" src="/mvp-studio/payment-marks/credit-card.svg" alt="כרטיס אשראי">}
                @case('bit'){<span class="bit" dir="ltr" aria-label="ביט">bit</span>}
                @case('apple_pay'){<img src="/mvp-studio/payment-marks/apple-pay.svg" alt="Apple Pay">}
                @case('google_pay'){<img src="/mvp-studio/payment-marks/google-pay.svg" alt="Google Pay">}
              }
            }
          }
        </div>
      }
      <div class="mvp-tools"><ng-container [ngTemplateOutlet]="tools" /></div>
    </section>
    @if (shown('stats')) {
      <section class="wrap fund" (click)="select.emit('campaign')">
        <app-fundraising-meter [raised]="raised" [goal]="goal"
          [startOnLoad]="!!stats.archiveMetrics" [progressSnapshot]="stats.progressSnapshot"
          [animationKey]="meterKey" [entryOnly]="true" [animated]="config.animate" [replay]="replay" [presentation]="meter"/>
        <ng-template #meter let-m>
          <div class="row">
            @if(stats.showRaised !== false){<strong [attr.aria-label]="raised"><bdi>{{m.displayed() | currency:'ILS':'symbol':'1.0-2'}}</bdi></strong>}
            @if(stats.showGoal !== false && goal>0){<span>מתוך יעד של <bdi>{{goal | currency:'ILS':'symbol':'1.0-2'}}</bdi></span>}
            @if(showMeter){<b><bdi>{{m.percent | number:'1.0-2'}}%</bdi></b>}
          </div>
          @if(showMeter){
            <div class="track" role="progressbar" aria-label="התקדמות בגיוס" [attr.aria-valuenow]="m.finalFill" [attr.aria-valuetext]="m.finalPercent + '%'">
              <div [style.width.%]="m.fill"></div>
            </div>
          }
          @if (showMeter && !stats.archiveMetrics) {
            <div class="meta">
              <span>{{(raised) >= goal ? 'היעד הושג' : 'נותרו ' + ((goal - (raised)) | currency:'ILS':'symbol':'1.0-2') + ' ליעד'}}</span>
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
  @Input() ambassador: Ambassador|null=null;
  get personal(){return !!this.ambassador;}
  get raised(){return this.ambassador ? this.ambassador.raisedTotal : this.draft.currentAmount ?? 0;}
  get goal(){return this.ambassador ? this.ambassador.goalAmount ?? 0 : this.draft.targetAmount;}
  get donorsTotal(){return this.ambassador ? this.ambassador.donorCount : this.draft.supportersCount;}
  get meterKey(){return 'mvp:'+this.draft.id+':'+(this.ambassador?.id??'campaign');}

  get layoutSettings() { return heroSettings(this.config,this.mobile); }
  get image() { return heroImage(this.draft); }
  get category() { return sharedCategoryName(campaignCategoryId(this.draft.category) || ''); }
  get ambassadorCount() {
    return !this.personal && visibleStudioAmbassadorCount(this.draft.ambassadorCount,
      this.shown('ambassadors'), this.doc['management']?.modules?.ambassadors);
  }
  get hero() { return this.doc['content'].hero; }
  get stats() { return this.doc['content'].stats; }
  get info() { return this.doc['content'].campaignInfo; }
  private readonly desktopOrder = {card:0,bit:1,apple_pay:2,google_pay:3};
  get marks() {
    const available=acceptedMarks(this.draft,0,'ILS',false);
    return this.mobile ? available : available.sort((a,b)=>this.desktopOrder[a.method]-this.desktopOrder[b.method]);
  }
  get showMeter() { return gadiVisibility(this.draft).progress && this.goal > 0; }
  shown(key: string) {
    return this.doc['visible']?.[key] !== false && this.doc['deviceVisibility']?.[key] !== (this.mobile?'desktop':'mobile');
  }
}
