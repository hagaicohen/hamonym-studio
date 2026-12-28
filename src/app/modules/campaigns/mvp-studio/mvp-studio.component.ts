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
import { Area, GadiDesign, alignments, bodies, canEditGadi, colors, gadiDesign, headings, logoSizeLimit, newGadiDraft, storyManager, withDesign } from './gadi-template';

@Component({
  standalone: true,
  imports: [FormsModule, RouterLink, HmIconComponent, SimpleStudioPublicPageComponent, RichTextEditorComponent],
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
        this.load(newGadiDraft({ ...this.state.draft, entityId, entityName: org.display_name || org.legal_name,
          entityLogo: org.logo_url, managerName: this.auth.currentUser()?.full_name || '' }));
      }
    } catch { this.message = 'טעינת הקמפיין נכשלה. יש לרענן את הדף.'; }
  }

  private load(draft: CampaignDraft) {
    this.draft = this.base = draft;
    this.config = gadiDesign(draft)!;
    this.dirty = false;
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
    this.edit({endDate:value}, {campaignInfo:{endAt:value}});
    const doc = this.draft!.layout.simpleStudio!;
    const management = doc['management'] as Record<string,any>;
    doc['management'] = {...management, entryWizard:{...management['entryWizard'], noEndDate:!value}};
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
      else this.edit({coverImageUrl:url},{hero:{image:url}});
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
    if (!d.title.trim() || !Number.isFinite(d.targetAmount) || d.targetAmount < 0 ||
      this.config.faq.some(q => !q.question.trim() || !q.answer.trim())) {
      this.message = 'יש לבדוק את הכותרת, היעד ושדות השאלות והתשובות.';
      return;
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
      this.message = (error as {status?:number}).status === 409
        ? 'הקמפיין השתנה במקביל. השינויים לא נשלחו מחדש. יש לטעון את הגרסה העדכנית.'
        : 'השמירה נכשלה. השינויים נשארו בעורך.';
    } finally { this.busy = false; }
  }
  canLeave() { return !this.busy && (!this.dirty || confirm('לצאת ללא שמירת השינויים?')); }
  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) { if (this.dirty || this.busy) event.preventDefault(); }
  ngOnDestroy() { this.observer?.disconnect(); this.destroyed = true; }
}
