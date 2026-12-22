import { Component, Input, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CampaignStateService } from '../core/campaign-state.service';
import { MediaStoreService } from '../media/media-store.service';
import { ManagerProfileDrawerComponent } from './manager-profile-drawer.component';
import { CAMPAIGN_MANAGERS, emptyContact, MANAGER_SESSION, ManagerChoice, Selection } from './manager-session';

@Component({
  standalone:true, selector:'ham-manager-card', imports:[ManagerProfileDrawerComponent],
  template:`
    @let d=current;
    <section aria-label="מנהל הקמפיין">
      <div class="summary">
        @if (d.photo) { <img [src]="media.resolve(d.photo)" alt=""> }
        @else { <span class="avatar" aria-hidden="true">{{d.manager.slice(0,1) || '–'}}</span> }
        <div class="person">
          <strong>{{d.manager || 'טרם נבחר מנהל'}}</strong>
          @if (d.manager) { <small>{{member?'חבר הארגון':'מנהל שהוגדר לקמפיין'}}</small> }
          @if (d.role) { <span>{{d.role}}</span> }
          @if (d.email) { <bdi>{{d.email}}</bdi> }
          @if (d.phone) { <bdi>{{d.phone}}</bdi> }
        </div>
        @if (d.manager) { <small class="badge">✓ נבחר</small> }
      </div>
      @if (session) {
        <div class="actions">
          <button type="button" (click)="drawer.open(d,true,false)">{{d.manager?'החלפת מנהל':'בחירת מנהל'}}</button>
          @if (d.manager) { <button type="button" (click)="drawer.open(d,member,true)">עריכת פרטים</button> }
        </div>
        <ham-manager-profile-drawer #drawer [members]="members()" [listError]="listError()" (chosen)="choose($event)" />
      }
    </section>
  `,
  styles:[`
    section {padding:14px 0;border-block-end:1px solid #dce5df;color:#254d40}
    .summary,.actions {display:flex;align-items:center;gap:10px}
    .person {display:grid;min-width:0;flex:1;overflow-wrap:anywhere;gap:3px}
    .person small {color:#536b62}
    .avatar,img {width:48px;height:48px;border-radius:50%;object-fit:cover;display:grid;place-items:center;background:#e9f3ed;font-weight:700}
    .badge {border-radius:20px;padding:4px 8px;background:#e9f3ed;color:#236e61;white-space:nowrap}
    .actions {flex-wrap:wrap;margin-top:12px}
    button {background:white;border:1px solid #cadad4;padding:8px;border-radius:8px;color:#236e61;cursor:pointer;font:inherit;min-height:40px;flex:1}
    button:hover {background:#edf5f0}
  `]
})
export class ManagerCardComponent {
  @Input() inWizard=false;
  readonly session=inject(MANAGER_SESSION,{optional:true});
  readonly media=inject(MediaStoreService);
  readonly members=signal<ManagerChoice[]>([]);
  readonly listError=signal(false);
  private readonly state=inject(CampaignStateService);
  constructor() {
    inject(CAMPAIGN_MANAGERS,{optional:true})?.pipe(takeUntilDestroyed()).subscribe({
      next:r=>this.members.set(r.managers.map(m=>({id:String(m.id),name:m.name}))),
      error:()=>this.listError.set(true)
    });
  }
  get member() {
    return ['account','member'].includes(this.state.current['management']?.managerSource);
  }
  get current():Selection {
    const doc=this.state.current, mg=doc['management'], info=doc['content'].campaignInfo;
    const stored=this.session?.details(mg.managerRevision);
    return {...emptyContact(),memberId:mg.managerSource==='account'?this.session?.accountId ?? null:null,
      ...stored,manager:info.manager || '',role:info.role || '',photo:info.photo || ''};
  }
  choose(choice:Selection) {
    this.state.change(()=>this.session?.select(this.state.current,choice),!this.inWizard);
  }
}
