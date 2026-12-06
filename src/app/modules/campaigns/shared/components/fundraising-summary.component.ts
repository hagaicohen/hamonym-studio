import {HmIconComponent} from '../../../../shared/ui/design-system/icon.component';
import {campaignLang} from '../../../../core/i18n/content-language';
import {elementColor} from '../../utils/element-color';
import {Component,Input,OnChanges,SimpleChanges} from '@angular/core';
import {CommonModule} from '@angular/common';
import {HmMoneyPipe} from '../../../../core/i18n/money';
import {HmPublicTextPipe} from '../../../../core/i18n/content-language';
import {HmTextRoleDirective} from '../../studio/preview/text-role.directive';
import {CampaignProgressComponent} from './campaign-progress.component';
import {FundraisingSummaryConfig,ProgressConfig} from '../../utils/campaign-composition';
@Component({selector:'app-fundraising-summary',standalone:true,imports:[CommonModule,HmMoneyPipe,HmPublicTextPipe,HmTextRoleDirective,CampaignProgressComponent,HmIconComponent],template:
`<section class="fundraising-summary" [attr.data-summary-preset]="config.preset||'classic'" [style.text-align]="config.align||'center'" [class.minimal]="config.preset==='minimal'">
<h2 *ngIf="config.showHeading!==false" [style.order]="order('heading')" [hmTextRole]="config.styles?.heading" [style.color]="color('heading')" [attr.data-summary-part]="editing?'heading':null" [attr.data-inline-edit]="editing?'blocks#'+blockId+'.data.summary.heading':null">{{config.heading||('studio.summary.defaultHeading'|hmPublic)}}</h2>
<strong *ngIf="config.showAmount!==false" class="raised" [style.order]="order('amount')" [hmTextRole]="config.styles?.amount" [style.color]="color('amount')" [attr.data-summary-part]="editing?'amount':null" [attr.aria-label]="raised|hmMoney"><span aria-hidden="true">{{displayRaised|hmMoney}}</span></strong>
<p *ngIf="config.showTarget!==false&&target>0" class="target" [style.order]="order('target')" [hmTextRole]="config.styles?.target" [style.color]="color('target')" [attr.data-summary-part]="editing?'target':null"><span [attr.data-inline-edit]="editing?'blocks#'+blockId+'.data.summary.targetLabel':null">{{config.targetLabel||('studio.summary.defaultTarget'|hmPublic)}}</span> {{target|hmMoney}}</p>
<app-campaign-progress [class.summary-track-hidden]="config.showTrack===false" [attr.aria-hidden]="config.showTrack===false?'true':null" [style.order]="order('track')" [attr.data-summary-part]="editing?'track':null" [percent]="percent" [config]="progress" [editing]="editing" [replay]="replay" (animationFrame)="frame=$event"/>
<p *ngIf="ambassadorCount !== undefined" class="target summary-ambassadors"><app-icon name="flag" /> {{ambassadorCount | number}} {{'publicPage.campaignPreview.stat.ambassadors' | hmPublic}}</p>
</section>`,styles:[`:host{display:block;min-inline-size:0}.fundraising-summary{position:relative;display:flex;flex-direction:column;gap:10px;padding:24px 20px;min-inline-size:0;box-sizing:border-box}.fundraising-summary h2{margin:0;font-size:16px;font-weight:500;color:#64748b}.raised{font-size:clamp(28px,5vw,48px);line-height:1.2;font-weight:700;overflow-wrap:anywhere;letter-spacing:-.02em}.target{margin:0;color:#64748b;font-size:15px}.fundraising-summary app-campaign-progress{display:block;width:100%;margin-top:8px}.summary-track-hidden{position:absolute!important;inline-size:1px!important;block-size:1px!important;overflow:hidden;clip-path:inset(50%);top:0;left:0;margin:0!important}.summary-ambassadors{order:100}.summary-ambassadors app-icon{vertical-align:middle}.minimal{padding:12px;gap:5px}.minimal .raised{font-size:26px}.minimal h2,.minimal .target{font-size:13px}.minimal app-campaign-progress{margin-top:0}@media(max-width:600px){.fundraising-summary{padding:18px 12px}.raised{font-size:32px}.target{font-size:13px}}`]})
export class FundraisingSummaryComponent implements OnChanges{
 @Input() ambassadorCount?: number;
 @Input()config:FundraisingSummaryConfig={};@Input()raised=0;@Input()target=0;@Input()percent:number|null=null;@Input()editing=false;@Input()blockId='';@Input()replayToken=0;
 private readonly lang=campaignLang();color(part:'heading'|'amount'|'target'){return elementColor(this.config.styles?.[part],this.lang());}
 progress:ProgressConfig={};replay=0;frame=1;
 get displayRaised(){return this.config.animateAmount?this.raised*this.frame:this.raised;}
 order(part:'heading'|'amount'|'target'|'track'){const order=this.config.order??['heading','amount','target','track'];const index=order.indexOf(part);return index<0?99:index;}
 ngOnChanges(changes:SimpleChanges){const c=this.config,animated=c.preset==='animated';const runTrack=c.animateTrack??animated;this.progress={fill:c.fill,track:c.track,height:c.height??(c.preset==='minimal'?6:14),radius:c.radius??20,percentPosition:'hidden',animate:runTrack||!!c.animateAmount||!!c.animatePercent,animateFill:runTrack,countPercent:!!c.animatePercent,duration:c.duration??1800,easing:c.easing??'ease-out',textStyle:c.styles?.percent,badge:(c.showBadge??animated)?{size:c.badgeSize,background:c.badgeColor,color:c.badgeTextColor,border:c.badgeBorder,shadow:c.badgeShadow}:undefined};if(changes['raised']?.firstChange&&c.animateAmount&&!(typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches))this.frame=0;if(changes['replayToken']&&!changes['replayToken'].firstChange){this.frame=0;this.replay++;}if(c.reanimate&&changes['raised']&&!changes['raised'].firstChange&&changes['raised'].previousValue!==this.raised)this.replay++;}
}
