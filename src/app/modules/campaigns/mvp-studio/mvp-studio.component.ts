import { Component, ElementRef, ViewChild, signal, HostListener, inject, OnInit, OnDestroy } from '@angular/core';
import { canPrepareCampaign } from '../pages/campaign-creation-entry/creation-flow';
import { Location } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { RichTextEditorComponent } from '../../../shared/ui/rich-text-editor/rich-text-editor.component';
import { storyBlocksAfterEdit, type StoryBlock } from './gadi-story';
import { HmIconComponent } from '../../../shared/ui/design-system/icon.component';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { CurrentContextService } from '../../../core/services/current-context.service';
import { EntitiesService } from '../../../core/services/entities.service';
import { UploadService } from '../../../core/services/upload.service';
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
import { Area, GadiDesign, alignments, bodies, canEditGadi, colors, gadiDesign, headings, heroImage, logoSizeLimit, newGadiDraft, storyManager, withDesign } from './gadi-template';

@Component({
  standalone: true,
  imports: [FormsModule, CategorySelectorComponent, MoneyInputDirective, RouterLink, HmIconComponent, SimpleStudioPublicPageComponent, RichTextEditorComponent],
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
  readonly groups: [Area,string][] = [['hero','פרטי הקמפיין'],['story','סיפור ומדיה'],['campaign','יעד ותרומה'],
    ['rewards','תשורות'],['community','קהילה ועדכונים'],['faq','שאלות נפוצות'],['theme','צבעים ופונטים']];
  readonly alignments = alignments;
  readonly logoSizeLimit = logoSizeLimit;
  readonly icons = ['image','file','chart','gift','users','message','palette'] as const;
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
  checks: PublicationCheck[] | null = null;
  area: Area = 'hero';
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
        if (this.route.snapshot.queryParamMap.has('publish') && campaign.status === 'draft') void this.openPublish();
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
    this.draft = this.base = draft;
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
  get blocks(): StoryBlock[] { return this.story.blocks; }

  edit(fields: Partial<CampaignDraft>, parts: Record<string,object> = {}) {
    const d = this.draft!;
    const content = { ...this.content };
    for (const [key, value] of Object.entries(parts)) content[key] = { ...content[key], ...value };
    this.draft = { ...d, ...fields, layout: { ...d.layout, simpleStudio: { ...d.layout.simpleStudio, content } } };
    this.dirty = true;
    this.message = 'יש שינויים שלא נשמרו';
  }

  theme(fields: Partial<GadiDesign>) {
    this.draft = withDesign(this.draft!, { ...this.config, ...fields });
    this.config = gadiDesign(this.draft)!;
    this.dirty = true;
    this.message = 'יש שינויים שלא נשמרו';
  }
  resetTheme() { this.theme({ ...colors, heading:'Karantina', body:'Rubik' }); }
  setOption(key: keyof GadiDesign, value: string) { this.theme({[key]:value}); }
  setEnd(value: string) {
    this.edit({endDate:value, campaignLifecycle:value ? 'one-time' : 'ongoing'}, {campaignInfo:{endAt:value}});
    this.markNoEnd(!value);
  }
  setOngoing(ongoing: boolean) {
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
  async copyUrl() {
    if (!this.addressSaved || !this.fullUrl) return;
    const url = this.fullUrl;
    try { await navigator.clipboard.writeText(url); this.copied = this.addressSaved && url === this.fullUrl; }
    catch { this.message = 'ההעתקה נכשלה. אפשר לסמן את הכתובת ולהעתיק ידנית.'; }
  }

  async openPublish() {
    const d = this.base;
    if (!d?.id || d.status !== 'draft') return;
    if (this.dirty) { this.message = 'יש לשמור את השינויים לפני הפרסום.'; return; }
    this.busy = true;
    try {
      const entity = await firstValueFrom(this.entities.getEntityById(d.entityId!));
      if (!this.destroyed) this.checks = this.publisher.checks(d, entity);
    } catch { this.message = 'בדיקת מוכנות הפרסום נכשלה. יש לנסות שוב.'; }
    finally { this.busy = false; }
  }
  get missing() { return (this.checks ?? []).filter(check => check.required && !check.complete); }
  fix(check: PublicationCheck) {
    this.checks = null;
    if (check.id === 'target' || check.id === 'dates') this.area = 'campaign';
    else if (check.action === 'save') { if (check.id === 'saved') void this.save(); else this.area = 'hero'; }
    else if (check.action !== 'organization') this.area = 'hero';
  }
  async publish() {
    const id = this.base?.id;
    if (!id || this.publishing || this.missing.length) return;
    this.publishing = true;
    this.message = 'מפרסם…';
    try {
      await this.publisher.publish(id);
      const {campaign} = await firstValueFrom(this.api.getForStudio(id));
      if (this.destroyed) return;
      this.checks = null;
      this.load(campaign);
      this.message = 'הקמפיין פורסם';
    } catch (error) {
      this.message = error instanceof Error && error.message ? error.message : 'הפרסום נכשל. הקמפיין נשאר טיוטה.';
    } finally { this.publishing = false; }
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

  async upload(input: HTMLInputElement, target: 'image'|'logo'|'video'|'storyImage'|'managerPhoto') {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy) return;
    this.busy = true;
    this.message = 'מעלה מדיה…';
    try {
      const url = await firstValueFrom(this.uploads.upload(file,'campaigns'));
      if (target === 'video' || target === 'storyImage') this.addBlock(target === 'video' ? 'video' : 'image',url);
      else if (target === 'managerPhoto') this.editManager({photo:url});
      else if (target === 'logo') this.selectLogo(url);
      else this.setHero(url);
    } catch { this.message = 'העלאת המדיה נכשלה. התוכן הקודם נשמר.'; }
    finally { this.busy = false; }
  }
  reset() {
    if (confirm('לבטל את השינויים מאז השמירה האחרונה?')) this.load(this.base);
  }
  async save() {
    const d = this.draft;
    if (!d || this.busy || !canEditGadi(d)) return;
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
    if (!d.title.trim() || !Number.isFinite(d.targetAmount) || d.targetAmount < 0 ||
      this.config.faq.some(q => !q.question.trim() || !q.answer.trim())) {
      this.message = 'יש לבדוק את הכותרת, היעד ושדות השאלות והתשובות.';
      return;
    }
    const datesChanged = !d.id || d.startDate !== this.base.startDate || d.endDate !== this.base.endDate ||
      d.campaignLifecycle !== this.base.campaignLifecycle;
    if (datesChanged && d.startDate && d.endDate && d.endDate < d.startDate) {
      this.message = 'תאריך הסיום אינו יכול להיות לפני תאריך ההתחלה.';
      this.area = 'campaign';
      return;
    }
    if (d.slug !== (this.base.slug ?? '') && d.slug) {
      clearTimeout(this.slugTimer);
      if (!availableSlugFormat(d.slug)) { this.slugState = 'invalid'; this.area = 'hero'; this.message = 'כתובת הקמפיין אינה תקינה.'; return; }
      this.slugState = 'checking';
      this.busy = true;
      const available = await this.checkSlug(d.slug);
      this.busy = false;
      if (this.destroyed) return;
      if (!available || this.draft !== d) {
        this.area = 'hero';
        this.message = !available && (this.slugState as string) === 'taken' ? 'כתובת הקמפיין כבר בשימוש. יש לבחור כתובת אחרת.' : 'לא ניתן לאמת את כתובת הקמפיין. השינויים לא נשמרו.';
        return;
      }
    }
    if (d.publishedAt && !confirm('השינויים יישמרו ישירות בקמפיין שכבר פורסם. להמשיך?')) return;
    this.busy = true;
    this.message = 'שומר שינויים…';
    try {
      const saved = await firstValueFrom(d.id ? this.api.saveMvpDraft(d, this.base) : this.api.create(d.entityId!,d));
      if (this.destroyed) return;
      if (!saved.id || (d.id && d.id !== saved.id) || saved.status !== d.status || !canEditGadi(saved)) throw new Error();
      this.load({ ...saved, entityName: d.entityName, entityLogo: d.entityLogo });
      if (!d.id) this.location.replaceState('/mvp-studio/' + saved.id);
    } catch (error) {
      const failure = error as {status?:number;error?:{error?:string}};
      if (failure.status === 409 && failure.error?.error === 'כתובת הקמפיין כבר קיימת') {
        this.slugState = 'taken';
        this.area = 'hero';
        this.message = 'כתובת הקמפיין כבר בשימוש. יש לבחור כתובת אחרת ולשמור שוב.';
        return;
      }
      this.message = failure.status === 409
        ? 'הקמפיין השתנה במקביל. השינויים לא נשלחו מחדש. יש לטעון את הגרסה העדכנית.'
        : 'השמירה נכשלה. השינויים נשארו בעורך.';
    } finally { this.busy = false; }
  }
  canLeave() { return !this.busy && (!this.dirty || confirm('לצאת ללא שמירת השינויים?')); }
  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) { if (this.dirty || this.busy) event.preventDefault(); }
  ngOnDestroy() { this.observer?.disconnect(); clearTimeout(this.slugTimer); this.destroyed = true; }
}
