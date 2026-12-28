import { Component, ElementRef, ViewChild, signal, HostListener, inject, OnInit, OnDestroy } from '@angular/core';
import { canPrepareCampaign } from '../pages/campaign-creation-entry/creation-flow';
import { CampaignDateComponent } from './campaign-date.component';
import { GuidedRewardComponent } from './guided-reward.component';
import { Location } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { PlatformFooterComponent } from '../../../shared/ui/platform-footer.component';
import { AccountMenuComponent } from '../../../shared/components/account-menu/account-menu.component';
import { CampaignStoryEditorComponent } from './campaign-story-editor.component';
import { RichTextEditorComponent } from '../../../shared/ui/rich-text-editor/rich-text-editor.component';
import { hasLegacyStorySections } from '../simple-studio/vendor-v462/story-builder/story-sections';
import { storyBlocksAfterEdit, type StoryBlock } from './gadi-story';
import { HmIconComponent } from '../../../shared/ui/design-system/icon.component';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { CurrentContextService } from '../../../core/services/current-context.service';
import { EntitiesService } from '../../../core/services/entities.service';
import { UploadService } from '../../../core/services/upload.service';
import { Ambassador, AmbassadorService } from '../services/ambassador.service';
import { CampaignApiService } from '../services/campaign-api.service';
import { CampaignDraft, CampaignStudioStateService } from '../services/campaign-studio-state.service';
import { SimpleStudioPublicPageComponent } from '../simple-studio/simple-studio-public-page.component';
import { CampaignPublicationService } from '../services/campaign-publication.service';
import type { PublicationCheck } from '../simple-studio/vendor-v462/management/pages/publication-checks.component';
import { CategorySelectorComponent } from '../../../shared/ui/category-picker/category-selector.component';
import { campaignCategoryId } from '../../../shared/config/shared-category-catalog';
import { MoneyInputDirective } from '../../../shared/directives/money-input.directive';
import { MAX_SUGGESTED_AMOUNTS } from '../utils/amount-buttons';
import { readableCampaignUrl } from '../simple-studio/vendor-v462/management/pages/publication-checks.component';
import { availableSlugFormat, enteredSlug, englishSlug, generatedSlug, hebrewSlug, validCampaignSlug } from './gadi-slug';
import { Area, GadiDesign, HeroSettings, heroSettings, deviceChange, alignments, bodies, canEditGadi, colors, gadiDesign, headings, heroImage, logoSizeLimit, newGadiDraft, storyManager, withDesign } from './gadi-template';

@Component({
  standalone: true,
  imports: [PlatformFooterComponent, CampaignDateComponent, GuidedRewardComponent, FormsModule, CategorySelectorComponent, MoneyInputDirective, RouterLink, HmIconComponent, SimpleStudioPublicPageComponent, AccountMenuComponent, CampaignStoryEditorComponent, RichTextEditorComponent],
  providers: [CampaignStudioStateService, CampaignApiService],
  templateUrl: './mvp-studio.component.html',
  styleUrl: './mvp-studio.component.css',
})
export class MvpStudioComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly api = inject(CampaignApiService);
  private readonly state = inject(CampaignStudioStateService);
  private readonly context = inject(CurrentContextService);
  private readonly entities = inject(EntitiesService);
  private readonly auth = inject(AuthService);
  private readonly uploads = inject(UploadService);
  private readonly publisher = inject(CampaignPublicationService);
  private slugTimer?: ReturnType<typeof setTimeout>;
  private slugRequest = 0;
  private base!: CampaignDraft;
  private destroyed = false;
  private observer?: ResizeObserver;
  readonly space = signal({width: 0, height: 0});
  zoom: number | null = null;
  @ViewChild('canvas') set canvas(ref: ElementRef<HTMLElement> | undefined) {
    this.observer?.disconnect();
    if (!ref) return;
    this.observer = new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect;
      this.space.set({width,height});
    });
    this.observer.observe(ref.nativeElement);
  }
  get width() { return this.device === 'mobile' ? 390 : 1440; }
  get scale() {
    return this.zoom ?? Math.min(1,Math.max(180,this.space().width - (this.device==='mobile'?12:4))/this.width);
  }
  get height() { return Math.round(Math.max(250,this.space().height - (this.device==='mobile'?12:35))/this.scale); }
  get percent() { return Math.round(this.scale * 100); }
  resize(step:number) { this.zoom = Math.min(1.5, Math.max(.15,(this.percent + step)/100)); }

  draft?: CampaignDraft;
  config!: GadiDesign;
  readonly groups: [Area,string,string,string][] = [
    ['details','פרטים','פרטי הקמפיין','מה מגייסים, מי הגוף המגייס ואיך מגיעים לקמפיין.'],
    ['hero','HERO ומיתוג','תמונת פתיחה ומיתוג','ערכו את התוכן ואת המראה באותו מקום.'],
    ['campaign','גיוס','הגדרות הגיוס','יעד, תקופה וסכומים שיוצעו לתורמים.'],
    ['story','סיפור','סיפור הקמפיין','הסבירו את המטרה שלכם. שלבו תוכן ומדיה.'],
    ['rewards','תשורות','תשורות לתורמים','אפשר להוסיף תשורות או להמשיך בלעדיהן.'],
    ['community','שגרירים','שגרירות וקידום','הגדירו הצטרפות וצפו בדף שגריר אישי.'],
    ['review','בדיקה ופרסום','בדיקה ופרסום','אפשר לחזור לכל שלב. הפרסום מותנה במוכנות.']
  ];
  get step() { return this.groups.findIndex(group=>group[0]===this.area); }
  go(area:Area) {
    if(this.publishing || (area==='review' && this.busy))return;
    this.liveUrl='';
    this.reviewError='';
    if(this.area===area && !this.donor && area!=='review')return;
    this.donor=false;
    this.area = area==='faq'?'story':area==='theme'?'hero':area;
    this.checks=null;
    if (area==='review') void this.review();
  }
  private readonly ambassadors=inject(AmbassadorService);
  ambassador:Ambassador|null=null;
  people:Ambassador[]=[];
  loadingPeople=false;
  peopleError=false;
  async previewPerson(){
    const d=this.draft;
    if (!d?.id || this.loadingPeople) return;
    this.loadingPeople=true;
    this.peopleError=false;
    try {
      const rows=await firstValueFrom(this.ambassadors.list(d.id));
      if (!this.destroyed && this.draft?.id===d.id) {
        this.people=rows.filter(a=>a.status==='active' && a.campaignId===d.id && a.slug);
        this.ambassador=this.people[0] ?? null;
        if (!this.ambassador) this.message='אין שגריר פעיל לתצוגה בקמפיין הזה.';
      }
    } catch { this.peopleError=true;this.message='טעינת השגרירים נכשלה. אפשר לנסות שוב.'; }
    finally {this.loadingPeople=false;}
  }
  get showJoin() { return (this.draft!.layout.simpleStudio!['management'] as any).modules.ambassadors.showJoin!==false; }
  get joinEnabled() { return (this.draft!.layout.simpleStudio!['management'] as any).modules.ambassadors.enabled!==false; }
  setJoin(enabled:boolean,visibilityOnly=false) {
    this.edit({});
    const doc=this.draft!.layout.simpleStudio!;
    const management=doc['management'] as any;
    doc['management']={...management,modules:{...management.modules,ambassadors:{...management.modules.ambassadors,...(visibilityOnly?{showJoin:enabled}:{enabled})}}};
    if(!visibilityOnly && !enabled)this.ambassador=null;
  }
  restoreAmounts(){
    const defaults=this.state.draft;
    for(const {key} of this.amountGroups) this.amountInputs[key]=[...defaults[key]];
    this.edit({suggestedAmounts:[...defaults.suggestedAmounts],monthlyAmounts:[...defaults.monthlyAmounts]});
  }
  updatesOpen=false;
  updateId='';
  addUpdate(){
    this.updateId=crypto.randomUUID();
    this.edit({updates:[{id:this.updateId,title:'',description:'',date:new Date().toLocaleDateString('sv-SE'),
      mediaType:'none',mediaUrl:'',linkUrl:'',linkLabel:'',status:'draft'},...this.draft!.updates]});
  }
  changeUpdate(id:string,fields:Partial<CampaignDraft['updates'][number]>){
    this.edit({updates:this.draft!.updates.map(row=>row.id===id?{...row,...fields}:row)});
  }
  removeUpdate(id:string){
    if(confirm('להסיר את העדכון?'))this.edit({updates:this.draft!.updates.filter(row=>row.id!==id)});
  }
  rewardIndex:number|null=null;
  claims:ReadonlyMap<string,number>=new Map();
  inventoryReady=true;
  private inventoryRequest=0;
  applyReward(row:CampaignDraft['offerings'][number]){
    const d=this.draft!;
    const rows=this.rewardIndex===-1?[...d.offerings,row]:d.offerings.map(o=>o.id===row.id?row:o);
    this.edit({offerings:rows,offeringsEnabled:!d.offerings.length||d.offeringsEnabled});
    this.rewardIndex=null;
  }
  moveReward(index:number,delta:number){
    const rows=[...this.draft!.offerings];
    rows.splice(index+delta,0,...rows.splice(index,1));
    this.edit({offerings:rows});
  }
  remaining(row:CampaignDraft['offerings'][number]){
    return row.stock==null?'ללא הגבלה':!this.inventoryReady?'מלאי לא זמין':
      row.stock>(this.claims.get(row.id)??0)?'נותרו '+(row.stock-(this.claims.get(row.id)??0)):'אזל המלאי';
  }
  removeReward(index:number){
    if(confirm('להסיר את התשורה מהקמפיין?')) this.edit({offerings:this.draft!.offerings.filter((_,i)=>i!==index)});
  }
  @ViewChild(RichTextEditorComponent) private rich?: RichTextEditorComponent;
  private selection?: {from:number;to:number;id?:string};
  advanced=false;
  writeIntro(html:string){
    const first=this.intro;
    if(first) this.updateBlock(first,html);
    else if(html) this.addBlock('text',html);
  }
  openStory(){
    const selection=this.rich?.editor?.state.selection;
    this.selection=selection && {from:selection.from,to:selection.to,id:this.intro?.id};
    this.advanced=true;
  }
  closeStory(){
    this.advanced=false;
    const selection=this.selection;
    requestAnimationFrame(()=>{
      const editor=this.rich?.editor;
      if(!editor || editor.isDestroyed || !selection || selection.id!==this.intro?.id)return;
      const end=editor.state.doc.content.size;
      editor.commands.setTextSelection({from:Math.min(selection.from,end),to:Math.min(selection.to,end)});
      editor.commands.focus(undefined,{scrollIntoView:false});
    });
  }
  readonly legacyStory = hasLegacyStorySections;
  get intro(){return this.blocks.find(block=>block.type==='text');}
  get placement() { return heroSettings(this.config,this.device==='mobile'); }
  adjust(change:Partial<HeroSettings>) { this.theme(deviceChange(this.config,this.device==='mobile',change)); }
  readonly positions = [
    ['heroAlign','מיקום גוש הכותרות'],['heroText','יישור הטקסט'],['logoPosition','מיקום הלוגו']
  ] as const;
  setPosition(key:'heroAlign'|'heroText'|'logoPosition',value:'right'|'center'|'left'){this.adjust({[key]:value});}
  resetHero(){
    const position=this.device==='mobile'?'center':'right';
    this.theme({...deviceChange(this.config,this.device==='mobile',{heroText:position,heroAlign:position,logoPosition:position,
      frameSize:undefined,logoSize:68,focus:50,heroHeight:'regular'}),logoOpacity:100,logoStyle:'round',logoRadius:50});
  }
  readonly heroPositions = ['right','center','left'] as const;
  readonly heights = {low:'נמוכה',regular:'רגילה',high:'גבוהה'} as const;
  readonly heightKeys = ['low','regular','high'] as const;
  readonly alignments = alignments;
  readonly logoSizeLimit = logoSizeLimit;
  readonly labels = { right:'ימין', left:'שמאל', justify:'שני הצדדים', center:'מרכז' };
  readonly headings = headings;
  readonly bodies = bodies;
  readonly palette = [['accent','צבע הדגשות'],['cta','כפתור תרומה'],['ink','צבע טקסט']] as const;
  readonly screens = ['desktop','mobile'] as const;
  readonly displayUrl = readableCampaignUrl;
  readonly heroImage = heroImage;
  readonly categoryId = campaignCategoryId;
  readonly amountGroups = [
    {key:'suggestedAmounts', title:'סכומים חד־פעמיים', limit:MAX_SUGGESTED_AMOUNTS},
    {key:'monthlyAmounts', title:'סכומים חודשיים', limit:6}
  ] as const;
  amountInputs: Record<'monthlyAmounts'|'suggestedAmounts', (number|null)[]> = {suggestedAmounts:[], monthlyAmounts:[]};
  goalInput: number | null = null;
  readonly exposure = [['showRaised','סכום שגויס'],['showGoal','יעד הגיוס'],['showProgress','מד התקדמות'],
    ['showDonors','מספר התורמים'],['showDays','תאריך סיום הגיוס']] as const;
  slugState: 'idle'|'checking'|'available'|'taken'|'invalid'|'error' = 'idle';
  copied = false;
  publishing = false;
  checkingEntity=false;
  reviewError='';
  liveUrl='';
  publishedChanges=false;
  get completedChecks(){
    return this.checks?.filter(item=>item.id!=='entity'||(!this.checkingEntity && !this.entityUnavailable)).length??0;
  }
  entityUnavailable=false;
  checks: PublicationCheck[] | null = null;
  area: Area = 'details';
  device: 'desktop'|'mobile' = 'desktop';
  donor = false;
  replay = 0;
  dirty = false;
  busy = false;
  message = 'טוען קמפיין…';

  async ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    try {
      if (id) {
        const {campaign} = await firstValueFrom(this.api.getForStudio(id));
        if (campaign.id !== id || !canEditGadi(campaign)) {
          this.message = 'הקמפיין אינו זמין לעריכת MVP.';
          return;
        }
        this.load(campaign);
        if (this.route.snapshot.queryParamMap.has('publish') && campaign.status === 'draft') this.go('review');
      } else {
        const active = this.context.active();
        if (active?.role !== 'entity-manager' || !active.context?.id) {
          this.message = 'יש לבחור ארגון ליצירת קמפיין';
          return;
        }
        const entityId = active.context.id;
        const org = await firstValueFrom(this.entities.getEntityById(entityId));
        const selected = this.context.active();
        if (this.destroyed || selected?.role !== 'entity-manager' || selected.context?.id !== entityId ||
            org.id !== entityId || !canPrepareCampaign(org.status)) {
          this.message = 'יש לבחור ארגון מורשה ליצירת קמפיין.';
          return;
        }
        const user = this.auth.currentUser();
        const managerName = this.state.draft.managerName || user?.full_name || '';
        this.load(newGadiDraft({ ...this.state.draft, entityId, entityName: org.display_name || org.legal_name,
          entityLogo: org.logo_url, managerName }, this.state.draft.managerName ? null : user?.picture));
      }
    } catch { this.message = 'טעינת הקמפיין נכשלה. יש לרענן את הדף.'; }
  }

  private load(draft: CampaignDraft) {
    // Only the saved baseline needs isolation from the original builder's in-place edits.
    this.base = {...draft,layout:structuredClone(draft.layout)};
    this.draft = draft;
    const request=++this.inventoryRequest;
    this.inventoryReady=!draft.id || !draft.offerings.length;
    if(this.inventoryReady)this.claims=new Map();
    if(!this.inventoryReady && draft.entityId && draft.id){
      this.api.getRewardClaims(draft.entityId,draft.id).subscribe({
        next:claims=>{if(!this.destroyed && request===this.inventoryRequest){this.claims=claims;this.inventoryReady=true;}},
        error:()=>{if(!this.destroyed && request===this.inventoryRequest)this.message='טעינת המלאי נכשלה. יש לרענן לפני עריכת תשורה.';}
      });
    }
    this.badStart=this.badEnd='';
    this.checks=null;
    this.goalInput = draft.targetAmount ?? 0;
    for (const {key} of this.amountGroups) this.amountInputs[key] = (draft[key] ?? []).map(Number);
    this.config = gadiDesign(draft)!;
    this.dirty = false;
    clearTimeout(this.slugTimer);
    this.slugRequest++;
    this.copied = false;
    this.slugState = 'idle';
    this.message = draft.publishedAt ? 'הקמפיין שמור' : draft.id ? 'טיוטה שמורה' : 'טיוטה חדשה';
  }

  get content() { return this.draft!.layout.simpleStudio!['content'] as Record<string, any>; }
  get managerProfile() { return storyManager(this.content['campaignInfo']); }

  editManager(change: Partial<ReturnType<typeof storyManager>>) {
    const management = this.draft!.layout.simpleStudio!['management'] as {managerRevision?: string};
    const profile = { ...this.managerProfile, ...change };
    this.edit({}, {campaignInfo: management?.managerRevision || this.content['campaignInfo']?.storyManager
      ? { storyManager: profile } : profile});
  }

  get story() { return this.content['story']; }
  get blocks(): StoryBlock[] { return this.story.blocks ?? []; }

  edit(fields: Partial<CampaignDraft>, parts: Record<string,object> = {}) {
    const d = this.draft!;
    const content = { ...this.content };
    for (const [key, value] of Object.entries(parts)) content[key] = { ...content[key], ...value };
    this.draft = { ...d, ...fields, layout: { ...d.layout, simpleStudio: { ...d.layout.simpleStudio, content } } };
    this.pendingVerification=null;
    this.dirty = true;
    this.message = 'יש שינויים שלא נשמרו';
  }

  theme(fields: Partial<GadiDesign>) {
    this.draft = withDesign(this.draft!, { ...this.config, ...fields });
    this.config = gadiDesign(this.draft)!;
    this.pendingVerification=null;
    this.dirty = true;
    this.message = 'יש שינויים שלא נשמרו';
  }
  resetTheme() { this.theme({ ...colors, storyHeading:'Karantina', heading:'Karantina', body:'Rubik' }); }
  setOption(key: keyof GadiDesign, value: string) {
    this.theme({[key]:value,...(key==='mobile' && {mobileStoryCentered:value==='center'})});
  }
  badStart='';
  badEnd='';
  get days(){
    const d=this.draft;
    if(!d?.startDate || !d.endDate || d.campaignLifecycle==='ongoing')return null;
    // Calendar days, including the opening and closing dates.
    return 1+(Date.parse(d.endDate.slice(0,10))-Date.parse(d.startDate.slice(0,10)))/86400000;
  }
  get invalidDates(){return this.badStart || this.badEnd || (this.days!==null && this.days<1);}
  setEnd(value: string) {
    this.edit({endDate:value, campaignLifecycle:value ? 'one-time' : 'ongoing'}, {campaignInfo:{endAt:value}});
    this.markNoEnd(!value);
  }
  setOngoing(ongoing: boolean) {
    this.badEnd='';
    this.edit({campaignLifecycle: ongoing ? 'ongoing' : 'one-time', ...(ongoing && {endDate:''})},
      ongoing ? {campaignInfo:{endAt:''}} : {});
    this.markNoEnd(ongoing);
  }
  private markNoEnd(noEndDate: boolean) {
    const doc = this.draft!.layout.simpleStudio!;
    const management = doc['management'] as Record<string,any>;
    doc['management'] = {...management, entryWizard:{...management['entryWizard'], noEndDate}};
  }
  get stats() { return this.content['stats'] as Record<string, unknown>; }
  setStat(key: string, shown: boolean) { this.edit({}, {stats:{[key]:shown}}); }

  get slugLocked() { return !!this.base?.publishedAt; }
  get slugValue() {
    return !this.slugLocked && generatedSlug(this.base?.slug) && this.base.slug === this.draft?.slug ? '' : this.draft?.slug ?? '';
  }
  get addressSaved() { return !!this.base?.id && !!this.slugValue && this.base.slug === this.draft?.slug; }
  get fullUrl() { return this.draft && this.slugValue && (this.addressSaved || availableSlugFormat(this.slugValue)) ? this.publisher.url(this.draft) : ''; }
  get suggestions() {
    const title = this.draft?.title ?? '';
    const english = this.draft?.contentI18n?.en?.values?.['title']?.trim() ?? '';
    const hasEnglish = /[A-Za-z]/.test(english) && !/[א-ת]/.test(english);
    const latin = englishSlug(hasEnglish ? english : title);
    const label = hasEnglish || !/[א-ת]/.test(title) ? 'מהכותרת באנגלית' : 'תעתיק באותיות לטיניות';
    const options = [[label, latin]];
    if (/[א-ת]/.test(title)) options.unshift(['הצעה בעברית', hebrewSlug(title)]);
    return options.filter(([,slug]) => validCampaignSlug(slug));
  }
  setSlug(value: string) {
    if (this.slugLocked) return;
    const slug = enteredSlug(value, document.baseURI);
    this.edit({slug: slug || this.base.slug || ''});
    this.copied = false;
    this.slugRequest++;
    clearTimeout(this.slugTimer);
    if (!slug || slug === this.base.slug) { this.slugState = 'idle'; return; }
    if (!availableSlugFormat(slug)) { this.slugState = 'invalid'; return; }
    this.slugState = 'checking';
    this.slugTimer = setTimeout(() => void this.checkSlug(slug), 400);
  }
  private async checkSlug(slug: string): Promise<boolean> {
    const request = ++this.slugRequest;
    try {
      const available = await firstValueFrom(this.api.checkSlugAvailable(slug, this.draft?.id));
      if (request === this.slugRequest && !this.destroyed) this.slugState = available ? 'available' : 'taken';
      return available;
    } catch {
      if (request === this.slugRequest) this.slugState = 'error';
      return false;
    }
  }
  async copyUrl(url=this.fullUrl) {
    if (!this.addressSaved || !url) return;
    try { await navigator.clipboard.writeText(url); this.copied = this.addressSaved && (url === this.fullUrl || url === this.liveUrl); }
    catch { this.message = 'ההעתקה נכשלה. אפשר לסמן את הכתובת ולהעתיק ידנית.'; }
  }

  private readiness(d:CampaignDraft, entity:{status?:string}|null){
    const rows=this.publisher.checks(d,entity)
      .filter(item=>!d.publishedAt || item.id!=='saved')
      .map(item=>{
        if(item.id==='saved' && this.dirty)return {...item,complete:false,detail:'יש לשמור את הטיוטה לפני הפרסום.'};
        if(item.id==='dates' && (this.invalidDates || (d.campaignLifecycle!=='ongoing' && !d.endDate)))
          return {...item,complete:false,detail:'בחרו תאריכים תקינים או קמפיין מתמשך.'};
        return item;
      });
    if(this.config.faq.some(q=>!q.question.trim()||!q.answer.trim()))
      rows.push({id:'faq',label:'שאלות נפוצות',required:true,complete:false,detail:'השלימו או הסירו שאלה חלקית.',action:'settings'});
    if(this.unsavedUpdates)rows.push({id:'updates',label:'עדכוני הקמפיין',required:true,complete:false,
      detail:'השרת עדיין אינו תומך בשמירת עריכות בעדכוני תוכן. אפשר לבטל רק את שינויי העדכונים.',action:'settings'});
    return rows;
  }

  async review() {
    const d=this.draft;
    if(!d || this.busy || this.publishing)return;
    if(this.pendingVerification && !this.dirty){await this.retryConfirmation();return;}
    this.reviewError='';
    this.liveUrl='';
    this.entityUnavailable=false;
    this.checkingEntity=true;
    this.checks=this.readiness(d,null);
    this.busy=true;
    try {
      const entity=await firstValueFrom(this.entities.getEntityById(d.entityId!));
      if(this.destroyed || this.draft!==d || this.area!=='review')return;
      if(entity.id!==d.entityId)throw new Error();
      this.checks=this.readiness(d,entity);
    } catch {
      this.entityUnavailable=true;
      this.reviewError='לא ניתן לאמת את מצב הארגון. נסו לבדוק שוב.';
    } finally {this.checkingEntity=false;this.busy=false;}
  }
  get missing() { return (this.checks ?? []).filter(check => check.required && !check.complete); }
  fix(check: PublicationCheck) {
    if(check.id==='saved'){void this.save();return;}
    if(check.id==='updates'){this.updatesOpen=true;this.go('story');return;}
    if(check.id==='faq')this.updatesOpen=false;
    this.go(check.id==='target'||check.id==='dates'?'campaign':check.id==='hero'?'hero':check.id==='faq'?'story':'details');
  }
  pendingVerification:{id:string;changes:boolean;expected?:string}|null=null;
  async retryConfirmation(){
    if(this.publishing || this.busy || !this.pendingVerification || this.dirty)return;
    this.publishing=true;
    try{await this.confirmPublication();}finally{this.publishing=false;}
  }
  private async confirmPublication(){
    if(!this.pendingVerification)return;
    const {id,changes,expected}=this.pendingVerification;
    this.reviewError='';
    try{
      const {campaign}=await firstValueFrom(this.api.getForStudio(id));
      if(this.destroyed)return;
      if(campaign.id!==id || !canEditGadi(campaign) || campaign.entityId!==this.base.entityId)throw new Error();

      if(changes && (!expected || campaign.updatedAt!==expected)){
        this.reviewError=this.message='גרסת הקמפיין בשרת שונה מהגרסה שנשמרה. יש לטעון מחדש לפני עריכה נוספת.';
        return;
      }
      this.load(campaign);
      if(campaign.status!=='published' || !campaign.publishedAt || !campaign.slug || campaign.isHidden){
        this.reviewError=this.message=campaign.isHidden?'הקמפיין מוסתר ואינו זמין לציבור.':'השרת עדיין לא אישר שהקמפיין באוויר.';
        return;
      }
      const live=await firstValueFrom(this.api.getBySlugPublic(campaign.slug));
      if(this.destroyed)return;
      if(live.id!==id || live.slug!==campaign.slug || live.status!=='published' || live.isHidden ||
         (changes && !live.updatedAt) || (live.updatedAt && live.updatedAt!==campaign.updatedAt))throw new Error();
      const url=this.publisher.url(campaign);
      if(!url)throw new Error();
      this.liveUrl=url+'/view';
      this.pendingVerification=null;
      this.publishedChanges=changes;
      this.message=changes?'השינויים פורסמו':'הקמפיין פורסם';
    }catch{
      this.reviewError=this.message='הבקשה התקבלה אך הגרסה הציבורית טרם אומתה. אפשר לבדוק שוב ללא פרסום נוסף.';
    }
  }
  get unsavedUpdates(){return !!this.draft?.id && this.draft.updates!==this.base.updates;}
  discardUpdateEdits(){
    if(this.unsavedUpdates && confirm('לבטל רק את השינויים בעדכוני התוכן?')) {
      this.edit({updates:this.base.updates});
      this.updateId='';
      this.reviewError='';
    }
  }
  async publish() {
    const id=this.base?.id;
    if(!id || this.pendingVerification || this.busy || this.publishing || !this.checks || this.missing.length || this.area!=='review')return;
    const changes=!!this.base.publishedAt;
    if(changes!==this.dirty)return;
    this.publishing=true;
    this.reviewError='';
    this.liveUrl='';
    this.message='מפרסם…';

    try {
      if(changes){
        const saved=await this.save(true);
        if(!saved){this.reviewError=this.message;return;}
        if(saved.status!=='published'){
          this.reviewError=this.message='השינויים נשמרו. הקמפיין נשאר במצבו הקודם ואינו באוויר.';
          return;
        }
      }else{
        const result=await this.publisher.publish(id);
        if(result.id!==id || result.status!=='published')throw new Error('לא התקבל אישור לפרסום הקמפיין.');
      }
      this.pendingVerification={id,changes,expected:this.base.updatedAt};
      await this.confirmPublication();
    } catch(error){
      const failure=error as {status?:number;error?:{error?:string;status?:string}};
      const reason=failure?.error?.error;
      this.reviewError=this.message=failure?.error?.status==='pending_approval'
        ? 'הפרסום ממתין לאישור הארגון.'
        : typeof reason==='string' && /[א-ת]/.test(reason) ? reason
        : error instanceof Error && error.message && !('status' in error) ? error.message
        : 'לא התקבל אישור פרסום. אפשר לבדוק את המוכנות ולנסות שוב.';
    } finally {this.publishing=false;}
  }

  blockKey(block: StoryBlock, index: number) { return block.id ?? index; }
  addBlock(type: 'text'|'image'|'video', value = '') {
    this.edit({}, {story: {blocks: [...this.blocks, {id:crypto.randomUUID(),type,value}]}});
  }
  updateBlock(block: StoryBlock, value: string | null) {
    this.edit({}, {story: {blocks: storyBlocksAfterEdit(this.blocks, block, value)}});
  }
  addQuestion() {
    this.theme({faq:[...this.config.faq,{id:crypto.randomUUID(),question:'',answer:''}]});
  }
  question(id: string, fields?: {question?:string;answer?:string}) {
    this.theme({faq:this.config.faq.flatMap(q => q.id !== id ? [q] : fields ? [{...q,...fields}] : [])});
  }
  setHero(url: string) {
    this.edit({coverImageUrl:url || null},{hero:{image:url, imageRemoved:!url}});
  }

  setGoal(value: number | null) {
    if(value===null && !this.draft?.publishedAt) value=0;
    this.goalInput = value;
    if (value == null || !this.validMoney(value, 0)) { this.dirty = true; return; }
    this.edit({targetAmount:value},{stats:{goal:value}});
  }
  validMoney(value: number, minimum: number) {
    return Number.isFinite(value) && value >= minimum && value <= Number.MAX_SAFE_INTEGER / 100 &&
      /^\d+(?:\.\d{1,2})?$/.test(String(value));
  }
  amountError(key: 'monthlyAmounts'|'suggestedAmounts') {
    const values = this.amountInputs[key];
    if (values.some(value => value == null || !this.validMoney(value, 1))) return 'יש להזין סכום תקין של שקל אחד לפחות בכל שורה.';
    return new Set(values).size === values.length ? '' : 'יש להסיר סכומים כפולים.';
  }
  changeAmount(key: 'monthlyAmounts'|'suggestedAmounts', index: number, value?: number | null) {
    const amounts = [...this.amountInputs[key]];
    if (value === undefined) amounts.splice(index,1);
    else amounts[index] = value;
    this.amountInputs[key] = amounts;
    const valid = amounts.filter((amount): amount is number => amount != null && this.validMoney(amount,1));
    this.edit({[key]:[...new Set(valid)]});
  }

  selectLogo(url: string, organization = false) {
    if (url && this.config.logoSize == null) this.theme({logoStyle:'round', logoSize:68});
    this.edit({ campaignLogoUrl: organization || !url ? null : url },
      { hero: { orgLogo: url, showOrgLogo: !!url } });
  }

  async upload(input: HTMLInputElement, target: 'image'|'logo'|'video'|'storyImage'|'managerPhoto'|'update', id='') {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy) return;
    this.busy = true;
    this.message = 'מעלה מדיה…';
    try {
      const url = await firstValueFrom(this.uploads.upload(file,target==='update'?'campaigns/updates':'campaigns'));
      if (target==='update') this.changeUpdate(id,{mediaType:file.type.startsWith('video/')?'video':'image',mediaUrl:url});
      else if (target === 'video' || target === 'storyImage') this.addBlock(target === 'video' ? 'video' : 'image',url);
      else if (target === 'managerPhoto') this.editManager({photo:url});
      else if (target === 'logo') this.selectLogo(url);
      else this.setHero(url);
    } catch { this.message = 'העלאת המדיה נכשלה. התוכן הקודם נשמר.'; }
    finally { this.busy = false; }
  }
  reset() {
    if (confirm('לבטל את השינויים מאז השמירה האחרונה?')) {this.load(this.base);this.go('details');}
  }
  async save(publishChanges=false):Promise<CampaignDraft|undefined> {
    const d = this.draft;
    if (!d || this.busy || this.publishing!==publishChanges || !canEditGadi(d)) return;
    // The deployed server does not yet persist mvp_updates on PATCH.
    if(this.unsavedUpdates){
      this.reviewError=this.message='שמירת עדכוני תוכן בקמפיין קיים עדיין אינה זמינה בשרת. השינויים נשארו בעורך.';
      return;
    }
    if(d.publishedAt && (!publishChanges || this.area!=='review' || !this.checks || this.missing.length)) return;
    if (!d.id) {
      const selected = this.context.active();
      if (selected?.role !== 'entity-manager' || !d.entityId || selected.context?.id !== d.entityId) {
        this.message = 'הארגון הפעיל השתנה. יש לחזור לארגון שבו נפתחה הטיוטה.';
        return;
      }
    }
    if (this.goalInput === null || ((!d.id || d.targetAmount !== this.base.targetAmount) && !this.validMoney(this.goalInput, 0)) ||
        this.amountGroups.some(({key}) => d[key] !== this.base[key] && this.amountError(key))) {
      this.area = 'campaign';
      this.message = 'יש לתקן את היעד או את סכומי התרומה לפני השמירה.';
      return;
    }
    const datesChanged = !d.id || d.startDate !== this.base.startDate || d.endDate !== this.base.endDate ||
      d.campaignLifecycle !== this.base.campaignLifecycle;
    if (this.badStart || this.badEnd) { this.area='campaign'; this.message='יש לתקן את התאריך שהוזן.'; return; }
    if (datesChanged && d.startDate && d.endDate && d.endDate < d.startDate) {
      this.message = 'תאריך הסיום אינו יכול להיות לפני תאריך ההתחלה.';
      this.area = 'campaign';
      return;
    }
    if (d.slug !== (this.base.slug ?? '') && d.slug) {
      clearTimeout(this.slugTimer);
      if (!availableSlugFormat(d.slug)) { this.slugState = 'invalid'; this.area = 'details'; this.message = 'כתובת הקמפיין אינה תקינה.'; return; }
      this.slugState = 'checking';
      this.busy = true;
      const available = await this.checkSlug(d.slug);
      this.busy = false;
      if (this.destroyed) return;
      if (!available || this.draft !== d) {
        this.area = 'details';
        this.message = !available && (this.slugState as string) === 'taken' ? 'כתובת הקמפיין כבר בשימוש. יש לבחור כתובת אחרת.' : 'לא ניתן לאמת את כתובת הקמפיין. השינויים לא נשמרו.';
        return;
      }
    }
    if (d.publishedAt && !confirm(d.status==='published'?'לפרסם את השינויים בדף הקמפיין עכשיו?':'לשמור את השינויים ללא שינוי מצב הקמפיין?')){
      this.message='השינויים נשארו בעורך.';return;
    }
    this.busy = true;
    this.message = publishChanges?'מפרסם…':'שומר שינויים…';
    try {
      const saved = await firstValueFrom(d.id ? this.api.saveMvpDraft(d, this.base, d.offerings!==this.base.offerings || d.offeringsEnabled!==this.base.offeringsEnabled) : this.api.create(d.entityId!,d));
      if (this.destroyed) return;
      if (!saved.id || (d.id && d.id !== saved.id) || saved.status !== d.status || !canEditGadi(saved) ||
          (publishChanges && (!saved.updatedAt || saved.updatedAt===this.base.updatedAt))) throw new Error();
      this.load({ ...saved, entityName: d.entityName, entityLogo: d.entityLogo });
      this.checks=null;
      if (publishChanges)return saved;
      if (!d.id) this.location.replaceState('/mvp-studio/' + saved.id);
    } catch (error) {
      const failure = error as {status?:number;error?:{error?:string}};
      if (failure.status === 409 && failure.error?.error === 'כתובת הקמפיין כבר קיימת') {
        this.slugState = 'taken';
        this.area = 'details';
        this.message = 'כתובת הקמפיין כבר בשימוש. יש לבחור כתובת אחרת ולשמור שוב.';
        return;
      }
      this.message = failure.status === 409
        ? 'הקמפיין השתנה במקביל. השינויים לא נשלחו מחדש. יש לטעון את הגרסה העדכנית.'
        : 'השמירה נכשלה. השינויים נשארו בעורך.';
    } finally { this.busy = false; }
    if(this.area==='review' && !this.dirty) await this.review();
    else if(this.area==='review')this.reviewError=this.message;
    return undefined;
  }
  canLeave() { return !this.busy && !this.publishing && (!this.dirty || confirm('לצאת ללא שמירת השינויים?')); }
  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) { if (this.dirty || this.busy || this.publishing) event.preventDefault(); }
  ngOnDestroy() { this.observer?.disconnect(); clearTimeout(this.slugTimer); this.destroyed = true; }
}
