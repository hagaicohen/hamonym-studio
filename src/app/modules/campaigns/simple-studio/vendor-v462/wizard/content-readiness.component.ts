import { Component, EventEmitter, Output, computed, inject } from '@angular/core';
import { CampaignStateService } from '../core/campaign-state.service';
import { WizardService } from './wizard.service';
import type { WizardCheck } from './wizard.types';

const names = ['פרטי הקמפיין','מדיה','סיפור הקמפיין','תרומות','מנהל ולוח זמנים'];

export function readinessGroups(checks: WizardCheck[]) {
  return names.map((name, step) => {
    const items = checks.filter(c => c.step === step);
    const missing = items.filter(c => !c.ok && !c.optional).length;
    return {name,step,items,missing};
  }).filter(g => g.items.length);
}

@Component({
  standalone:true, selector:'ham-content-readiness',
  template:`
    @if (summary(); as s) {
      <div class="summary">
        <strong>{{s.percent}}%</strong>
        <span>{{s.count}} מתוך {{s.groups.length}} תחומים הושלמו</span>
        <progress [value]="s.count" [max]="s.groups.length" aria-label="מוכנות התוכן"></progress>
      </div>
      @for (group of s.groups; track group.step) {
        <section>
          <button type="button" class="group" [attr.aria-expanded]="expanded(group.step,group.missing)"
                  (click)="toggle(group.step,group.missing)">
            <span class="mark" [class.waiting]="group.missing" aria-hidden="true">{{group.missing?'!':'✓'}}</span>
            <strong>{{group.name}}</strong>
            <span class="status" [class.waiting]="group.missing">
              {{!group.missing ? 'הושלם' : group.missing===1 ? 'חסר פרט אחד' : 'חסרים '+group.missing+' פרטים'}}
            </span>
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m4 7 6 6 6-6"/></svg>
          </button>
          @if (expanded(group.step,group.missing)) {
            @for (item of group.items; track item.label) {
              <div class="item">
                <span>{{item.label}}
                  @if (!item.ok && item.reason) { <small [class.invalid]="item.invalid">{{item.reason}}</small> }
                </span>
                @if (item.optional) { <small>לא נדרש</small> }
                @else {
                  <button type="button" class="edit" [class.waiting]="!item.ok" [class.invalid]="!item.ok && item.invalid"
                     [attr.aria-label]="'עריכת '+item.label" (click)="edit.emit(item)">
                    {{item.ok?'הוגדר':item.invalid?'לתיקון ←':'להשלמה ←'}}
                  </button>
                }
              </div>
            }
          }
        </section>
      }
    } @else { <p role="status">טוענים את תוכן הקמפיין…</p> }
  `,
  styles:[`
    :host{display:block;direction:rtl;color:#223f36;font-size:14px;container-type:inline-size}
    .summary,.group,.item{display:flex;align-items:center;gap:10px}
    .summary{flex-wrap:wrap;padding:4px 0 16px}
    .summary strong{font-size:26px;color:#236e61}
    progress{flex:1;height:7px;min-width:65px;width:100%;accent-color:#236e61}
    section{border-top:1px solid #dce5df}
    button{color:inherit;background:none;border:0;cursor:pointer;font:inherit;text-align:right}
    button:focus-visible{outline:2px solid #236e61;outline-offset:-2px}
    button:hover{background:#f4f8f6}
    .group{width:100%;padding:12px 2px;min-height:50px}
    .group strong{flex:1}
    .mark{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#e8f5ef;font-weight:700;color:#216e55}
    .status,.edit{font-size:13px;color:#216e55}
    .waiting{color:#885009}
    .mark.waiting{background:#fff2d9}
    .invalid{color:#ac3229}
    .item{justify-content:space-between;padding:2px 6px 2px 0;line-height:1.5}
    .edit{padding:8px 4px;white-space:nowrap}
    small{display:block;font-size:12px;color:#62746e}
    svg{width:17px;fill:none;stroke:currentColor;stroke-width:1.7;flex:none}
    [aria-expanded=true] svg{transform:rotate(180deg)}
    @container(max-width:325px){.group{gap:5px;font-size:13px}.status{font-size:12px}}
  `]
})
export class ContentReadinessComponent {
  @Output() edit = new EventEmitter<WizardCheck>();
  private readonly wizard=inject(WizardService);
  private readonly state=inject(CampaignStateService);
  private readonly opened=new Map<number,boolean>();
  readonly summary=computed(()=>{
    this.state.revision();
    this.wizard.previewToken();
    if (!this.state.peek() || !this.wizard.context) return null;
    const groups=readinessGroups(this.wizard.contentChecks());
    const count=groups.filter(g=>!g.missing).length;
    return {groups,count,percent:Math.round(100*count/groups.length)};
  });
  expanded(step:number, missing:number) { return this.opened.get(step) ?? missing>0; }
  toggle(step:number, missing:number) { this.opened.set(step,!this.expanded(step,missing)); }
}
