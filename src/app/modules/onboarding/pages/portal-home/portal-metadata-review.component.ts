import { CategorySelectorComponent } from '../../../../shared/ui/category-picker/category-selector.component';
import { CategoryLabelComponent } from '../../../../shared/ui/category-picker/category-label.component';
import { HistoricalCatalogCache } from '../../../platform/pages/platform-campaigns-page/historical-catalog-cache.service';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../../core/services/auth.service';
import { CAMPAIGN_CATEGORY_CATALOG } from '../../../../shared/config/campaign-categories';
import { campaignDisplayText } from '../../../../shared/utils/campaign-display-text';
import { PlatformService } from '../../../platform/services/platform.service';

type Field = 'organizer'|'category'|'location'|'manager';
type Decision = 'approve'|'reject';
interface Proposal { value:string; evidence:string; sourceLocation:string; confidence:string; reason:string; canonicalId?:string; }
interface ReviewField { field:Field; current:string|null; locked:boolean; prior:{decision:Decision}|null; proposal:Proposal|null; }
interface ReviewRow { id:string; title:string; revision:number; sourceHash:string|null; analyzed:boolean; fields:ReviewField[]; }
interface ReviewResult { draftRevision:number; runtimeAnalysis:boolean; rows:ReviewRow[]; }

@Component({
  host: { 'class': 'admin-mobile-optin' },
  standalone:true,
  imports:[CategorySelectorComponent, CategoryLabelComponent, FormsModule,RouterLink],
  templateUrl:'./portal-metadata-review.component.html',
  styleUrls: ['./portal-metadata-review.component.css', '../../../platform/styles/admin-mobile.css', '../../../platform/styles/admin-mobile-foundation.css'],
})
export class PortalMetadataReviewComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(HistoricalCatalogCache);
  private readonly auth = inject(AuthService);
  private readonly platform = inject(PlatformService);
  private readonly destroy = inject(DestroyRef);
  private readonly endpoint = '/api/local/historical-campaigns';
  readonly categories = CAMPAIGN_CATEGORY_CATALOG;
  readonly labels = {organizer:'עמותה',category:'קטגוריה',location:'מיקום',manager:'מנהל קמפיין'};
  readonly confidence:Record<string,string> = {high:'ודאות גבוהה',medium:'ודאות בינונית',low:'ודאות נמוכה'};
  readonly display = campaignDisplayText;
  readonly marked = new Set<string>();
  readonly lookup = new Set<string>();
  readonly organizations:Record<string,{id:string;display_name:string}[]> = {};
  readonly choice:Record<string,string> = {};
  data?:ReviewResult;
  busy=false;
  status='';
  error='';
  private headers() { return {Authorization:'Bearer '+(this.auth.getToken() ?? '')}; }

  ngOnInit():void { this.load(); }
  load():void {
    this.busy=true;
    this.error='';
    this.http.get<ReviewResult>(this.endpoint+'/portal?review=1',{headers:this.headers()})
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:data=>{this.data=data;this.marked.clear();this.busy=false;},
        error:()=>{this.error='טעינת הצעות הסקירה נכשלה.';this.busy=false;},
      });
  }
  key(row:ReviewRow,field:ReviewField):string {return row.id+':'+field.field;}
  label(field:Field,value:string):string {
    return field==='category' ? this.categories.find(item=>item.id===value)?.label ?? value : campaignDisplayText(value);
  }
  findOrganizations(row:ReviewRow,field:ReviewField):void {
    const key=this.key(row,field);
    if(!field.proposal || this.lookup.has(key))return;
    this.lookup.add(key);
    this.platform.getOrganizations({search:field.proposal.value,limit:25})
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:response=>{this.organizations[key]=response.organizations ?? [];this.lookup.delete(key);},
        error:()=>{this.lookup.delete(key);this.error='לא ניתן לקרוא את מאגר העמותות.';},
      });
  }
  submit(decision:Decision, keys=[...this.marked]):void {
    if(this.busy||!this.data)return;
    const selected=new Set(keys);
    const items=this.data.rows.flatMap(row=>row.fields.filter(field=>selected.has(this.key(row,field)))
      .map(field=>({id:row.id,revision:row.revision,sourceHash:row.sourceHash,field:field.field,
        decision,canonicalId:this.choice[this.key(row,field)] || undefined})));
    if(!items.length)return;
    if(decision==='approve'&&items.some(item=>item.field==='organizer'&&!item.canonicalId)){
      this.error='יש לבחור רשומת עמותה קיימת לכל הצעת ארגון מסומנת.';return;
    }
    this.busy=true;this.error='';this.status='';
    this.http.patch<ReviewResult>(this.endpoint,{metadataReview:{draftRevision:this.data.draftRevision,items}},
      {headers:this.headers()}).pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:data=>{this.cache.invalidateCatalogue();this.data=data;this.marked.clear();this.busy=false;this.status='ההחלטות נשמרו בקטלוג.';},
        error:error=>{this.busy=false;this.error=error.status===409?'המקור, הטיוטה או המאפיינים השתנו. טענו מחדש לפני אישור.':
          'השמירה נכשלה. בדקו את הבחירה ואת ההרשאות.';},
      });
  }
}
